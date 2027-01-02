import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SHEET_DRAG, SHEET_SPRING, SHEET_TIMING, sheetBackdropForOffset, sheetCloseDuration, sheetDragCloses, sheetDragOffset, sheetKeyboardSpace, startsSheetDrag } from "../src/lib/sheet-motion";
import { duration, spring } from "../src/theme/motion";

// Build 11, troisième vague (retours du fondateur du 15 décembre 2026 : « barre sombre… très moche… je veux quelque
// chose de très fluide, moderne ») : une seule feuille pour toute l'app (components/sheet.tsx). Le voile apparaît en
// fondu, sur place, à part de la feuille ; seule la feuille monte (ressort) ; glisser vers le bas, toucher le voile, le
// retour d'Android ou Échap la ferment ; « Réduire les animations » : un fondu. Logique pure dans lib/sheet-motion.ts ;
// les écrans sont lus comme du texte, sans rendu.

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const sheet = read("components/sheet.tsx");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}
const sources = files(SRC).map((path) => ({ name: relative(SRC, path), text: readFileSync(path, "utf8") }));

/** Du code seulement (les commentaires racontent l'ancienne forme). */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("le mouvement (lib/sheet-motion.ts)", () => {
  it("le voile en fondu court, la feuille un peu plus longue à redescendre ; un ressort vif qui ne dépasse jamais sa place", () => {
    // Grammaire commune du mouvement (theme/motion.ts, 16 décembre 2026) : le fondu court de l'app (180 ms) et le
    // mouvement standard (240 ms) ; le ressort des panneaux, le même objet que celui de la feuille.
    expect(SHEET_TIMING).toEqual({ backdropIn: 180, backdropOut: 180, panelOut: 240, fade: 180, snapBack: 180 });
    expect(SHEET_TIMING.backdropIn).toBe(duration.quick);
    expect(SHEET_TIMING.panelOut).toBe(duration.standard);
    expect(SHEET_SPRING).toBe(spring.sheet);
    expect(SHEET_SPRING).toMatchObject({ stiffness: 320, damping: 32, mass: 1 });
    expect(SHEET_SPRING.overshootClamping).toBe(true);
    // Presque sans rebond : amortissement proche du critique (ζ entre 0,8 et 1).
    const zeta = SHEET_SPRING.damping / (2 * Math.sqrt(SHEET_SPRING.stiffness * SHEET_SPRING.mass));
    expect(zeta).toBeGreaterThan(0.8);
    expect(zeta).toBeLessThanOrEqual(1);
  });

  it("le glissé ne commence que franchement vers le bas : un toucher, un défilement de côté ou vers le haut restent à la feuille", () => {
    expect(startsSheetDrag(0, SHEET_DRAG.start)).toBe(false);
    expect(startsSheetDrag(0, SHEET_DRAG.start + 1)).toBe(true);
    expect(startsSheetDrag(20, 12)).toBe(false);
    expect(startsSheetDrag(0, -30)).toBe(false);
    // La feuille suit le doigt, jamais plus haut que sa place.
    expect(sheetDragOffset(42)).toBe(42);
    expect(sheetDragOffset(-15)).toBe(0);
    expect(sheetDragOffset(Number.NaN)).toBe(0);
  });

  it("lâchée assez bas (120 points, ou 35 % d'une petite feuille) ou d'un geste vif, elle se ferme ; sinon elle revient", () => {
    expect(sheetDragCloses(119, 0, 600)).toBe(false);
    expect(sheetDragCloses(120, 0, 600)).toBe(true);
    expect(sheetDragCloses(70, 0, 200)).toBe(true);
    expect(sheetDragCloses(69, 0, 200)).toBe(false);
    expect(sheetDragCloses(10, 1.2, 600)).toBe(true);
    expect(sheetDragCloses(0, 2, 600)).toBe(false);
    expect(sheetDragCloses(60, -1.5, 600)).toBe(false);
  });

  it("le voile s'éclaircit à mesure que la feuille descend ; lâchée vite, elle garde l'élan du doigt", () => {
    expect(sheetBackdropForOffset(0, 400)).toBe(1);
    expect(sheetBackdropForOffset(100, 400)).toBe(0.75);
    expect(sheetBackdropForOffset(500, 400)).toBe(0);
    expect(sheetBackdropForOffset(50, 0)).toBe(1);
    expect(sheetCloseDuration(400, 0)).toBe(SHEET_TIMING.panelOut);
    expect(sheetCloseDuration(300, 2)).toBe(150);
    expect(sheetCloseDuration(100, 3)).toBe(120);
    expect(sheetCloseDuration(0, 0)).toBe(0);
  });
});

