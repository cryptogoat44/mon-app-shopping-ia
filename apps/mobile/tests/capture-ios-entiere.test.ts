// Build 9, lot 7a (retours du build 8 : « cherche toute l'image »). Décision du fondateur : la personne n'entoure JAMAIS
// deux fois. Le cœur du correctif est dans le Swift (l'app ouvre exactement l'image de la ligne touchée : les captures
// récentes ne s'effacent plus entre deux appels d'iOS). Côté app : seule une image aux proportions exactes de l'écran
// (règle des 2 % : personne n'a entouré) ouvre « Entourez la pièce », toute l'image déjà choisie, avec une phrase
// franche ; toute autre image part directement. Le Swift note à côté de chaque capture un petit fichier (taille
// d'origine, rang de l'appel d'iOS et nombre d'appels, nombre d'étiquettes, heure) : statistique visual_capture_opened
// et ligne locale de « Votre pièce » (appui long). Écran de référence : 1 260 × 2 736 pixels (420 × 912 points × 3),
// celui du fondateur.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  FULL_SCREEN_MIN_SIDE_SHARE,
  SCREEN_RATIO_TOLERANCE,
  VISUAL_CAPTURE_OUTCOMES,
  VISUAL_CAPTURE_SHAPES,
  captureInfoFileName,
  parseVisualCaptureInfo,
  staleCaptureNames,
  visualCaptureOpenedProps,
  visualCaptureOpening,
  visualCaptureShape,
  visualCaptureStart,
  type VisualCaptureFacts,
} from "../src/lib/visual-search-link";
import { formatPixels, visualCaptureCaption, visualCaptureDiagnostic } from "../src/lib/visual-capture-texts";
import { trackVisualCaptureOpened } from "../src/lib/visual-capture-stats";
import { __setAnalyticsTestHooks, setAnalyticsUser } from "../src/lib/analytics";
import { yourPieceImage } from "../src/lib/your-piece";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { sharedRefusalMessage } from "../src/lib/shared-item";
import { setActiveLocale } from "../src/i18n";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const SCREEN = { width: 420, height: 912 };
const PIXELS = { width: 1260, height: 2736 };

afterEach(() => setActiveLocale("fr"));

