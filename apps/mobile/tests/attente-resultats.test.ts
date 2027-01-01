// Build 7 (retours du build 6, 5 décembre 2026) : l'attente après « Chercher cette pièce ». Le fondateur trouvait
// l'écran sombre, la zone agrandie et floue et la ligne qui balaie « vraiment très moche » ; son choix : la page de
// résultats qui paraît tout de suite et se remplit, « mais il faut que ce soit très élégant » (croquis 3 validé).
// Et « Votre pièce » touchable : « Entourer à nouveau », sans jamais lancer de recherche d'un toucher.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SpotResult } from "../src/api/types";
import { REDUCED_FADE_MS as COMMON_REDUCED_FADE_MS } from "../src/theme/motion";
import {
  BREATH_DELAY_MS,
  BREATH_HALF_MS,
  BREATH_LOW,
  FADE_IN_MS,
  HERO_PREFETCH_MS,
  NOTE_FADE_MS,
  OVERLAY_FADE_MS,
  OVERLAY_GUARD_MS,
  OVERLAY_START_MS,
  REDUCED_FADE_MS,
  SKELETON_MIN_MS,
  THUMB_FADE_MS,
  WAITING_ENTRY,
  breathingAllowed,
  entryOverlayShown,
  rememberWaitingLook,
  restoreResultAnimation,
  takeWaitingLook,
  fadeMs,
  heroPrefetchUri,
  holdBeforeOpen,
  waitingThumbnail,
} from "../src/lib/waiting-timeline";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const waiting = read("src/components/spot-waiting.tsx");
const skeleton = read("src/components/results-skeleton.tsx");
const result = read("src/app/(app)/spot/result.tsx");
const launch = read("src/lib/use-spot-launch.ts");
const analysis = read("src/app/(app)/spot/analysis.tsx");
const layout = read("src/app/(app)/_layout.tsx");
const yourPiece = read("src/components/your-piece.tsx");

/** La définition d'un style (`nom: { … }`, sur une ou plusieurs lignes), espaces normalisés. */
function styleOf(source: string, name: string): string {
  const start = source.indexOf(`  ${name}: {`);
  if (start < 0) return "";
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1).replace(/\s+/g, " ");
  }
  return "";
}

describe("le temps de l'attente (logique pure)", () => {
  it("les durées de l'étude : 500 ms de squelette au moins, 500 ms de préchargement au plus, respiration lente à partir de 600 ms", () => {
    expect(SKELETON_MIN_MS).toBe(500);
    expect(HERO_PREFETCH_MS).toBe(500);
    expect(BREATH_DELAY_MS).toBe(600);
    expect(BREATH_HALF_MS).toBe(1200);
    expect(BREATH_LOW).toBe(0.6);
    expect(FADE_IN_MS).toBe(180);
    expect(OVERLAY_FADE_MS).toBe(240);
    expect(THUMB_FADE_MS).toBe(240);
    expect(NOTE_FADE_MS).toBe(300);
    // La grammaire commune du mouvement (theme/motion.ts, 16 décembre 2026) : le fondu de « Réduire les animations » est
    // le même partout dans l'app (180 ms, au lieu de 150 ici et 200 ou 120 ailleurs).
    expect(REDUCED_FADE_MS).toBe(180);
    expect(REDUCED_FADE_MS).toBe(COMMON_REDUCED_FADE_MS);
    // Une réponse rapide ouvre les résultats avant la première respiration : jamais de mouvement pour rien.
    expect(SKELETON_MIN_MS).toBeLessThan(BREATH_DELAY_MS);
  });

  it("holdBeforeOpen : ce qui manque pour 500 ms ; rien au-delà ; une mesure absurde attend les 500 ms", () => {
    expect(holdBeforeOpen(0)).toBe(500);
    expect(holdBeforeOpen(120)).toBe(380);
    expect(holdBeforeOpen(500)).toBe(0);
    expect(holdBeforeOpen(21_000)).toBe(0);
    expect(holdBeforeOpen(-5)).toBe(500);
    expect(holdBeforeOpen(Number.NaN)).toBe(500);
  });

  it("« Réduire les animations » : aucune respiration ; les fondus restent, raccourcis (jamais supprimés)", () => {
    expect(breathingAllowed(true)).toBe(false);
    expect(breathingAllowed(false)).toBe(true);
    expect(fadeMs(FADE_IN_MS, true)).toBe(180);
    expect(fadeMs(OVERLAY_FADE_MS, true)).toBe(180);
    expect(fadeMs(OVERLAY_FADE_MS, false)).toBe(240);
    expect(fadeMs(FADE_IN_MS, false)).toBe(180);
  });
});

