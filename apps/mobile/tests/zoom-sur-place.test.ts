import { describe, expect, it } from "vitest";
import { duration, spring } from "../src/theme/motion";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  INPLACE_MAX_ZOOM,
  INPLACE_MIN_ZOOM,
  INPLACE_START,
  VIEWER_MAX_ZOOM,
  clampInPlace,
  inPlaceAfterLift,
  inPlaceWantsGesture,
  panInPlace,
  pinchInPlace,
} from "../src/lib/image-viewer";
import { ZOOM_HINT_KEY, ZOOM_HINT_MS, claimZoomHint, loadZoomHintSeen, markZoomHintSeen, type ZoomHintStore } from "../src/lib/zoom-hint";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Retours du build 3 (25 novembre 2026), point 8 : « qu'avec deux doigts
// seulement on puisse zoomer dessus sans cliquer », « enlève ce − et + »,
// « close n'est pas au bon endroit », « en relâchant simplement les deux
// doigts […] revenir au point de départ ». Réponse aux maquettes : « Pincez
// pour zoomer » la toute première fois seulement.
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const CENTER = { x: 0, y: 0 };
const STILL = { dx: 0, dy: 0 };

describe("pincement sur place (calcul pur)", () => {
  it("ratio 1, aucun déplacement : la tuile ne bouge pas", () => {
    expect(pinchInPlace(CENTER, STILL, 1)).toEqual(INPLACE_START);
    expect(pinchInPlace({ x: 80, y: -40 }, STILL, 1)).toEqual(INPLACE_START);
  });

  it("le point sous les doigts reste sous les doigts", () => {
    expect(pinchInPlace(CENTER, STILL, 2)).toEqual({ scale: 2, x: 0, y: 0 });
    // 2·50 + x = 50 → x = −50.
    expect(pinchInPlace({ x: 50, y: 0 }, STILL, 2)).toEqual({ scale: 2, x: -50, y: 0 });
    expect(pinchInPlace({ x: 0, y: 30 }, STILL, 3)).toEqual({ scale: 3, x: 0, y: -60 });
  });

  it("le zoom reste entre 1 et 4 (refusé : au-delà, en deçà, illisible)", () => {
    expect(INPLACE_MIN_ZOOM).toBe(1);
    expect(INPLACE_MAX_ZOOM).toBe(VIEWER_MAX_ZOOM);
    expect(pinchInPlace(CENTER, STILL, 10).scale).toBe(4);
    expect(pinchInPlace(CENTER, STILL, 0.5).scale).toBe(1);
    expect(pinchInPlace(CENTER, STILL, Number.NaN).scale).toBe(1);
    expect(pinchInPlace(CENTER, STILL, Number.POSITIVE_INFINITY).scale).toBe(1);
  });

  it("le déplacement du milieu des doigts est ajouté tel quel", () => {
    expect(pinchInPlace(CENTER, { dx: 12, dy: -7 }, 1)).toEqual({ scale: 1, x: 12, y: -7 });
    expect(pinchInPlace({ x: 50, y: 0 }, { dx: 10, dy: 5 }, 2)).toEqual({ scale: 2, x: -40, y: 5 });
  });

  it("deuxième doigt reposé : on repart du zoom en cours, sans saut", () => {
    const zoomed = pinchInPlace({ x: 50, y: 0 }, STILL, 2);
    // Même écart, mêmes doigts : rien ne bouge.
    expect(pinchInPlace({ x: 20, y: 10 }, STILL, 1, zoomed)).toEqual(zoomed);
    // Écart doublé : 4, au plus.
    expect(pinchInPlace({ x: 20, y: 10 }, STILL, 3, zoomed).scale).toBe(4);
  });

  it("un doigt levé : le zoom reste, le doigt restant déplace l'image", () => {
    expect(panInPlace({ scale: 2.5, x: 10, y: 20 }, 30, -5)).toEqual({ scale: 2.5, x: 40, y: 15 });
    expect(panInPlace(INPLACE_START, Number.NaN, 0)).toEqual(INPLACE_START);
  });
});