describe("ce qu'iOS a envoyé, d'après les proportions (visualCaptureShape) : la seule règle des 2 %", () => {
  it("la tolérance reste une constante : 2 %", () => {
    expect(SCREEN_RATIO_TOLERANCE).toBe(0.02);
  });

  it("écran exact (la capture entière, personne n'a entouré) → tout l'écran ; tenu en large aussi ; réduite, aussi", () => {
    expect(visualCaptureShape({ width: 1260, height: 2736 }, SCREEN)).toBe("full_screen");
    expect(visualCaptureShape({ width: 2736, height: 1260 }, SCREEN)).toBe("full_screen");
    // Réduite par le Swift à 1 600 px : mêmes proportions, même classement (indépendant de la résolution).
    expect(visualCaptureShape({ width: 737, height: 1600 }, SCREEN)).toBe("full_screen");
  });

  it("2 % près, dans les deux sens : juste dedans → tout l'écran ; juste dehors → une partie", () => {
    const height = 10_000;
    const display = 420 / 912;
    expect(visualCaptureShape({ width: height * display * 1.019, height }, SCREEN)).toBe("full_screen");
    expect(visualCaptureShape({ width: height * display * 0.981, height }, SCREEN)).toBe("full_screen");
    expect(visualCaptureShape({ width: height * display * 1.025, height }, SCREEN)).toBe("part");
    expect(visualCaptureShape({ width: height * display * 0.975, height }, SCREEN)).toBe("part");
  });

  it("refusé : réentourer une grande image (l'écran sans la barre d'état, une vidéo 9:16) — c'est une partie, elle part directement", () => {
    for (const image of [
      { width: 1260, height: 2574 },
      { width: 1260, height: 2472 },
      { width: 1260, height: 2240 },
    ]) {
      expect(visualCaptureShape(image, SCREEN), JSON.stringify(image)).toBe("part");
    }
  });

  it("permis : une zone entourée (une personne, une veste, une ceinture) → une partie", () => {
    expect(visualCaptureShape({ width: 420, height: 1280 }, SCREEN)).toBe("part");
    expect(visualCaptureShape({ width: 215, height: 657 }, SCREEN)).toBe("part");
    expect(visualCaptureShape({ width: 500, height: 420 }, SCREEN)).toBe("part");
    expect(visualCaptureShape({ width: 1200, height: 300 }, SCREEN)).toBe("part");
  });

  // Relecture du lot 7a : un manteau en pied entouré a presque les proportions de l'écran. Avec le petit fichier du
  // Swift, « tout l'écran » exige aussi la taille : au moins 90 % de chaque côté de l'écran en pixels.
  it("refusé : un manteau en pied entouré (600 × 1 300 sur 1 260 × 2 736) compté « tout l'écran » ; permis : la capture entière", () => {
    expect(FULL_SCREEN_MIN_SIDE_SHARE).toBe(0.9);
    const measured = (original: { width: number; height: number }) => ({ original, screenPixels: PIXELS });
    const coat = { width: 600, height: 1300 };
    // Proportions seules (sans petit fichier) : la règle d'avant, faute de mieux.
    expect(visualCaptureShape(coat, SCREEN)).toBe("full_screen");
    // Avec la taille d'origine : une partie, la recherche part directement.
    expect(visualCaptureShape(coat, SCREEN, measured(coat))).toBe("part");
    expect(visualCaptureShape({ width: 1260, height: 2736 }, SCREEN, measured({ width: 1260, height: 2736 }))).toBe("full_screen");
    // 90 % de chaque côté, juste dessus et juste dessous ; orientation comprise.
    expect(visualCaptureShape({ width: 1134, height: 2463 }, SCREEN, measured({ width: 1134, height: 2463 }))).toBe("full_screen");
    expect(visualCaptureShape({ width: 1120, height: 2432 }, SCREEN, measured({ width: 1120, height: 2432 }))).toBe("part");
    expect(visualCaptureShape({ width: 2736, height: 1260 }, SCREEN, measured({ width: 2736, height: 1260 }))).toBe("full_screen");
    // Écran en pixels inconnu : les proportions seules.
    expect(visualCaptureShape(coat, SCREEN, { original: coat, screenPixels: null })).toBe("full_screen");
  });

  it("taille inconnue ou illisible → inconnue (la règle des 2 % d'avant : « entourer », rien de choisi)", () => {
    for (const image of [{}, { width: 0, height: 657 }, { width: Number.NaN, height: 657 }, { width: null, height: 10 }]) {
      expect(visualCaptureShape(image, SCREEN)).toBe("unknown");
      expect(visualCaptureStart(image, SCREEN)).toBe("circle");
    }
    expect(visualCaptureShape({ width: 215, height: 657 }, {})).toBe("unknown");
  });

  it("la règle des 2 % garde son sens d'avant : « circle » pour l'écran exact et l'inconnu, « search » pour tout le reste", () => {
    expect(visualCaptureStart({ width: 1260, height: 2736 }, SCREEN)).toBe("circle");
    expect(visualCaptureStart({ width: 1260, height: 2574 }, SCREEN)).toBe("search");
    expect(visualCaptureStart({ width: 420, height: 1280 }, SCREEN)).toBe("search");
  });
});

describe("l'ouverture (visualCaptureOpening) : on n'entoure jamais deux fois", () => {
  const open = (image: object, extra: { blocked?: boolean; original?: { width: number; height: number } | null; autoSearch?: boolean } = {}) =>
    visualCaptureOpening({ image, screen: SCREEN, screenPixels: PIXELS, blocked: false, ...extra });

  it("tout l'écran : jamais de départ seul — « Entourez la pièce », toute l'image choisie, la phrase franche ; quel que soit le compteur", () => {
    expect(open({ width: 1260, height: 2736 })).toEqual({ zone: "whole", auto: false, wide: true, sent: "full_screen" });
    expect(open({ width: 1260, height: 2736 }, { blocked: true })).toEqual({ zone: "whole", auto: false, wide: true, sent: "full_screen" });
  });

  it("une zone entourée, même grande, part seule (jamais un second tracé) ; compteur épuisé → l'écran d'aujourd'hui ; taille inconnue → rien de choisi", () => {
    expect(open({ width: 420, height: 1280 })).toEqual({ zone: "whole", auto: true });
    expect(open({ width: 1260, height: 2574 })).toEqual({ zone: "whole", auto: true });
    expect(open({ width: 1260, height: 2240 })).toEqual({ zone: "whole", auto: true });
    // Relecture du lot 7a : compteur épuisé ou Spotter en pause → toute l'image reste choisie (jamais à réentourer ;
    // l'écran grise « Chercher cette pièce » avec son avis).
    expect(open({ width: 420, height: 1280 }, { blocked: true })).toEqual({ zone: "whole", auto: false });
    expect(open({}, { blocked: false })).toEqual({ zone: "none", auto: false });
  });

  it("le manteau en pied, avec son petit fichier : il part directement (jamais un second tracé) ; bloqué, toute l'image reste choisie", () => {
    const coat = { width: 600, height: 1300 };
    expect(open(coat, { original: coat })).toEqual({ zone: "whole", auto: true });
    expect(open(coat, { original: coat, blocked: true })).toEqual({ zone: "whole", auto: false });
    expect(open({ width: 1260, height: 2736 }, { original: { width: 1260, height: 2736 } })).toMatchObject({ sent: "full_screen", auto: false });
  });

  it("la taille d'origine notée par le Swift l'emporte sur l'image ; inconnue (ancien Swift) → l'image elle-même", () => {
    expect(open({ width: 500, height: 420 }, { original: { width: 1260, height: 2736 } })).toMatchObject({ sent: "full_screen", auto: false });
    expect(open({ width: 1260, height: 2736 }, { original: { width: 420, height: 1280 } })).toEqual({ zone: "whole", auto: true });
    expect(open({ width: 1260, height: 2736 }, { original: null })).toMatchObject({ sent: "full_screen" });
  });
});

