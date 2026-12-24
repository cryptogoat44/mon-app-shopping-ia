import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isSlide, LIFT_MARGIN, liftedAbove, shownTabs, TAP_SLOP, tabIndexAt } from "../src/lib/tab-bar-gesture";
import { barBottom, barFrame, FLOATING_BAR, tabBarSpace } from "../src/lib/tab-bar-metrics";
import { BEND, barSurface, bendShift, PILL, PILL_FADE, PILL_SPRING, pillEdges, pillSprings, type Spring } from "../src/lib/tab-bar-motion";
import { darkPalette, lightPalette } from "../src/theme/tokens";

// Retours du build 2, lot « navigation » : la barre d'onglets maison où l'on
// glisse le doigt d'un onglet à l'autre, le léger glissement entre les
// écrans, et le profil qui défile en entier. Pas de rendu de composants ici
// (vitest.config.ts) : la logique du glissé est testée, les fichiers lus.
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const layout = read("app/(app)/(tabs)/_layout.tsx");
const bar = read("components/tab-bar.tsx");
const profile = read("app/(app)/(tabs)/profile/index.tsx");
const panel = read("components/wishlist-panel.tsx");

// Croquis 53, variante A (validé par le fondateur le 16 décembre 2026) : les cinq places sont Spotter, Fil, Messages,
// Activité, Profil ; Messages est la 3ᵉ, un onglet comme les autres (plus de « + » rond au milieu).

describe("le glissé sur la barre (logique pure)", () => {
  it("refusé : moins de 10 points de côté, c'est un toucher ; permis : 10 points ou plus, c'est un glissé", () => {
    expect(TAP_SLOP).toBe(10);
    expect(isSlide(0, 0)).toBe(false);
    expect(isSlide(9.5, 0)).toBe(false);
    expect(isSlide(-9, 0)).toBe(false);
    expect(isSlide(10, 0)).toBe(true);
    expect(isSlide(-24, 0)).toBe(true);
  });

  it("refusé : un pouce qui part vers le haut (ou le bas) en dérivant un peu de côté n'est pas un glissé ; permis : un glissé surtout de côté", () => {
    expect(isSlide(12, 40)).toBe(false);
    expect(isSlide(15, -150)).toBe(false);
    expect(isSlide(-12, 12)).toBe(false);
    expect(isSlide(12, 3)).toBe(true);
    expect(isSlide(-30, -20)).toBe(true);
  });

  it("refusé : doigt levé bien au-dessus de la barre, rien ne s'ouvre ; permis : levé sur la barre ou juste au-dessus", () => {
    expect(LIFT_MARGIN).toBe(24);
    // Haut de la rangée à 760 points.
    expect(liftedAbove(600, 760)).toBe(true);
    expect(liftedAbove(735, 760)).toBe(true);
    expect(liftedAbove(736, 760)).toBe(false);
    expect(liftedAbove(780, 760)).toBe(false);
  });

  it("l'onglet sous le doigt : cinq places égales, les bords comptent pour la place la plus proche", () => {
    expect(tabIndexAt(0, 375, 5)).toBe(0);
    expect(tabIndexAt(74, 375, 5)).toBe(0);
    expect(tabIndexAt(75, 375, 5)).toBe(1);
    expect(tabIndexAt(300, 375, 5)).toBe(4);
    expect(tabIndexAt(374.9, 375, 5)).toBe(4);
    expect(tabIndexAt(-30, 375, 5)).toBe(0);
    expect(tabIndexAt(900, 375, 5)).toBe(4);
    // Rangée pas encore mesurée : aucune erreur.
    expect(tabIndexAt(100, 0, 5)).toBe(0);
  });

  it("les places de la barre : les onglets montrés, dans leur ordre ; un onglet caché (Messages sans messagerie) n'a pas de place", () => {
    expect(shownTabs([false, false, false, false, false])).toEqual([0, 1, 2, 3, 4]);
    // Messages caché : quatre places, la barre se partage entre Spotter, Fil, Activité, Profil.
    expect(shownTabs([false, false, true, false, false])).toEqual([0, 1, 3, 4]);
    expect(shownTabs([])).toEqual([]);
    // Lever le doigt au milieu de la barre ouvre Messages (3ᵉ place de 5), plus rien n'y est sauté.
    expect(tabIndexAt(187, 375, 5)).toBe(2);
  });
});