describe("le calque d'entrée des résultats ne reste jamais coincé (logique pure)", () => {
  it("permis : présent à l'arrivée depuis l'attente, tant que son fondu n'est pas fini ; refusé : ailleurs", () => {
    expect(entryOverlayShown({ fromWaiting: true, fadeEnded: false, guardPassed: false })).toBe(true);
    expect(entryOverlayShown({ fromWaiting: false, fadeEnded: false, guardPassed: false })).toBe(false);
  });

  it("retiré à la fin du fondu, OU au délai de garde même si le fondu n'a jamais fini (animation coupée, arrière-plan)", () => {
    expect(entryOverlayShown({ fromWaiting: true, fadeEnded: true, guardPassed: false })).toBe(false);
    expect(entryOverlayShown({ fromWaiting: true, fadeEnded: false, guardPassed: true })).toBe(false);
    expect(entryOverlayShown({ fromWaiting: true, fadeEnded: true, guardPassed: true })).toBe(false);
  });

  it("le délai de garde vient après le fondu prévu, normal comme sous « Réduire les animations »", () => {
    expect(OVERLAY_GUARD_MS).toBeGreaterThan(OVERLAY_START_MS + fadeMs(OVERLAY_FADE_MS, false));
    expect(OVERLAY_GUARD_MS).toBeGreaterThan(OVERLAY_START_MS + fadeMs(OVERLAY_FADE_MS, true));
    expect(OVERLAY_GUARD_MS).toBeLessThanOrEqual(1500);
  });

  it("succès, rien trouvé, échec, plafond, chargement : le calque ne lit jamais ce que montre la page", () => {
    // Le calque est posé par l'écran au-dessus de la page (ResultScreen), hors de ResultPage, qui décide des états.
    const wrapper = result.slice(result.indexOf("export default function ResultScreen()"), result.indexOf("function ResultPage("));
    expect(wrapper).toContain("<ResultPage fromWaiting={look !== null} />");
    expect(wrapper).toContain("{look ? <WaitingEntryOverlay look={look} onRetired={() => setOverlayShown(false)} /> : null}");
    expect(wrapper).not.toMatch(/state\.kind|result\?*\.status|failurePage/);
    const overlay = waiting.slice(waiting.indexOf("export function WaitingEntryOverlay("));
    expect(overlay).toContain("const shown = entryOverlayShown({ fromWaiting: true, fadeEnded, guardPassed });");
    expect(overlay).toContain("const guard = setTimeout(() => alive && setGuardPassed(true), OVERLAY_GUARD_MS);");
    // Écran quitté pendant le fondu : les minuteries et l'animation sont arrêtées.
    expect(overlay).toMatch(/clearTimeout\(start\);\s+clearTimeout\(guard\);\s+opacity\.stopAnimation\(\);/);
    // Sans ce que montrait l'attente (page rechargée sur le site) : aucun calque.
    expect(wrapper).toContain("entree === WAITING_ENTRY ? currentWaitingLook() : null");
  });

  it("le calque absorbe les touchers et reste caché à VoiceOver ; il couvre toute la page, barre du bas comprise", () => {
    const overlay = waiting.slice(waiting.indexOf("export function WaitingEntryOverlay("));
    expect(overlay).toContain("onStartShouldSetResponder={() => true}");
    expect(overlay).toContain('importantForAccessibility="no-hide-descendants"');
    expect(overlay).toContain("StyleSheet.absoluteFill");
    expect(overlay).toContain('pointerEvents="none"');
    // Posé après la page (donc par-dessus, la barre du bas de la page comprise).
    expect(result.indexOf("<WaitingEntryOverlay")).toBeGreaterThan(result.indexOf("<ResultPage fromWaiting"));
  });
});

