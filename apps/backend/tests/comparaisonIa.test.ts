import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bilan, CAS_TEXTE, cout, mediane, motsDuFichier, ordre, recouvrement, requeteJuste, VARIANTES, type Mesure } from "../scripts/lib/comparaison-ia.js";
import { maxTokensFor, PREVIOUS_AI_MODEL, QUICK_ANSWER_LINE, SERVER_AI_MODEL, THINKING_RESERVE_TOKENS, thinkingFor, withQuickAnswer } from "../src/services/anthropicModel.js";
import { askShoppingQuery, buildShoppingQueryRequest, checkShoppingQuery, SHOPPING_QUERY_AI_SETTINGS } from "../src/services/shoppingQueryAi.js";
import { askVideoMoments, buildMomentsRequest, parseMomentsResponse, VIDEO_AI_SETTINGS, type FrameForAi } from "../src/services/videoMoments.js";

// Lot « Sonnet 5.6 » (26 décembre 2026) : le réglage de la réflexion suit le
// modèle, et la comparaison compte juste. Réponses SIMULÉES (aucun appel réel).
const FRAME: FrameForAi = { data: Buffer.from("image"), width: 400, height: 512 };
const FR = { country: "fr", hl: "fr" };
const src = (chemin: string) => readFileSync(fileURLToPath(new URL(`../${chemin}`, import.meta.url)), "utf8");

afterEach(() => vi.unstubAllGlobals());

describe("réflexion selon le modèle", () => {
  it("Sonnet 5.6 : jamais « between_tools » (refusé, 400), et la place de réfléchir en plus de la réponse", () => {
    expect(SERVER_AI_MODEL).toBe("claude-sonnet-5-6");
    expect(thinkingFor(SERVER_AI_MODEL)).toEqual({ type: "adaptive" });
    expect(maxTokensFor(SERVER_AI_MODEL, 256)).toBe(256 + THINKING_RESERVE_TOKENS);
  });

  it("Sonnet 5.5 : la demande d'avant, inchangée (retour en arrière d'une ligne)", () => {
    expect(thinkingFor(PREVIOUS_AI_MODEL)).toEqual({ type: "between_tools" });
    const texte = buildShoppingQueryRequest(CAS_TEXTE[0]!.titres, FR, { model: PREVIOUS_AI_MODEL });
    const image = buildMomentsRequest([FRAME], "sac noir", { model: PREVIOUS_AI_MODEL, lowEffort: true, singleImage: true });
    expect([texte.model, texte.max_tokens, texte.thinking, texte.output_config.effort]).toEqual(["claude-sonnet-5-5", 256, { type: "between_tools" }, "low"]);
    expect([image.model, image.max_tokens, image.thinking, image.output_config.effort]).toEqual(["claude-sonnet-5-5", 1024, { type: "between_tools" }, "low"]);
  });

  it("les deux appels du serveur prennent le même modèle ; « between_tools » n'est écrit qu'à un endroit", () => {
    expect([VIDEO_AI_SETTINGS.model, SHOPPING_QUERY_AI_SETTINGS.model]).toEqual([SERVER_AI_MODEL, SERVER_AI_MODEL]);
    for (const fichier of ["src/services/videoMoments.ts", "src/services/shoppingQueryAi.ts"]) expect(src(fichier)).not.toContain('"between_tools"');
  });

  it("« réponse immédiate » : à la fin des consignes, et jamais dans une demande du serveur", () => {
    expect(withQuickAnswer("Consignes.", true)).toBe(`Consignes.\n${QUICK_ANSWER_LINE}`);
    expect(withQuickAnswer("Consignes.", undefined)).toBe("Consignes.");
    expect(buildMomentsRequest([FRAME], "sac", VIDEO_AI_SETTINGS).system).not.toContain(QUICK_ANSWER_LINE);
    expect(buildShoppingQueryRequest(CAS_TEXTE[0]!.titres, FR).system).not.toContain(QUICK_ANSWER_LINE);
    expect(buildShoppingQueryRequest(CAS_TEXTE[0]!.titres, FR, { model: SERVER_AI_MODEL, quickAnswer: true }).system.endsWith(QUICK_ANSWER_LINE)).toBe(true);
  });
});