describe("la barre maison (components/tab-bar.tsx)", () => {
  it("passée à Tabs, avec les onglets cachés ; croquis 53 : plus de « + » ni de place à menu, chaque place est un onglet", () => {
    expect(layout).toContain("tabBar={(props) => <TabBar {...props} hiddenRoutes={messagesShown ? NONE_HIDDEN : MESSAGES_HIDDEN} />}");
    expect(layout).toContain('const MESSAGES_HIDDEN = ["messages"] as const;');
    // Refusé : le « + » (son menu, son disque, son écouteur qui ouvrait la publication) dans la barre.
    expect(layout).not.toMatch(/PlusMenuButton|PublishDisk|name="publish"|tapOnlyRoutes|menuButtons|tabPress:/);
    expect(bar).not.toMatch(/menuButtons|tapOnly|slideTarget|PublishDisk|<Fragment\b/);
    expect(existsSync(join(__dirname, "../src/components/plus-menu.tsx"))).toBe(false);
    // Les places : les onglets montrés (lib/tab-bar-gesture.ts, shownTabs) ; la place ouverte, -1 sous un onglet caché.
    expect(bar).toContain("const slots = shownTabs(routes.map((route) => hiddenRoutes.includes(route.name)));");
    expect(bar).toContain("const slot = slots.indexOf(state.index);");
    // Le toucher passe par l'événement tabPress (le Fil, Messages… remontent leur liste au second toucher).
    expect(bar).toContain('nav.emit({ type: "tabPress", target: route.key, canPreventDefault: true })');
    expect(bar).toContain("if (!focused && !event.defaultPrevented) nav.navigate(route.name, route.params);");
    // Le glissé ouvre l'onglet sous le doigt, quel qu'il soit (rien à sauter).
    expect(bar).toContain("if (index !== latest.current.slot) openTab(index);");
  });

  it("un toucher reste aux boutons : seul un déplacement de côté prend la main", () => {
    expect(bar).toContain("onStartShouldSetPanResponder: () => false");
    expect(bar).toContain("onMoveShouldSetPanResponderCapture: (_event, gesture) => isSlide(gesture.dx, gesture.dy)");
    expect(bar).toContain("onMoveShouldSetPanResponder: (_event, gesture) => isSlide(gesture.dx, gesture.dy)");
    expect(bar).toContain("onPanResponderRelease: (_event, gesture) => finish(true, gesture.moveY),");
    expect(bar).toContain("if (releaseY !== undefined && liftedAbove(releaseY, measure.current.y)) return;");
  });

  it("site : refusé, le clic qui suit un glissé à la souris n'ouvre rien (ni le « + ») ; permis : un toucher ou Entrée hors glissé ouvre l'onglet", () => {
    expect(bar).toContain("slidUntil.current = Number.MAX_SAFE_INTEGER;");
    expect(bar).toContain("slidUntil.current = Date.now() + 300;");
    expect(bar).toMatch(/onPress=\{\(\) => \{\s*if \(Date\.now\(\) < slidUntil\.current\) return;\s*openTab\(index\);\s*\}\}/);
    // Au départ, aucun glissé : le premier appui passe.
    expect(bar).toContain("const slidUntil = useRef(0);");
  });

  it("VoiceOver : rôle d'avant (« bouton » sur iPhone, où « onglet » ne s'annonce pas ; « onglet » ailleurs), état choisi et libellés d'avant (dont « Activité, N non lus ») sur chaque bouton", () => {
    expect(bar).toContain('accessibilityRole={Platform.OS === "ios" ? "button" : "tab"}');
    expect(bar).not.toContain('accessibilityRole="tab"\n');
    expect(bar).toContain("accessibilityState={{ selected: focused }}");
    expect(bar).toContain("accessibilityLabel={options.tabBarAccessibilityLabel}");
    expect(bar).toContain('accessibilityRole="tablist"');
    expect(layout.match(/tabBarAccessibilityLabel:/g)).toHaveLength(5);
    // Croquis 30 (16 décembre 2026) : une baisse de prix pas encore vue se dit aussi, comme une nouveauté sur Profil.
    // Nouveau look (version 8) : elle est comptée dans le nombre, celui de la pastille (« Activité, 3 non lus »).
    expect(layout).toContain("const activityCount = unread + news.unseenDropsCount;");
    expect(layout).toContain("activityCount > 0 ? t.tabs.unread(t.notifications.title, activityCount) : t.notifications.title,");
    expect(layout).toContain("tabBarBadge: unreadBadge(activityCount) ?? undefined,");
    expect(layout).toContain("tabBarAccessibilityLabel: news.hasUnseen ? t.wishAlerts.newsTabLabel(t.tabs.profile) : t.tabs.profile,");
  });

  it("refusé : ni gesture-handler, ni reanimated, ni pager (rien n'est initialisé pour eux) ; permis : PanResponder et Animated", () => {
    for (const source of [bar, layout, read("lib/tab-bar-gesture.ts"), read("lib/tab-bar-motion.ts"), read("lib/use-reduce-motion.ts")]) {
      expect(source).not.toMatch(/react-native-gesture-handler|react-native-reanimated|react-native-worklets|react-native-pager-view|react-native-tab-view/);
    }
    expect(bar).toMatch(/import \{ Animated, PanResponder, [^}]*\} from "react-native";/);
    expect(bar).toContain("PanResponder.create(");
  });

  it("la vibration du glissé : à chaque nouvel onglet, jamais sur le site, et une erreur ne casse rien", () => {
    expect(bar).toContain('if (!first && Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});');
  });

  // Build 11 (décision du fondateur du 14 décembre 2026, croquis « Sous le pouce ») : le pouce qui se pose fait
  // vibrer légèrement et creuse la barre vers lui ; le doigt levé, elle reprend sa forme.
  it("sous le pouce : une légère vibration (jamais sur le site, une erreur ne casse rien) et la barre qui se creuse vers lui, puis reprend sa forme", () => {
    const shell = bar.slice(bar.indexOf("export function FloatingBarShell("), bar.indexOf("/** Pastille ronde, sans chiffre"));
    expect(shell).toContain('if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});');
    // Les touchers de la pilule elle-même, sans prendre la main : le glissé (PanResponder) et les boutons restent maîtres.
    expect(shell).toContain("onTouchStart={pressIn}");
    expect(shell).toContain("onTouchEnd={release}");
    expect(shell).toContain("onTouchCancel={release}");
    expect(shell).not.toMatch(/onStartShouldSetResponder|onMoveShouldSetResponder|onResponderGrant|PanResponder\.create/);
    // Le creux autour du pouce : échelle et décalage, animés nativement.
    expect(shell).toContain("bendOffset.setValue(bendShift(event.nativeEvent.pageX, frame));");
    expect(shell).toContain("{ translateX: Animated.multiply(bend, bendOffset) },");
    expect(shell).toContain("{ scaleX: bend.interpolate({ inputRange: [0, 1], outputRange: [1, BEND.scaleX] }) },");
    expect(shell).toContain("{ scaleY: bend.interpolate({ inputRange: [0, 1], outputRange: [1, BEND.scaleY] }) },");
    expect(shell).toContain("Animated.spring(bend, { toValue: 1, ...BEND.press, useNativeDriver }).start();");
    expect(shell).toContain("else Animated.spring(bend, { toValue: 0, ...BEND.release, useNativeDriver }).start();");
    expect(shell).toContain("transform: bendTransform,");
    // La pilule des résultats a la même (même FloatingBarShell) : aucune copie ailleurs.
    expect(read("components/result-tab-bar.tsx")).not.toMatch(/Haptics|bendShift/);
  });

  it("« Réduire les animations » : ni glissement d'écran, ni pastille qui glisse ou s'étire (un fondu), ni barre qui se creuse", () => {
    // Un fondu (comme la pastille et les feuilles), jamais un glissement (analyse « mouvement » du 16 décembre 2026).
    expect(layout).toContain('animation: reduceMotion ? "fade" : "shift",');
    expect(bar).toContain("const reduceMotion = useReduceMotion();");
    // La pastille : elle s'efface, se pose sous le nouvel onglet, réapparaît ; aucun ressort dans cette branche.
    const still = bar.slice(bar.indexOf("    if (still) {"), bar.indexOf("    // La goutte (croquis"));
    expect(still).toContain("Animated.timing(pillOpacity, { toValue: 0, duration: PILL_FADE.out, useNativeDriver }).start(({ finished }) => {");
    expect(still).toMatch(/if \(!finished\) return;\s*pillLead\.setValue\(to\.lead\);\s*pillTrail\.setValue\(to\.trail\);\s*pillAt\.current = to;\s*Animated\.timing\(pillOpacity, \{ toValue: 1, duration: PILL_FADE\.in, useNativeDriver \}\)\.start\(\);/);
    expect(still).toMatch(/\n      return;\n    \}\n$/);
    expect(still).not.toContain("Animated.spring(");
    // La barre : le pouce fait vibrer mais ne la creuse pas ; levé, elle est remise à plat sans ressort.
    const shell = bar.slice(bar.indexOf("export function FloatingBarShell("), bar.indexOf("/** Pastille ronde, sans chiffre"));
    expect(shell).toContain("const reduceMotion = useReduceMotion();");
    expect(shell).toMatch(/Haptics\.impactAsync[^\n]*\n\s*if \(reduceMotion\) return;\s*bendOffset\.setValue/);
    expect(shell).toContain("if (reduceMotion) bend.setValue(0);");
    expect(PILL_FADE).toEqual({ out: 90, in: 160 });
    const hook = read("lib/use-reduce-motion.ts");
    expect(hook).toContain("AccessibilityInfo.isReduceMotionEnabled()");
    expect(hook).toContain('AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion)');
  });

  // Retours du build 3 (point 5) : la barre flotte ; elle gère seule sa forme et sa hauteur (62 sur le site).
  it("refusé : la barre dans le flux, pleine largeur, réglée par l'écran ; permis : une pilule en position absolue, calée par barBottom et FLOATING_BAR", () => {
    expect(bar).toContain('position: "absolute",');
    expect(bar).toContain("bottom: barBottom(insets.bottom),");
    expect(bar).toContain('height: Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height,');
    expect(bar).toContain("const frame = barFrame(window.width, Math.max(insets.left, insets.right));");
    expect(bar).toContain("left: frame.left,");
    expect(bar).toContain("width: frame.width,");
    expect(layout).not.toContain("height: 62, paddingBottom: 8");
    expect(layout).not.toContain("tabBarStyle");
    expect(bar).not.toContain("focusedOptions.tabBarStyle");
    // L'ancienne hauteur pleine (49 + zone du bas) a disparu.
    expect(bar).not.toContain("BAR_HEIGHT + insets.bottom");
  });
});

