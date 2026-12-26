import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Build 11, troisième vague (croquis 17 « Trier, menu d'iOS » et 18 « Supprimer,
// alerte au centre », validés par le fondateur le 15 décembre 2026 : « des menus
// natifs d'iOS et des alertes au centre »). Pas de rendu ici (vitest.config.ts) :
// les règles pures sont appelées, les écrans lus comme du texte, et l'API
// d'@expo/ui utilisée est vérifiée dans le paquet installé (rien d'inventé).
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn() }));
vi.mock("../src/lib/auth-context", () => ({ useAuth: () => ({ session: null }) }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));

import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { eraseAlertText, eraseSheetText } from "../src/lib/history-erase";
import { SYSTEM_MENUS_MAX_SCALE_BEFORE_IOS_26, holdForNativeMenu, recentSearchMenuActions, systemMenusUsable } from "../src/lib/native-menus";
import { TOAST_NAVIGATION_GRACE_MS, toastOnNavigation } from "../src/lib/toast-placement";

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");
const EXPO_UI = dirname(createRequire(import.meta.url).resolve("@expo/ui/package.json"));
const expoUi = (path: string) => readFileSync(join(EXPO_UI, path), "utf8");

beforeEach(() => {
  setActiveLocale("fr");
});

describe("les briques d'@expo/ui utilisées existent dans le paquet installé", () => {
  it("swift-ui : Host, Menu, ContextMenu, RNHostView, Section, Toggle, Button ; modificateurs accessibilityLabel et menuOrder", () => {
    const index = expoUi("build/swift-ui/index.d.ts");
    for (const name of ["Host", "Menu", "ContextMenu", "RNHostView", "Section", "Toggle", "Button"]) expect(index).toContain(`'./${name}'`);
    const modifiers = expoUi("build/swift-ui/modifiers/index.d.ts");
    expect(modifiers).toMatch(/export declare const accessibilityLabel: \(label: string\)/);
    expect(modifiers).toContain("menuOrder");
    // Les propriétés passées : matchContents (par axe), ignoreSafeArea, isOn / onIsOnChange, role « destructive », systemImage.
    expect(expoUi("build/swift-ui/Host/index.d.ts")).toMatch(/matchContents\?: boolean \| \{\s*vertical\?: boolean;\s*horizontal\?: boolean;?\s*\}/);
    expect(expoUi("build/swift-ui/Host/index.d.ts")).toContain("ignoreSafeArea?: 'all' | 'container' | 'keyboard';");
    expect(expoUi("build/swift-ui/Toggle/index.d.ts")).toContain("onIsOnChange?: (isOn: boolean) => void;");
    expect(expoUi("build/swift-ui/Button/index.d.ts")).toContain("export type ButtonRole = 'default' | 'cancel' | 'destructive' | 'close';");
  });
});