describe("la feuille partagée (components/sheet.tsx)", () => {
  it("la fenêtre s'ouvre sans animation : plus jamais un voile qui monte avec la feuille", () => {
    // 29 décembre 2026 : une fenêtre reste ouverte tant qu'une autre est par-dessus (lib/windows-above.ts).
    // 30 décembre 2026 : `onShow`, pour savoir que la fenêtre est vraiment là (components/reward-question.tsx).
    expect(sheet).toMatch(/<Modal\s+visible=\{shown \|\| held\}\s+transparent\s+animationType="none"\s+onRequestClose=\{dismissByMember\}\s+onShow=\{onShow\}\s+onDismiss=\{\(\) => \{\s*windowGone\(\);\s*onDismiss\?\.\(\);\s*\}\}\s*>/);
    expect(code(sheet)).not.toContain('animationType="slide"');
  });

  it("le voile (jeton « voile ») est à part de la feuille, en fondu ; la feuille glisse (translateY), sur le fil natif", () => {
    const backdropAt = sheet.indexOf("<Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}>");
    expect(backdropAt).toBeGreaterThan(-1);
    // Le voile se referme avant la feuille : il n'en est jamais le parent.
    const backdropEnd = sheet.indexOf("</Animated.View>", backdropAt);
    expect(backdropEnd).toBeLessThan(sheet.indexOf("{panel}", backdropAt));
    expect(sheet.slice(backdropAt, backdropEnd)).not.toContain("translateY");
    expect(sheet).toContain("backdrop: { backgroundColor: color.voile },");
    // Retour du build 14 : ce qui glisse est le cadre, de taille fixe ; la feuille, dont la hauteur change avec le
    // clavier, est une vue ordinaire dedans.
    expect(sheet).toContain('<Animated.View style={[styles.mover, { opacity: fade, transform: [{ translateY: offset }] }]} pointerEvents="box-none">');
    expect(sheet).toMatch(/const panel = \(\s*<View\s+style=\{\[styles\.panel, style\]\}/);
    expect(sheet).toContain('const useNativeDriver = Platform.OS !== "web";');
    expect(sheet).toContain("Animated.timing(backdrop, { toValue: 1, duration: SHEET_TIMING.backdropIn");
    expect(sheet).toContain("Animated.spring(offset, { toValue: 0, ...SHEET_SPRING, useNativeDriver })");
    // Coins hauts arrondis (16 au moins), au thème de l'app.
    expect(sheet).toMatch(/panel: \{\s*(?:\/\/[^\n]*\s*)*flexShrink: 1,\s*backgroundColor: color\.porcelaine,\s*borderTopLeftRadius: radius\.lg,\s*borderTopRightRadius: radius\.lg,/);
  });

  it("« Réduire les animations » : ni montée ni descente, un fondu de la feuille et du voile, suivi en direct", () => {
    // Le réglage commun, lu au moment de chaque mouvement (lib/use-reduce-motion.ts : un seul écouteur, en direct).
    expect(sheet).toContain('import { reduceMotionNow } from "@/lib/use-reduce-motion";');
    expect(sheet).not.toContain("AccessibilityInfo.isReduceMotionEnabled()");
    const hook = readFileSync(join(SRC, "lib/use-reduce-motion.ts"), "utf8");
    expect(hook).toContain('AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);');
    const rise = sheet.slice(sheet.indexOf("function rise() {"), sheet.indexOf("function open() {"));
    expect(rise).toMatch(/if \(reduceMotionNow\(\)\) \{\s*offset\.setValue\(0\);\s*Animated\.timing\(fade, \{ toValue: 1/);
    const sink = sheet.slice(sheet.indexOf("function sink("), sheet.indexOf("function requestClose("));
    expect(sink).toContain("if (reduceMotionNow()) moves.push(Animated.timing(fade, { toValue: 0");
    expect(sink).toContain("else moves.push(Animated.timing(offset, { toValue: height");
  });

  it("toucher le voile, le retour d'Android, Échap et VoiceOver ferment ; jamais pendant un envoi (dismissible)", () => {
    expect(sheet).toContain('<Pressable style={styles.fill} onPress={dismissByMember} accessible={false} testID="feuille-voile" />');
    expect(sheet).toContain("onRequestClose={dismissByMember}");
    expect(sheet).toContain("onAccessibilityEscape={dismissByMember}");
    expect(sheet).toMatch(/function dismissByMember\(\) \{\s*if \(!latest\.current\.dismissible\) return;/);
    // La feuille descend d'abord, `onClose` ensuite (une feuille montée seulement ouverte garde ainsi son mouvement).
    expect(sheet).toMatch(/sink\(velocity, \(\) => \{\s*setHandedBack\(\(count\) => count \+ 1\);\s*\(after \?\? latest\.current\.onClose\)\(\);/);
    // Gardée ouverte par l'écran : elle remonte, jamais une fenêtre invisible qui bloque tout.
    expect(sheet).toContain("if (phase.current === \"closed\") open();");
  });

  it("VoiceOver reste dans la feuille ; sa poignée est un bouton « Fermer » (le double-toucher la ferme)", () => {
    expect(sheet).toContain("accessibilityViewIsModal");
    const grabber = sheet.slice(sheet.indexOf("style={styles.grabberZone}"), sheet.indexOf('testID="feuille-poignee"'));
    for (const part of ["accessible", 'accessibilityRole="button"', "accessibilityLabel={label}", 'accessibilityActions={[{ name: "activate" }]}', "onAccessibilityAction={dismissByMember}"]) {
      expect(grabber, part).toContain(part);
    }
    expect(sheet).toContain("const label = closeLabel ?? t.common.close;");
    // Analyse VoiceOver du 16 décembre 2026 (« must ») : Contrôle de sélection et Commande vocale envoient un vrai
    // toucher ; la poignée est un vrai bouton partout (plus seulement sur le site), de 44 × 44 pt, sans que le titre
    // ni les lignes ne bougent (la marge négative rend la hauteur ajoutée).
    expect(grabber).toContain("onPress={dismissByMember}");
    expect(grabber).not.toContain('Platform.OS === "web" ? dismissByMember');
    expect(sheet).toMatch(/grabberZone: \{\s*alignSelf: "center",\s*minWidth: size\.touchTarget,\s*minHeight: size\.touchTarget,/);
    expect(sheet).toContain("marginBottom: space.sm * 2 + size.sheetHandle.height - size.touchTarget,");
    // VoiceOver commence par le titre de la feuille une fois montée (la poignée reste juste avant lui).
    expect(sheet).toContain("if (titleRef.current) moveAccessibilityFocus(titleRef, 0);");
  });

  it("glisser vers le bas : PanResponder de React Native seulement, aucune dépendance nouvelle", () => {
    expect(sheet).toContain("PanResponder.create({");
    expect(sheet).toContain("startsSheetDrag(gesture.dx, gesture.dy)");
    expect(sheet).toContain("{...drag.panHandlers}");
    expect(sheet).not.toMatch(/react-native-reanimated|react-native-gesture-handler|react-native-worklets/);
  });

  it("la barre d'accueil en bas, jamais sous l'heure, le clavier évité sur demande", () => {
    expect(sheet).toContain("const bottomSpace = keyboardSpace > 0 ? 0 : insets.bottom;");
    expect(sheet).toContain("{bottomSpace > 0 ? <View style={{ height: bottomSpace }} /> : null}");
    expect(sheet).toContain("style={[styles.dock, { paddingTop: insets.top, paddingBottom: keyboardSpace }]}");
  });

  it("retour du build 14 (« Nouvelle collection » : le clavier couvrait la feuille) : la vue animée garde sa taille, et l'arrivée du clavier est relue", () => {
    // React Native remet une vue animée dont la taille change à sa position d'avant (ici, sous l'écran) : la feuille,
    // le clavier et la barre d'accueil ne changent que la taille de ce qui est DANS le cadre.
    expect(sheet).toContain("mover: { flex: 1 },");
    const mover = sheet.slice(sheet.indexOf("<Animated.View style={[styles.mover"), sheet.indexOf("{nested}"));
    expect(mover).toContain("paddingBottom: keyboardSpace");
    expect(mover).toContain("{panel}");
    expect(code(sheet)).not.toContain("KeyboardAvoidingView");
    // Annoncé, puis relu une fois arrivé : une annonce perdue pendant l'ouverture ne laisse pas la feuille dessous.
    // Et une feuille ouverte pendant qu'un clavier descend (son départ déjà annoncé) ne reste pas suspendue au-dessus de rien.
    for (const event of ["keyboardWillShow", "keyboardDidShow", "keyboardWillHide", "keyboardDidHide"]) expect(sheet).toContain(`Keyboard.addListener("${event}"`);
    expect(sheet).toContain("Keyboard.scheduleLayoutAnimation(event)");
  });

  it("la place du clavier : ce qu'il couvre, 0 sans lui ou sans place lisible", () => {
    expect(sheetKeyboardSpace(844, { screenY: 508, height: 336 })).toBe(336);
    expect(sheetKeyboardSpace(844, { screenY: 844, height: 336 })).toBe(0);
    expect(sheetKeyboardSpace(844, { screenY: 900, height: 336 })).toBe(0);
    expect(sheetKeyboardSpace(844, { screenY: 0, height: 0 })).toBe(0);
    expect(sheetKeyboardSpace(844, { screenY: 0, height: 336 })).toBe(0);
    expect(sheetKeyboardSpace(844, null)).toBe(0);
    expect(sheetKeyboardSpace(0, { screenY: 508, height: 336 })).toBe(0);
  });
});

describe("toutes les feuilles de l'app passent par elle", () => {
  // Hors de ce lot : les menus (barre de tri des résultats, effacer l'historique), la messagerie (menu en verre, déjà en
  // fondu), les écrans entiers (image en grand, cadrage de la photo de profil, essayage sur le site). Charte
  // d'homogénéité (R3, 16 décembre 2026) : la question avant une action qui détruit, sur le site, est une boîte AU
  // CENTRE qui apparaît en fondu (components/confirm-dialog.tsx), jamais une feuille : vérifiée plus bas.
  const ELSEWHERE = new Set([
    "components/confirm-dialog.tsx",
    "components/result-sort-bar.tsx",
    "components/history-erase-sheet.tsx",
    "components/message-actions-sheet.tsx",
    "components/image-viewer.tsx",
    "components/avatar-photo-flow.tsx",
    "components/tryon-sheet.web.tsx",
    "components/sheet.tsx",
  ]);

  it("plus aucune Modal transparente qui monte du bas avec son voile dedans", () => {
    for (const { name, text } of sources) {
      if (ELSEWHERE.has(name)) continue;
      expect(code(text), name).not.toMatch(/<Modal\b[^>]*\btransparent\b/);
    }
    // La question du site : au centre, en fondu, jamais un panneau qui monte du bas.
    const dialog = read("components/confirm-dialog.tsx");
    expect(dialog).toContain('<Modal visible={request !== null} transparent animationType="fade" onRequestClose={cancel}>');
    expect(dialog).toMatch(/backdrop: \{ flex: 1, backgroundColor: color\.voile, alignItems: "center", justifyContent: "center",/);
    expect(code(dialog)).not.toContain('animationType="slide"');
    // La photo de profil : son menu est une feuille partagée ; seul le cadrage (écran entier, sans voile) reste une Modal.
    const avatar = read("components/avatar-photo-flow.tsx");
    expect(avatar).toContain("<Sheet visible={sheetVisible} onClose={close} onDismiss={launchPending}");
    expect(code(avatar)).not.toMatch(/<Modal\b[^>]*\btransparent\b/);
  });

  it("chaque feuille garde ses fermetures, sa suite et ses repères", () => {
    for (const [file, opening] of [
      ["components/push-offer-sheet.tsx", "<Sheet visible={visible} onClose={offer.dismiss} closeLabel={t.push.offerClose}>"],
      // Charte d'homogénéité (R2, 16 décembre 2026) : la feuille d'options de la collection choisie (« ••• » des Envies)
      // est devenue le menu d'iOS (components/wishlist-panel.tsx) : components/collection-options-sheet.tsx n'existe plus.
      // Charte d'homogénéité (croquis 27) : le titre de la feuille passé à la feuille commune.
      ["components/spot-corrections.tsx", "<Sheet visible={visible} onClose={onClose} onDismiss={onDismiss} style={styles.sheet} title={t.result.notRight}>"],
      // 30 décembre 2026 : `onShow`, pour un achat confirmé dont l'iPhone n'aurait pas montré la feuille.
      ["components/purchase-question-sheet.tsx", '<Sheet visible={question !== null} onClose={dismiss} dismissible={!busy} onDismiss={() => afterClose.flush()} onShow={onShow} testID="vous-l-avez-achetee" style={styles.sheet}>'],
      // Charte d'homogénéité (croquis 27, 16 décembre 2026) : le titre de la feuille passé à la feuille commune.
      // 30 décembre 2026 : « Retrouver cette pièce » (annonce retirée) ouvre la recherche une fois la feuille partie.
      // Et la place de la question des récompenses, par-dessus elle (30 décembre 2026, components/reward-question.tsx).
      ["components/friend-shelf-grid.tsx", '<Sheet visible={opened !== null} onClose={onClose} onDismiss={() => after.flush()} closeLabel={t.friendShelves.close} testID="feuille-etagere" style={styles.sheet} title={entry.item.title} nested={<RewardQuestionHost />}>'],
    ] as const) {
      expect(read(file), file).toContain(opening);
    }
    // La feuille de la cloche : ses fermetures inchangées, plus son titre et « Enregistrer » en bas (croquis 27).
    expect(read("components/wish-alert-sheet.tsx")).toMatch(/<Sheet\s+visible=\{visible\}\s+onClose=\{dismiss\}\s+dismissible=\{!saving\}\s+closeViaVisible\s+avoidKeyboard\s+style=\{styles\.sheet\}\s+title=\{choosing \? t\.wishAlerts\.sheetTitle : undefined\}\s+footer=\{/);
    // Charte d'homogénéité (16 décembre 2026, R2 et R3) : « Signaler / Bloquer » est la feuille commune des menus
    // (components/action-menu.tsx, ActionSheet, une feuille partagée) ; « Bloquer » y est confirmé par l'alerte au centre.
    // Ménage d'avant le build 16 : plus d'ouverture sur « Bloquer » seul (aucun écran ne la demandait).
    expect(read("components/report-block-menu.tsx")).toContain("<ActionSheet visible={visible} onClose={onClose}");
    // Retour du build 15 (point 9 ; croquis validé le 28 décembre 2026) : « Nouvelle collection » n'ouvre plus une seconde
    // feuille ; « Ajouter à une collection » devient la barre où l'on écrit, et la quitter ramène à la liste.
    const adding = read("components/add-to-collection-sheet.tsx");
    expect(adding).not.toContain("nested=");
    expect(adding).toMatch(/\{creating \? \(\s*<CollectionWriteBar/);
    expect(adding).toContain("onClose={creating ? () => setCreating(false) : onClose}");
    expect(adding).toContain("closeViaVisible={creating}");
    // Croquis 27 : les deux feuilles des collections, leur titre centré et UN bouton principal en bas, sans « Fermer ».
    expect(adding).toMatch(/title=\{creating \? t\.collections\.newCollection : t\.collections\.sheetTitle\}\s+footer=\{\s*creating \? undefined : \(/);
    // … et « Nouvelle collection » : une seule barre, sans bouton en bas.
    expect(read("components/collection-name-sheet.tsx")).toMatch(/title=\{t\.collections\.newCollection\}>\s*<CollectionWriteBar/);
    expect(existsSync(join(__dirname, "../src/components/collection-options-sheet.tsx"))).toBe(false);
    expect(sheet).toMatch(/\{nested\}\s*<\/View>\s*<\/WindowBelow\.Provider>\s*<\/Modal>/);
  });

  it("une feuille montée seulement ouverte se ferme par sa référence : son mouvement d'abord, puis la suite", () => {
    // Croquis 47 « Une seule explication » (16 décembre 2026) : le prix lu, le stock et le verdict n'ont plus de feuille à
    // eux ; « À propos » (components/about-results.tsx) en est une, montée seulement ouverte.
    for (const file of ["components/offer-mark.tsx", "components/about-results.tsx", "components/luxury-resale.tsx", "components/look-confirm-sheet.tsx"]) {
      const text = read(file);
      expect(text, file).toContain("const sheet = useRef<SheetHandle>(null);");
      expect(text, file).toMatch(/<Sheet ref=\{sheet\} visible onClose=\{onClose\}/);
      expect(text, file).toContain("sheet.current?.close(");
    }
    // « Créer le lien » part une fois la feuille descendue.
    expect(read("components/look-confirm-sheet.tsx")).toContain("onPress={() => sheet.current?.close(onConfirm)}");
    // Charte d'homogénéité (R3, 16 décembre 2026) : retirer de « Mes vidéos et photos », signaler « Plus disponible ? »,
    // effacer l'historique : plus des feuilles, l'alerte au centre commune (lib/confirm.ts).
    for (const file of ["components/media-remove-sheet.tsx", "components/stock-report-sheet.tsx", "components/history-erase-sheet.tsx"]) {
      expect(read(file), file).toContain("confirmDestructive({");
      expect(read(file), file).not.toMatch(/<Sheet\b|<Modal\b/);
    }
    // « Je l'ai achetée » et « Plus » du Résultat : des menus accrochés à leur case (R2), plus des feuilles.
    expect(read("app/(app)/spot/result.tsx")).not.toMatch(/<Sheet\b|<ResultFeedbackSheet\b/);
  });

  it("ouverte sur une donnée, elle la garde affichée en redescendant (jamais une feuille qui se vide en partant)", () => {
    expect(sheet).toMatch(/export function useSheetContent<T>\(value: T \| null\): T \| null \{\s*const \[last, setLast\] = useState\(value\);\s*if \(value !== null && value !== last\) setLast\(value\);\s*return value \?\? last;/);
    expect(read("components/external-link-sheet.tsx")).toContain("const shownUrl = useSheetContent(url);");
    // Charte (R3) : retirer un abonné n'est plus une feuille, mais l'alerte au centre (components/remove-follower-sheet.tsx).
    expect(read("components/remove-follower-sheet.tsx")).toContain("confirmDestructive({");
    expect(read("components/collection-settings-sheet.tsx")).toContain("const shown = useSheetContent(collection);");
  });
});
