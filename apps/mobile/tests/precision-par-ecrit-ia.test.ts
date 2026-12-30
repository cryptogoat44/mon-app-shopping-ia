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
import { namedPieceAiAsked, namedPieceChoice, namedPieceConsentShown, namedPieceSettingShown, type NamedPieceState } from "../src/lib/named-piece-ai";
import { pieceAiAllowed } from "../src/lib/spot-draft";
import { toSpotResult, withTextSearch } from "../src/lib/spot-result";
import { withShops } from "../src/lib/spot-shops";
import { pieceFoundByAiShown } from "../src/lib/words-outcome";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { APP_NAME_DISPLAY } from "../src/constants/brand";

const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

/** Le statut « analyse_video_ia » de GET /api/consents : le choix des vidéos, et celui de la précision à part (namedPiece). */
function status(version: string | null, granted: boolean, namedPiece?: { granted: boolean; version?: string }): ConsentStatus {
  const at = "2026-12-01T10:00:00Z";
  return {
    type: "analyse_video_ia",
    grantedAt: granted ? at : null,
    decidedAt: version === null ? null : at,
    version,
    isCurrent: granted,
    ...(namedPiece ? { namedPiece: { grantedAt: namedPiece.granted ? at : null, decidedAt: at, version: namedPiece.version ?? NAMED_PIECE_CONSENT_VERSION } } : {}),
  };
}

describe("l'accord du membre : seulement sur le nouveau texte, séparé de celui des vidéos, un refus jamais redemandé", () => {
  it("à demander : jamais demandé, accord ou refus donnés pour l'analyse des vidéos seulement, serveur plus ancien (sans namedPiece)", () => {
    expect(namedPieceChoice([])).toBe("ask");
    expect(namedPieceChoice([status("analyse-video-ia-2026-11-15", true)])).toBe("ask");
    expect(namedPieceChoice([status("analyse-video-ia-2026-10-06", true)])).toBe("ask");
    expect(namedPieceChoice([status("analyse-video-ia-2026-11-15", false)])).toBe("ask");
    expect(namedPieceChoice([status(null, false, { granted: true, version: "autre-texte" })])).toBe("ask");
  });

  it("refusé ici : « declined », la recherche part sans IA, sans redemander ; permis : le nouveau texte, quel que soit le choix des vidéos", () => {
    expect(namedPieceChoice([status("analyse-video-ia-2026-11-15", true, { granted: false })])).toBe("declined");
    expect(namedPieceChoice([status(null, false, { granted: true })])).toBe("granted");
    expect(namedPieceChoice([status("analyse-video-ia-2026-11-15", false, { granted: true })])).toBe("granted");
  });
});