describe("réponses de Sonnet 5.6", () => {
  const moments = { moments: [{ image: 1, x1: 100, y1: 200, x2: 300, y2: 400, confidence: 0.9, face_bottom: -1 }] };
  const usage = { input_tokens: 800, output_tokens: 300 };

  it("un bloc de réflexion vide avant la réponse : ignoré, la réponse est lue", () => {
    const content = [{ type: "thinking", thinking: "", signature: "abc" }, { type: "text", text: JSON.stringify(moments) }];
    expect(parseMomentsResponse({ stop_reason: "end_turn", content, usage }, [FRAME]).moments).toHaveLength(1);
  });

  it.each(["schema_enforcement_failed", "max_tokens"])("arrêt « %s » : jamais lu à moitié, réponse invalide", (stop_reason) => {
    const content = [{ type: "text", text: JSON.stringify(moments) }];
    expect(() => parseMomentsResponse({ stop_reason, content, usage }, [FRAME])).toThrow("video_ai_invalid_output");
  });

  it("la même chose pour la requête Shopping", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ stop_reason: "schema_enforcement_failed", content: [], usage }), { status: 200 }))));
    await expect(askShoppingQuery(CAS_TEXTE[0]!.titres, FR, { apiKey: "cle-factice", signal: AbortSignal.timeout(1_000) })).rejects.toMatchObject({ kind: "invalid_output" });
  });

  it("chaque variante envoie son modèle, avec un réglage qu'il accepte", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(moments) }], usage }), { status: 200 }))
    );
    vi.stubGlobal("fetch", fetchMock);
    for (const v of VARIANTES) await askVideoMoments([FRAME], "sac", { apiKey: "cle-factice", model: v.model, lowEffort: true, singleImage: true, quickAnswer: v.quickAnswer });
    const corps = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)) as { model: string; thinking: { type: string } });
    expect(corps.map((c) => [c.model, c.thinking.type])).toEqual([
      ["claude-sonnet-5-5", "between_tools"],
      ["claude-sonnet-5-6", "adaptive"],
      ["claude-sonnet-5-6", "adaptive"],
    ]);
  });
});

describe("comparaison : les calculs", () => {
  it("les mots viennent du nom du fichier, sans son numéro", () => {
    expect(["talons roses.jpg", "sac_noir 2.PNG", "Manteau camel (3).heic", "t-shirt blanc.webp"].map(motsDuFichier)).toEqual(["talons roses", "sac noir", "Manteau camel", "t-shirt blanc"]);
  });

  it("l'ordre tourne, sans perdre ni répéter une variante", () => {
    expect([0, 1, 2, 3].map((n) => ordre(["a", "b", "c"], n).join(""))).toEqual(["abc", "bca", "cab", "abc"]);
  });

  it("médiane, coût et recouvrement des cadres", () => {
    expect([mediane([]), mediane([3, 1, 2]), mediane([4, 1, 2, 3])]).toEqual([null, 2, 2.5]);
    expect(cout(1_000_000, 100_000)).toBeCloseTo(3);
    const a = { x: 0, y: 0, width: 0.5, height: 0.5 };
    expect(recouvrement(a, a)).toBeCloseTo(1);
    expect(recouvrement(a, { x: 0.25, y: 0, width: 0.5, height: 0.5 })).toBeCloseTo(1 / 3);
    expect(recouvrement(a, { x: 0.6, y: 0.6, width: 0.2, height: 0.2 })).toBe(0);
  });

  it("un échec compte comme un échec, jamais dans les durées ; au-delà du délai, compté", () => {
    const m = (secondes: number, juste: boolean | null, ok = true): Mesure => ({ secondes, juste, jetons: ok ? { lus: 1000, ecrits: 100 } : null, erreur: ok ? null : "unavailable" });
    const b = bilan([m(1, true), m(2, false), m(4, true), m(25, null, false)], 3);
    expect(b).toMatchObject({ essais: 4, echecs: 1, justes: 2, notes: 3, mediane: 2, pire: 4, horsDelai: 1 });
    expect(b.coutMoyen).toBeCloseTo(0.003);
  });

  it("les cas de texte sont jouables : la bonne requête passe les contrôles du serveur, et rien n'est juste quand rien n'est attendu", () => {
    const usage = { inputTokens: 0, outputTokens: 0 };
    const vide = checkShoppingQuery({ query: "", brand: "", model: "" }, [], []);
    for (const cas of CAS_TEXTE) {
      const titres = cas.titres.map((t) => t.title);
      if (cas.attendu === null) {
        expect(requeteJuste(cas, { ...vide, usage })).toBe(true);
        continue;
      }
      const [marque, modele] = cas.attendu as [string, string];
      const r = checkShoppingQuery({ query: `${marque} ${modele}`, brand: marque, model: modele }, titres, cas.titres.map((t) => t.site));
      expect([cas.nom, r.kind]).toEqual([cas.nom, "query"]);
      expect(requeteJuste(cas, { ...r, usage })).toBe(true);
      expect(requeteJuste(cas, { ...vide, usage })).toBe(false);
    }
  });
});
