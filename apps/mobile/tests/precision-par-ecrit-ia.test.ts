// Retours du build 4, lot 7B (1er décembre 2026) : la précision par écrit
// avec l'IA. Le fondateur : « pour ceci la recherche par écrit doit activer
// l'IA justement […] mais c'est seulement facultatif quand deux pièces
// coexistent dans le même cadre ». Écrire reste facultatif ; quand le membre
// écrit la pièce, l'IA la repère dans la zone — derrière deux interrupteurs
// du serveur ÉTEINTS et son accord sur un texte nouveau. Éteint : l'app du
// lot 7A, mot pour mot.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NAMED_PIECE_CONSENT_VERSION, type ConsentStatus, type ProductMatch, type ProductSearch } from "@monapp/shared-types";
import { namedPieceAiAsked, namedPieceChoice, namedPieceConsentShown, type NamedPieceState } from "../src/lib/named-piece-ai";
import { pieceAiAllowed } from "../src/lib/spot-draft";
import { toSpotResult, withTextSearch } from "../src/lib/spot-result";
import { withShops } from "../src/lib/spot-shops";
import { pieceFoundByAiShown } from "../src/lib/words-outcome";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { APP_NAME_DISPLAY } from "../src/constants/brand";

const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

function status(version: string | null, granted: boolean): ConsentStatus {
  return { type: "analyse_video_ia", grantedAt: granted ? "2026-12-01T10:00:00Z" : null, decidedAt: "2026-12-01T10:00:00Z", version, isCurrent: false };
}

describe("l'accord du membre : seulement sur le nouveau texte, un refus jamais redemandé", () => {
  it("à demander : jamais demandé, ou accord donné pour l'analyse des vidéos (ancien ou en vigueur)", () => {
    expect(namedPieceChoice([])).toBe("ask");
    expect(namedPieceChoice([status("analyse-video-ia-2026-11-15", true)])).toBe("ask");
    expect(namedPieceChoice([status("analyse-video-ia-2026-10-06", true)])).toBe("ask");
  });

  it("refusé (ici ou pour les vidéos) : « declined », la recherche part sans IA, sans redemander ; permis : le nouveau texte", () => {
    expect(namedPieceChoice([status(NAMED_PIECE_CONSENT_VERSION, false)])).toBe("declined");
    expect(namedPieceChoice([status("analyse-video-ia-2026-11-15", false)])).toBe("declined");
    expect(namedPieceChoice([status(NAMED_PIECE_CONSENT_VERSION, true)])).toBe("granted");
  });
});

describe("la demande d'accord et l'IA, selon l'état", () => {
  const base: NamedPieceState = { on: true, field: true, typed: true, choice: "ask" };

  it("la demande : refusée éteinte, sans champ, sans mots, accord inconnu, déjà répondu ; permise : allumée, champ, mots, à demander", () => {
    expect(namedPieceConsentShown({ ...base, on: false })).toBe(false);
    expect(namedPieceConsentShown({ ...base, field: false })).toBe(false);
    expect(namedPieceConsentShown({ ...base, typed: false })).toBe(false);
    expect(namedPieceConsentShown({ ...base, choice: null })).toBe(false);
    expect(namedPieceConsentShown({ ...base, choice: "declined" })).toBe(false);
    expect(namedPieceConsentShown({ ...base, choice: "granted" })).toBe(false);
    expect(namedPieceConsentShown(base)).toBe(true);
  });

  it("l'IA demandée au lancement : refusée sans accord, sans mots, éteinte ; permise avec l'accord et des mots", () => {
    expect(namedPieceAiAsked(base)).toBe(false);
    expect(namedPieceAiAsked({ ...base, choice: "granted", typed: false })).toBe(false);
    expect(namedPieceAiAsked({ ...base, choice: "granted", on: false })).toBe(false);
    expect(namedPieceAiAsked({ ...base, choice: "granted" })).toBe(true);
  });

  it("le brouillon : jamais pour la description d'un lien analysé ni sans mots ; « Entourer une autre pièce » l'éteint", () => {
    expect(pieceAiAllowed({ words: "pantalon rose", pieceAiAsked: true })).toBe(true);
    expect(pieceAiAllowed({ words: "pantalon rose", pieceAiAsked: true, textSearchIfNoPrice: true })).toBe(false);
    expect(pieceAiAllowed({ words: "  ", pieceAiAsked: true })).toBe(false);
    expect(pieceAiAllowed({ words: "pantalon rose" })).toBe(false);
    expect(code("src/app/(app)/spot/ciblage.tsx")).toContain("wordsShopAnnounced: false, pieceAiAsked: false");
  });

  it("l'envoi : le champ « pieceAi » seulement demandé ET avec des mots ; le serveur revérifie tout", () => {
    const api = code("src/lib/api.ts");
    expect(api).toContain("if (params.pieceAi === true && params.words) formData.append(NAMED_PIECE_AI.field, NAMED_PIECE_AI.value);");
    expect(code("src/lib/spot-identify.ts")).toContain("...(pieceAiAllowed(draft) ? { pieceAi: true } : {})");
    expect(api).toContain('consents: [{ type: "analyse_video_ia", version: NAMED_PIECE_CONSENT_VERSION, granted }]');
  });

  it("l'écran : « Non merci » et « Accepter » lancent aussitôt (sans, puis avec l'IA) ; « Chercher cette pièce » reste, jamais bloqué", () => {
    const screen = code("src/app/(app)/spot/lancer.tsx");
    expect(screen).toContain("flow.launchPhotoWith(granted)");
    expect(screen).toContain("flow.launchPhotoWith(false)");
    expect(screen).toContain("pieceAi: namedPieceAiAsked(namedPieceState)");
    // L'accord n'est lu qu'interrupteurs allumés.
    expect(screen).toContain("useNamedPieceAi(wordsWhenWide && limits.namedPieceAi)");
  });

  it("éteint : la note de l'avocat reste ; allumé : la note de l'IA (après celle d'un lien et celle des boutiques)", () => {
    const views = code("src/components/spot-launch-views.tsx");
    expect(views).toContain(
      "ask.linkWords ? t.launch.linkWordsNote : prompt.shopsNote ? t.launch.photoWordsShopNote : prompt.aiNote ? t.launch.photoWordsAiNote : t.launch.photoWordsNote"
    );
  });
});