describe("Réglages → Vos données : l'accord de la précision, retirable", () => {
  it("la ligne : refusée sans fonction annoncée ni accord (écran inchangé) ; permise fonction annoncée, ou accord donné (pour le retirer)", () => {
    expect(namedPieceSettingShown(false, null)).toBe(false);
    expect(namedPieceSettingShown(false, "ask")).toBe(false);
    expect(namedPieceSettingShown(false, "declined")).toBe(false);
    expect(namedPieceSettingShown(true, "ask")).toBe(true);
    expect(namedPieceSettingShown(false, "granted")).toBe(true);
  });

  it("l'interrupteur enregistre l'accord de la précision (jamais celui des vidéos), puis relit les choix", () => {
    const setting = code("src/components/named-piece-setting.tsx");
    expect(setting).toContain("await recordNamedPieceChoice(granted);");
    expect(setting).not.toContain("recordVideoAiChoice");
    expect(setting).toContain("onChange(await fetchConsentStatus());");
    expect(setting).toContain("enabled ? t.settings.namedPieceOn : t.settings.namedPieceOff");
    expect(code("src/app/(app)/settings.tsx")).toContain("<NamedPieceSetting consents={consents} onChange={setConsents} />");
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
    // Croquis 48 (16 décembre 2026) : l'écran où l'on entoure de nouveau lance par le bloc partagé (launchPhoto) : les
    // deux drapeaux y sont recalculés au lancement d'après les mots écrits, la note et l'accord affichés.
    expect(code("src/lib/spot-launch.ts")).toContain("pieceAiAsked: typed === null ? false : pieceAi");
    expect(code("src/app/(app)/spot/ciblage.tsx")).toContain("useSpotQuestion({ media, params: NO_PARAMS");
    expect(code("src/app/(app)/spot/ciblage.tsx")).not.toContain("pieceAiAsked: true");
  });

  it("l'envoi : le champ « pieceAi » seulement demandé ET avec des mots ; le serveur revérifie tout", () => {
    const api = code("src/lib/api.ts");
    // 30 décembre 2026 : « shown » quand la pièce est déjà repérée et montrée (le serveur ne rappelle pas l'IA).
    expect(api).toContain('if (params.pieceAi && params.words) formData.append(NAMED_PIECE_AI.field, params.pieceAi === "shown" ? NAMED_PIECE_AI.shown : NAMED_PIECE_AI.value);');
    expect(code("src/lib/spot-identify.ts")).toContain("...(pieceAiAllowed(draft) ? { pieceAi: draft.pieceAiAsked } : {})");
    expect(api).toContain('consents: [{ type: "analyse_video_ia", version: NAMED_PIECE_CONSENT_VERSION, granted }]');
  });

  it("l'écran : « Non merci » et « Accepter » lancent aussitôt (sans, puis avec l'IA) ; « Chercher cette pièce » reste, jamais bloqué", () => {
    // Lot « socle » du build 7 : la question de « Entourez la pièce » vit dans le bloc partagé.
    const screen = code("src/lib/use-spot-question.ts");
    expect(code("src/app/(app)/spot/lancer.tsx")).not.toContain("launchPhotoWith");
    // 30 décembre 2026 : « Accepter » montre d'abord la pièce écrite, puis lance (tests/piece-ecrite-montree.test.ts).
    expect(screen).toContain("stillAsking.current() && (granted ? void launchNamed() : flow.launchPhotoWith(false))");
    expect(screen).toContain("stillAsking.current() && flow.launchPhotoWith(false)");
    // Lu au retour de l'enregistrement, pas au toucher : écran quitté entre-temps → aucune recherche.
    expect(screen).toContain("stillAsking.current = () => focused.current && canLaunchPhoto;");
    expect(screen).not.toContain("canLaunchPhoto && flow.launchPhotoWith");
    expect(screen).toContain("const pieceAi = namedPieceAiAsked(namedPieceState);");
    // L'accord n'est lu qu'interrupteurs allumés.
    expect(screen).toContain("useNamedPieceAi(wordsWhenWide && limits.namedPieceAi)");
  });

  it("éteint : la note de l'avocat reste ; allumé : la note de l'IA ; IA et boutiques annoncées : la note qui dit les deux", () => {
    const views = code("src/components/spot-launch-views.tsx");
    expect(views).toContain("if (ask.linkWords) return t.launch.linkWordsNote;");
    expect(views).toContain("if (prompt.shopsNote && prompt.aiNote) return t.launch.photoWordsAiShopNote;");
    expect(views).toContain("return prompt.shopsNote ? t.launch.photoWordsShopNote : prompt.aiNote ? t.launch.photoWordsAiNote : t.launch.photoWordsNote;");
    // Les deux annoncées : rien ne dit que les mots « ne partent pas avec l'image ».
    expect(fr.launch.photoWordsAiShopNote).toContain("Anthropic");
    expect(fr.launch.photoWordsAiShopNote).toContain("SerpApi");
    expect(fr.launch.photoWordsAiShopNote).not.toContain("ne partent pas avec l'image");
    expect(en.launch.photoWordsAiShopNote).toContain("Anthropic");
    expect(en.launch.photoWordsAiShopNote).not.toContain("aren't sent with the image");
  });

  it("la demande d'accord : l'écran descend jusqu'à elle ; la touche du clavier ferme le clavier au lieu de lancer sans IA ; VoiceOver l'annonce", () => {
    const screen = code("src/lib/use-spot-question.ts");
    expect(screen).toContain("const consentShown = namedPieceConsentShown(namedPieceState);");
    expect(screen).toContain("requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() }))");
    const views = code("src/components/spot-launch-views.tsx");
    // Retours du build 5 : la touche du clavier (« OK ») ferme seulement le clavier, question affichée ou non ; refusé :
    // une recherche lancée depuis le clavier (sans IA, sans que le membre ait vu la question).
    expect(views).toContain("onSubmit={() => Keyboard.dismiss()}");
    expect(views).not.toContain("ask.canLaunch && ask.onLaunch()");
    expect(views).toContain('if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(t.launch.namedPieceConsent);');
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

  it("la ligne vit dans le composant des résultats du lot 7A ; l'écran du résultat lui passe seulement « foundByAi » (posé par l'assemblage)", () => {
    const component = code("src/components/words-outcome.tsx");
    expect(component).toContain("t.result.pieceFoundByAi(quoted)");
    const screen = code("src/app/(app)/spot/result.tsx");
    // Permis : la seule mention dans l'écran est la fonction du lot, à l'import et dans la prop du bloc des mots.
    expect(screen).toContain("foundByAi={pieceFoundByAiShown(result, launchWords, fromLaunch.current)}");
    expect(screen.replaceAll("pieceFoundByAiShown", "")).not.toContain("pieceFoundByAi");
    // Refusé : le texte de la ligne écrit dans l'écran lui-même (il doit rester dans le composant).
    expect(screen).not.toContain("t.result.pieceFoundByAi");
  });
});

describe("textes FR et EN (provisoires, à faire valider)", () => {
  it("l'accord, ses deux boutons, la note et la ligne du résultat existent dans les deux langues", () => {
    expect(fr.launch.namedPieceConsent).toBe(`Pour isoler la pièce que vous nommez, l'image entourée et vos mots sont analysés par une IA (Anthropic, États-Unis). Rien n'est conservé par ${APP_NAME_DISPLAY}.`);
    expect(en.launch.namedPieceConsent).toBe(`To isolate the piece you name, the circled image and your words are analyzed by an AI (Anthropic, United States). ${APP_NAME_DISPLAY} keeps nothing.`);
    expect([fr.launch.namedPieceAccept, fr.launch.namedPieceDecline, en.launch.namedPieceAccept, en.launch.namedPieceDecline]).toEqual(["Accepter", "Non merci", "Accept", "No thanks"]);
    expect(fr.launch.photoWordsAiNote).toContain("Anthropic");
    expect(en.launch.photoWordsAiNote).toContain("Anthropic");
    expect(fr.result.pieceFoundByAi("pantalon rose")).toBe("L'IA a repéré « pantalon rose » dans votre zone.");
    expect(en.result.pieceFoundByAi("pink trousers")).toBe("The AI found “pink trousers” in your area.");
  });

  it("Réglages : la ligne de l'accord, dans les deux langues, vraie de ce qui part (zone réduite et mots, Anthropic)", () => {
    expect(fr.settings.namedPieceOn).toBe(`Activée : quand vous écrivez quelle pièce vous cherchez, la zone entourée (réduite) et vos mots sont envoyés à Anthropic (États-Unis) pour isoler la pièce, sans être conservés par ${APP_NAME_DISPLAY}.`);
    expect(en.settings.namedPieceOn).toBe(`On: when you write which piece you're looking for, the circled area (reduced) and your words are sent to Anthropic (United States) to isolate the piece, without being kept by ${APP_NAME_DISPLAY}.`);
    expect(fr.settings.namedPieceOff).toBe("Désactivée : quand vous précisez la pièce, ni l'image ni vos mots ne sont envoyés à l'IA.");
    expect(en.settings.namedPieceOff).toBe("Off: when you name the piece, neither the image nor your words are sent to the AI.");
  });
});