// Retours du build 4 (29 novembre 2026), point 6 : « je t'avais demandé
// qu'on puisse rester zoomé en laissant un doigt appuyé ensuite. Or,
// lorsque j'enlève un seul doigt, la photo se dézoome immédiatement. »
describe("zoom tenu par un doigt resté posé (calcul pur)", () => {
  const TILE = { width: 300, height: 400 };

  it("l'image agrandie ne sort jamais de son cadre : butée nette aux quatre bords", () => {
    // Échelle 2 : (2 − 1) × 300 / 2 = 150 de chaque côté ; (2 − 1) × 400 / 2 = 200.
    expect(clampInPlace({ scale: 2, x: 400, y: 0 }, TILE)).toEqual({ scale: 2, x: 150, y: 0 });
    expect(clampInPlace({ scale: 2, x: -400, y: 0 }, TILE)).toEqual({ scale: 2, x: -150, y: 0 });
    expect(clampInPlace({ scale: 2, x: 0, y: 900 }, TILE)).toEqual({ scale: 2, x: 0, y: 200 });
    expect(clampInPlace({ scale: 2, x: 0, y: -900 }, TILE)).toEqual({ scale: 2, x: 0, y: -200 });
    // Échelle 4 : 450 et 600.
    expect(clampInPlace({ scale: 4, x: 1000, y: -1000 }, TILE)).toEqual({ scale: 4, x: 450, y: -600 });
    // Permis : un déplacement dans les bornes passe tel quel.
    expect(clampInPlace({ scale: 2, x: 120, y: -80 }, TILE)).toEqual({ scale: 2, x: 120, y: -80 });
  });

  it("refusé : à l'échelle 1, l'image ne bouge pas", () => {
    expect(clampInPlace({ scale: 1, x: 40, y: -25 }, TILE)).toEqual(INPLACE_START);
    expect(panInPlace(INPLACE_START, 80, 80, TILE)).toEqual(INPLACE_START);
  });

  it("le doigt restant déplace l'image dans ses bornes", () => {
    expect(panInPlace({ scale: 2, x: 100, y: 0 }, 30, 0, TILE)).toEqual({ scale: 2, x: 130, y: 0 });
    expect(panInPlace({ scale: 2, x: 100, y: 0 }, 400, 0, TILE)).toEqual({ scale: 2, x: 150, y: 0 });
    expect(panInPlace({ scale: 4, x: 0, y: 0 }, -2000, 2000, TILE)).toEqual({ scale: 4, x: -450, y: 600 });
  });

  it("taille inconnue ou illisible : la vue telle quelle (comme au build 4), jamais NaN", () => {
    expect(clampInPlace({ scale: 2, x: 400, y: 0 }, null)).toEqual({ scale: 2, x: 400, y: 0 });
    expect(clampInPlace({ scale: 2, x: 400, y: 0 }, { width: 0, height: 0 })).toEqual({ scale: 2, x: 400, y: 0 });
    expect(clampInPlace({ scale: Number.NaN, x: Number.NaN, y: 3 }, { width: Number.NaN, height: 10 })).toEqual({ scale: 1, x: 0, y: 3 });
    expect(clampInPlace({ scale: 9, x: 0, y: 0 }, TILE).scale).toBe(4);
  });

  it("repincer depuis le zoom en cours : sans saut, borné à 4", () => {
    const from = { scale: 2, x: 40, y: 0 };
    // Ratio 1,5 autour du centre : échelle 3, le point sous les doigts reste sous les doigts.
    expect(clampInPlace(pinchInPlace(CENTER, STILL, 1.5, from), TILE)).toEqual({ scale: 3, x: 60, y: 0 });
    // Même écart : rien ne bouge.
    expect(clampInPlace(pinchInPlace({ x: 30, y: 10 }, STILL, 1, from), TILE)).toEqual(from);
    expect(pinchInPlace(CENTER, STILL, 3, from).scale).toBe(4);
  });

  it("un doigt levé : on garde le zoom seulement si un doigt posé SUR la tuile reste", () => {
    // Permis : le doigt 7, posé sur la tuile, reste.
    expect(inPlaceAfterLift(["7"], ["7", "8"])).toBe("keep");
    expect(inPlaceAfterLift([7, 9], [7])).toBe("keep");
    // Refusé : plus aucun doigt.
    expect(inPlaceAfterLift([], ["7", "8"])).toBe("return");
    // Refusé : le doigt restant a été posé à côté de la tuile (il ne pourrait ni déplacer l'image ni signaler sa levée).
    expect(inPlaceAfterLift(["9"], ["7", "8"])).toBe("return");
    expect(inPlaceAfterLift(["9"], [])).toBe("return");
  });

  it("un doigt seul n'est pris que s'il reste d'un zoom tenu", () => {
    // Permis : deux doigts, ou le doigt resté posé d'un zoom tenu.
    expect(inPlaceWantsGesture(2, false)).toBe(true);
    expect(inPlaceWantsGesture(1, true)).toBe(true);
    // Refusé : un doigt seul sur une image non zoomée (la page défile, un balayage reste libre).
    expect(inPlaceWantsGesture(1, false)).toBe(false);
    expect(inPlaceWantsGesture(0, true)).toBe(false);
  });
});