describe("le petit fichier du Swift (parseVisualCaptureInfo)", () => {
  const valid = { width: 1260, height: 2574, call: 1, calls: 2, labelsCount: 3, at: 1_765_000_000_000 };

  it("permis : des nombres entiers plausibles ; les clés inconnues sont ignorées (jamais recopiées)", () => {
    // Sans mots (Swift plus ancien) : words null, aucune deuxième ligne.
    expect(parseVisualCaptureInfo(JSON.stringify(valid))).toEqual({ width: 1260, height: 2574, call: 1, calls: 2, labels: 3, words: null, at: 1_765_000_000_000 });
    const withWords = parseVisualCaptureInfo(JSON.stringify({ ...valid, labels: ["shirt"], nom: "x.jpg" }));
    expect(withWords).toEqual({ width: 1260, height: 2574, call: 1, calls: 2, labels: 3, words: ["shirt"], at: 1_765_000_000_000 });
    expect(JSON.stringify(withWords)).not.toContain("x.jpg");
    // Le nombre d'appels n'est jamais plus petit que le rang de l'appel.
    expect(parseVisualCaptureInfo(JSON.stringify({ ...valid, call: 3, calls: 2 }))).toMatchObject({ call: 3, calls: 3 });
  });

  it("les mots d'iOS, relus prudemment : textes seulement, 5 au plus, 40 caractères chacun, espaces resserrés ; liste vide → « aucun »", () => {
    const words = (labels: unknown) => parseVisualCaptureInfo(JSON.stringify({ ...valid, labels }))?.words;
    expect(words(["bag", "handbag", "tote", "leather", "brown", "strap", "zip"])).toEqual(["bag", "handbag", "tote", "leather", "brown"]);
    expect(words(["x".repeat(60)])).toEqual(["x".repeat(40)]);
    expect(words(["  sac \n à   main ", 3, null, { a: 1 }, ""])).toEqual(["sac à main"]);
    expect(words([])).toEqual([]);
    expect(words("bag")).toBeNull();
  });

  it("refusé : absent, vide, abîmé, trop long, pas un objet", () => {
    for (const text of [null, undefined, "", "{", "not json", "[]", "null", "42", `"texte"`, " ".repeat(3_000)]) expect(parseVisualCaptureInfo(text), String(text)).toBeNull();
  });

  it("refusé : un champ manquant, en texte, négatif, nul, décimal ou invraisemblable", () => {
    const broken = [
      { ...valid, width: undefined },
      { ...valid, height: "2574" },
      { ...valid, width: 0 },
      { ...valid, width: -1 },
      { ...valid, width: 12.5 },
      { ...valid, width: 1_000_000 },
      { ...valid, call: undefined },
      { ...valid, call: 0 },
      { ...valid, calls: 0 },
      { ...valid, labelsCount: -1 },
      { ...valid, at: -5 },
      { ...valid, at: Number.MAX_SAFE_INTEGER * 2 },
    ];
    for (const value of broken) expect(parseVisualCaptureInfo(JSON.stringify(value)), JSON.stringify(value)).toBeNull();
  });

  it("le nom du petit fichier, et le ménage de 10 minutes : la capture ouverte garde son image ET son petit fichier ; une vieille capture perd les deux", () => {
    const ID = "3f2c8a1e-9b7d-4c21-a5e0-1d2b3c4d5e6f";
    const OLD = "11111111-2222-4333-8444-555555555555";
    expect(captureInfoFileName(ID)).toBe(`${ID}.json`);
    const now = 100 * 60_000;
    const entries = [`${ID}.jpg`, `${ID}.json`, `${OLD}.jpg`, `${OLD}.json`].map((name) => ({ name, modifiedAt: now - 11 * 60_000 }));
    expect(staleCaptureNames(entries, [ID], now)).toEqual([`${OLD}.jpg`, `${OLD}.json`]);
  });
});