describe("« Votre pièce » pendant l'attente (logique pure)", () => {
  it("photo ou zone connue : la vignette nette (même règle que l'écran Résultat)", () => {
    const crop = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    expect(waitingThumbnail({ source: { uri: "file:///p.jpg" }, size: { width: 1000, height: 2000 }, crop })).toEqual({
      uri: "file:///p.jpg",
      size: { width: 1000, height: 2000 },
      crop,
    });
    expect(waitingThumbnail({ source: { uri: "file:///p.jpg" }, size: null, crop: null })).toEqual({ uri: "file:///p.jpg", size: null, crop: null });
  });

  it("vidéo avant que l'IA ait trouvé la zone (aperçu seul, sans taille) : une place qui respire ; jamais l'aperçu agrandi", () => {
    expect(waitingThumbnail({ source: { uri: "https://x.test/preview.jpg" } })).toBe("pending");
    expect(waitingThumbnail(null)).toBe("pending");
    expect(waitingThumbnail({ source: 12, size: null })).toBe("pending");
    expect(waitingThumbnail({ source: { uri: "file:///p.jpg" }, size: null, crop: { x: 0, y: 0, width: 1, height: 0.5 } })).toBe("pending");
  });
});

describe("la grande image préchargée avant d'ouvrir les résultats (logique pure)", () => {
  const piece = (id: string, price: number | null, hd: string | null) =>
    ({ id, name: id, imageUrl: `https://img.test/${id}.jpg`, imageHdUrl: hd, priceFrom: price, currency: price === null ? null : "EUR", merchantName: "B", real: true }) as unknown;
  const success = (pieces: unknown[]) => ({ searchId: "s", status: "success", pieces, similarPieces: [] }) as unknown as SpotResult;

  it("la grande image que l'écran montrera d'abord (la plus proche, avec ou sans prix : 30 décembre 2026), en grande taille quand elle existe", () => {
    expect(heroPrefetchUri(success([piece("a", null, "https://img.test/a-hd.jpg"), piece("b", 40, null)]), "FR")).toBe("https://img.test/a-hd.jpg");
    expect(heroPrefetchUri(success([piece("a", 20, null)]), "FR")).toBe("https://img.test/a.jpg");
  });

  it("refusé : rien à précharger pour un échec, une liste vide ou une adresse qui n'est pas du web", () => {
    expect(heroPrefetchUri(null, "FR")).toBeNull();
    expect(heroPrefetchUri({ searchId: null, status: "failed", pieces: [], similarPieces: [] } as unknown as SpotResult, "FR")).toBeNull();
    expect(heroPrefetchUri(success([]), "FR")).toBeNull();
    expect(heroPrefetchUri(success([{ ...(piece("a", 20, null) as object), imageUrl: "data:image/png;base64,AAAA" }]), "FR")).toBeNull();
  });
});