describe("la barre flottante : les mesures (lib/tab-bar-metrics.ts)", () => {
  it("le bas de la pilule : 26 sur un iPhone à Face ID, 12 sans zone du bas ; refusé : jamais sous 12", () => {
    expect(FLOATING_BAR).toMatchObject({ height: 60, webHeight: 62, side: 16, maxWidth: 480, aboveHomeIndicator: 8, minBottom: 12, contentGap: 16 });
    expect(barBottom(34)).toBe(26);
    expect(barBottom(0)).toBe(12);
    expect(barBottom(16)).toBe(12);
    expect(barBottom(20)).toBe(12);
    expect(barBottom(21)).toBe(13);
    expect(barBottom(-5)).toBe(12);
    expect(barBottom(Number.NaN)).toBe(12);
  });

  it("l'espace sous les listes : bas de la pilule + hauteur + 16 d'air", () => {
    expect(tabBarSpace(34)).toBe(102);
    expect(tabBarSpace(0)).toBe(88);
    expect(tabBarSpace(0, 62)).toBe(90);
    expect(tabBarSpace(34, FLOATING_BAR.webHeight)).toBe(104);
  });

  it("la largeur : 16 de chaque côté, centrée ; refusé : plus de 480 sur un grand écran", () => {
    expect(barFrame(390, 0)).toEqual({ left: 16, width: 358 });
    expect(barFrame(320, 0)).toEqual({ left: 16, width: 288 });
    expect(barFrame(1440, 0)).toEqual({ left: 480, width: 480 });
    expect(barFrame(1440, 0).width).toBeLessThanOrEqual(480);
    // iPhone couché : la zone sûre des côtés s'ajoute aux 16.
    expect(barFrame(844, 47)).toEqual({ left: 182, width: 480 });
    expect(barFrame(600, 47)).toEqual({ left: 63, width: 474 });
    // Toujours centrée.
    for (const [width, side] of [[390, 0], [430, 0], [1440, 0], [600, 47]] as const) {
      const frame = barFrame(width, side);
      expect(frame.left * 2 + frame.width).toBe(width);
    }
    // Fenêtre pas encore mesurée : aucune largeur négative.
    expect(barFrame(0, 0)).toEqual({ left: 0, width: 0 });
  });
});

