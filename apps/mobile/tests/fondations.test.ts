import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Charte d'homogénéité du front-end (décision du fondateur du 16 décembre 2026 : « une application homogène,
// élégante… Je ne veux que tu rates aucun endroit ») : les pièces communes que tous les écrans prennent — le bouton,
// le champ, l'écran vide, les menus d'actions, la question avant de détruire, les barres du haut, les lignes des
// Réglages et des feuilles, l'appui visible, le rafraîchissement, les images. Pas de rendu de composants ici
// (vitest.config.ts) : la logique pure est appelée, les composants lus comme du texte, l'API d'@expo/ui vérifiée
// dans le paquet installé (rien d'inventé).

const platform = vi.hoisted(() => ({ OS: "ios" as string }));
const alert = vi.hoisted(() => vi.fn());
vi.mock("react-native", () => ({ Platform: platform, Alert: { alert } }));

import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { font, lineHeight, radius, size, space, weight } from "../src/theme/tokens";
import { PRESS_LOCK_MS, pressOnce } from "../src/lib/press-lock";
import { confirmDestructive, setWebConfirmListener } from "../src/lib/confirm";
import { flatMenuActions, menuAccessibilityActions, menuActionByName, menuLevel, type MenuAction } from "../src/lib/native-menus";

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
/** Du code seulement (les commentaires racontent l'ancienne forme). */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const EXPO_UI = dirname(createRequire(import.meta.url).resolve("@expo/ui/package.json"));
const expoUi = (path: string) => readFileSync(join(EXPO_UI, path), "utf8");

beforeEach(() => {
  setActiveLocale("fr");
  platform.OS = "ios";
  alert.mockReset();
});

describe("les jetons : un rôle, une valeur", () => {
  it("16 pt demi-gras pour les boutons et les lignes (R9, croquis 25 à 28) ; hauteurs de ligne et graisses", () => {
    expect(font.button).toBe(16);
    // Version 6 : le grand titre à 26 (il était à 34) et le titre d'une partie à 20 ; 23 reste au parcours de Spotter.
    expect([font.display, font.part, font.title, font.body, font.secondary, font.caption]).toEqual([26, 20, 23, 17, 15, 13]);
    expect(lineHeight).toEqual({ body: 22, button: 21, secondary: 21, caption: 18, label: 17 });
    // R21 : les petits libellés de 12 pt des croquis validés (10, 16, 39 à 52) ont leur jeton ; la rangée d'actions le lit.
    expect(font.label).toBe(12);
    expect(weight).toEqual({ regular: "400", medium: "500", semibold: "600" });
  });

  it("un rayon par rôle : boutons et champs en capsule (26), feuilles 20, blocs et grandes photos 18, photos d'une grille 14 et 12, vignette 8", () => {
    // Version 6 : un bouton et un champ sont des capsules (la moitié de leur hauteur, ou un peu plus).
    expect([radius.button, radius.field]).toEqual([26, 26]);
    expect(radius.button).toBeGreaterThanOrEqual(size.button / 2);
    expect(radius.field).toBeGreaterThanOrEqual(size.field / 2);
    expect([radius.lg, radius.photo, radius.piece, radius.tile, radius.tileSmall, radius.vignette, radius.bubble]).toEqual([20, 18, 14, 14, 12, 8, 20]);
    // Les coins d'avant : petits blocs 10 ; vignette 10 et carte 12 de l'écran du lecteur.
    expect([radius.md, radius.thumb, radius.card]).toEqual([10, 10, 12]);
  });

  it("la marge des écrans : 16 pt (R19)", () => {
    expect(space.page).toBe(16);
  });

  it("hauteurs minimales : bouton 50, compact 36, champ 52, ligne de Réglages 48, ligne de feuille 56", () => {
    expect([size.button, size.buttonCompact, size.field, size.settingsRow, size.sheetRow]).toEqual([50, 36, 52, 48, 56]);
    expect(size.touchTarget).toBe(44);
  });
});

describe("le bouton commun ne part jamais deux fois (lib/press-lock.ts, R25)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("refusé : un second toucher pendant qu'une action immédiate vient de partir ; permis : après le court verrou", () => {
    vi.useFakeTimers();
    const lock = { current: false };
    const action = vi.fn();
    const busy = vi.fn();
    expect(pressOnce(lock, action, busy)).toBe(true);
    expect(pressOnce(lock, action, busy)).toBe(false);
    expect(action).toHaveBeenCalledTimes(1);
    expect(busy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(PRESS_LOCK_MS);
    expect(pressOnce(lock, action, busy)).toBe(true);
    expect(action).toHaveBeenCalledTimes(2);
    expect(PRESS_LOCK_MS).toBeLessThanOrEqual(500);
  });

  it("une action qui rend une promesse tient le bouton occupé jusqu'à sa fin, réussie ou non", async () => {
    const lock = { current: false };
    const busy = vi.fn();
    let finish!: () => void;
    const action = () => new Promise<void>((resolve) => (finish = resolve));
    pressOnce(lock, action, busy);
    expect(busy).toHaveBeenLastCalledWith(true);
    expect(pressOnce(lock, action, busy)).toBe(false);
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(busy).toHaveBeenLastCalledWith(false);
    expect(lock.current).toBe(false);
    // En échec aussi, le bouton se libère.
    pressOnce(lock, () => Promise.reject(new Error("réseau")), busy);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lock.current).toBe(false);
  });

  it("une action qui lève une erreur ne laisse pas le bouton fermé", () => {
    const lock = { current: false };
    expect(() =>
      pressOnce(
        lock,
        () => {
          throw new Error("x");
        },
        () => {},
      ),
    ).toThrow();
    expect(lock.current).toBe(false);
  });
});