describe("statistique visual_capture_opened : des listes et des nombres, jamais de contenu", () => {
  const info = { width: 1260, height: 2574, call: 2, calls: 2, labels: 3, words: ["bag", "handbag", "tote"], at: 1_000 };

  it("pourcentages de l'écran arrondis à 5, appels et étiquettes plafonnés à 20, temps depuis le dernier appel d'iOS", () => {
    expect(visualCaptureOpenedProps({ outcome: "searched", shape: "part", info, screenPixels: PIXELS, now: 4_400 })).toEqual({
      outcome: "searched",
      shape: "part",
      width_pct: 100,
      height_pct: 95,
      calls: 2,
      labels_count: 3,
      since_call_ms: 3_400,
    });
    const many = visualCaptureOpenedProps({ outcome: "searched", shape: "part", info: { ...info, width: 420, height: 1280, calls: 300, labels: 50 }, screenPixels: PIXELS, now: 0 });
    expect(many).toMatchObject({ width_pct: 35, height_pct: 45, calls: 20, labels_count: 20, since_call_ms: 0 });
  });

  it("refusé : les mots d'iOS dans la statistique — seulement leur nombre (labels_count)", () => {
    const props = visualCaptureOpenedProps({ outcome: "searched", shape: "part", info, screenPixels: PIXELS, now: 4_400 });
    expect(JSON.stringify(props)).not.toMatch(/bag|handbag|tote/);
    expect(Object.keys(props)).not.toContain("words");
    expect(sanitizeProps("visual_capture_opened", { ...props, words: "bag, handbag" } as Record<string, string | number>)).not.toHaveProperty("words");
  });

  it("sans petit fichier (ou capture introuvable) : l'issue et la forme seules ; écran inconnu : pas de pourcentage", () => {
    expect(visualCaptureOpenedProps({ outcome: "missing", shape: "unknown", info: null, screenPixels: null, now: 0 })).toEqual({ outcome: "missing", shape: "unknown" });
    expect(visualCaptureOpenedProps({ outcome: "searched", shape: "part", info, screenPixels: null, now: 2_000 })).not.toHaveProperty("width_pct");
  });

  it("le catalogue : ajouté avant les événements que leurs tests veulent en fin de catalogue ; refusé : texte, nom de fichier, étiquette, platform", () => {
    expect(ANALYTICS_EVENTS.visual_capture_opened).toEqual({
      outcome: { kind: "enum", values: VISUAL_CAPTURE_OUTCOMES },
      shape: { kind: "enum", values: VISUAL_CAPTURE_SHAPES },
      width_pct: { kind: "count" },
      height_pct: { kind: "count" },
      calls: { kind: "count" },
      since_call_ms: { kind: "duration" },
      labels_count: { kind: "count" },
    });
    expect([...VISUAL_CAPTURE_OUTCOMES]).toEqual(["searched", "circle_screen", "circle_whole", "circle_unknown", "blocked", "missing", "unreadable"]);
    expect([...VISUAL_CAPTURE_SHAPES]).toEqual(["full_screen", "part", "unknown"]);
    const keys = Object.keys(ANALYTICS_EVENTS);
    expect(keys.indexOf("visual_capture_opened")).toBe(keys.indexOf("viewer_frame") + 1);
    expect(keys.slice(-1)).toEqual(["piece_gallery_swiped"]);
    expect(
      sanitizeProps("visual_capture_opened", { outcome: "searched", shape: "part", labels: "shirt", file: "x.jpg", width: 1260, platform: "ios", since_call_ms: 3_449 })
    ).toEqual({ outcome: "searched", shape: "part", since_call_ms: 3_400 });
    expect(sanitizeProps("visual_capture_opened", { outcome: "autre", shape: "most_of_screen" })).toEqual({});
  });

  it("l'envoi : sans accord, rien ; avec accord, les propriétés du catalogue seulement (jamais de pixels ni de mots)", () => {
    const sent: string[] = [];
    __setAnalyticsTestHooks({ apiKey: "phc_test", platform: "ios", sender: (_url, payload) => sent.push(payload) });
    try {
      const input = { outcome: "circle_screen" as const, shape: "full_screen" as const, info: { ...info, width: 1260, height: 2736 }, screenPixels: PIXELS, now: 2_000 };
      setAnalyticsUser("u-1", false);
      trackVisualCaptureOpened(input);
      expect(sent).toEqual([]);
      setAnalyticsUser("u-1", true);
      trackVisualCaptureOpened(input);
      expect(sent).toHaveLength(1);
      const body = JSON.parse(sent[0]!) as { event: string; properties: Record<string, unknown> };
      expect(body.event).toBe("visual_capture_opened");
      expect(body.properties).toMatchObject({ outcome: "circle_screen", shape: "full_screen", width_pct: 100, height_pct: 100, calls: 2, labels_count: 3, since_call_ms: 1_000 });
      expect(sent[0]).not.toMatch(/1260|2736|recherche-image|\.jpg|bag|tote/);
    } finally {
      setAnalyticsUser(null, false);
      __setAnalyticsTestHooks({ apiKey: null });
    }
  });

  it("STATISTIQUES.md documente l'événement et chacune de ses propriétés", () => {
    const doc = read("STATISTIQUES.md");
    expect(doc).toContain("**`visual_capture_opened`**");
    for (const name of [...VISUAL_CAPTURE_OUTCOMES, ...VISUAL_CAPTURE_SHAPES, "width_pct", "height_pct", "calls", "since_call_ms", "labels_count"]) expect(doc, name).toContain(`\`${name}\``);
    expect(doc).not.toContain("most_of_screen");
  });
});