function match(id: string): ProductMatch {
  return {
    id,
    rank: 1,
    productName: "Pink wide leg trousers",
    brand: null,
    imageUrl: `https://boutique.test/${id}.jpg`,
    imageHdUrl: null,
    priceMin: 59,
    priceMax: 59,
    currency: "EUR",
    merchantName: "Boutique",
    merchantUrl: `https://boutique.test/${id}`,
    affiliateUrl: `https://boutique.test/${id}`,
    feedbackReason: null,
  };
}

function launched(extra: Partial<ProductSearch> = {}): ProductSearch {
  return {
    id: "s7b",
    sourceUrl: null,
    sourcePlatform: "photo",
    method: "manual_screenshot",
    status: "completed",
    errorMessage: null,
    query: null,
    createdAt: "2026-12-01T16:45:00.000Z",
    matches: [match("l1")],
    complement: { status: null, suggestText: false, textStatus: null, pending: true },
    ...extra,
  };
}

describe("après la recherche : « L'IA a repéré « … » dans votre zone »", () => {
  const tightened = { x: 0.38, y: 0.49, width: 0.21, height: 0.17 };

  it("permis : un vrai cadre du serveur, au lancement, avec les mots ; gardé quand les boutiques ou les mots arrivent", () => {
    const result = toSpotResult(launched({ cropByAi: tightened, wordsMatchedIds: ["l1"], sortedByWords: true }));
    expect(result.pieceFoundByAi).toBe(true);
    expect(pieceFoundByAiShown(result, "pantalon rose", true)).toBe(true);
    expect(withShops(result, launched({ complement: { status: "shown", suggestText: false, textStatus: null } })).pieceFoundByAi).toBe(true);
    expect(withTextSearch(result, launched()).pieceFoundByAi).toBe(true);
  });

  it("refusé : sans cadre (IA éteinte, refusée, en échec), cadre illisible, résultat rouvert depuis l'historique, sans mots", () => {
    expect(toSpotResult(launched()).pieceFoundByAi).toBeUndefined();
    expect(toSpotResult(launched({ cropByAi: { x: 2, y: 0, width: 1, height: 1 } })).pieceFoundByAi).toBeUndefined();
    const result = toSpotResult(launched({ cropByAi: tightened }));
    expect(pieceFoundByAiShown(result, "pantalon rose", false)).toBe(false);
    expect(pieceFoundByAiShown(result, "", true)).toBe(false);
  });

  it("la ligne vit dans le composant des résultats du lot 7A (result.tsx n'est pas touché par ce lot)", () => {
    const component = code("src/components/words-outcome.tsx");
    expect(component).toContain("t.result.pieceFoundByAi(quoted)");
    expect(code("src/app/(app)/spot/result.tsx")).not.toContain("pieceFoundByAi");
  });
});

describe("textes FR et EN (provisoires, à faire valider)", () => {
  it("l'accord, ses deux boutons, la note et la ligne du résultat existent dans les deux langues", () => {
    expect(fr.launch.namedPieceConsent).toBe(`Pour isoler la pièce que vous nommez, l'image entourée et vos mots sont analysés par une IA (Anthropic, États-Unis). Rien n'est conservé par ${APP_NAME_DISPLAY}.`);
    expect(en.launch.namedPieceConsent).toBe(`To isolate the piece you name, the circled image and your words are analyzed by an AI (Anthropic, United States). ${APP_NAME_DISPLAY} keeps nothing.`);
    expect([fr.launch.namedPieceAccept, fr.launch.namedPieceDecline, en.launch.namedPieceAccept, en.launch.namedPieceDecline]).toEqual(["Accepter", "Non merci", "Accept", "No thanks"]);
    expect(fr.launch.photoWordsAiNote).toContain("Anthropic");
    expect(en.launch.photoWordsAiNote).toContain("Anthropic");
    expect(fr.result.pieceFoundByAi("pantalon rose")).toBe("L'IA a repéré « pantalon rose » dans votre zone.");
    expect(en.result.pieceFoundByAi("pink trousers")).toBe("The AI found “pink trousers” in your area.");
  });
});
