import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SHEET_DRAG, SHEET_SPRING, SHEET_TIMING, sheetBackdropForOffset, sheetCloseDuration, sheetDragCloses, sheetDragOffset, startsSheetDrag } from "../src/lib/sheet-motion";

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
    expect(SHEET_TIMING).toEqual({ backdropIn: 200, backdropOut: 200, panelOut: 240, fade: 200, snapBack: 150 });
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
    expect(sheet).toContain('<Modal visible={shown} transparent animationType="none" onRequestClose={dismissByMember} onDismiss={onDismiss}>');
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
    expect(sheet).toContain("style={[styles.panel, style, { opacity: fade, transform: [{ translateY: offset }] }]}");
    expect(sheet).toContain('const useNativeDriver = Platform.OS !== "web";');
    expect(sheet).toContain("Animated.timing(backdrop, { toValue: 1, duration: SHEET_TIMING.backdropIn");
    expect(sheet).toContain("Animated.spring(offset, { toValue: 0, ...SHEET_SPRING, useNativeDriver })");
    // Coins hauts arrondis (16 au moins), au thème de l'app.
    expect(sheet).toMatch(/panel: \{\s*backgroundColor: color\.porcelaine,\s*borderTopLeftRadius: radius\.lg,\s*borderTopRightRadius: radius\.lg,/);
  });

  it("« Réduire les animations » : ni montée ni descente, un fondu de la feuille et du voile, suivi en direct", () => {
    expect(sheet).toContain('AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {');
    const rise = sheet.slice(sheet.indexOf("function rise() {"), sheet.indexOf("function open() {"));
    expect(rise).toMatch(/if \(reduceMotion\) \{\s*offset\.setValue\(0\);\s*Animated\.timing\(fade, \{ toValue: 1/);
    const sink = sheet.slice(sheet.indexOf("function sink("), sheet.indexOf("function requestClose("));
    expect(sink).toContain("if (reduceMotion) moves.push(Animated.timing(fade, { toValue: 0");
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
    expect(sheet).toContain("grabberZone: { alignSelf: \"center\", minWidth: size.touchTarget,");
  });

  it("glisser vers le bas : PanResponder de React Native seulement, aucune dépendance nouvelle", () => {
    expect(sheet).toContain("PanResponder.create({");
    expect(sheet).toContain("startsSheetDrag(gesture.dx, gesture.dy)");
    expect(sheet).toContain("{...drag.panHandlers}");
    expect(sheet).not.toMatch(/react-native-reanimated|react-native-gesture-handler|react-native-worklets/);
  });

  it("la barre d'accueil en bas, jamais sous l'heure, le clavier évité sur demande", () => {
    expect(sheet).toContain("const bottomSpace = keyboardUp ? 0 : insets.bottom;");
    expect(sheet).toContain("{bottomSpace > 0 ? <View style={{ height: bottomSpace }} /> : null}");
    expect(sheet.match(/style=\{\[styles\.dock, \{ paddingTop: insets\.top \}\]\}/g)).toHaveLength(2);
    expect(sheet).toContain('<KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}');
  });
});

describe("toutes les feuilles de l'app passent par elle", () => {
  // Hors de ce lot : les menus (barre de tri des résultats, effacer l'historique), la messagerie (menu en verre, déjà en
  // fondu), les écrans entiers (image en grand, cadrage de la photo de profil, essayage sur le site).
  const ELSEWHERE = new Set([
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
    // La photo de profil : son menu est une feuille partagée ; seul le cadrage (écran entier, sans voile) reste une Modal.
    const avatar = read("components/avatar-photo-flow.tsx");
    expect(avatar).toContain("<Sheet visible={sheetVisible} onClose={close} onDismiss={launchPending}");
    expect(code(avatar)).not.toMatch(/<Modal\b[^>]*\btransparent\b/);
  });

  it("chaque feuille garde ses fermetures, sa suite et ses repères", () => {
    for (const [file, opening] of [
      ["components/report-block-menu.tsx", "<Sheet visible={visible} onClose={close} closeLabel={t.moderation.cancel} style={styles.sheet}>"],
      ["components/push-offer-sheet.tsx", "<Sheet visible={visible} onClose={offer.dismiss} closeLabel={t.push.offerClose} style={styles.sheet}>"],
      ["components/collection-options-sheet.tsx", "<Sheet visible={visible && opened !== null} onClose={onClose} onDismiss={() => afterClose.flush()} style={styles.sheet}>"],
      ["components/spot-corrections.tsx", "<Sheet visible={visible} onClose={onClose} onDismiss={onDismiss} style={styles.sheet}>"],
      ["components/purchase-question-sheet.tsx", '<Sheet visible={question !== null} onClose={dismiss} dismissible={!busy} onDismiss={() => afterClose.flush()} testID="vous-l-avez-achetee" style={styles.sheet}>'],
      ["components/stock-report-sheet.tsx", "<Sheet visible={target !== null} onClose={onClose} dismissible={!sending} style={styles.sheet}>"],
      ["components/wish-alert-sheet.tsx", "<Sheet visible={visible} onClose={dismiss} dismissible={!saving} closeViaVisible avoidKeyboard style={styles.sheet}>"],
      ["components/friend-shelf-grid.tsx", '<Sheet visible={opened !== null} onClose={onClose} closeLabel={t.friendShelves.close} testID="feuille-etagere" style={styles.sheet}>'],
      ["app/(app)/spot/result.tsx", "<Sheet visible={categoryOpen} onClose={() => setCategoryOpen(false)} style={styles.sheet}>"],
    ] as const) {
      expect(read(file), file).toContain(opening);
    }
    // « Nouvelle collection » s'ouvre par-dessus « Ajouter à une collection », dans la même fenêtre.
    expect(read("components/add-to-collection-sheet.tsx")).toMatch(/nested=\{\s*<CollectionNameSheet/);
    expect(sheet).toMatch(/\{nested\}\s*<\/View>\s*<\/Modal>/);
  });

  it("une feuille montée seulement ouverte se ferme par sa référence : son mouvement d'abord, puis la suite", () => {
    for (const file of ["components/offer-mark.tsx", "components/shop-price-note.tsx", "components/stock-note.tsx", "components/verdict-line.tsx", "components/luxury-resale.tsx", "components/media-remove-sheet.tsx", "components/look-confirm-sheet.tsx"]) {
      const text = read(file);
      expect(text, file).toContain("const sheet = useRef<SheetHandle>(null);");
      expect(text, file).toMatch(/<Sheet ref=\{sheet\} visible onClose=\{onClose\}/);
      expect(text, file).toContain("sheet.current?.close(");
    }
    // « Retirer » et « Créer le lien » partent une fois la feuille descendue.
    expect(read("components/media-remove-sheet.tsx")).toContain("onPress={() => sheet.current?.close(onConfirm)}");
    expect(read("components/look-confirm-sheet.tsx")).toContain("onPress={() => sheet.current?.close(onConfirm)}");
  });

  it("ouverte sur une donnée, elle la garde affichée en redescendant (jamais une feuille qui se vide en partant)", () => {
    expect(sheet).toMatch(/export function useSheetContent<T>\(value: T \| null\): T \| null \{\s*const \[last, setLast\] = useState\(value\);\s*if \(value !== null && value !== last\) setLast\(value\);\s*return value \?\? last;/);
    expect(read("components/external-link-sheet.tsx")).toContain("const shownUrl = useSheetContent(url);");
    expect(read("components/remove-follower-sheet.tsx")).toContain("const member = useSheetContent(opened);");
    expect(read("components/collection-settings-sheet.tsx")).toContain("const shown = useSheetContent(collection);");
  });
});