describe("l'écran d'attente (source)", () => {
  it("refusé : la zone agrandie, la ligne qui balaie, l'écran toujours sombre ; permis : le squelette des résultats sur la porcelaine", () => {
    for (const gone of ["<Image", "scanLine", "useScanLine", "WAITING_MAX_SCALE", "croppedView", "color.nuit", "holdLightStatusBar", "StatusBar"]) {
      expect(waiting, gone).not.toContain(gone);
    }
    // Build 8 (1 bis) : l'étape de l'envoi de la photo passe aussi au squelette (lib/upload-steps.ts).
    // Croquis 45 (validé par le fondateur le 16 décembre 2026) : « Continuer à naviguer » passe aussi au squelette, une
    // fois la photo envoyée (tests/attente-libre.test.ts).
    expect(waiting).toContain("<ResultsSkeleton sentence={title} query={query} note={note} thumbnail={thumbnail} onCancel={onCancel} sentenceRef={sentence} breathing={focused} upload={upload} onLeave={leave ? onLeave : undefined} />");
    expect(waiting).toContain("screen: { flex: 1, backgroundColor: color.porcelaine }");
  });

  it("le fondu d'apparition (180 ms) est porté par l'attente elle-même, à son montage", () => {
    const screen = waiting.slice(waiting.indexOf("export function SpotWaitingScreen("), waiting.indexOf("export function WaitingEntryOverlay("));
    expect(screen).toContain("const opacity = useRef(new Animated.Value(0)).current;");
    expect(screen).toContain("Animated.timing(opacity, { toValue: 1, duration: fadeMs(FADE_IN_MS, reduceMotion)");
    expect(screen).toContain("<Animated.View style={[styles.screen, { opacity }]}>");
  });

  it("props compatibles avec les deux endroits qui l'affichent (le bloc « question » de lancer, analysis) ; `onClose` accepté et ignoré", () => {
    const props = waiting.slice(waiting.indexOf("export function SpotWaitingScreen("), waiting.indexOf("}) {", waiting.indexOf("export function SpotWaitingScreen(")));
    for (const prop of ["image: WaitingImage | null;", "title: string;", "query?: string;", "usual: string;", "slowAfterMs: number;", "onCancel: () => void;", "onClose?: () => void;"]) {
      expect(props, prop).toContain(prop);
    }
    // Depuis le lot « socle », l'attente de « Chercher cette pièce » est rendue en un seul endroit : SpotQuestionWaiting.
    const question = read("src/components/spot-question.tsx");
    expect(question.indexOf("<SpotWaitingScreen")).toBeGreaterThan(-1);
    const call = question.slice(question.indexOf("<SpotWaitingScreen"), question.indexOf("/>", question.indexOf("<SpotWaitingScreen")));
    for (const used of ["image=", "title=", "query=", "usual=", "slowAfterMs=", "onCancel=", "onClose="]) expect(call, used).toContain(used);
    expect(read("src/app/(app)/spot/lancer.tsx")).not.toContain("<SpotWaitingScreen");
    expect(analysis).toContain("<SpotWaitingScreen");
  });

  it("« Annuler » en haut à gauche, à la place et au style de « Fermer » des résultats ; plus de grand bouton en bas", () => {
    const nav = skeleton.slice(skeleton.indexOf("{onCancel ? ("), skeleton.indexOf("<ScrollView"));
    expect(nav.indexOf("t.analysis.cancel")).toBeGreaterThan(-1);
    expect(nav.indexOf("<Pressable onPress={onCancel}")).toBeLessThan(nav.indexOf("<View style={styles.navSide} />"));
    expect(waiting).not.toContain("styles.footer");
    for (const name of ["nav", "navSide", "close", "content", "verdictPlace", "contextRow", "rankLabel", "name"]) {
      expect(styleOf(skeleton, name), name).toBe(styleOf(result, name));
    }
  });

  it("aucun faux texte : seules les places des images sont dessinées ; refusé : des barres grises de 12 à 22 points", () => {
    expect(skeleton).not.toMatch(/height: (1[2-9]|2[0-2])\b/);
    expect(skeleton).not.toContain("components/skeleton");
    expect(result).not.toContain("<Skeleton ");
    expect(styleOf(skeleton, "hero")).toContain("backgroundColor: color.plinthe");
    expect(styleOf(skeleton, "hero")).toContain("aspectRatio: 1");
    // Les pastilles du membre, inertes et cachées à VoiceOver ; la ligne grise réservée.
    const chips = skeleton.slice(skeleton.indexOf('<View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">'), skeleton.indexOf("<View style={styles.contextRow} />"));
    expect(chips).toContain("<ResultSortBar view={view} onChange={noop} summary={null} stockShown />");
    // Croquis 29 (validé par le fondateur le 16 décembre 2026) : la ligne grise est passée sous le prix de la grande carte ;
    // plus de ligne réservée sous les pastilles (la page n'en a plus là) ; la place de la rangée des liens, elle, reste.
    expect(chips).not.toContain("ResultInfoLine");
    expect(skeleton).not.toContain("RESERVED_INFO");
    expect(result).toContain('{showBigCard ? <View collapsable={false} testID="info-line-top" /> : <ResultInfoLine summary={summaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />}');
  });

  it("la respiration : seulement les places d'images, à partir de 600 ms, jamais sous « Réduire les animations »", () => {
    const breath = skeleton.slice(skeleton.indexOf("export function useBreath("), skeleton.indexOf("function FadingText("));
    expect(breath).toContain("const moving = active && breathingAllowed(reduceMotion);");
    expect(breath).toContain("opacity.setValue(1);");
    expect(breath).toContain("setTimeout(() => loop.start(), BREATH_DELAY_MS)");
    // La courbe des respirations de toute l'app (theme/motion.ts, `easing.loop` : « in-out sinus »).
    expect(breath).toContain("easing: easing.loop");
    // Seule la grande place prend l'opacité de la respiration ; croquis 29 : « Votre pièce » est une pastille posée
    // dessus (son rond vide tant que la zone n'est pas trouvée), qui ne respire pas.
    expect(skeleton.match(/opacity: breath/g)).toHaveLength(1);
    expect(skeleton).toContain('{thumbnail === "pending" || (thumbnail && startedPending.current) ? <YourPieceChip image={null} /> : null}');
    // Le calque d'entrée est fixe.
    expect(waiting).toContain("breathing={false}");
  });

  it("VoiceOver : le focus sur la phrase à l'apparition ; la phrase lente annoncée une fois (iPhone seulement, gardé pour le site)", () => {
    expect(waiting).toContain("AccessibilityInfo.setAccessibilityFocus(tag)");
    expect(waiting).toContain('if (slow && focused && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.analysis.slow, { queue: true });');
    expect(waiting).toContain('if (Platform.OS !== "ios") return;');
    expect(skeleton).toContain('<Text ref={sentenceRef} style={styles.name} accessibilityRole="header">');
  });

  it("aucun texte nouveau pour l'attente : les clés existantes", () => {
    expect(fr.analysis.title).toBe("Spotto parcourt les boutiques…");
    expect(fr.analysis.usual).toBe("Cela prend en général 10 à 20 secondes.");
    expect(fr.analysis.cancel).toBe("Annuler");
    expect(en.analysis.cancel).toBe("Cancel");
  });
});