// Point 72 des retours du build 12 (recette du lot 8) : sur iOS 18.6, dès AX1, le libellé dessiné par l'app dans un menu
// d'iOS disparaît (pastille « Pertinence », « Langue », « Apparence ») ; normal jusqu'à XXXL et sur iOS 26. Cause dans
// SwiftUI (fermé) : pas de correctif deviné ; la feuille de repli de l'app sert sur iOS 18 aux tailles d'accessibilité.
describe("point 72 : menu d'iOS ou feuille de l'app, selon la version d'iOS et la taille du texte", () => {
  // Tailles de React Native sur iOS (RCTAccessibilityManager.mm) : XXXL 1,353 ; AX1 1,786 ; AX5 3,571.
  const XXXL = 1.353;
  const AX1 = 1.786;
  const AX5 = 3.571;

  it("iOS 26 : le menu d'iOS à toutes les tailles (rien ne change)", () => {
    for (const scale of [0.823, 1, XXXL, AX1, AX5]) {
      expect(systemMenusUsable("ios", "26.5", scale), String(scale)).toBe(true);
      expect(systemMenusUsable("ios", "26.0", scale)).toBe(true);
      expect(systemMenusUsable("ios", 27, scale)).toBe(true);
    }
  });

  it("iOS 18 : le menu d'iOS jusqu'à XXXL (rien ne change) ; dès AX1, la feuille de l'app", () => {
    for (const scale of [0.823, 1, 1.118, XXXL]) expect(systemMenusUsable("ios", "18.6", scale), String(scale)).toBe(true);
    for (const scale of [AX1, 2.143, 2.643, 3.143, AX5]) expect(systemMenusUsable("ios", "18.6", scale), String(scale)).toBe(false);
    expect(systemMenusUsable("ios", "17.5", AX1)).toBe(false);
    // Le seuil : entre la plus grande taille ordinaire et AX1, celui des autres réglages d'accessibilité (lib/text-fit.ts).
    expect(SYSTEM_MENUS_MAX_SCALE_BEFORE_IOS_26).toBeGreaterThan(XXXL);
    expect(SYSTEM_MENUS_MAX_SCALE_BEFORE_IOS_26).toBeLessThan(AX1);
    expect(systemMenusUsable("ios", "18.6", SYSTEM_MENUS_MAX_SCALE_BEFORE_IOS_26)).toBe(false);
  });

  it("version illisible : prise pour une version d'avant iOS 26 (la feuille aux tailles d'accessibilité)", () => {
    expect(systemMenusUsable("ios", "", AX1)).toBe(false);
    expect(systemMenusUsable("ios", "inconnue", AX1)).toBe(false);
    expect(systemMenusUsable("ios", Number.NaN, 1)).toBe(true);
  });

  it("refusé : le menu d'iOS sur le site ou Android, quelle que soit la taille", () => {
    for (const os of ["web", "android"]) {
      expect(systemMenusUsable(os, "26.5", 1)).toBe(false);
      expect(systemMenusUsable(os, 34, AX1)).toBe(false);
    }
  });

  it("chaque écran qui monte un menu d'iOS choisit par useSystemMenus ; chaque enveloppe a le filet", () => {
    const hook = source("lib/use-system-menus.ts");
    expect(hook).toContain("const { fontScale } = useWindowDimensions();");
    expect(hook).toContain("return systemMenusUsable(Platform.OS, Platform.Version, fontScale);");
    // Les écrans : plus jamais Platform.OS seul pour choisir le menu d'iOS.
    const action = source("components/action-menu.tsx");
    expect(action).toContain("const native = useSystemMenus();");
    expect(action).toContain("const native = useSystemMenus() && actions.length > 0;");
    expect(action).not.toContain('Platform.OS === "ios"');
    const sort = source("components/result-sort-bar.tsx");
    expect(sort).toContain("const native = useSystemMenus();");
    expect(sort).not.toContain('Platform.OS === "ios"');
    expect(source("components/avatar-photo-flow.tsx")).toContain("const nativeMenu = useSystemMenus() && children !== undefined;");
    // Tout fichier qui monte une enveloppe d'@expo/ui passe par useSystemMenus.
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : [];
      });
    const users = walk(SRC).filter((path) => !/native-menu(\.ios)?\.tsx$/.test(path) && readFileSync(path, "utf8").includes('from "@/components/native-menu"'));
    expect(users.length).toBeGreaterThan(0);
    for (const path of users) expect(readFileSync(path, "utf8"), path).toContain("useSystemMenus()");
    // Le filet : les quatre enveloppes, en tête, avant SwiftUI.
    const ios = source("components/native-menu.ios.tsx");
    for (const name of ["NativeMenuButton", "NativeContextMenu", "NativeActionMenu", "NativeActionContextMenu"]) {
      const start = ios.indexOf(`export function ${name}`);
      const body = ios.slice(start, ios.indexOf("<Host", start));
      expect(body, name).toContain("const usable = useSystemMenus();\n  if (!usable) return children;");
    }
    expect(ios.match(/<Host /g)).toHaveLength(4);
  });

  // Relecture finale du lot 9 : iOS 18, feuille de repli ouverte à une taille d'accessibilité, puis la taille redescend
  // (Centre de contrôle) : le menu d'iOS reprend la place et la feuille disparaît ; son état « ouverte » restait vrai, et
  // elle se rouvrait seule au retour de la grande taille. Fermée pour de bon dès que le menu d'iOS reprend la place.
  it("la feuille de repli ne se rouvre jamais seule quand la taille du texte change, menu ouvert", () => {
    const action = source("components/action-menu.tsx");
    const menu = action.slice(action.indexOf("export function ActionMenu("), action.indexOf("export interface ContextMenuTriggerProps"));
    expect(menu).toMatch(/const native = useSystemMenus\(\);\n\s*const second = useSecondChoice\(actions\);\n(?:\s*\/\/[^\n]*\n)*\s*if \(native && open\) setOpen\(false\);\n\s*if \(actions\.length === 0\) return null;/);
    const context = action.slice(action.indexOf("export function ActionContextMenu("), action.indexOf("export function ActionSheet("));
    expect(context).toMatch(/const native = useSystemMenus\(\) && actions\.length > 0;\n\s*const second = useSecondChoice\(actions\);\n(?:\s*\/\/[^\n]*\n)*\s*if \(native && open\) setOpen\(false\);\n\s*const trigger = children\(/);
    const sort = source("components/result-sort-bar.tsx");
    const button = sort.slice(sort.indexOf("function SortMenuButton("));
    expect(button).toMatch(/const native = useSystemMenus\(\);\n(?:\s*\/\/[^\n]*\n)*\s*if \(native && open\) setOpen\(false\);\n\s*const close = \(\) => setOpen\(false\);/);
    // La feuille elle-même n'est montrée que hors du menu d'iOS (jamais les deux à la fois).
    expect(menu.indexOf("if (native) {")).toBeLessThan(menu.indexOf("<ActionSheet visible={open}"));
    expect(context.indexOf("if (native) {")).toBeLessThan(context.indexOf("<NativeActionContextMenu"));
    expect(context.indexOf("<NativeActionContextMenu")).toBeLessThan(context.indexOf("<ActionSheet visible={open}"));
    expect(button.indexOf("if (native) {")).toBeLessThan(button.indexOf("<Sheet ref={sheet} visible={open}"));
  });
});