describe("le bouton (components/button.tsx, R9, R23, R25)", () => {
  const button = read("components/button.tsx");

  // 30 décembre 2026 : `look` et `paint` (lib/on-night.ts) : les styles et les couleurs du thème, ceux de la nuit dans la cabine
  // de l'essayage, toujours noire.
  it("quatre variantes, deux tailles ; le rayon et les hauteurs des jetons ; 16 et 15 pt demi-gras", () => {
    expect(button).toContain('export type ButtonVariant = "primary" | "secondary" | "tertiary" | "destructive";');
    expect(button).toContain('export type ButtonSize = "regular" | "compact";');
    // Version 6 : une capsule, partout ; dans l'écran du lecteur aussi (décision du fondateur, 24 décembre 2026).
    expect(button).toMatch(/base: \{[^\n]*borderRadius: radius\.button, borderCurve: "continuous" \}/);
    expect(button.match(/borderRadius/g)).toHaveLength(1);
    expect(button).toContain('variant === "secondary" ? (inPlayer ? look.secondaryPlayer :');
    expect(button).toContain("regular: { minHeight: size.button,");
    expect(button).toContain("compact: { minHeight: size.buttonCompact,");
    // Le texte seul : 44 pt sous le doigt ; le compact aussi, par sa marge de toucher.
    expect(button).toContain("textRegular: { minHeight: size.touchTarget,");
    expect(button).toContain("const COMPACT_HIT_SLOP = { top: 4, bottom: 4 };");
    // Le mot gris d'une liste (« Suivi ») n'a pas de marge à lui : le doigt en a de chaque côté.
    expect(button).toContain("const QUIET_HIT_SLOP = { top: 4, bottom: 4, left: space.sm, right: space.sm };");
    expect(button).toContain("hitSlop={compact ? (quiet ? QUIET_HIT_SLOP : COMPACT_HIT_SLOP) : undefined}");
    expect(button).toContain("label: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold,");
    expect(button).toContain("labelCompact: { fontSize: font.secondary, lineHeight: lineHeight.secondary },");
    // Refusé : une hauteur fixe (le texte agrandi serait rogné).
    expect(code(button)).not.toMatch(/[{ ,]height: /);
  });

  it("la soie du logo au bout des barres longues (« garde la soie partout », 26 décembre 2026) : bronze sur la principale, ton sur ton sur les grises (la principale encore désactivée comprise) ; jamais sous le libellé, ni sur un petit bouton, un bouton rouge ou en texte seul", () => {
    // `plain` (30 décembre 2026) : deux réponses côte à côte sans soie, pour qu'elles pèsent pareil (components/reward-question.tsx).
    expect(button).toContain("const long = !plain && (!compact || fullWidth);");
    expect(button).toContain('const silk = !long ? null : variant === "primary" ? (disabled && !busy ? "ton" : "bronze") : variant === "secondary" ? "ton" : null;');
    // Deux côtés égaux, pris sur la seule place que laisse le libellé : il reste au centre et la soie se raccourcit (« Voir chez
    // Maison Rivière ») ; sur toute la largeur, jamais sous 44 pt (tests/soie.test.ts).
    expect(button).toContain("{silk ? <View style={look.side} /> : null}");
    expect(button).toContain("{silk ? <SideSilk tone={silk} compact={compact} kept={silkKept} glint={glint} /> : null}");
    expect(button).toContain('side: { flexGrow: 1, flexShrink: 1, flexBasis: 0, alignSelf: "stretch" },');
    expect(read("components/silk.tsx")).toContain('silk: { flexGrow: 1, width: "100%", maxWidth: SILK_WIDTH, overflow: "hidden" },');
    // Décorative : ni VoiceOver, ni le doigt.
    expect(button).toMatch(/<View style=\{\[look\.side, kept \?[^\n]*\]\} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">/);
  });

  it("plein noir ou ivoire, gris plein, le texte seul ; destructif en rouge ; désactivé : il en a l'air ; refusé : un contour, hors de l'écran du lecteur", () => {
    expect(button).toContain("primary: { backgroundColor: color.action },");
    expect(button).toContain("primaryDisabled: { backgroundColor: color.inactif },");
    // Version 6 : plus aucun bouton au contour. Le gris prend un cran de plus dans un bloc ou une feuille (il s'y perdrait la nuit).
    expect(button).toContain("secondary: { backgroundColor: color.pose },");
    expect(button).toContain("secondaryOnBlock: { backgroundColor: color.poseBloc },");
    // Sur l'ivoire de l'accueil et de la connexion (25 décembre 2026, lib/on-water.ts), ses gris sont chauds.
    expect(button).toContain('variant === "primary" ? (disabled && !busy ? (onWater ? look.grayOnWater : look.primaryDisabled) : look.primary) : null,');
    expect(button).toContain("grayOnWater: { backgroundColor: color.eauPose },");
    expect(button).toContain('variant === "secondary" ? (inPlayer ? look.secondaryPlayer : onWater ? look.grayOnWater : ground === "block" || inSheet ? look.secondaryOnBlock : look.secondary) : null,');
    expect(button).toContain("secondaryPlayer: { borderWidth: 1, borderColor: color.filet },");
    expect(button.match(/borderWidth/g)).toHaveLength(1);
    expect(button).toContain('if (variant === "primary") return disabled ? paint.surInactif : paint.surAction;');
    expect(button).toContain("if (disabled) return paint.acier;");
    expect(button).toContain('return variant === "destructive" ? paint.danger : paint.encre;');
    expect(code(button)).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
  });

  it("occupé : la roue par-dessus le libellé gardé invisible (même largeur), plus touchable, et dit à VoiceOver", () => {
    expect(button).toContain("<View style={[look.content, compact ? look.contentCompact : null, busy ? look.hidden : null]}>");
    expect(button).toContain("hidden: { opacity: 0 },");
    expect(button).toContain("{busy ? <ActivityIndicator style={StyleSheet.absoluteFill} color={labelColor(variant, false, paint)} /> : null}");
    expect(button).toContain("accessibilityState={{ disabled: disabled || busy, busy }}");
    expect(button).toContain("disabled={disabled || busy}");
    expect(button).toContain("if (!busy && !disabled) pressOnce(lock, onPress, setPending);");
    expect(button).toContain("const busy = loading || pending;");
  });

  it("touché : le texte seul pâlit, la capsule s'enfonce à peine (0,98) et pâlit ; « Réduire les animations » : elle pâlit sans bouger ; son nom pour VoiceOver est son libellé, sauf mention contraire", () => {
    expect(button).toContain("onPressIn={() => {\n        pressTo(1);\n        onPressIn?.();\n      }}");
    expect(button).toContain("onPressOut={() => pressTo(0)}");
    expect(button).toContain("const pressTo = (toValue: number) => Animated.timing(press, { toValue, duration: PRESS_MS, easing: easing.standard, useNativeDriver }).start();");
    expect(button).toContain("const pressedOpacity = textOnly ? PRESSED_OPACITY : inPlayer ? PRESSED_PLAYER_OPACITY : reduceMotion ? PRESSED_STILL_OPACITY : PRESSED_SHAPE_OPACITY;");
    expect(button).toContain("opacity: press.interpolate({ inputRange: [0, 1], outputRange: [hovered ? HOVERED_OPACITY : 1, pressedOpacity] }),");
    expect(button).toContain("transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, textOnly || reduceMotion || inPlayer ? 1 : PRESSED_SCALE] }) }],");
    // Site : plus marqué que le survol (0,85), sinon la capsule s'éclaircirait quand on appuie.
    expect(button).toContain('const PRESSED_SHAPE_OPACITY = Platform.OS === "web" ? 0.75 : 0.88;');
    expect(button).toContain("const PRESSED_STILL_OPACITY = 0.75;");
    expect(button).toContain("const PRESSED_PLAYER_OPACITY = 0.8;");
    const motion = read("theme/motion.ts");
    expect(motion).toContain("export const PRESS_MS = 120;");
    expect(motion).toContain("export const PRESSED_SCALE = 0.98;");
    expect(button).toContain("accessibilityLabel={accessibilityLabel ?? label}");
    expect(button).toContain('accessibilityRole="button"');
    expect(read("theme/pressed.ts")).toContain("export const PRESSED_OPACITY = 0.6;");
  });
});

describe("la question avant de détruire (lib/confirm.ts, R3)", () => {
  const request = () => ({ title: "Supprimer cette collection ?", message: "Les pièces restent dans vos Envies.", confirmLabel: "Supprimer", onConfirm: vi.fn(), onCancel: vi.fn() });

  it("iPhone : l'alerte centrée d'iOS, « Annuler » puis le verbe en rouge ; seul le bouton rouge agit", () => {
    const asked = request();
    confirmDestructive(asked);
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, message, buttons, options] = alert.mock.calls[0]!;
    expect([title, message]).toEqual([asked.title, asked.message]);
    expect(buttons).toEqual([
      { text: "Annuler", style: "cancel", onPress: asked.onCancel },
      { text: "Supprimer", style: "destructive", onPress: asked.onConfirm },
    ]);
    expect(options).toEqual({ cancelable: true, onDismiss: asked.onCancel });
    expect(asked.onConfirm).not.toHaveBeenCalled();
    setActiveLocale("en");
    confirmDestructive(request());
    expect(alert.mock.calls[1]![2][0].text).toBe("Cancel");
  });

  it("Android : la même alerte (toucher à côté vaut « Annuler »)", () => {
    platform.OS = "android";
    confirmDestructive(request());
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("site : la boîte au centre de l'app reçoit la question ; jamais Alert.alert (il n'y fait rien)", () => {
    platform.OS = "web";
    const listener = vi.fn();
    const stop = setWebConfirmListener(listener);
    const asked = request();
    confirmDestructive(asked);
    expect(listener).toHaveBeenCalledWith(asked);
    expect(alert).not.toHaveBeenCalled();
    stop();
  });

  it("site sans la boîte : la question du navigateur ; refusée, rien n'est détruit", () => {
    platform.OS = "web";
    const confirmSpy = vi.fn(() => false);
    vi.stubGlobal("confirm", confirmSpy);
    const asked = request();
    confirmDestructive(asked);
    expect(confirmSpy).toHaveBeenCalledWith(`${asked.title}\n\n${asked.message}`);
    expect(asked.onConfirm).not.toHaveBeenCalled();
    expect(asked.onCancel).toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    const accepted = request();
    confirmDestructive(accepted);
    expect(accepted.onConfirm).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("la boîte du site : au centre, en fondu, posée une fois à la racine ; Échap vaut « Annuler »", () => {
    const dialog = read("components/confirm-dialog.tsx");
    expect(dialog).toContain('<Modal visible={request !== null} transparent animationType="fade" onRequestClose={cancel}>');
    expect(dialog).toContain('if (Platform.OS !== "web") return null;');
    expect(dialog).toContain('<Button variant="destructive" label={shown?.confirmLabel ?? ""} onPress={confirm}');
    expect(dialog).toContain("accessibilityViewIsModal");
    const layout = read("app/_layout.tsx");
    expect(layout).toMatch(/<RootNavigator \/>[\s\S]{0,300}<ConfirmDialogHost \/>\s*<\/ToastProvider>/);
  });
});

describe("les menus d'actions : une liste pour « ••• », l'appui long et VoiceOver (R2, R4)", () => {
  const report = vi.fn();
  const actions = (): MenuAction[] => [
    { key: "save", label: "Enregistrer", systemImage: "bookmark", onPress: vi.fn() },
    { key: "share", label: "Partager", systemImage: "square.and.arrow.up", onPress: vi.fn(), disabled: true },
    { key: "report", label: "Signaler", systemImage: "flag", submenu: [{ key: "spam", label: "Spam", onPress: report }, { key: "other", label: "Autre", onPress: vi.fn(), disabled: true }] },
    { key: "block", label: "Bloquer", systemImage: "hand.raised", destructive: true, onPress: vi.fn() },
  ];

  it("VoiceOver : une action par entrée qu'on peut choisir, sous-menus compris (« Signaler : Spam ») ; les grisées n'y sont pas", () => {
    expect(menuAccessibilityActions(actions())).toEqual([
      { name: "menu:save", label: "Enregistrer" },
      { name: "menu:report/spam", label: "Signaler : Spam" },
      { name: "menu:block", label: "Bloquer" },
    ]);
    setActiveLocale("en");
    expect(menuAccessibilityActions(actions())[1]!.label).toBe("Signaler: Spam");
  });

  it("l'action choisie par VoiceOver se retrouve ; jamais une action de React Native, une grisée ou un sous-menu entier", () => {
    const list = actions();
    expect(menuActionByName(list, "menu:block")).toBe(list[3]);
    menuActionByName(list, "menu:report/spam")?.onPress?.();
    expect(report).toHaveBeenCalledTimes(1);
    expect(menuActionByName(list, "activate")).toBeUndefined();
    expect(menuActionByName(list, "menu:share")).toBeUndefined();
    expect(menuActionByName(list, "menu:report")).toBeUndefined();
    expect(menuActionByName(list, "menu:report/other")).toBeUndefined();
    expect(menuActionByName(list, "menu:inconnue")).toBeUndefined();
  });

  it("la feuille de repli : la liste du haut, ou le sous-menu ouvert avec son titre", () => {
    const list = actions();
    expect(menuLevel(list, null)).toEqual({ title: null, actions: list });
    expect(menuLevel(list, "report")).toEqual({ title: "Signaler", actions: list[2]!.submenu });
    expect(menuLevel(list, "save")).toEqual({ title: null, actions: list });
  });

  it("textes : la même clé, au même rang, en FR (espace insécable avant « : ») et en EN", () => {
    expect(Object.keys(fr.common).indexOf("menuPath")).toBe(Object.keys(en.common).indexOf("menuPath"));
    expect(fr.common.menuPath("Signaler", "Spam")).toBe("Signaler : Spam");
    expect(en.common.menuPath("Report", "Spam")).toBe("Report: Spam");
  });

  it("jamais un menu par-dessus un autre : le second choix demande sa feuille, une fois le menu refermé (retour du build 13)", () => {
    const list = actions();
    const open = vi.fn();
    const flat = flatMenuActions(list, open);
    expect(flat.map((action) => action.key)).toEqual(list.map((action) => action.key));
    expect(flat.some((action) => action.submenu)).toBe(false);
    expect(flat[0]).toBe(list[0]);
    flat[2]!.onPress?.();
    expect(open).toHaveBeenCalledWith("report");
    const menu = read("components/action-menu.tsx");
    expect(menu.match(/actions=\{flatMenuActions\(actions, second\.open\)\}/g)?.length).toBe(2);
    expect(menu).toMatch(/open: \(chosen\) =>\s*afterMenuCloses\(/);
  });

  it("iPhone : les menus de SwiftUI — rouge pour détruire, coche pour un choix, un seul niveau", () => {
    const ios = read("components/native-menu.ios.tsx");
    const items = ios.slice(ios.indexOf("function actionItems("), ios.indexOf("export function NativeActionMenu("));
    expect(items).not.toMatch(/<Menu|submenu/);
    expect(items).toContain("isOn={action.checked}");
    expect(items).toContain('role={action.destructive ? "destructive" : undefined}');
    expect(items).toContain("const modifiers = action.disabled ? [disabled(true)] : undefined;");
    const menu = ios.slice(ios.indexOf("export function NativeActionMenu("));
    expect(menu).toContain('<Menu label={<RNHostView matchContents>{children}</RNHostView>} modifiers={[accessibilityLabel(label), menuOrder("fixed")]}>');
    expect(menu).toContain("<ContextMenu.Items>{items}</ContextMenu.Items>");
    // Retours du build 11 (16 décembre 2026) : un titre facultatif en tête du menu d'appui long (une ligne grise).
    expect(menu).toContain("const items = title ? <Section title={title}>{actionItems(actions)}</Section> : actionItems(actions);");
    // L'API existe dans le paquet installé : un menu imbriqué (string + symbole), le modificateur « disabled ».
    expect(expoUi("build/swift-ui/Menu/types.d.ts")).toContain("Can contain `Button`, `Toggle`, `Picker`, `Section`, `Divider` or nested `Menu` components.");
    expect(expoUi("build/swift-ui/Menu/types.d.ts")).toContain("systemImage?: string;");
    expect(expoUi("build/swift-ui/modifiers/index.d.ts")).toContain("export declare const disabled: (disabled?: boolean) => ModifierConfig;");
    // Le site et Android ne chargent rien d'@expo/ui.
    expect(read("components/native-menu.tsx")).not.toMatch(/from "@expo\/ui/);
  });

  it("ActionMenu : le menu d'iOS sur l'iPhone (zone de 44 pt cachée à VoiceOver, le menu porte le nom) ; la feuille ailleurs", () => {
    const menu = read("components/action-menu.tsx");
    // Point 72 des retours du build 12 : le menu d'iOS quand useSystemMenus le permet (sinon la feuille, iPhone compris).
    expect(menu).toContain("const native = useSystemMenus();");
    const ios = menu.slice(menu.indexOf("if (native) {"), menu.indexOf("  return (\n    <>"));
    expect(ios).toContain("<NativeActionMenu label={label} title={title} actions={flatMenuActions(actions, second.open)} testID={testID}>");
    expect(ios).toContain("{second.sheet}");
    expect(ios).toContain('<View style={[styles.zone, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">');
    expect(menu).toContain('zone: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },');
    expect(menu).toContain("<ActionSheet visible={open} onClose={() => setOpen(false)} title={title} actions={actions} />");
    expect(menu).toContain("accessibilityState={{ expanded: open }}");
  });

  it("ActionContextMenu : la même liste pour l'appui long et pour VoiceOver ; sur l'iPhone, l'appui long est au menu d'iOS", () => {
    const menu = read("components/action-menu.tsx");
    expect(menu).toContain("onLongPress: native ? holdForNativeMenu : () => setOpen(actions.length > 0),");
    expect(menu).toContain("accessibilityActions: menuAccessibilityActions(actions),");
    expect(menu).toContain("onAccessibilityAction: (event) => menuActionByName(actions, event.nativeEvent.actionName)?.onPress?.(),");
    expect(menu).toContain("<NativeActionContextMenu actions={flatMenuActions(actions, second.open)} title={title} hug={hug} width={width}>");
    // Groupe « envies » (16 décembre 2026) : `hug`, une pastille dans une rangée qui défile prend la largeur de son contenu
    // (sans lui, la largeur calculée `width`).
    const ios = read("components/native-menu.ios.tsx");
    expect(ios).toContain("const fit = hug ? true : { vertical: true };");
    expect(ios).toContain("<RNHostView matchContents={fit}>{hosted}</RNHostView>");
    // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur mesurée après coup (build 11)
    // n'avait aucun effet sur l'iPhone. La largeur de la case est OBLIGATOIRE (ou `hug`), calculée par l'écran
    // (lib/cell-width.ts) et donnée dès le premier rendu ; refusé : toute mesure de la case (onLayout) dans le menu.
    expect(menu).toContain("export type ContextMenuWidth = { hug: true; width?: undefined } | { hug?: false; width: number };");
    expect(ios).toContain("<View collapsable={false} style={{ width }}>");
    expect(ios).toContain("hug || width === undefined ? (");
    const contextMenu = ios.slice(ios.indexOf("export function NativeActionContextMenu("));
    expect(contextMenu).not.toMatch(/onLayout|useState|measure/);
  });

  it("la feuille de repli : une ligne par action, l'action part une fois la feuille redescendue ; rouverte, la liste du haut", () => {
    const menu = read("components/action-menu.tsx");
    const sheet = menu.slice(menu.indexOf("export function ActionSheet("));
    expect(sheet).toContain("sheet.current?.close(() => {\n      onClose();\n      action.onPress?.();\n    });");
    expect(sheet).toContain("destructive={action.destructive}");
    expect(sheet).toContain("checked={action.checked}");
    expect(sheet).toContain("<SheetRow label={t.common.back} onPress={() => setSubmenu(null)}");
    expect(sheet).toContain("if (visible) setSubmenu(null);");
  });
});

describe("la feuille type (components/sheet.tsx, croquis 27)", () => {
  const sheet = read("components/sheet.tsx");

  it("titre centré de 17 pt demi-gras sous la poignée ; au plus un bouton en bas ; aucun « Fermer » ajouté", () => {
    // Depuis le 28 décembre 2026, plafonné au texte très agrandi (lib/text-fit.ts, SHEET_TITLE_MAX_SCALE).
    expect(sheet).toContain('<Text ref={titleRef} style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={SHEET_TITLE_MAX_SCALE}>');
    expect(sheet).toMatch(/title: \{ fontSize: font\.body, lineHeight: lineHeight\.body, fontWeight: weight\.semibold, color: color\.encre, textAlign: "center",/);
    const panel = sheet.slice(sheet.indexOf('testID="feuille-poignee"'), sheet.indexOf("</Animated.View>", sheet.indexOf('testID="feuille-poignee"')));
    expect(panel.indexOf("{title ? (")).toBeLessThan(panel.indexOf("{children}"));
    expect(panel.indexOf("{children}")).toBeLessThan(panel.indexOf("{footer ? <View"));
    // Le bouton au-dessus de la barre d'accueil, puis la place de la barre.
    expect(panel.indexOf("{footer ? <View")).toBeLessThan(panel.indexOf("{bottomSpace > 0 ?"));
  });

  it("les lignes : 56 pt au moins, 16 pt de libellé, un filet entre elles, rouge pour détruire, la coche pour un choix", () => {
    expect(sheet).toMatch(/row: \{ minHeight: size\.sheetRow, paddingHorizontal: space\.page,/);
    expect(sheet).toContain("rowLabel: { flex: 1, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },");
    expect(sheet).toContain("rowLabelDestructive: { color: color.danger },");
    // Version 6 : le filet part du texte.
    expect(sheet).toContain("rowDivider: { height: StyleSheet.hairlineWidth, marginLeft: space.page, backgroundColor: color.filet },");
    expect(sheet).toContain("{index > 0 ? <View style={styles.rowDivider} /> : null}");
    expect(sheet).toContain('accessibilityRole={accessibilityRole ?? (choice ? "radio" : "button")}');
    expect(sheet).toContain("accessibilityState={choice ? { checked, disabled } : { disabled }}");
  });
});

describe("l'écran vide et l'écran en échec (components/empty-state.tsx, croquis 26, R16)", () => {
  const empty = read("components/empty-state.tsx");

  it("une icône fine muette, un titre en police éditoriale, une phrase, UNE action (jamais un bouton plein)", () => {
    expect(empty).toContain('<View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">');
    // Version 6 : la taille du titre d'une partie (20) ; dans les Réglages et leurs pages, la police du téléphone.
    expect(empty).toContain("title: { fontFamily: serifFont, fontWeight: \"500\", fontSize: font.part, lineHeight: serifLineHeight.part,");
    expect(empty).toContain("titleSystem: { fontWeight: weight.semibold, fontSize: font.body, lineHeight: lineHeight.body,");
    expect(empty).toContain('style={!error && props.titleFont === "system" ? styles.titleSystem : styles.title}');
    expect(empty).toContain('variant?: "secondary" | "tertiary";');
    expect(empty.match(/<Button\b/g)).toHaveLength(1);
    expect(empty).toContain('variant={action.variant ?? "secondary"}');
  });

  it("l'échec : même modèle, la phrase annoncée par VoiceOver, « Réessayer » en texte seul ; LoadFailure le prend", () => {
    expect(empty).toContain('{ label: t.common.retry, onPress: props.onRetry, variant: "tertiary" }');
    // Point 61 (recette du build 12) : le texte agrandi plafonné pour qu'aucun mot ne se coupe (lib/text-fit.ts, emptyStateCaps).
    expect(empty).toContain('<ErrorMessage tone="plain" style={styles.message} maxFontSizeMultiplier={caps.message}>');
    expect(read("components/load-failure.tsx")).toContain('return <EmptyState variant="error" message={message} onRetry={onRetry} />;');
    const message = read("components/error-message.tsx");
    expect(message).toContain('style={[style, tone === "plain" ? styles.plain : styles.error]} accessibilityRole="alert" accessibilityLiveRegion="assertive"');
    expect(message).toContain('if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(children);');
  });
});

describe("le champ commun (components/text-field.tsx, R8, R28)", () => {
  const field = read("components/text-field.tsx");

  it("l'erreur du champ sous lui, annoncée, son bord à la couleur d'erreur ; le texte tapé reste", () => {
    expect(field).toContain("{error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}");
    expect(field).toContain("fieldInvalid: { borderWidth: 1, borderColor: color.erreur },");
    expect(field).toContain("accessibilityHint={error ?? input.accessibilityHint}");
    expect(field).not.toMatch(/value=\{""\}|onChangeText\?\.\(""\)/);
  });

  it("sur plusieurs lignes, il part de la même hauteur et grandit ; jamais une hauteur fixe", () => {
    expect(field).toContain("inputMultiline: { minHeight: size.field,");
    expect(code(field)).not.toMatch(/[{ ,]height: /);
    expect(read("components/auth-form.tsx")).toContain('export { TextField as AuthField } from "@/components/text-field";');
  });
});

describe("les barres du haut (components/screen-header.tsx, R11, R32)", () => {
  const header = read("components/screen-header.tsx");

  it("racine d'onglet : le grand titre éditorial à gauche, 16 pt de marge ; écran poussé : « ‹ » de 44 pt nommé « Retour »", () => {
    expect(header).toMatch(/rootBar: \{[^\n]*paddingLeft: space\.page, paddingRight: BAR_RIGHT,/);
    expect(header).toContain("title: { fontFamily: serifFont, fontWeight: \"500\", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },");
    expect(header).toContain("accessibilityLabel={backLabel ?? t.common.back}");
    expect(header).toContain("back: { minWidth: size.touchTarget, minHeight: size.touchTarget, paddingLeft: BACK_ICON_LEFT,");
    expect(header).toContain("side: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
    expect(header).toContain("word: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
    // Le trait de « ‹ » commence à 8 pt du bord de son dessin : posé à 8, il tombe sur la marge de 16.
    expect(header).toContain("const BACK_ICON_LEFT = space.page - 8;");
    // Version 6 : le titre d'un écran poussé en 17 demi-gras, au milieu de l'écran, quelle que soit la droite.
    expect(header).toContain('pushedTitle: { flexShrink: 1, fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, textAlign: "center" },');
    expect(header).toContain("const sides = Math.max(BACK_ICON_LEFT + HEADER_ICON_SIZE, rightWidth + BAR_RIGHT) + shift + space.sm;");
    expect(header).toContain("style={[styles.titleLayer, { left: sides, right: sides }, away?.style]}");
  });

  it("le filet seulement quand le contenu passe dessous, à une place toujours gardée (la barre ne saute pas)", () => {
    // Version 6 : rien ne se redessine en défilant, le filet est une vue posée dont l'opacité suit une valeur animée.
    expect(header).toContain("const from = stickyAt === undefined ? 0 : stickyAt.current;");
    expect(header).toContain("show(from !== null && event.nativeEvent.contentOffset.y > from);");
    expect(header).toContain("Animated.timing(scrolled, { toValue: next ? 1 : 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();");
    // Sa place est gardée au bas des deux barres, et lui n'en prend aucune.
    for (const bar of ["rootBar", "pushedBar"]) {
      expect(header, bar).toMatch(new RegExp(`${bar}: \\{ minHeight: HEADER_HEIGHT \\+ StyleSheet\\.hairlineWidth,[^\\n]*paddingBottom: StyleSheet\\.hairlineWidth,`));
    }
    expect(header).toContain('hairline: { position: "absolute", left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },');
    expect(header.match(/<HeaderHairline scrolled=\{scrolled\} \/>/g)).toHaveLength(2);
    expect(code(header)).not.toMatch(/scrolled \? StyleSheet\.hairlineWidth|borderBottomWidth/);
  });
});

describe("les lignes des Réglages (components/settings-rows.tsx, croquis 28)", () => {
  const rows = read("components/settings-rows.tsx");

  it("blocs arrondis (radius.photo), lignes de 48 pt en 16 pt, « › » et la valeur à droite, un filet entre elles", () => {
    expect(rows).toMatch(/card: \{\s*backgroundColor: color\.surface,\s*borderRadius: radius\.photo,/);
    expect(rows).toContain("row: { minHeight: size.settingsRow,");
    expect(rows).toContain("title: { flex: 1, paddingVertical: space.sm, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },");
    // Version 6 : la valeur à la taille du titre, en acier ; « › » ouvre un écran, « ⌄ » un menu.
    expect(rows).toContain('value: { flexShrink: 1, fontSize: font.button, lineHeight: lineHeight.button, color: color.acier, textAlign: "right" },');
    expect(rows).toContain("<ChevronIcon direction={direction} size={SETTINGS_VALUE_ROW.chevron} tint={color.acier} />");
    expect(rows).toContain('{next ? <RowSign direction="right" /> : null}');
    expect(rows).toContain('<RowSign direction="down" />');
    expect(rows).toContain('const next = props.sign !== "none";');
    expect(rows).toContain("accessibilityValue={props.value ? { text: props.value } : undefined}");
    // Chaque ligne porte le filet du dessus ; celui de la première passe sous le bord du bloc, qui le coupe.
    expect(rows).toContain('<View pointerEvents="none" style={styles.divider} />');
    expect(rows).toContain('divider: { position: "absolute", top: 0, left: space.md, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },');
    expect(rows).toContain("lines: { marginTop: -StyleSheet.hairlineWidth },");
    expect(rows).toMatch(/card: \{[^\n]*overflow: "hidden" \},/);
  });

  it("l'interrupteur commun (couleurs de theme/accent.ts), nommé par la ligne ; « Se déconnecter » en rouge, calé sur le texte des autres lignes", () => {
    // Le titre de la ligne, ou un nom qui en dit plus (« Notifications des messages ») : jamais un interrupteur sans nom.
    expect(rows).toContain("<Switch accessibilityLabel={props.switchLabel ?? props.title} value={on} disabled={props.switchDisabled} onValueChange={props.onSwitchChange} testID={props.testID} {...couleursInterrupteur(on)} />");
    expect(rows).toContain('import { Switch } from "@/components/switch";');
    expect(rows).toContain("<Text style={[styles.title, styles.titleAction, styles.titleDestructive]} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title)}>{title}</Text>");
    expect(rows).toContain("titleDestructive: { color: color.danger },");
    expect(rows).toContain("titleAction: { fontWeight: weight.semibold },");
  });
});

describe("petites pièces communes : appui, rafraîchissement, images (R23, R24, R27)", () => {
  it("l'appui visible commun", () => {
    const pressed = read("theme/pressed.ts");
    expect(pressed).toContain("export const pressedStyle: ViewStyle = { opacity: PRESSED_OPACITY };");
    // Site (revue « site web » du 16 décembre 2026) : survolé à la souris, il pâlit un peu, moins que touché.
    expect(pressed).toContain("return ({ pressed, hovered }) => [base, pressed ? pressedStyle : hovered ? hoveredStyle : null];");
    expect(pressed).toContain("export const HOVERED_OPACITY = 0.85;");
  });

  it("tirer pour rafraîchir : la bande commune à la place de la roue d'iOS ; ni couleur ni état passés par l'écran", () => {
    const refresh = read("components/refresh-control.tsx");
    expect(refresh).toContain('Omit<RefreshControlProps, "refreshing" | "onRefresh" | "tintColor" | "colors" | "progressBackgroundColor" | "titleColor" | "title">');
    // 26 décembre 2026 (idée validée) : le geste d'iOS reste, sa roue est transparente, la bande est dessinée à côté.
    expect(refresh).toContain('<RefreshControl {...props} refreshing={refreshing} onRefresh={() => void refresh()} tintColor="transparent" />');
  });

  it("les images : fond neutre puis fondu (aucun sous « Réduire les animations »), un rayon par rôle, muettes sans nom", () => {
    const image = read("components/fade-in-image.tsx");
    expect(image).toContain("transition={reduceMotion ? 0 : IMAGE_FADE_MS}");
    expect(image).toContain("placeholder: { backgroundColor: color.plinthe },");
    expect(image).toContain("thumb: { borderRadius: radius.thumb,");
    expect(image).toContain("piece: { borderRadius: radius.piece,");
    expect(image).toContain('importantForAccessibility={named ? "yes" : "no-hide-descendants"}');
    expect(image).toContain('contentFit = "cover"');
  });
});