describe("« Pincez pour zoomer » : la toute première fois seulement", () => {
  const memory = (initial: Record<string, string> = {}) => {
    const data = { ...initial };
    const store: ZoomHintStore = {
      getItem: async (key) => data[key] ?? null,
      setItem: async (key, value) => {
        data[key] = value;
      },
    };
    return { data, store };
  };

  it("jamais vue : montrée une fois, puis plus jamais (permis puis refusé)", async () => {
    const { data, store } = memory();
    expect(await loadZoomHintSeen(store)).toBe(false);
    expect(await claimZoomHint(store, "ios")).toBe(true);
    expect(data[ZOOM_HINT_KEY]).toBe("1");
    expect(await loadZoomHintSeen(store)).toBe(true);
    expect(await claimZoomHint(store, "ios")).toBe(false);
  });

  it("déjà vue : jamais", async () => {
    const { store } = memory({ [ZOOM_HINT_KEY]: "1" });
    expect(await claimZoomHint(store, "ios")).toBe(false);
  });

  it("lecture en erreur : considérée comme vue, jamais montrée", async () => {
    const broken: ZoomHintStore = {
      getItem: async () => {
        throw new Error("stockage indisponible");
      },
      setItem: async () => {},
    };
    expect(await loadZoomHintSeen(broken)).toBe(true);
    expect(await claimZoomHint(broken, "ios")).toBe(false);
  });

  it("écriture en erreur : rien ne casse", async () => {
    const readOnly: ZoomHintStore = {
      getItem: async () => null,
      setItem: async () => {
        throw new Error("plein");
      },
    };
    await expect(markZoomHintSeen(readOnly)).resolves.toBeUndefined();
  });

  it("site : jamais (une souris ne pince pas), et rien n'est rangé", async () => {
    const { data, store } = memory();
    expect(await claimZoomHint(store, "web")).toBe(false);
    expect(data).toEqual({});
  });

  it("la clé reste sur l'appareil ; la pastille disparaît après 4 s", () => {
    expect(ZOOM_HINT_KEY).toBe("spotto.zoom-hint-seen");
    expect(ZOOM_HINT_MS).toBe(4000);
    const hint = read("src/lib/zoom-hint.ts");
    // Aucun appel réseau, aucune statistique.
    expect(hint).not.toMatch(/fetch\(|track\(|from "\.\/api"/);
  });

  it("textes français et anglais", () => {
    expect(fr.common.zoomHint).toBe("Pincez pour zoomer");
    expect(en.common.zoomHint).toBe("Pinch to zoom");
  });
});

describe("le zoom sur place dans EnlargeableImage (lecture du code)", () => {
  const viewer = read("src/components/image-viewer.tsx");
  const inPlace = viewer.slice(viewer.indexOf("function PinchInPlace"), viewer.indexOf("export function ImageViewer"));

  it("iPhone : zoom sur place ; site : le plein écran au clic, inchangé", () => {
    const enlargeable = viewer.slice(viewer.indexOf("export function EnlargeableImage"), viewer.indexOf("function midpoint"));
    expect(enlargeable).toContain('if (Platform.OS === "web") {');
    expect(enlargeable).toContain("onPress={() => setOpen(true)}");
    expect(enlargeable).toContain("<PinchInPlace ");
  });

  it("deux doigts pour commencer : un doigt seul laisse défiler la page", () => {
    expect(inPlace).toContain("PanResponder.create");
    expect(inPlace).toContain("onStartShouldSetPanResponderCapture: (event) => event.nativeEvent.touches.length >= 2");
    // Un doigt n'est repris que s'il reste d'un zoom tenu.
    expect(inPlace).toContain("onMoveShouldSetPanResponderCapture: (event) => inPlaceWantsGesture(event.nativeEvent.touches.length, held)");
    expect(inPlace).toContain("onPanResponderTerminationRequest: () => false");
    // Refusé : prendre le geste dès un doigt.
    expect(inPlace).not.toMatch(/onStartShouldSetPanResponder: \(\) => true/);
    expect(inPlace).not.toMatch(/onStartShouldSetPanResponderCapture: \(event\) => inPlaceWantsGesture/);
    expect(inPlace).toContain("pinchInPlace(");
    expect(inPlace).toContain("panInPlace(");
    // Mesure du centre et de la taille à chaque toucher.
    expect(inPlace).toMatch(/onTouchStart=\{\(event\) => \{\s+measure\(\);/);
    expect(inPlace).toContain("measureInWindow");
    expect(inPlace).toContain("tileSize.current = { width, height };");
  });

  it("un doigt levé : le zoom reste tenu ; le doigt restant déplace l'image dans ses bornes", () => {
    // Refusé : revenir dès que React Native annonce la fin (il l'annonce au PREMIER doigt levé).
    expect(inPlace).not.toContain("onPanResponderRelease: giveBack");
    const release = inPlace.slice(inPlace.indexOf("onPanResponderRelease"), inPlace.indexOf("onPanResponderTerminate"));
    expect(release).toContain("const remaining = ids(event.nativeEvent.touches);");
    expect(release).toContain('if (inPlaceAfterLift(remaining, own) === "keep") {');
    expect(release.indexOf("return;")).toBeLessThan(release.indexOf("giveBack();"));
    // Doigts posés sur la tuile : retenus au toucher, oubliés à la levée.
    // Permis : seuls les doigts posés sur la cible de l'envoi (targetTouches) sont retenus.
    expect(inPlace).toContain("for (const id of ids(changedTouches)) if (mine.includes(id)) own.add(id);");
    expect(inPlace).toMatch(/const mine = ids\(\(event\.nativeEvent as unknown as \{ targetTouches\?: [^)]*\)\.targetTouches \?\? \[\]\);/);
    // Refusé : retenir tous les changedTouches (sous Fabric, ils incluent les doigts posés à côté de la tuile).
    expect(inPlace).not.toMatch(/for \(const id of ids\(changedTouches\)\) own\.add\(id\);/);
    expect(inPlace).toContain("for (const id of ids(changedTouches)) own.delete(id);");
    // Bornes : au déplacement et au résultat du pincement.
    expect(inPlace).toContain("show(panInPlace(base, finger.pageX - panStart.x, finger.pageY - panStart.y, size));");
    expect(inPlace).toContain("show(clampInPlace(pinchInPlace(");
    // Un doigt levé ou reposé : on repart de la vue en cours, jamais d'un ancien écart.
    expect(inPlace).toContain("if (touches.length !== lastCount) {");
    // Reprise d'un zoom tenu : rien à attendre (aucun retour en cours).
    const grant = inPlace.slice(inPlace.indexOf("onPanResponderGrant"), inPlace.indexOf("onPanResponderMove"));
    expect(grant.indexOf("if (held) {")).toBeLessThan(grant.indexOf("pending = 3;"));
    // Repli : le doigt resté posé est suivi par les touchers bruts s'il n'a pas repris le geste.
    expect(inPlace).toContain("if (held && !active) follow(event);");
  });

  it("filets : plus aucun doigt posé sur la tuile, système, fin manquée, démontage → retour", () => {
    const end = inPlace.slice(inPlace.indexOf("onTouchEnd: (event"), inPlace.indexOf("onTouchCancel: () =>"));
    expect(end).toContain('if (held && inPlaceAfterLift(remaining, own) === "return") giveBack();');
    expect(inPlace).toMatch(/onTouchCancel: \(\) => \{[\s\S]*?giveBack\(\);/);
    expect(inPlace).toMatch(/if \(held && touches\.length === 1\) \{\s+own\.clear\(\);\s+giveBack\(\);/);
    expect(inPlace).toContain("onTouchEnd={responder.touchHandlers.onTouchEnd}");
    expect(inPlace).toContain("onTouchCancel={responder.touchHandlers.onTouchCancel}");
    // Retour une seule fois (Release puis onTouchEnd ne relancent pas le ressort).
    expect(inPlace).toMatch(/const giveBack = \(\) => \{[\s\S]*?if \(!held\) return;\s+held = false;/);
    // Démontage pendant un zoom : la page n'est jamais laissée bloquée.
    expect(inPlace).toContain('if (zoomStateRef.current !== "idle") latest.current.onZoomStateChange?.("idle");');
  });

  it("au dernier doigt levé, ou geste repris par le système : retour en ressort, piloté en natif", () => {
    expect(inPlace).toMatch(/onPanResponderTerminate: \(\) => \{\s+active = false;\s+giveBack\(\);/);
    // Piloté en natif sur l'iPhone (le site, qui ouvre aussi l'image en grand, n'a pas de pilote natif).
    expect(viewer).toContain('const useNativeDriver = Platform.OS !== "web";');
    expect(inPlace).toContain("Animated.spring(value, { toValue, useNativeDriver, ...RETURN_SPRING })");
    // Le ressort commun du retour au repos (theme/motion.ts), aux valeurs du zoom validé.
    expect(viewer).toContain("const RETURN_SPRING = spring.settle;");
    expect(spring.settle).toEqual({ stiffness: 260, damping: 26, mass: 1 });
    // « Réduire les animations » : retour court, sans ressort.
    expect(inPlace).toContain("useReduceMotion()");
    expect(inPlace).toContain("Animated.timing(value, { toValue, duration: RETURN_REDUCED_MS, useNativeDriver })");
    // Le fondu court commun (theme/motion.ts, 180 ms ; 120 avant).
    expect(viewer).toContain("const RETURN_REDUCED_MS = duration.quick;");
    expect(duration.quick).toBe(180);
    // L'écran est prévenu : défilement bloqué, puis rendu.
    expect(inPlace).toContain('changeStateRef.current("zooming")');
    expect(inPlace).toContain('changeStateRef.current("returning")');
    expect(inPlace).toContain('if (finished) changeStateRef.current("idle")');
  });

  it("repincer pendant le retour : la tuile repart d'où elle est, sans saut", () => {
    const grant = inPlace.slice(inPlace.indexOf("onPanResponderGrant"), inPlace.indexOf("onPanResponderMove"));
    // Les mouvements passent tous par `follow` (geste à nous, ou repli des touchers bruts).
    expect(inPlace).toContain("onPanResponderMove: (event) => follow(event),");
    const move = inPlace.slice(inPlace.indexOf("const follow = "), inPlace.indexOf("const panHandlers = "));
    // Permis : les valeurs rendues (plus tard, en natif) vont dans la vue elle-même, et le geste les attend.
    expect(grant).toContain("pending = 3;");
    expect(grant).toContain("view = { ...view, ...patch };");
    expect(grant).toContain("scale.stopAnimation((value) => got({ scale: value }));");
    expect(grant).toContain("tx.stopAnimation((value) => got({ x: value }));");
    expect(grant).toContain("ty.stopAnimation((value) => got({ y: value }));");
    expect(move.indexOf("if (pending > 0) return;")).toBeGreaterThan(-1);
    expect(move.indexOf("if (pending > 0) return;")).toBeLessThan(move.indexOf("base = view"));
    // Refusé : recopier une copie locale dans la vue avant l'arrivée des valeurs natives.
    expect(grant).not.toContain("view = stopped");
    expect(grant).not.toMatch(/stopAnimation\(\(value\) => \(stopped/);
  });

  it("toute la tuile grandit et passe devant le titre et les boutons pendant le zoom", () => {
    expect(inPlace).toContain("<Animated.View style={{ transform: [{ translateX: tx }, { translateY: ty }, { scale }] }}>");
    expect(inPlace).toContain('style={[style, zoomState !== "idle" ? styles.lifted : null]}');
    expect(viewer).toContain('lifted: { zIndex: 10, overflow: "visible" }');
    // PieceTile : l'enveloppe entoure la tuile entière (fond, coins, coupe), plus le seul premier plan.
    const tile = read("src/components/piece-tile.tsx");
    expect(tile).toMatch(/<EnlargeableImage[\s\S]*?>\s*\{tileView\}\s*<\/EnlargeableImage>/);
    expect(tile).not.toMatch(/<EnlargeableImage[^>]*>\s*\{image\}/);
    expect(tile).toContain("onZoomStateChange={onZoomStateChange}");
    expect(tile).toContain("fullResolution={fullResolution}");
  });

  // Retours du fondateur sur le build 11 (16 décembre 2026, point 21 : « Toucher la photo d'une pièce… l'image n'apparaît
  // pas ») : un toucher ouvre l'image en grand sur iPhone aussi (avec VoiceOver, le double toucher) ; le pincement reste
  // sur place, sans toucher avant (la demande du build 3).
  it("toucher l'image l'ouvre en grand (iPhone aussi, VoiceOver compris) ; le pincement reste sur place", () => {
    expect(read("src/lib/use-screen-reader.ts")).toContain('AccessibilityInfo.addEventListener("screenReaderChanged"');
    expect(read("src/lib/use-screen-reader.ts")).toContain("AccessibilityInfo.isScreenReaderEnabled()");
    expect(inPlace).toContain("onPress={onOpen}");
    expect(inPlace).toContain("accessibilityHint={t.common.imageViewer.openHint}");
    expect(inPlace).not.toContain("disabled={!screenReader}");
    // Deux doigts : le pincement prend la main (le toucher ne part pas).
    expect(inPlace).toContain("onStartShouldSetPanResponderCapture: (event) => event.nativeEvent.touches.length >= 2,");
  });

  it("« Pincez pour zoomer » : VoiceOver éteint, une seule fois, sans gêner le geste", () => {
    expect(inPlace).toContain("if (screenReader || zoomHintAsked) return;");
    expect(inPlace).toContain("(readerOn ? false : claimZoomHint(AsyncStorage, Platform.OS))");
    expect(inPlace).toContain('pointerEvents="none"');
    expect(inPlace).toContain("{t.common.zoomHint}");
    // Au-dessus de la zone de « Votre pièce » (44 points, à 4 du bas) : les deux se touchaient sur l'iPhone SE (rapport sur 0edf068).
    expect(viewer).toContain('hint: { position: "absolute", left: 0, right: 0, bottom: space.xs + 44 + space.xs, alignItems: "center" }');
    expect(read("src/components/your-piece.tsx")).toContain('zone: { position: "absolute", left: space.xs, bottom: space.xs, minHeight: 44,');
    expect(inPlace).toContain("setTimeout(() => hideHintRef.current(), ZOOM_HINT_MS)");
    // Disparaît au premier pincement.
    expect(inPlace.slice(inPlace.indexOf("onPanResponderGrant"))).toMatch(/^onPanResponderGrant: \(\) => \{\s+changeStateRef\.current\("zooming"\);\s+hideHintRef\.current\(\);/);
    // Couleurs des jetons seulement.
    expect(viewer).toContain("backgroundColor: color.nuit, opacity: 0.72");
    expect(viewer).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba\(/);
  });

  it("refusé : ni gesture-handler, ni reanimated (rien n'est initialisé pour eux)", () => {
    for (const path of ["src/components/image-viewer.tsx", "src/components/piece-tile.tsx", "src/lib/use-screen-reader.ts", "src/lib/zoom-hint.ts"]) {
      expect(read(path), path).not.toMatch(/react-native-gesture-handler|react-native-reanimated|react-native-worklets/);
    }
  });
});

describe("le plein écran (site et VoiceOver)", () => {
  const viewer = read("src/components/image-viewer.tsx");
  const full = viewer.slice(viewer.indexOf("export function ImageViewer"));

  it("« Fermer » sous l'heure et la batterie : marges lues par le crochet, plus de SafeAreaView", () => {
    expect(viewer).not.toContain("<SafeAreaView");
    expect(viewer).not.toMatch(/import \{[^}]*\bSafeAreaView\b/);
    expect(full).toContain("const insets = useSafeAreaInsets();");
    expect(full).toContain("paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right");
    expect(viewer).toMatch(/nav: \{[^}]*justifyContent: "flex-end"[^}]*minHeight: 47/);
  });

  it("− et + sur le site seulement ; VoiceOver zoome en balayant ; Échap ferme", () => {
    expect(full).toMatch(/\{Platform\.OS === "web" \? \(\s*<View style=\{styles\.tools\}>/);
    expect(full.indexOf("t.common.imageViewer.zoomOut")).toBeGreaterThan(full.indexOf('{Platform.OS === "web" ? (\n          <View style={styles.tools}>'));
    expect(full).toContain('accessibilityRole="adjustable"');
    expect(full).toContain("onRequestClose={onClose}");
  });
});

describe("les trois écrans", () => {
  it("la page ne défile pas pendant le pincement ; la grande image est décodée en entier", () => {
    for (const path of ["src/app/(app)/envie.tsx", "src/app/(app)/vault-item/[id].tsx", "src/app/(app)/spot/result.tsx"]) {
      const source = read(path);
      expect(source, path).toContain('const [zoomState, setZoomState] = useState<ZoomState>("idle");');
      expect(source, path).toContain('scrollEnabled={zoomState !== "zooming"}');
      expect(source, path).toContain("onZoomStateChange={setZoomState}");
      expect(source, path).toContain("fullResolution");
    }
    const frame = read("src/components/product-frame.tsx");
    expect(frame).toContain("onZoomStateChange={onZoomStateChange}");
    expect(frame).toContain("fullResolution={fullResolution}");
  });

  it("refusé : pas de zoom dans le fil", () => {
    const post = read("src/components/post-card.tsx");
    expect(post).not.toContain("enlargeable");
    expect(post).not.toContain("onZoomStateChange");
  });
});