describe("textes FR et EN, mot pour mot", () => {
  it("la phrase de « Entourez la pièce » quand iOS a envoyé tout l'écran ; plus de phrase « une grande partie de l'écran »", () => {
    // Croquis 48 « Un seul écran, un seul verbe » (validé par le fondateur le 16 décembre 2026) : le bouton s'appelle
    // « Spotter cette pièce » partout.
    expect(fr.targeting.captureFullScreen).toBe("iOS a envoyé tout l'écran à Spotto. Entourez la pièce pour une recherche exacte, ou touchez «\u00a0Spotter cette pièce\u00a0» pour toute l'image.");
    expect(en.targeting.captureFullScreen).toBe("iOS sent the whole screen to Spotto. Circle the piece for an exact search, or tap “Spot this piece” for the whole image.");
    expect(visualCaptureCaption("full_screen")).toBe(fr.targeting.captureFullScreen);
    // Sans cas connu (variante éteinte du build 6) : la phrase d'alors.
    expect(visualCaptureCaption(null)).toBe(fr.targeting.captureCaption);
    expect(fr.targeting).not.toHaveProperty("captureMostOfScreen");
    expect(plain(read("src/i18n/fr.ts"))).not.toContain("une grande partie de l'écran");
    expect(read("src/i18n/en.ts")).not.toContain("a large part of the screen");
    setActiveLocale("en");
    expect(visualCaptureCaption("full_screen")).toBe(en.targeting.captureFullScreen);
  });

  it("le bouton dont parle la phrase existe : « Spotter cette pièce » / « Spot this piece » (croquis 48)", () => {
    expect(fr.launch.searchPiece).toBe("Spotter cette pièce");
    expect(en.launch.searchPiece).toBe("Spot this piece");
    // Décision du fondateur du 16 décembre 2026 (au soir) : plus de cadre posé par l'IA sur le moment d'une vidéo, donc
    // plus de légende « L'IA a entouré la pièce » ; la phrase de la capture nomme toujours ce bouton.
    expect(fr.targeting).not.toHaveProperty("aiCaption");
    expect(en.targeting).not.toHaveProperty("aiCaption");
    expect(fr.targeting.captureFullScreen).toContain("«\u00a0Spotter cette pièce\u00a0»");
    expect(en.targeting.captureFullScreen).toContain("“Spot this piece”");
  });

  it("capture introuvable : une phrase, au lieu du silence", () => {
    expect(fr.share.captureGone).toBe("Cette capture n'est plus disponible. Refaites la recherche d'image.");
    expect(en.share.captureGone).toBe("This screenshot is no longer available. Do the image search again.");
    expect(sharedRefusalMessage("captureGone")).toBe(fr.share.captureGone);
  });

  it("carte « Astuce » et étapes de « Spottez cette vidéo » : capture, entourer, choisir Spotto — dans cet ordre", () => {
    expect(fr.visualSearchTip.body).toBe("Dans n'importe quelle app, faites une capture, entourez la pièce du doigt, puis choisissez Spotto.");
    expect(en.visualSearchTip.body).toBe("In any app, take a screenshot, circle the piece with your finger, then choose Spotto.");
    expect(fr.videoLink.steps.map(plain)).toEqual([
      "Faites une capture d'écran quand la pièce est bien visible.",
      "Entourez la pièce du doigt.",
      "Choisissez Spotto (iPhone compatibles, iOS 26 et suivants), ou partagez la capture vers Spotto.",
    ]);
    expect(en.videoLink.steps.map(plain)).toEqual([
      "Take a screenshot when the piece is clearly visible.",
      "Circle the piece with your finger.",
      "Choose Spotto (compatible iPhones, iOS 26 and later), or share the screenshot to Spotto.",
    ]);
    // Toujours trois gestes, comme le disent les phrases d'introduction.
    expect(fr.videoLink.fallbackLead.notHere).toContain("Trois gestes");
  });

  it("refusé : plus aucun texte de l'app qui dit de toucher « Recherche d'image » (textes juridiques à part : lot juridique)", () => {
    const frSource = plain(read("src/i18n/fr.ts"));
    const enSource = plain(read("src/i18n/en.ts"));
    expect(frSource).not.toMatch(/touchez\s+«?\s*Recherche d'image/i);
    expect(enSource).not.toMatch(/tap\s+“?Image Search/i);
    expect(frSource).not.toContain("« Recherche d'image »");
    expect(enSource).not.toContain("“Image Search”");
  });

  it("la ligne locale de « Votre pièce » : les valeurs réelles, groupées à la façon de la langue, avec le rang de l'appel d'iOS", () => {
    expect(formatPixels(1260, "fr")).toBe("1\u00a0260");
    expect(formatPixels(2736, "en")).toBe("2,736");
    expect(formatPixels(737, "fr")).toBe("737");
    const facts: VisualCaptureFacts = { sent: null, original: { width: 1260, height: 2574 }, screen: { width: 1260, height: 2736 }, call: 1, calls: 2, words: null };
    expect(plain(visualCaptureDiagnostic(facts, "fr"))).toBe("Reçu d'iOS : 1 260 × 2 574 px · écran 1 260 × 2 736 · appel 1 sur 2");
    expect(plain(visualCaptureDiagnostic({ ...facts, call: 1, calls: 1 }, "fr"))).toBe("Reçu d'iOS : 1 260 × 2 574 px · écran 1 260 × 2 736 · 1 appel");
    expect(plain(visualCaptureDiagnostic({ ...facts, original: null, call: null, calls: null }, "fr"))).toBe("Reçu d'iOS : taille d'origine inconnue · écran 1 260 × 2 736");
    setActiveLocale("en");
    expect(visualCaptureDiagnostic(facts, "en")).toBe("Received from iOS: 1,260 × 2,574 px · screen 1,260 × 2,736 · call 1 of 2");
    expect(visualCaptureDiagnostic({ ...facts, calls: 1 }, "en")).toBe("Received from iOS: 1,260 × 2,574 px · screen 1,260 × 2,736 · 1 call");
    expect(visualCaptureDiagnostic({ ...facts, original: null, call: null, calls: null }, "en")).toBe("Received from iOS: original size unknown · screen 1,260 × 2,736");
  });

  it("la deuxième ligne : les mots d'iOS (« Mots d'iOS : bag, handbag » ou « aucun ») ; sans mots connus, pas de deuxième ligne", () => {
    const facts: VisualCaptureFacts = { sent: null, original: { width: 420, height: 1280 }, screen: { width: 1260, height: 2736 }, call: 1, calls: 1, words: ["bag", "handbag"] };
    expect(plain(visualCaptureDiagnostic(facts, "fr"))).toBe("Reçu d'iOS : 420 × 1 280 px · écran 1 260 × 2 736 · 1 appel\nMots d'iOS : bag, handbag");
    expect(plain(visualCaptureDiagnostic({ ...facts, words: [] }, "fr"))).toBe("Reçu d'iOS : 420 × 1 280 px · écran 1 260 × 2 736 · 1 appel\nMots d'iOS : aucun");
    expect(visualCaptureDiagnostic({ ...facts, words: null }, "fr")).not.toContain("\n");
    expect(fr.result.captureWordsNone.replace(/\u00a0/g, " ")).toBe("Mots d'iOS : aucun");
    setActiveLocale("en");
    expect(visualCaptureDiagnostic(facts, "en")).toBe("Received from iOS: 420 × 1,280 px · screen 1,260 × 2,736 · 1 call\nWords from iOS: bag, handbag");
    expect(visualCaptureDiagnostic({ ...facts, words: [] }, "en")).toBe("Received from iOS: 420 × 1,280 px · screen 1,260 × 2,736 · 1 call\nWords from iOS: none");
  });
});

describe("« Votre pièce » : la ligne locale, seulement pour une capture d'iOS, seulement après un appui long", () => {
  const draft = { searchId: null, localImageUri: "file:///cache/recherche-image/a.jpg", imageSize: { width: 1260, height: 2574 }, crop: null, words: null };

  it("permis : une capture d'iOS porte sa ligne ; refusé : toute autre image (rien de plus que d'habitude)", () => {
    const facts: VisualCaptureFacts = { sent: null, original: { width: 420, height: 1280 }, screen: { width: 1260, height: 2736 }, call: 2, calls: 3, words: null };
    expect(plain(yourPieceImage(true, { ...draft, visualCapture: facts })?.diagnostic ?? "")).toBe("Reçu d'iOS : 420 × 1 280 px · écran 1 260 × 2 736 · appel 2 sur 3");
    expect(yourPieceImage(true, draft)).toEqual({ uri: draft.localImageUri, size: draft.imageSize, crop: null });
    expect(yourPieceImage(true, draft)).not.toHaveProperty("diagnostic");
    // Résultat rouvert : ni vignette, ni ligne.
    expect(yourPieceImage(false, { ...draft, visualCapture: facts })).toBeNull();
  });

  it("à l'écran : l'appui long montre ou cache la ligne, sans rien envoyer ; le toucher garde son action", () => {
    const piece = read("src/components/your-piece.tsx");
    expect(piece).toContain("onPress={action.onPress}\n        onLongPress={toggleDiagnostic}");
    // Croquis 29 (16 décembre 2026) : la pastille posée sur la grande image ; sans action, la même zone répond à l'appui long.
    expect(piece).toContain("<Pressable\n      onLongPress={toggleDiagnostic}\n      disabled={!toggleDiagnostic}");
    expect(piece).toContain("const toggleDiagnostic = image?.diagnostic");
    expect(piece).not.toMatch(/track\(|fetch\(|api\./);
    // Croquis 29 : sur l'écran Résultat, la pastille posée sur la grande image (cachée pendant un zoom).
    expect(read("src/app/(app)/spot/result.tsx")).toContain('{yourPiece && zoomState === "idle" ? <YourPieceChip image={yourPiece} action={yourPieceAction} /> : null}');
  });
});

describe("le Spotter : ce qu'iOS a envoyé part avec le brouillon, et l'issue est mesurée", () => {
  const home = read("src/app/(app)/(tabs)/index.tsx");

  it("le brouillon garde ce qu'iOS a envoyé ; « Entourez la pièce » dit la phrase franche pour tout l'écran", () => {
    expect(home).toContain("if (options.visualCapture) updateDraft({ visualCapture: options.visualCapture });");
    expect(home.indexOf("if (options.visualCapture) updateDraft({ visualCapture: options.visualCapture });")).toBeGreaterThan(home.indexOf("await beginPhotoSearch(picked, origin, options);"));
    expect(home).toContain('sent: shape === "full_screen" ? shape : null,');
    expect(home).toContain("call: capture ? capture.call : null,");
    expect(home).toContain("words: capture ? capture.words : null,");
    expect(read("src/lib/spot-draft.ts")).toContain("visualCapture?: VisualCaptureFacts | null;");
  });

  it("chaque issue est mesurée une fois : décidée (searched, circle_*, blocked), introuvable (missing) ou illisible (unreadable)", () => {
    expect(home).toContain("const report = (outcome: VisualCaptureOutcome, shape: VisualCaptureShape) => trackVisualCaptureOpened({ outcome, shape, info: capture, screenPixels, now: Date.now() });");
    expect(home).toContain('trackVisualCaptureOpened({ outcome, shape: "unknown", info: null, screenPixels: null, now: Date.now() });');
    // L'accueil n'appelle jamais track() lui-même (historique-accueil.test.ts) : l'envoi passe par lib/visual-capture-stats.ts.
    expect(home).not.toMatch(/track\(/);
    expect(read("src/lib/visual-capture-stats.ts")).toContain('track("visual_capture_opened", visualCaptureOpenedProps(input));');
    expect(home).toContain('report("unreadable", "unknown");');
    expect(home).toContain("report(decided.outcome, shape);");
    expect(home).toContain('const outcome = item.reason === "captureGone" ? "missing" : "unreadable";');
    expect(home).toContain('if (item.origin === "visual_intelligence") {');
    expect(home).toContain('return { start: { auto: opening.auto }, outcome: blocked ? "blocked" : opening.auto ? "searched" : "circle_whole" };');
    expect(home).toContain("const opening = visualCaptureOpening({ image: picked, original, screen, screenPixels, blocked });");
    expect(home).toContain("const shape = visualCaptureShape(capture ?? picked, screen, { original: capture, screenPixels });");
  });
});

describe("les mots d'iOS ne partent NULLE PART : ni au serveur, ni dans la statistique, ni dans un journal", () => {
  const sources = (dir: string): string[] =>
    readdirSync(join(__dirname, "..", dir), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? sources(join(dir, entry.name)) : /\.(ts|tsx)$/.test(entry.name) ? [join(dir, entry.name)] : []
    );
  const all = sources("src");

  it("ce qu'iOS a envoyé (mots compris) ne vit que dans le brouillon et ne sert qu'à la phrase, à la ligne locale et à la catégorie de la liste fermée", () => {
    const users = all.filter((path) => /visualCapture\b/.test(read(path))).map((path) => path.split("\\").join("/")).sort();
    // Build 9, recherche précise : lib/capture-category.ts en déduit une catégorie de la liste fermée (seule envoyée,
    // interrupteur CAPTURE_CATEGORY_SENT) ; les mots eux-mêmes restent sur le téléphone (tests/recherche-precise.test.ts).
    expect(users).toEqual(["src/app/(app)/(tabs)/index.tsx", "src/app/(app)/spot/lancer.tsx", "src/lib/capture-category.ts", "src/lib/spot-draft.ts", "src/lib/your-piece.ts"]);
    expect(read("src/lib/capture-category.ts").match(/visualCapture\b[^;\n]*/g)).toEqual(["visualCapture?: VisualCaptureFacts | null },", "visualCapture || draft.zoneByAi === true || !coversWholeImage(draft.crop)) return null", "visualCapture.words)"]);
    expect(read("src/app/(app)/spot/lancer.tsx").match(/visualCapture\b[^;\n]*/g)).toEqual(["visualCapture?.sent) : undefined}"]);
    // Sans capture d'iOS, la phrase habituelle vient de la photo (version 8 : une fois la pièce entourée, comment recommencer).
    expect(read("src/components/spot-launch-views.tsx")).toContain("{caption ?? (circled ? t.targeting.circledCaption : t.targeting.caption)}");
    expect(read("src/lib/your-piece.ts")).toContain("diagnostic: visualCaptureDiagnostic(capture)");
    // Version 6 : ce que le lancement laisse à ses résultats part sans ce qu'iOS a envoyé.
    expect(read("src/lib/your-piece.ts").match(/visualCapture\b[^;\n]*/g)).toEqual(["visualCapture", "visualCapture: null } })"]);
  });

  it("l'appel de recherche ne prend que des champs nommés (jamais le brouillon entier, jamais ses mots d'iOS)", () => {
    const api = read("src/lib/api.ts");
    expect(api).not.toMatch(/visualCapture|captureWords/);
    // Les seuls mots qui partent sont ceux que le membre a tapés (params.words), jamais ceux d'iOS.
    expect((api.match(/\w+\.words\b/g) ?? []).every((match) => match === "params.words")).toBe(true);
    expect(api).toContain('if (params.words) formData.append("query", params.words);');
    for (const path of ["src/lib/spot-flow.ts", "src/lib/use-spot-question.ts", "src/lib/api.ts", "src/lib/analytics.ts", "src/lib/error-tracking.ts"]) {
      expect(read(path), path).not.toMatch(/visualCapture|VisualCaptureInfo|capture\.words/);
    }
  });

  it("aucun journal : les fichiers qui lisent ou montrent les mots n'écrivent rien dans la console ni dans le suivi d'erreurs", () => {
    for (const path of ["src/lib/visual-search-intake.ts", "src/lib/visual-search-link.ts", "src/lib/visual-capture-texts.ts", "src/lib/your-piece.ts", "src/components/your-piece.tsx", "src/lib/visual-capture-stats.ts"]) {
      expect(read(path), path).not.toMatch(/console\.|captureException|captureMessage|addBreadcrumb|Sentry/);
    }
  });
});