describe("l'ouverture des résultats depuis l'attente (source)", () => {
  it("lancer : 500 ms de squelette et la grande image préchargée, puis entrée « attente » ; jamais deux ouvertures", () => {
    const settle = launch.slice(launch.indexOf("async function settle("), launch.indexOf("return { router, phase"));
    expect(settle).toContain("await waitBeforeResults(run.current.startedAt);");
    expect(settle.indexOf("if (!isCurrent(id)) return;", settle.indexOf("await waitBeforeResults"))).toBeGreaterThan(-1);
    expect(settle).toContain("run.current = { ...run.current, id: run.current.id + 1, controller: null };");
    expect(settle.indexOf("id: run.current.id + 1")).toBeLessThan(settle.indexOf("router.push"));
    expect(settle).toContain("const params: Record<string, string> = { entree: WAITING_ENTRY };");
    expect(WAITING_ENTRY).toBe("attente");
    // Écran quitté pendant l'attente : le numéro change, rien ne s'ouvre.
    expect(launch).toMatch(/run\.current\.controller\?\.abort\(\);\s+run\.current = \{ \.\.\.run\.current, id: run\.current\.id \+ 1, controller: null \};/);
  });

  it("préchargement : plafonné, jamais bloquant (un échec ne retient rien)", () => {
    const wait = launch.slice(launch.indexOf("export async function waitBeforeResults("), launch.indexOf("function draftImage("));
    expect(wait).toContain('Image.prefetch(uri, "memory-disk").catch(() => false)');
    expect(wait).toContain("Promise.race([Promise.all([prefetch, settleSea()]), delay(HERO_PREFETCH_MS)])");
    expect(wait).toContain("delay(holdBeforeOpen(Date.now() - startedAt))");
  });

  it("analysis : la même chose sur replace ; « Annuler » ou l'écran quitté pendant ce temps : rien ne s'ouvre", () => {
    const follow = analysis.slice(analysis.indexOf("function follow("), analysis.indexOf("const recheck ="));
    expect(follow).toContain("await waitBeforeResults(startedAt);");
    expect(follow).toContain("if (abort.signal.aborted || controller.current !== abort) return;");
    expect(follow).toContain("router.replace({ pathname: \"/spot/result\", params });");
    expect(follow).toContain("{ entree: WAITING_ENTRY }");
  });

  it("« Annuler » et les statistiques : inchangés (spot_cancelled au même moment)", () => {
    expect(launch).toMatch(/cancel: \(\) => \{\s+flow\.stop\(\);\s+track\("spot_cancelled"\);/);
    expect(analysis).toMatch(/function handleCancel\(\) \{\s+controller\.current\?\.abort\(\);\s+track\("spot_cancelled"\);/);
  });

  it("navigation : entrée sans animation seulement depuis l'attente ; le geste de retour n'est pas coupé sur les résultats", () => {
    const screen = layout.slice(layout.indexOf('name="spot/result"'), layout.indexOf("</Stack>"));
    // Une photo de « Récemment spottées » qui grandit arrive en fondu (tests/photo-qui-s-ouvre.test.ts) ; le reste, comme partout.
    expect(screen).toContain('entry === WAITING_ENTRY ? { animation: "none" } : entry === PHOTO_ENTRY ?');
    expect(screen).toContain(": {};");
    expect(screen).not.toContain("gestureEnabled");
  });

  it("résultat rouvert : les pastilles et la place de la grande image, sans phrase ; la barre du bas reste", () => {
    const loading = result.slice(result.indexOf('if (state.kind === "loading") {'), result.indexOf('if (state.kind === "error" || state.kind === "missing") {'));
    expect(loading).toContain("<ResultsSkeleton shapesOnly linksRow={linksRowExpected} links={linksExpected} heroPlace={fromPhoto ? landing.hero : undefined} />");
    expect(loading).toContain("{tabBar}");
    expect(skeleton).toContain("if (shapesOnly) return <>{above}{hero}</>;");
  });

  // Simulateur du fondateur sur 2e5b8be (26 décembre 2026) : depuis le lecteur, le cadre gris était collé sous le titre, puis
  // descendait de 93 points ; et « Une autre pièce de cette vidéo › » arrivait après les résultats, et poussait la page de 48.
  it("résultat rouvert : la grande image a sa place dès l'attente, avec ou sans la rangée des liens ; refusé : une rangée qui arrive après", () => {
    const loading = result.slice(result.indexOf('if (state.kind === "loading") {'), result.indexOf('if (state.kind === "error" || state.kind === "missing") {'));
    // « Ce n'est pas la bonne pièce ? » est annoncé par l'historique (reopenParams, `liens`) : le serveur le propose souvent.
    expect(loading).toContain("const correctionsExpected = liens !== undefined || successCorrections(corrections.context).length > 0;");
    expect(loading).toContain("const linksRowExpected = anotherPiece.pending || anotherPiece.target !== null || correctionsExpected;");
    // Les mêmes liens, dessinés sans être vus ni touchables : en très grand texte, ils passent à deux lignes.
    expect(loading).toContain("{anotherPiece.target ? <AnotherPieceButton kind={anotherPiece.target.kind} onPress={noop} /> : null}");
    expect(loading).toContain("{correctionsExpected ? <CorrectionsLink trailing={anotherPiece.target !== null} onPress={noop} /> : null}");
    expect(skeleton).toContain('<View style={[styles.contextRow, styles.unseen]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">');
    expect(skeleton).toContain("unseen: { opacity: 0 },");
    expect(skeleton).toContain("linksRow = true,");
    // Le lien pas encore relu : sa rangée est déjà là, vide.
    expect(result).toContain("{videoLink || sheetActions.length > 0 || anotherPiece.pending ? (");
  });

  it("à l'arrivée depuis l'attente, VoiceOver dit le nombre de propositions (iPhone, en file d'attente)", () => {
    expect(result).toContain("if (Platform.OS === \"ios\" && shown > 0) AccessibilityInfo.announceForAccessibilityWithOptions(t.result.count(shown, result.query), { queue: true });");
  });
});

describe("« Votre pièce » touchable : « Comparer », puis « Entourer à nouveau » (source et textes)", () => {
  it("avec une action : un seul bouton (la pastille posée sur la grande image, croquis 29), 44 points au moins, rôle bouton", () => {
    const button = yourPiece.slice(yourPiece.indexOf("if (action) {"), yourPiece.indexOf("// Sans action"));
    expect(button).toContain('accessibilityRole="button"');
    expect(button).toContain("accessibilityLabel={action.accessibilityLabel}");
    expect(button).toContain("onPress={action.onPress}");
    expect(styleOf(yourPiece, "zone")).toContain("minHeight: 44");
    expect(styleOf(yourPiece, "zone")).toContain('position: "absolute"');
    // Sans action : une image pour VoiceOver, non touchable (seul l'appui long d'une capture d'iOS y répond).
    // Charte d'homogénéité (R13, 16 décembre 2026) : l'appui long (la ligne d'une capture d'iOS) est aussi une action de VoiceOver.
    expect(yourPiece).toMatch(/disabled=\{!toggleDiagnostic\}\s+style=\{\[styles\.zone, style\]\}\s+accessible\s+accessibilityRole="image"\s+accessibilityLabel=\{t\.result\.yourPiece\}\s+accessibilityActions=\{diagnosticActions\}\s+onAccessibilityAction=\{onDiagnosticAction\}/);
  });

  it("permis : seulement quand l'image est encore là (« reframe »), la même action que dans « Ce n'est pas la bonne pièce ? »", () => {
    // Build 7 (lot « branchement ») : « Une autre pièce de cette vidéo › » prend la ligne quand la publication est gardée ;
    // sinon, toujours « Entourer à nouveau », la même action que dans « Ce n'est pas la bonne pièce ? ».
    // Croquis 29 : « Une autre pièce de cette vidéo › » reste un lien visible dans la rangée du haut.
    // Demande du fondateur du 1er janvier 2027 : toucher la pastille compare la pièce aux propositions, dans tous les cas ;
    // « Entourer à nouveau » est sous elle dans « Comparer », aux mêmes conditions et avec la même action.
    expect(result).toContain("const yourPieceAction = { label: t.result.compare.title, accessibilityLabel: t.result.compare.openLabel, onPress: () => setCompareOpen(true) };");
    expect(result).toContain('const circleAgain = !videoLink && successList.includes("reframe") && !anotherPiece.pending ? corrections.actions.reframe.onPress : undefined;');
    // Croquis 42 (16 décembre 2026) : l'écran où l'on entoure rouvre avec le cercle de la recherche (`again`), modifiable.
    // Retours du fondateur sur le build 11 (points 17 et 19) : s'il est juste dessous, on y revient tel quel (le cercle y
    // est encore), plutôt qu'un second écran identique par-dessus.
    const corrections = read("src/components/spot-corrections.tsx");
    expect(corrections).toContain("reframe: { label: t.result.reframe, onPress: reframe },");
    expect(corrections).toContain('if (below === "spot/ciblage" || below === "spot/lancer") return router.back();');
    expect(corrections).toContain('router.replace({ pathname: "/spot/ciblage", params: { again: "1" } });');
  });

  it("refusé : une recherche lancée d'un toucher sur la vignette (elle n'ouvre que l'écran où l'on entoure)", () => {
    expect(yourPiece).not.toMatch(/runSearch|identifyDraft|launchPhoto|relaunchDraft|api\b|track\(/);
    expect(yourPiece).not.toContain("router");
  });

  it("textes FR et EN, mot pour mot", () => {
    expect(fr.result.circleAgain).toBe("Entourer à nouveau");
    expect(en.result.circleAgain).toBe("Circle again");
    expect(fr.result.circleAgainLabel).toBe("Votre pièce, entourer à nouveau sur cette image");
    expect(en.result.circleAgainLabel).toBe("Your piece, circle again on this image");
  });
});

describe("Corrections après relecture : l'attente cachée sous les résultats ne fait plus rien", () => {
  const screen = waiting.slice(waiting.indexOf("export function SpotWaitingScreen("), waiting.indexOf("export function WaitingEntryOverlay("));
  const look = { sentence: "Spotto parcourt les boutiques…", query: "", note: "10 à 20 s", thumbnail: "pending" as const };

  it("ce que montrait l'attente : refusé quand elle est cachée (elle n'écrase pas celui d'une autre attente) ; permis devant", () => {
    takeWaitingLook();
    rememberWaitingLook(look, false);
    expect(takeWaitingLook()).toBeNull();
    rememberWaitingLook(look, true);
    expect(takeWaitingLook()).toEqual(look);
    // Build 8 (1 bis) : l'étape de l'envoi de la photo fait partie de ce que reprend le calque d'entrée.
    // Croquis 45 : le bouton « Continuer à naviguer » aussi, pour que le calque le garde le temps de son fondu.
    expect(screen).toContain("rememberWaitingLook({ sentence: title, query: query.trim(), note, thumbnail, upload, leave }, focused);");
  });

  it("lu une seule fois : refusé une seconde lecture (retour ou avance du navigateur) ; permis la première", () => {
    rememberWaitingLook(look, true);
    expect(takeWaitingLook()).toEqual(look);
    expect(takeWaitingLook()).toBeNull();
    expect(waiting).toContain("return takeWaitingLook();");
    expect(waiting).not.toMatch(/let lastLook|lastLook =/);
  });

  it("la phrase lente, son annonce et la respiration : refusées cachée, permises devant (useIsFocused)", () => {
    expect(screen).toContain("const focused = useIsFocused();");
    expect(screen).toContain("const slow = useSlow(slowAfterMs, focused);");
    expect(waiting).toMatch(/function useSlow\(afterMs: number, active: boolean\): boolean \{[\s\S]*?if \(!active\) return;[\s\S]*?\}, \[afterMs, active\]\);/);
    expect(screen).toContain("breathing={focused}");
    // Le calque d'entrée reste fixe, lui.
    expect(waiting.slice(waiting.indexOf("export function WaitingEntryOverlay("))).toContain("breathing={false}");
  });
});

describe("Corrections après relecture : seule l'entrée des résultats est sans animation", () => {
  it("refusé : reprendre l'animation tant que le calque est là, ou pour une autre ouverture ; permis : calque retiré", () => {
    expect(restoreResultAnimation({ entree: WAITING_ENTRY, overlayShown: true })).toBe(false);
    expect(restoreResultAnimation({ entree: undefined, overlayShown: false })).toBe(false);
    expect(restoreResultAnimation({ entree: WAITING_ENTRY, overlayShown: false })).toBe(true);
  });

  it("le calque retiré le dit à l'écran Résultat, qui reprend l'animation normale (« Fermer », geste de retour)", () => {
    const overlay = waiting.slice(waiting.indexOf("export function WaitingEntryOverlay("));
    expect(overlay).toContain("if (!shown) onRetired?.();");
    const wrapper = result.slice(result.indexOf("export default function ResultScreen()"), result.indexOf("function ResultPage("));
    expect(wrapper).toContain("const [overlayShown, setOverlayShown] = useState(look !== null);");
    expect(wrapper).toContain('if (restoreResultAnimation({ entree, overlayShown })) navigation.setOptions({ animation: "default" });');
  });
});

describe("Croquis 29 : « Votre pièce » en pastille sur la grande image (validé par le fondateur le 16 décembre 2026)", () => {
  it("permis : une pastille sur le voile des photos, texte clair de 12 points ; refusé : un lien souligné écrit sous elle (l'action est la pastille entière)", () => {
    expect(styleOf(yourPiece, "chip")).toContain("backgroundColor: color.voileImage");
    expect(styleOf(yourPiece, "label")).toContain("fontSize: font.label");
    expect(styleOf(yourPiece, "label")).toContain("color: color.surImage");
    expect(styleOf(yourPiece, "ring")).toContain('borderStyle: "dashed"');
    expect(yourPiece).not.toMatch(/lienSouligne|lienDansUnePhrase|action\.label/);
    // La pastille ne prend jamais les touchers d'un zoom : cachée pendant le pincement.
    expect(result).toContain('{yourPiece && zoomState === "idle" ? <YourPieceChip image={yourPiece} action={yourPieceAction} /> : null}');
  });
});