describe("la barre flottante : la pilule (components/tab-bar.tsx)", () => {
  it("fond très légèrement translucide (jeton barre), plein avec « Réduire la transparence » ; bouts arrondis, filet tout autour", () => {
    expect(bar).toContain("backgroundColor: color.barre,");
    expect(bar).toContain("const reduceTransparency = useReduceTransparency();");
    expect(bar).toContain("reduceTransparency ? styles.barSolid : null,");
    expect(bar).toContain("barSolid: { backgroundColor: color.surface },");
    expect(bar).toContain("borderRadius: radius.full,");
    expect(bar).toContain("borderWidth: StyleSheet.hairlineWidth,");
    expect(bar).not.toContain("borderTopWidth");
    // Refusé : overflow hidden (iOS couperait l'ombre) ; l'ombre en clair seulement.
    expect(bar).not.toContain('overflow: "hidden"');
    expect(bar).toContain('...(getActiveScheme() === "light"');
  });

  // Build 11 (décision du fondateur du 14 décembre 2026, croquis « Barre en verre » clair et sombre, et « Transparence
  // et mouvements réduits ») : le verre d'iOS 26 quand l'iPhone l'a, le fond d'aujourd'hui sinon.
  it("le verre : seulement sur un iPhone qui l'a et sans « Réduire la transparence » ; refusé : le verre au thème du téléphone ; permis : le fond d'aujourd'hui partout ailleurs", () => {
    // Le choix, en logique pure : le réglage d'accessibilité l'emporte toujours.
    expect(barSurface(true, false)).toBe("glass");
    expect(barSurface(false, false)).toBe("translucent");
    expect(barSurface(true, true)).toBe("solid");
    expect(barSurface(false, true)).toBe("solid");
    // Lu une fois, iPhone seulement (le site et Android n'ont pas de verre), sans planter si le module natif manque.
    expect(bar).toContain('import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";');
    expect(bar).toMatch(/function liquidGlassAvailable\(\): boolean \{\s*if \(Platform\.OS !== "ios"\) return false;\s*try \{\s*return isLiquidGlassAvailable\(\) && isGlassEffectAPIAvailable\(\);\s*\} catch \{\s*return false;\s*\}\s*\}/);
    expect(bar).toContain("const glass = barSurface(LIQUID_GLASS, reduceTransparency) === \"glass\";");
    // Le verre au thème de l'app (son propre réglage clair / sombre), jamais celui du téléphone.
    expect(bar).toContain('<GlassView pointerEvents="none" style={styles.glass} glassEffectStyle="regular" tintColor={color.barreVerre} colorScheme={getActiveScheme()} />');
    expect(bar).not.toMatch(/colorScheme="auto"|colorScheme=\{"auto"\}/);
    expect(bar.match(/<GlassView\b/g)).toHaveLength(1);
    // Dessiné seulement dans la branche du verre ; ailleurs, la pilule d'aujourd'hui (94 %, pleine avec le réglage).
    expect(bar).toMatch(/\{glass \? \(\s*<>\s*\{\/\*[^]*?\*\/\}\s*<GlassView /);
    expect(bar).toContain("glass ? styles.barGlass : null,");
    expect(bar).toContain("reduceTransparency ? styles.barSolid : null,");
    // Sur le verre : pas de fond qui le couvrirait, une ombre tracée d'après la forme, le même filet tout autour.
    expect(bar).toContain('barGlass: { backgroundColor: "transparent", shadowOpacity: 0, boxShadow: [{ offsetX: 0, offsetY: 10, blurRadius: 30, color: color.barreOmbre }] },');
    // Le bord du haut 1 point plus clair, qui suit les bouts ronds ; le verre dans le filet, aux bouts exacts.
    expect(bar).toContain("boxShadow: [{ inset: true, offsetX: 0, offsetY: 1, blurRadius: 0, color: color.barreReflet }],");
    expect(bar).toContain('<View pointerEvents="none" style={styles.glassEdge} />');
    expect(bar).toContain("const GLASS_RADIUS = (FLOATING_BAR.height - 2 * StyleSheet.hairlineWidth) / 2;");
    expect(bar).toContain('glass: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderRadius: GLASS_RADIUS },');
    // Le verre ne fond jamais à 0 (le verre natif cesserait de se dessiner) : seule la pastille a une opacité animée.
    const shell = bar.slice(bar.indexOf("export function FloatingBarShell("), bar.indexOf("/** Pastille ronde, sans chiffre"));
    expect(shell).not.toMatch(/opacity/);
  });

  it("refusé : une vue pleine largeur qui avalerait les touchers à côté de la pilule ; permis : la pilule seule (le verre et son bord ne la débordent pas)", () => {
    const render = bar.slice(bar.indexOf("export function FloatingBarShell("), bar.indexOf("const styles = themedStyles("));
    expect(render).toContain("<Animated.View\n      onTouchStart={pressIn}");
    expect(render).not.toMatch(/StyleSheet\.absoluteFill|width: "100%"|right: 0/);
    expect(bar).not.toContain("BottomTabBarHeightCallbackContext");
    // Le verre et son bord, posés dans la pilule, ne prennent aucun toucher.
    expect(render.match(/pointerEvents="none"/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it("refusé : un libellé affiché sous l'icône ; permis : le nom de l'onglet pour VoiceOver et la loupe du grand texte", () => {
    // Un seul texte dans la barre : le nombre de non lus dans la pastille de Messages (croquis 53), jamais un libellé.
    expect(bar.match(/<Text\b/g)).toHaveLength(1);
    expect(bar).toContain("<Text style={styles.countText} allowFontScaling={false} numberOfLines={1} accessible={false}>");
    expect(bar).not.toContain("tabBarLabelStyle");
    expect(layout).not.toContain("tabBarLabelStyle");
    expect(bar).toContain("accessibilityLabel={options.tabBarAccessibilityLabel}");
    expect(bar).toContain("accessibilityLargeContentTitle={title}");
    expect(bar).toContain("accessibilityShowsLargeContentViewer");
    expect(layout.match(/tabBarAccessibilityLabel:/g)).toHaveLength(5);
    // Chaque onglet prend toute la hauteur de la pilule (60) : bien plus que 44.
    expect(bar).toContain('item: { flex: 1, alignItems: "center", justifyContent: "center" },');
  });

  it("la pastille de l'onglet ouvert : 56 × 44, discrète, toujours là hors glissé ; refusé : effacée à la fin d'un glissé ; jamais sur le « + »", () => {
    // 56 × 44 au repos, jamais plus large qu'une place, centrée dans sa place.
    expect(PILL).toEqual({ width: 56, height: 44, stretchedHeight: 40 });
    // iPhone de 390 points : rangée de 346 (358 moins 6 de chaque côté), places de 69,2.
    const first = pillEdges(0, 346, 5);
    expect(first.lead).toBeCloseTo(6.6, 6);
    expect(first.trail).toBeCloseTo(62.6, 6);
    const fourth = pillEdges(3, 346, 5);
    expect(fourth.lead).toBeCloseTo(214.2, 6);
    expect(fourth.trail - fourth.lead).toBeCloseTo(56, 6);
    const narrow = pillEdges(1, 250, 5);
    expect(narrow.trail - narrow.lead).toBe(50);
    expect(narrow.lead).toBe(50);
    // Rangée pas encore mesurée : aucune largeur négative.
    expect(pillEdges(2, 0, 5)).toEqual({ lead: 0, trail: 0 });
    expect(pillEdges(2, Number.NaN, 5)).toEqual({ lead: 0, trail: 0 });
    // Couleur du filet, pleine (contraste vérifié plus bas) ; des bouts toujours ronds.
    expect(bar).toContain("pillCap: { width: PILL.height, height: PILL.height, borderRadius: radius.full, backgroundColor: color.filet },");
    expect(bar).toContain("pillMiddle: { width: PILL.height, height: PILL.height, backgroundColor: color.filet },");
    // Posée derrière l'onglet ouvert (sa place dans la barre), puis elle le suit ; effacée sous un onglet caché.
    expect(bar).toMatch(/placePill\(Math\.max\(slot, 0\)\);\s*pillOpacity\.setValue\(slot < 0 \? 0 : 1\);/);
    expect(bar).toMatch(/\}, \[slot, rowWidth, count, pillLead, pillTrail, pillOpacity\]\);/);
    expect(bar).toContain("    showPill(slot);\n");
    // Fin du glissé : elle revient derrière l'onglet ouvert au lieu de s'effacer.
    const finish = bar.slice(bar.indexOf("  function finish("), bar.indexOf("  const responder = useRef("));
    expect(finish).toContain("showPill(latest.current.slot);");
    expect(finish).not.toContain("toValue: 0");
    expect(finish).not.toContain("pillOpacity.setValue(0)");
    // Un onglet caché, ouvert par son adresse, n'a pas de place : la pastille s'efface là où elle est.
    expect(bar).toMatch(/if \(index < 0\) \{\s*Animated\.timing\(pillOpacity, \{ toValue: 0, duration: PILL_GLIDE_FADE_MS, useNativeDriver \}\)\.start\(\);\s*return;\s*\}/);
  });

  // Build 11 (décision du fondateur du 14 décembre 2026, croquis « Sous le pouce ») : en changeant d'onglet, la
  // pastille s'étire comme une goutte vers le nouvel onglet puis s'y resserre, en 0,35 s environ.
  describe("la goutte : la pastille s'étire vers le nouvel onglet puis s'y resserre", () => {
    // Le ressort de React Native Animated (oscillateur amorti), de 0 vers 1 : position au temps t (secondes).
    const at = ({ stiffness: k, damping: c, mass: m }: Spring, t: number) => {
      const zeta = c / (2 * Math.sqrt(k * m));
      const w0 = Math.sqrt(k / m);
      if (zeta < 1) {
        const wd = w0 * Math.sqrt(1 - zeta * zeta);
        return 1 - Math.exp(-zeta * w0 * t) * (((zeta * w0) / wd) * Math.sin(wd * t) + Math.cos(wd * t));
      }
      return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
    };
    // Dernier instant où le ressort est encore à plus de 2 % de son arrivée.
    const settled = (spring: Spring) => {
      let last = 0;
      for (let t = 0; t < 2; t += 0.001) if (Math.abs(1 - at(spring, t)) > 0.02) last = t;
      return last;
    };
    // De « Fil » (place 1) à « Activité » (place 3) sur un iPhone de 390 points.
    const from = pillEdges(1, 346, 5);
    const to = pillEdges(3, 346, 5);
    const springs = pillSprings(from, to);
    const widthAt = (t: number) => {
      const lead = from.lead + (to.lead - from.lead) * at(springs.lead, t);
      const trail = from.trail + (to.trail - from.trail) * at(springs.trail, t);
      return trail - lead;
    };

    it("le bord du côté où elle va part devant (ressort ferme), l'autre suit (ressort doux) ; refusé : un seul ressort, qui la déplacerait sans l'étirer", () => {
      expect(PILL_SPRING.front.stiffness).toBeGreaterThan(PILL_SPRING.back.stiffness * 2);
      // Vers la droite, le bord droit devant ; vers la gauche, le bord gauche.
      expect(springs).toEqual({ lead: PILL_SPRING.back, trail: PILL_SPRING.front });
      expect(pillSprings(to, from)).toEqual({ lead: PILL_SPRING.front, trail: PILL_SPRING.back });
      // Le composant les prend tels quels, tous les deux, animés nativement.
      expect(bar).toContain("const springs = pillSprings(from, to);");
      expect(bar).toContain("Animated.spring(pillLead, { toValue: to.lead, ...springs.lead, useNativeDriver }),");
      expect(bar).toContain("Animated.spring(pillTrail, { toValue: to.trail, ...springs.trail, useNativeDriver }),");
      expect(bar).not.toMatch(/speed: 28, bounciness: 4/);
    });

    it("elle s'étire au moins du double de sa largeur, sans jamais rétrécir ni se retourner, et tout est posé en 0,35 s environ", () => {
      let widest = 0;
      for (let t = 0; t <= 1; t += 0.001) {
        const width = widthAt(t);
        widest = Math.max(widest, width);
        expect(width, `t = ${t.toFixed(3)}`).toBeGreaterThan(PILL.width - 0.5);
      }
      expect(widest).toBeGreaterThan(2 * PILL.width);
      // Le bord de devant dépasse à peine son arrivée (une goutte, pas un rebond).
      expect(settled(PILL_SPRING.front)).toBeLessThan(0.25);
      expect(settled(PILL_SPRING.back)).toBeGreaterThan(0.3);
      expect(settled(PILL_SPRING.back)).toBeLessThan(0.4);
      // À 0,35 s, elle a presque retrouvé ses 56 points ; à 0,5 s, c'est fini.
      expect(widthAt(0.35) - PILL.width).toBeLessThan(4);
      expect(widthAt(0.5) - PILL.width).toBeLessThan(0.5);
    });

    it("dessinée en trois morceaux (deux bouts ronds, un milieu qui s'allonge), qui s'amincit un peu étirée ; refusé : une pastille d'un bloc étirée (bouts ovales)", () => {
      const pill = bar.slice(bar.indexOf("/** La pastille discrète derrière l'onglet ouvert"), bar.indexOf("/** Un bouton d'onglet"));
      expect(pill).toContain("export function TabBarPill({ lead, trail, opacity }:");
      expect(pill).toContain("leadCap: Animated.add(lead, 0),");
      expect(pill).toContain("middle: Animated.add(Animated.multiply(Animated.add(lead, trail), 0.5), -1.5 * PILL.height),");
      expect(pill).toContain('stretch: width.interpolate({ inputRange: [PILL.height, 2 * PILL.height], outputRange: [0, 1], extrapolateLeft: "clamp" }),');
      expect(pill).toContain("trailCap: Animated.add(trail, -3 * PILL.height),");
      expect(pill).toContain('thin: width.interpolate({ inputRange: [PILL.width, 2 * PILL.width], outputRange: [1, PILL.stretchedHeight / PILL.height], extrapolate: "clamp" }),');
      expect(pill.match(/<Animated\.View style=\{\[styles\.pillCap, /g)).toHaveLength(2);
      expect(pill).toContain("<Animated.View style={[styles.pillMiddle, { transform: [{ translateX: shape.middle }, { scaleX: shape.stretch }] }]} />");
      // Rien que des déplacements et des échelles (l'animation reste native) : aucune largeur animée.
      expect(pill).not.toMatch(/\bwidth: (lead|trail|shape)/);
      expect(PILL.stretchedHeight / PILL.height).toBeCloseTo(0.909, 3);
      // Le glissé la pose d'abord sous le doigt, puis elle s'étire d'onglet en onglet.
      expect(bar).toContain("if (first) placePill(index);");
      // Sa largeur reste celle de la mise en page, même mesurée pendant que la barre est creusée sous le pouce.
      expect(bar).toContain("if (width > 0) measure.current = { ...measure.current, x, y };");
    });
  });

  describe("sous le pouce : la barre se creuse vers lui (logique pure)", () => {
    it("environ 4 % en hauteur, 1,5 % en largeur ; vite à l'appui, ressort souple au lever", () => {
      expect(BEND.scaleX).toBe(0.985);
      expect(BEND.scaleY).toBe(0.96);
      // À l'appui, sans rebond (amortissement critique) ; au lever, un peu de souplesse.
      expect(BEND.press.damping).toBeGreaterThanOrEqual(2 * Math.sqrt(BEND.press.stiffness * BEND.press.mass) - 0.5);
      expect(BEND.release.damping).toBeLessThan(2 * Math.sqrt(BEND.release.stiffness * BEND.release.mass));
    });

    it("le point sous le pouce ne bouge pas ; un pouce au centre ne décale rien ; hors de la barre, son bord", () => {
      const frame = { left: 16, width: 358 };
      // Pouce sur « Activité » (x = 264 dans la fenêtre) : le décalage garde ce point fixe pendant que la barre rétrécit.
      const shift = bendShift(264, frame);
      const center = frame.left + frame.width / 2;
      expect(center + (264 - center) * BEND.scaleX + shift).toBeCloseTo(264, 6);
      expect(bendShift(center, frame)).toBe(0);
      expect(bendShift(-40, frame)).toBeCloseTo(-179 * (1 - BEND.scaleX), 6);
      expect(bendShift(900, frame)).toBeCloseTo(179 * (1 - BEND.scaleX), 6);
      // Rien de mesuré : aucun décalage.
      expect(bendShift(100, { left: 0, width: 0 })).toBe(0);
      expect(bendShift(Number.NaN, frame)).toBe(0);
    });
  });

  it("Messages, la 3ᵉ place (croquis 53) : la bulle à la taille des autres icônes, le compteur de non lus dans la pastille du croquis 21", () => {
    const tab = layout.slice(layout.indexOf('name="messages"'), layout.indexOf('name="activite"'));
    expect(tab).toContain("<MessagesIcon size={TAB_ICON_SIZE} strokeWidth={TAB_ICON_STROKE} tint={String(tint)} filled={focused} />");
    expect(layout).toContain("const TAB_ICON_SIZE = 24;");
    // Nouveau look (version 6) : le trait de 1,5 de toute la famille d'icônes à 24 points.
    expect(layout).toContain("const TAB_ICON_STROKE = 1.5;");
    // Le compteur : 20 pt, cerclé du fond de la barre. Nouveau look (version 8) : l'ivoire qui tourne au bronze de tout ce
    // qui signale du nouveau (components/notice-fill.tsx), le chiffre presque noir ; Activité et Profil ont la même pastille.
    const count = bar.slice(bar.indexOf("  count: {"), bar.indexOf("  countText:"));
    expect(count).toContain("minWidth: 20,");
    expect(count).toContain("height: 20,");
    expect(count).toContain("borderColor: color.surface,");
    expect(count).toContain("backgroundColor: color.avisBronze,");
    expect(bar).toMatch(/style=\{styles\.count\}>\s*<NoticeFill \/>\s*<Text style=\{styles\.countText\}/);
    expect(bar).toContain("countText: { fontSize: font.label, lineHeight: 16, fontWeight: weight.semibold, color: color.surAvis },");
  });

  it("« Réduire la transparence » : lu et suivi en direct, iPhone seulement (le site n'a pas cette fonction)", () => {
    const hook = read("lib/use-reduce-transparency.ts");
    expect(hook).toContain('if (Platform.OS !== "ios") return;');
    expect(hook).toContain("AccessibilityInfo.isReduceTransparencyEnabled()");
    expect(hook).toContain('AccessibilityInfo.addEventListener("reduceTransparencyChanged", setReduceTransparency)');
    expect(hook).toContain("subscription?.remove();");
    expect(hook).toContain(".catch(() => {});");
  });

  it("le jeton barre : la surface à 95 % dans les deux thèmes", () => {
    expect(lightPalette.barre).toBe("rgba(255, 255, 254, 0.95)");
    expect(darkPalette.barre).toBe("rgba(26, 26, 25, 0.95)");
    for (const palette of [lightPalette, darkPalette]) {
      const [r, g, b, a] = palette.barre.match(/[\d.]+/g)!.map(Number);
      const hex = `#${[r, g, b].map((c) => c!.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
      expect(hex).toBe(palette.surface.toUpperCase());
      expect(a).toBe(0.95);
    }
  });

  // Build 11 : la teinte posée sur le verre, son bord du haut plus clair, son ombre ; dans les deux thèmes.
  it("les jetons du verre : la surface à 80 % pour la teinte (refusé : moins de 0,79, une icône grise perdrait 3:1 sur une photo noire), un bord plus clair, une ombre", () => {
    expect(lightPalette.barreVerre).toBe("rgba(255, 255, 255, 0.8)");
    expect(darkPalette.barreVerre).toBe("rgba(26, 26, 25, 0.8)");
    for (const palette of [lightPalette, darkPalette]) {
      const [r, g, b, a] = palette.barreVerre.match(/[\d.]+/g)!.map(Number);
      // La surface, à un point près sur 255 (le blanc du verre et l'ivoire #FFFFFE de la surface).
      const surface = [1, 3, 5].map((at) => parseInt(palette.surface.slice(at, at + 2), 16));
      [r!, g!, b!].forEach((c, i) => expect(Math.abs(c - surface[i]!)).toBeLessThanOrEqual(1));
      expect(a).toBeGreaterThanOrEqual(0.79);
      expect(a).toBeLessThanOrEqual(0.94);
    }
    expect(lightPalette.barreReflet).toBe("rgba(255, 255, 255, 0.95)");
    expect(darkPalette.barreReflet).toBe("rgba(244, 242, 238, 0.2)");
    // Nouveau look (version 6) : la barre flotte à peine.
    expect(lightPalette.barreOmbre).toBe("rgba(20, 19, 18, 0.05)");
    expect(darkPalette.barreOmbre).toBe("rgba(0, 0, 0, 0.25)");
  });

  it("les icônes restent lisibles sur la pilule, même avec une photo blanche ou noire dessous (3:1 au moins)", () => {
    const channel = (c: number) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const lum = ([r, g, b]: number[]) => 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const ratio = (a: number[], b: number[]) => {
      const [high, low] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (high! + 0.05) / (low! + 0.05);
    };
    for (const palette of [lightPalette, darkPalette]) {
      // Build 11 : le fond d'aujourd'hui, et la teinte du verre comptée seule sur la photo, sans rien attendre du
      // verre lui-même (son rendu exact n'est visible que sur l'iPhone).
      for (const fond of [palette.barre, palette.barreVerre]) {
        const [r, g, b, a] = fond.match(/[\d.]+/g)!.map(Number);
        for (const below of [[255, 255, 255], [0, 0, 0]]) {
          const ground = [r!, g!, b!].map((c, i) => c * a! + below[i]! * (1 - a!));
          for (const icon of [palette.encre, palette.acier]) expect(ratio(rgb(icon), ground), `${icon} sur ${fond}`).toBeGreaterThanOrEqual(3);
          // La pastille (filet, pleine) sous l'icône ouverte (encre) : toujours lisible.
          expect(ratio(rgb(palette.encre), rgb(palette.filet))).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
});

describe("la barre flottante : le contenu passe dessous et garde la place en bas", () => {
  const tabs = {
    spotter: read("app/(app)/(tabs)/index.tsx"),
    fil: read("app/(app)/(tabs)/feed/index.tsx"),
    // Croquis 53 (16 décembre 2026) : la liste des conversations est la racine de l'onglet Messages.
    messages: read("app/(app)/(tabs)/messages.tsx"),
    profil: profile,
    activite: read("app/(app)/(tabs)/activite.tsx"),
  };

  it("refusé : le bord du bas de la zone sûre (la liste s'arrêterait au-dessus) ; permis : haut, gauche et droite seulement", () => {
    for (const [name, source] of Object.entries(tabs)) {
      const screens = source.match(/<SafeAreaView\b[^>]*>/g) ?? [];
      expect(screens.length, name).toBeGreaterThan(0);
      for (const screen of screens) expect(screen, name).toContain('edges={["top", "left", "right"]}');
      expect(source, name).toContain("const tabBarSpace = useTabBarSpace();");
    }
  });

  it("chaque liste qui défile garde l'espace de la barre en bas, barre de défilement comprise ; refusé : l'ancien space.xxl seul", () => {
    const lists = (source: string) => source.split(/\n\s*<(?:FlatList|ScrollView)\b/).slice(1).map((part) => part.slice(0, part.indexOf(">\n") + 1));
    const counts: Record<string, number> = {};
    for (const [name, source] of Object.entries(tabs)) {
      const found = lists(source);
      counts[name] = found.length;
      for (const list of found) {
        expect(list, name).toMatch(/paddingBottom: tabBarSpace|bottomSpace\]|contentContainerStyle=\{bottomSpace\}/);
        expect(list, name).toContain("scrollIndicatorInsets={{ bottom: tabBarSpace }}");
      }
    }
    // Spotter (la grille), Fil (abonnements et « Pour vous »), Messages (la liste), Profil (Vault, Lifestyle ; retours du
    // build 11, point 9 : plus de liste à part pendant le chargement), Activité.
    expect(counts).toEqual({ spotter: 1, fil: 2, messages: 1, profil: 2, activite: 1 });
    expect(profile).toContain("<WishlistPanel news={news} header={profileHeader(false)} bottomSpace={tabBarSpace} scrollRef={wishlistList} />");
    // Envies : la grille (croquis 40, 16 décembre 2026 : « Reçues » est la puce d'Enregistrements, un écran de la pile).
    expect(panel).toContain("bottomSpace !== undefined ? { paddingBottom: bottomSpace } : null]}");
    expect(panel.match(/scrollIndicatorInsets=\{bottomSpace !== undefined \? \{ bottom: bottomSpace \} : undefined\}/g)).toHaveLength(1);
    // Plus de 48 en bas sous la grille de l'accueil ni sous l'activité (remplacés par l'espace de la barre).
    expect(tabs.spotter).not.toMatch(/content: \{[^}]*paddingBottom: space\.xxl/);
    expect(tabs.activite).not.toMatch(/content: \{[^}]*paddingBottom: space\.xxl/);
  });

  it("le même calcul que la pilule (62 sur le site)", () => {
    const hook = read("lib/use-tab-bar-space.ts");
    expect(hook).toContain('return tabBarSpace(insets.bottom, Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height);');
  });

  it("le bandeau d'annonces : 16 points au-dessus de la pilule ; refusé : les 72 fixes d'avant", () => {
    const banner = read("components/notice-banner.tsx");
    expect(banner).not.toContain("TAB_BAR_CLEARANCE");
    // Charte d'homogénéité (R10, 16 décembre 2026) : la place des messages courts (lib/toast-placement.ts), le même calcul
    // que la pilule (16 pt au-dessus), au-dessus du clavier s'il est ouvert ; jamais empilé avec un message court.
    expect(banner).toContain("const bottom = toastBottom({");
    expect(banner).toContain('barHeight: Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height,');
    expect(banner).toContain("const keepClear = useToastKeepClear();");
  });
});

describe("le profil défile en entier (son propre profil)", () => {
  const fixedPart = profile.slice(profile.indexOf('<SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>'), profile.indexOf("{segment === \"wishlist\" ? ("));

  it("rien de fixe au-dessus des listes : la barre du haut (@pseudo, réglages) défile aussi, en tête de l'en-tête du profil", () => {
    // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026 : la roue « au-dessus des écritures », comme sur
    // Spotter) : la barre commune des racines d'onglet (R11) est la première chose de l'en-tête qui défile ; refusé :
    // une barre fixe au-dessus de la liste (la roue de « tirer pour rafraîchir » tournait sous le @pseudo).
    expect(fixedPart).not.toContain("<TabRootHeader");
    for (const part of ["styles.head", "styles.stats", "styles.seg", "<Avatar"]) expect(fixedPart).not.toContain(part);
    const header = profile.slice(profile.indexOf("const profileHeader = (inset: boolean) => ("), profile.indexOf("<View style={styles.head}>"));
    expect(header).toContain("<TabRootHeader");
    expect(header).toContain('router.push("/settings")');
    expect(header).not.toContain("scrolled=");
  });

  it("l'en-tête est en tête du contenu de chaque onglet, chargement compris", () => {
    expect(profile).toContain("const profileHeader = (inset: boolean) => (");
    // Envies, Vault, Lifestyle (retours du build 11, point 9 : le chargement se fait dans la liste de l'onglet ouvert).
    expect(profile.match(/profileHeader\(/g)).toHaveLength(3);
    expect(profile).toContain("<WishlistPanel news={news} header={profileHeader(false)} bottomSpace={tabBarSpace} scrollRef={wishlistList} />");
    expect(profile).toMatch(/ListHeaderComponent=\{\s*<>\s*\{profileHeader\(!\(vaultError \|\| isEmptyVault\)\)\}/);
    // Point 18 (retours sur le build 11) : les deux barres de défilement cachées, juste avant l'en-tête.
    expect(profile).toMatch(/refreshControl=\{<AppRefreshControl[^\n]*\/>\}\s*showsVerticalScrollIndicator=\{false\}\s*showsHorizontalScrollIndicator=\{false\}\s*>\s*\{profileHeader\(false\)\}/);
    // Envies : tout en haut de la liste, avant l'entrée d'Enregistrements (croquis 40, à la place de « Mes envies | Reçues »).
    const header = panel.slice(panel.indexOf("  const header = ("), panel.indexOf("  function wishCell("));
    expect(panel.indexOf("  function wishCell(")).toBeGreaterThan(panel.indexOf("  const header = ("));
    expect(header.indexOf("{profileHeader ?")).toBeGreaterThan(-1);
    expect(header.indexOf("{profileHeader ?")).toBeLessThan(header.indexOf('testID: "entree-enregistrements"'));
  });

  it("aucune fonction ne disparaît : tirer pour rafraîchir et le chargement par pages restent dans chaque onglet", () => {
    // Charte d'homogénéité (R24) : le « tirer pour rafraîchir » commun, aux couleurs du thème.
    // Retours du build 11 (point 9) : la même roue tourne aussi pendant le premier chargement (`loading`).
    expect(profile.match(/<AppRefreshControl refreshing=\{refreshing\} loading=\{loading\} onRefresh=\{handleRefresh\} \/>/g)).toHaveLength(2);
    // Build 11 (erreurs) : la suite d'un échec ne se relance qu'avec « Réessayer » (handleLoadMoreVault(true)).
    expect(profile).toContain("onEndReached={() => void handleLoadMoreVault()}");
    // Charte d'homogénéité (R24) : le « tirer pour rafraîchir » commun, aux couleurs du thème.
    expect(panel).toContain("refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}");
    expect(panel).toContain("onEndReached={handleLoadMore}");
    // Charte d'homogénéité (R14) : les trois onglets sont les options des pastilles compactes communes.
    for (const part of ['router.push("/edit-profile")', "setPhotoOpen(true)", 'memberListRoute("followers"', 'memberListRoute("following"', '{ value: "vault", label: t.profile.vault }', '{ value: "lifestyle", label: t.profile.lifestyle }', 'value: "wishlist",', "onChange={chooseSegment}", 'testID="pastille-envies"']) {
      expect(profile).toContain(part);
    }
  });

  // Nouveau look (version 6) : posé tout de suite sous les onglets, comme Messages et Activité sous leur titre.
  it("refusé : sous l'en-tête, un message vide ne remonte plus par-dessus les onglets ; permis : juste sous eux, avec de l'air autour", () => {
    expect(profile).toContain('emptyBelowHeader: { marginTop: 0, paddingVertical: space.xl, justifyContent: "flex-start" },');
    // Charte d'homogénéité (R16) : Vault vide, Vault en échec, Lifestyle vide, Lifestyle en échec : l'écran vide commun.
    expect(profile.match(/<View style=\{\[styles\.empty, styles\.emptyBelowHeader\]\}>/g)).toHaveLength(4);
    expect(profile).not.toMatch(/<View style=\{styles\.empty\}>/);
  });
});