describe("croquis 17 : le tri des résultats, menu déroulant d'iOS", () => {
  const bar = source("components/result-sort-bar.tsx");
  const ios = source("components/native-menu.ios.tsx");
  const other = source("components/native-menu.tsx");

  it("iPhone : le menu d'iOS accroché à la pastille, « Trier les résultats » en tête, la coche sur le tri en cours", () => {
    // Point 72 des retours du build 12 : la branche du menu d'iOS dépend de useSystemMenus (iPhone, sauf iOS 18 aux tailles
    // d'accessibilité), plus de Platform.OS seul.
    expect(bar).toContain("const native = useSystemMenus();");
    const branch = bar.slice(bar.indexOf("if (native) {"), bar.indexOf("return (\n    <>"));
    expect(branch).toContain("<NativeMenuButton");
    expect(branch).toContain("title={t.result.sortLabel}");
    expect(branch).toContain("label={label}");
    expect(branch).toContain("checked: option.value === view.sort");
    // Même règle que la feuille : le tri ne change que si le choix est nouveau.
    expect(branch).toContain("onSelect={(value) => { if (value !== view.sort) onChange({ ...view, sort: value }); }}");
    expect(branch).toContain('testID="sort-menu"');
    // Zone de 44 points, cachée à VoiceOver : le menu d'iOS est annoncé avec le nom `label`.
    expect(branch).toContain('<View style={styles.menuZone} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">');
    expect(bar).toContain('menuZone: { minHeight: size.touchTarget, justifyContent: "center" },');
    // Refusé : la feuille d'actions d'iOS (en bas de l'écran, pas accrochée au bouton).
    expect(bar).not.toContain("ActionSheetIOS");
  });

  it("le site garde la feuille (son groupe radio, Échap) ; rien d'@expo/ui hors de l'iPhone", () => {
    // Charte d'homogénéité (R1, 16 décembre 2026) : la feuille commune (components/sheet.tsx) sur le site et Android.
    expect(bar.indexOf("if (native) {")).toBeGreaterThan(-1);
    expect(bar.indexOf("if (native) {")).toBeLessThan(bar.indexOf("<Sheet ref={sheet} visible={open}"));
    expect(bar).toContain('accessibilityRole="radiogroup" accessibilityLabel={t.result.sortLabel}');
    expect(other).not.toMatch(/from "@expo\/ui/);
    expect(ios).toContain('from "@expo/ui/swift-ui";');
  });

  it("le menu : un Toggle par choix (la coche d'iOS), nom lu donné au menu, ordre fixe, accroché à la pastille de l'app", () => {
    expect(ios).toContain("<Toggle key={choice.value} label={choice.label} isOn={choice.checked} onIsOnChange={() => onSelect(choice.value)} />");
    expect(ios).toContain('modifiers={[accessibilityLabel(label), menuOrder("fixed")]}');
    expect(ios).toContain("<Menu label={<RNHostView matchContents>{children}</RNHostView>}");
    expect(ios).toContain("<Section title={title}>");
  });
});

describe("croquis 18 : appui long sur une recherche, menu d'iOS, puis alerte au centre", () => {
  // Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : « Appui long : Rouvrir · Garder ·
  // Envoyer · Supprimer ». « Garder » et « Envoyer » seulement quand l'écran les donne ; « Supprimer » avec le feu vert.
  it("le menu : « Rouvrir », « Garder », « Envoyer », puis « Supprimer » en rouge, en dernier (FR et EN)", () => {
    const noop = () => {};
    const full = recentSearchMenuActions({ open: noop, keep: noop, send: noop, erase: noop });
    expect(full.map(({ key, label, systemImage, destructive }) => ({ key, label, systemImage, destructive }))).toEqual([
      { key: "open", label: "Rouvrir", systemImage: "magnifyingglass", destructive: undefined },
      { key: "keep", label: "Garder", systemImage: "bookmark", destructive: undefined },
      { key: "send", label: "Envoyer", systemImage: "paperplane", destructive: undefined },
      { key: "erase", label: "Supprimer", systemImage: "trash", destructive: true },
    ]);
    // Rien de plus que ce qui est donné : hors de l'accueil, ou pièce déjà gardée, ou sans le feu vert.
    expect(recentSearchMenuActions({ open: noop }).map((action) => action.key)).toEqual(["open"]);
    expect(recentSearchMenuActions({ open: noop, send: noop, erase: noop }).map((action) => action.key)).toEqual(["open", "send", "erase"]);
    // Chaque action fait ce qu'on lui a donné (le menu ne détruit rien lui-même : « Supprimer » demande l'alerte).
    const pressed: string[] = [];
    const tracked = recentSearchMenuActions({ open: () => pressed.push("open"), keep: () => pressed.push("keep"), send: () => pressed.push("send"), erase: () => pressed.push("erase") });
    for (const action of tracked) action.onPress?.();
    expect(pressed).toEqual(["open", "keep", "send", "erase"]);
    setActiveLocale("en");
    expect(recentSearchMenuActions({ open: noop, keep: noop, send: noop, erase: noop }).map((action) => action.label)).toEqual(["Reopen", "Save", "Send", "Delete"]);
    expect(holdForNativeMenu()).toBeUndefined();
  });

  it("les cases de l'accueil et les lignes de la recherche : le menu commun (iOS sur l'iPhone, la feuille ailleurs) ; VoiceOver a les mêmes actions", () => {
    // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la case ou de la ligne, calculée
    // (lib/cell-width.ts), donnée au menu dès le premier rendu.
    for (const [path, width] of [
      ["components/recent-searches.tsx", "width={tileWidth}"],
      ["components/history-search-mode.tsx", "width={historyRowWidth(windowWidth)}"],
    ]) {
      const file = source(path);
      expect(file, path).toContain(`<ActionContextMenu actions={actions} ${width}>`);
      expect(file, path).toContain("{...menu}");
      expect(file, path).toMatch(/const actions = recentSearchMenuActions\(\{\s+open(?:: \(\) => open\(false\))?,/);
      expect(file, path).toContain("keep: pieceActions.keep && !owned ? () => pieceActions.keep?.(entry) : undefined,");
      expect(file, path).not.toContain("NativeContextMenu");
    }
    // ActionContextMenu donne l'appui long, le menu d'iOS et les actions de VoiceOver (components/action-menu.tsx).
    const menu = source("components/action-menu.tsx");
    expect(menu).toContain("accessibilityActions: menuAccessibilityActions(actions),");
    // La case soulevée n'emporte qu'elle-même : la colonne (largeur, écart, marge) passe à la vue autour du menu.
    const tile = source("components/recent-searches.tsx");
    // Charte d'homogénéité (R23, 16 décembre 2026) : l'appui commun (theme/pressed.ts), plus une opacité à part.
    expect(tile).toContain("style={({ pressed }) => [pressed ? pressedStyle : null]}");
    expect(tile).toMatch(/<View ref=\{cell\} collapsable=\{false\} style=\{cellStyle\}>\s*<ActionContextMenu/);
    // Le menu prend la largeur donnée par l'écran (calculée : point 41) et la hauteur de la case.
    const ios = source("components/native-menu.ios.tsx");
    expect(ios).toContain("<Host matchContents={{ vertical: true }} ignoreSafeArea=\"all\">");
    expect(ios).toContain("<RNHostView matchContents={{ vertical: true }}>{children}</RNHostView>");
    expect(ios).toContain('role={action.destructive ? "destructive" : undefined}');
  });

  it("l'alerte : le titre, une phrase courte ; « Supprimer » pour une recherche, « Effacer » pour tout", () => {
    expect(eraseAlertText("one", false)).toEqual({
      title: "Supprimer cette recherche ?",
      message: "Elle disparaît de « Récemment spottées » et de votre historique.",
      confirm: "Supprimer",
    });
    // Charte d'homogénéité (R3, 16 décembre 2026 ; glossaire) : le titre dit ce qui part, la ligne ce qui reste.
    expect(eraseAlertText("all", false)).toEqual({
      title: "Effacer tout l'historique ?",
      message: "Vos Envies et vos achats restent.",
      confirm: "Effacer",
    });
    // Plus courte que la feuille du site, qui garde ses deux phrases.
    expect(eraseAlertText("one", false).message.length).toBeLessThan(eraseSheetText("one", false).body.length / 2);
    setActiveLocale("en");
    // Glossaire : « Delete » une recherche, « Clear » tout l'historique (comme Safari).
    expect(eraseAlertText("one", false)).toEqual({ title: "Delete this search?", message: "It disappears from “Recently spotted” and from your history.", confirm: "Delete" });
    expect(eraseAlertText("all", false).confirm).toBe("Clear");
  });

  it("refusé : taire ce qui part aussi ; permis : la phrase seulement quand c'est vrai (recherche tapée, vidéos gardées)", () => {
    expect(eraseAlertText("all", false).message).not.toContain(fr.retrouverPieces.eraseAllWhileSearching);
    expect(eraseAlertText("all", true).message).toContain(fr.retrouverPieces.eraseAllWhileSearching);
    expect(eraseAlertText("one", true).message).not.toContain(fr.retrouverPieces.eraseAllWhileSearching);
    expect(eraseAlertText("one", false, true).message).toContain(fr.retrouverPieces.library.traces.eraseOneKept);
    expect(eraseAlertText("all", false, true).message).toContain(fr.retrouverPieces.library.traces.eraseAllKept);
    expect(eraseAlertText("all", false, false).message).not.toContain(fr.retrouverPieces.library.traces.eraseAllKept);
  });

  it("l'alerte au centre commune (iPhone, Android et site), posée une fois ; seul le bouton rouge efface", () => {
    // Charte d'homogénéité (R1 et R3, 16 décembre 2026) : plus de feuille faite à la main sur le site : la même question
    // au centre partout (lib/confirm.ts : « Annuler » et le verbe en rouge ; la boîte au centre de la page sur le site).
    const sheet = source("components/history-erase-sheet.tsx");
    const alert = sheet.slice(sheet.indexOf("export function HistoryEraseSheet("), sheet.indexOf("type HistoryEraseTarget"));
    expect(alert).toContain("const text = eraseAlertText(scope, searching, kept);");
    expect(alert).toContain("confirmDestructive({ title: text.title, message: text.message, confirmLabel: text.confirm, onConfirm, onCancel: onClose });");
    expect(alert.match(/onConfirm/g)).toHaveLength(2);
    expect(sheet).not.toMatch(/<Modal\b/);
    // Une seule fois, à l'arrivée : jamais une deuxième alerte quand l'écran se redessine.
    expect(alert).toMatch(/\n {2}\}, \[\]\);\n {2}return null;/);
    expect(alert).toContain("if (!active) return;");
    // Une nouvelle alerte pour chaque recherche demandée.
    expect(sheet).toContain('key={target.scope === "one" ? target.searchId : "all"}');
  });

  it("textes : mêmes clés dans le même ordre en FR et en EN, « vous » en français", () => {
    const keys = ["tileMenuOpen", "eraseOneConfirm", "eraseOneAlertBody", "eraseAllAlertBody"];
    const order = (catalog: Record<string, unknown>) => Object.keys(catalog).filter((key) => keys.includes(key));
    expect(order(fr.retrouverPieces)).toEqual(keys);
    expect(order(en.retrouverPieces)).toEqual(keys);
    expect(Object.keys(fr.retrouverPieces).indexOf("tileMenuOpen")).toBe(Object.keys(en.retrouverPieces).indexOf("tileMenuOpen"));
    expect(fr.retrouverPieces.eraseOneAlertBody).toContain("votre");
    expect(fr.retrouverPieces.eraseAllAlertBody).not.toMatch(/\btu\b|\bton\b|\btes\b/);
  });
});

describe("le message « Recherche supprimée. » ne suit pas sur l'écran suivant", () => {
  it("refusé : un message déjà là quand le membre change d'écran ; permis : celui que le même geste vient de montrer, une fois", () => {
    expect(toastOnNavigation(2000, false)).toBe("dismiss");
    expect(toastOnNavigation(TOAST_NAVIGATION_GRACE_MS + 1, false)).toBe("dismiss");
    expect(toastOnNavigation(20, false)).toBe("keep");
    expect(toastOnNavigation(TOAST_NAVIGATION_GRACE_MS, false)).toBe("keep");
    // Passé une fois sur l'écran d'arrivée : le changement suivant l'emporte.
    expect(toastOnNavigation(20, true)).toBe("dismiss");
    expect(toastOnNavigation(-5, false)).toBe("dismiss");
    expect(TOAST_NAVIGATION_GRACE_MS).toBeLessThanOrEqual(600);
  });

  it("branché sur le chemin de l'écran (onglets, pièce ouverte, retour), pour tous les messages", () => {
    const toast = source("lib/toast-context.tsx");
    expect(toast).toContain('import { useIsFocused, usePathname } from "expo-router";');
    expect(toast).toContain("shown.current = { id, at: Date.now(), carried: false };");
    expect(toast).toContain("if (toastOnNavigation(Date.now() - current.at, current.carried) === \"keep\") {");
    expect(toast).toContain("}, [pathname, opacity]);");
    expect(toast).toContain("if (hideTimer.current) clearTimeout(hideTimer.current);\n    Animated.timing(opacity, { toValue: 0, duration: LEAVE_FADE_MS, easing: easing.standard, useNativeDriver })");
    // Les gestes qui montrent un message puis changent d'écran gardent leur confirmation (montrée juste avant).
    expect(source("components/history-erase-sheet.tsx")).toMatch(/showToast\(eraseMessage\("one", result\)[^\n]*\n\s+if \(result === "done"\) onErased\(\);/);
  });
});
