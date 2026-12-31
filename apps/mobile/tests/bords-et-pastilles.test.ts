import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OFFICIAL_GAP, OFFICIAL_LINE_HEIGHT, OFFICIAL_LINE_LIFT, officialFrame } from "../src/lib/official-layout";
import { CONTROLS_HEIGHT } from "../src/lib/player-state";
import { GESTURES_STAY_INSIDE } from "../src/lib/gestures-stay-inside";
import { listKeepsTouch, startsSheetDrag, type TouchedView } from "../src/lib/sheet-motion";
import { appSources } from "./charte-sources";

// Rapport du simulateur sur d55147f (27 décembre 2026), quatre points :
// 1. alerte de prix, clavier ouvert : faire défiler la feuille fermait le clavier (« En savoir plus » hors d'atteinte) ;
// 2. pastille « 10 » : une bande plus foncée à droite ;
// 3. pastilles de la barre trop loin de leur icône, celle de Profil contre le bord ;
// 4. iPhone SE : l'onglet « déjà trouvées » coupé en bas de l'écran.

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const module = (path: string) => readFileSync(join(__dirname, "../../../node_modules", path), "utf8");

// ---------------------------------------------------------------- 1. le défilement d'une feuille reste dans la feuille

type Handlers = Record<string, (event: { nativeEvent: { touches: unknown[] }; stopPropagation: () => void }) => unknown>;
type Fiber = { name: string; tag: number; stateNode: { props: Handlers }; return: Fiber | null; alternate: null };

/** Le vrai partage des gestes de React Native (son fichier de production), sans téléphone. */
function gestures() {
  const code = module("react-native/Libraries/Renderer/implementations/ReactFabric-prod.js");
  const end = code.indexOf("var scheduleCallback$3");
  expect(end).toBeGreaterThan(0);
  const stubs = (name: string) => {
    if (name === "react") return { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: {} };
    return { ReactNativeViewConfigRegistry: { customBubblingEventTypes: {}, customDirectEventTypes: {} } };
  };
  const make = new Function(
    "require",
    `${code.slice(0, end)}
    getFiberCurrentPropsFromNode$1 = (node) => node.props;
    getNodeFromInstance$1 = (fiber) => fiber.stateNode;
    return {
      send: (target, type, event) => forEachAccumulated(ResponderEventPlugin.extractEvents(type, target, event, target.stateNode), executeDispatchesAndReleaseTopLevel),
      holder: () => ResponderEventPlugin._getResponder(),
    };`
  );
  return make(stubs) as { send: (target: Fiber, type: string, event: object) => void; holder: () => Fiber | null };
}

/** Clavier ouvert, on fait défiler la liste d'une feuille posée dans une page qui défile, puis on lève le doigt. */
function scrollInSheet(root: object) {
  const { send, holder } = gestures();
  let keyboard = "ouvert";
  // Les réponses d'une ScrollView de React Native (« handled », clavier ouvert), vérifiées plus bas dans son fichier.
  const list = (name: string) => {
    const state = { touching: false, scrolled: false };
    const props: Handlers = {
      onTouchStart: () => (state.touching = true),
      onStartShouldSetResponder: () => true,
      onScrollShouldSetResponder: () => state.touching,
      onResponderGrant: () => (state.scrolled = false),
      onResponderTerminationRequest: () => !state.scrolled,
      onResponderRelease: () => {
        if (!state.scrolled) keyboard = `fermé par ${name}`;
      },
    };
    return { state, props };
  };
  const fiber = (name: string, props: object, parent: Fiber | null): Fiber => ({ name, tag: 5, stateNode: { props: props as Handlers }, return: parent, alternate: null });
  const page = list("la page");
  const sheet = list("la feuille");
  const pageFiber = fiber("la page", page.props, null);
  const sheetFiber = fiber("la feuille", sheet.props, fiber("la racine de la feuille", root, pageFiber));
  const text = fiber("le texte", {}, sheetFiber);
  const at = (pageY: number, timestamp: number, up = false) => {
    const touch = { identifier: 1, target: 1, pageX: 10, pageY, timestamp };
    return { touches: up ? [] : [touch], changedTouches: [touch], timestamp, target: 1 };
  };
  const start = at(300, 1);
  send(text, "topTouchStart", start);
  for (const one of [sheet, page]) one.props.onTouchStart({ nativeEvent: start, stopPropagation: () => {} });
  for (let step = 1; step <= 4; step++) {
    send(sheetFiber, "topScroll", { contentOffset: { y: 10 * step } });
    sheet.state.scrolled = true;
  }
  const during = holder()?.name;
  send(text, "topTouchEnd", at(200, 9, true));
  return { during, keyboard };
}

describe("faire défiler une feuille ne ferme plus le clavier", () => {
  it("le défaut du simulateur, rejoué avec le vrai code de React Native : la page prend le doigt et ferme le clavier", () => {
    expect(scrollInSheet({})).toEqual({ during: "la page", keyboard: "fermé par la page" });
  });

  it("avec la racine de la feuille, le doigt reste à sa liste et le clavier reste ouvert", () => {
    expect(scrollInSheet(GESTURES_STAY_INSIDE)).toEqual({ during: "la feuille", keyboard: "ouvert" });
  });

  it("toutes les feuilles de l'app l'ont : elle est à la racine de la feuille commune", () => {
    expect(read("components/sheet.tsx")).toContain("<View style={styles.root} onAccessibilityEscape={dismissByMember} {...GESTURES_STAY_INSIDE}>");
    const list = module("react-native/Libraries/Components/ScrollView/ScrollView.js");
    const body = (name: string) => list.slice(list.indexOf(`  ${name}: (`), list.indexOf("\n  };", list.indexOf(`  ${name}: (`)));
    expect(body("_handleScrollShouldSetResponder")).toContain("return this._isTouching;");
    expect(body("_handleResponderTerminationRequest")).toContain("return !this._observedScrollSinceBecomingResponder;");
    expect(body("_handleResponderRelease")).toContain("!this._observedScrollSinceBecomingResponder");
  });
});

// ---------------------------------------------------------------- 1 bis. tirer la feuille pour la fermer

// Rapport du simulateur sur 81e8694 (27 décembre 2026) : « seule la petite barre du haut marche. Tirer le titre ne fait
// rien » ; et, dans l'alerte défilée, un geste vif vers le bas fermait la feuille : le prix saisi était perdu.

/** Ce que la racine de la feuille arrêtait sur 81e8694 : le défilement seulement. */
const SCROLL_ONLY = { onScrollShouldSetResponder: GESTURES_STAY_INSIDE.onScrollShouldSetResponder };

/** Le doigt se pose dans une feuille (dans une fenêtre, dans une page) et descend : qui le tient ? */
function pullDown(root: object, on: "la poignée" | "le titre" | "une ligne" | "le texte", { scrolled = 0, typing = false, up = false } = {}) {
  const { send, holder } = gestures();
  type View = { props: Handlers } & TouchedView;
  const fiber = (name: string, props: object, parent: Fiber | null, view: TouchedView = {}): Fiber => ({
    name,
    tag: 5,
    stateNode: { props: props as Handlers, scrollTop: 0, tagName: "RN:View", ...view, parentElement: parent?.stateNode ?? null } as View,
    return: parent,
    alternate: null,
  });
  // La page derrière est défilée, elle aussi : elle ne compte pas.
  const page = fiber("la page", { onMoveShouldSetResponder: () => true }, null, { scrollTop: 500, tagName: "RN:ScrollView" });
  const modal = fiber("la fenêtre", { onStartShouldSetResponder: () => true }, page);
  let held = false;
  let dy = 0;
  const panel: Fiber = fiber(
    "la feuille",
    {
      onStartShouldSetResponderCapture: (event: { target: TouchedView; currentTarget: unknown }) => {
        // React Native ne dit pas ici qui est interrogé : la feuille se désigne par sa propre référence.
        expect(event.currentTarget ?? null).toBeNull();
        held = listKeepsTouch(event.target, panel.stateNode as TouchedView, typing);
        return false;
      },
      onMoveShouldSetResponder: () => !held && startsSheetDrag(0, dy),
    },
    fiber("la racine", root, modal)
  );
  const button = { onStartShouldSetResponder: () => true };
  // Une ScrollView prend le doigt d'avance quand le clavier est ouvert (« handled »).
  const list = fiber("la liste", { onStartShouldSetResponder: () => typing }, panel, { scrollTop: scrolled, tagName: "RN:ScrollView" });
  const target = {
    "la poignée": () => fiber("la poignée", button, panel),
    "le titre": () => fiber("le titre", {}, panel),
    "une ligne": () => fiber("une ligne", button, list),
    "le texte": () => fiber("le texte", {}, list),
  }[on]();
  const at = (pageY: number, timestamp: number) => {
    const touch = { identifier: 1, target: 1, pageX: 10, pageY, timestamp };
    return { touches: [touch], changedTouches: [touch], timestamp, target: 1 };
  };
  send(target, "topTouchStart", at(300, 1));
  dy = up ? -40 : 40;
  send(target, "topTouchMove", at(300 + dy, 2));
  return holder()?.name ?? "personne";
}

describe("tirer la feuille vers le bas", () => {
  it("le défaut du simulateur, rejoué avec le vrai code de React Native : la fenêtre prend le doigt, seule la poignée tire", () => {
    expect(module("react-native/Libraries/Modal/Modal.js")).toMatch(/onStartShouldSetResponder=\{this\._shouldSetResponder\}/);
    expect(pullDown(SCROLL_ONLY, "la poignée")).toBe("la feuille");
    // (La page, elle, était interrogée, et pouvait prendre le doigt.)
    expect(pullDown(SCROLL_ONLY, "le titre")).toBe("la page");
    expect(pullDown(SCROLL_ONLY, "le texte")).toBe("la page");
  });

  it("la poignée, le titre et le contenu en haut de sa liste tirent la feuille", () => {
    for (const on of ["la poignée", "le titre", "une ligne", "le texte"] as const) expect(pullDown(GESTURES_STAY_INSIDE, on), on).toBe("la feuille");
  });

  it("une liste défilée garde le doigt : la remonter, même vite, ne ferme plus la feuille ; son titre la tire toujours", () => {
    expect(pullDown(GESTURES_STAY_INSIDE, "une ligne", { scrolled: 120 })).toBe("une ligne");
    expect(pullDown(GESTURES_STAY_INSIDE, "le texte", { scrolled: 120 })).toBe("personne");
    expect(pullDown(GESTURES_STAY_INSIDE, "le texte", { scrolled: 120, typing: true })).toBe("la liste");
    expect(pullDown(GESTURES_STAY_INSIDE, "le titre", { scrolled: 120 })).toBe("la feuille");
  });

  it("clavier ouvert, la liste ne tire jamais la feuille, même en haut : ce qu'on écrit n'est pas perdu ; la poignée et le titre, si", () => {
    expect(pullDown(GESTURES_STAY_INSIDE, "le texte", { typing: true })).toBe("la liste");
    expect(pullDown(GESTURES_STAY_INSIDE, "une ligne", { typing: true })).toBe("une ligne");
    expect(pullDown(GESTURES_STAY_INSIDE, "le titre", { typing: true })).toBe("la feuille");
    expect(pullDown(GESTURES_STAY_INSIDE, "la poignée", { typing: true })).toBe("la feuille");
  });

  it("un geste vers le haut ne tire rien, et la page derrière ne le reçoit jamais", () => {
    for (const on of ["la poignée", "le titre", "une ligne", "le texte"] as const) expect(["personne", on], on).toContain(pullDown(GESTURES_STAY_INSIDE, on, { up: true }));
  });

  it("la feuille regarde le doigt se poser, sans le prendre : le tenir d'avance bloquerait ses listes (React Native, iPhone)", () => {
    const sheet = read("components/sheet.tsx");
    const start = sheet.slice(sheet.indexOf("onStartShouldSetPanResponderCapture:"), sheet.indexOf("onMoveShouldSetPanResponder:"));
    expect(start).toContain("listHasTouch.current = listKeepsTouch(event.target as TouchedView, panelRef.current as TouchedView | null, typed.current);");
    // Rapport sur 1a47958 : le clavier rangé, un geste de plus fermait la feuille et perdait le prix. « On a écrit ici » reste
    // vrai jusqu'à la prochaine ouverture. Relecture du build 15 : dit par le champ où l'on entre, jamais lu sur le clavier quand
    // on touche la feuille (« OK », au-dessus du pavé des prix, n'est pas dans la feuille ; le clavier d'une page derrière
    // n'est pas le sien).
    expect(sheet).toMatch(/ref=\{panelRef\}\s+onFocus=\{fieldEntered\}/);
    expect(sheet).toMatch(/Platform\.OS === "web"\s*\? undefined\s*: \(\) => \{\s*typed\.current = true;/);
    expect(sheet.match(/typed\.current = /g)).toHaveLength(2);
    expect(sheet.slice(sheet.indexOf("function open()"), sheet.indexOf("function hideWindow()"))).toContain("typed.current = keyboardSpace > 0;");
    expect(sheet).not.toContain("Keyboard.isVisible()");
    expect(sheet).toMatch(/const panel = \(\s*<View\s+style=\{\[styles\.panel, style\]\}\s+ref=\{panelRef\}/);
    expect(start).toContain("return false;");
    expect(sheet).toMatch(/onMoveShouldSetPanResponder: [^\n]*\n\s*!listHasTouch\.current &&/);
    expect(sheet).not.toContain("onStartShouldSetPanResponder:");
    expect(module("react-native/React/Fabric/Mounting/ComponentViews/ScrollView/RCTScrollViewComponentView.mm")).toMatch(/_shouldDisableScrollInteraction\s*\{\s*UIView \*ancestorView = self\.superview;/);
  });

  it("les noms lus sur une vue existent bien dans React Native", () => {
    const element = module("react-native/src/private/webapis/dom/nodes/ReadOnlyElement.js");
    expect(element).toContain("get scrollTop(): number {");
    expect(element).toContain("get tagName(): string {");
    expect(module("react-native/src/private/webapis/dom/nodes/ReadOnlyNode.js")).toContain("get parentElement(): ReadOnlyElement | null {");
    expect(module("react-native/ReactCommon/react/renderer/dom/DOM.cpp")).toContain('canonicalComponentName.insert(0, "RN:");');
    expect(module("react-native/ReactCommon/react/renderer/components/scrollview/ScrollViewShadowNode.cpp")).toContain('ScrollViewComponentName[] = "ScrollView";');
  });
});

// ---------------------------------------------------------------- 2. le fond des pastilles

describe("la pastille qui s'élargit garde un dégradé uni", () => {
  const fill = read("components/notice-fill.tsx");

  it("la raison, dans react-native-svg : le tracé d'une forme est gardé d'un dessin à l'autre", () => {
    expect(module("react-native-svg/apple/RNSVGRenderable.mm")).toMatch(/CGPathRef path = self\.path;[\s\S]{0,80}path = \[self getPath:context\];/);
  });

  it("le dégradé est dessiné sur un carré fixe, étiré à la taille de la pastille : jamais « 100 % » pour la forme", () => {
    expect(fill).toContain('<Svg width="100%" height="100%" viewBox={`0 0 ${SIDE} ${SIDE}`} preserveAspectRatio="none">');
    expect(fill).toContain('<Rect x="0" y="0" width={SIDE} height={SIDE} fill={`url(#${id})`} />');
  });
});

// ---------------------------------------------------------------- 3. la place des pastilles

describe("la pastille d'un onglet part de l'icône", () => {
  it("la raison, dans React Native : « 50 % » y est pris sur la place offerte à l'icône (tout l'onglet), pas sur l'icône", () => {
    expect(module("react-native/ReactCommon/react/renderer/components/view/YogaLayoutableShadowNode.cpp")).toContain("YGErrataAll /*defaultErrata*/");
    expect(module("react-native/ReactCommon/yoga/yoga/algorithm/AbsoluteLayout.cpp")).toMatch(/absoluteErrata\s*\? containingNodeAvailableInnerWidth/);
  });

  it("elle est posée en points, un point avant le milieu de l'icône (croquis validé)", () => {
    const bar = read("components/tab-bar.tsx");
    const count = bar.slice(bar.indexOf("  count: {"), bar.indexOf("  countText:"));
    expect(bar).toContain("const ICON_BOX = { width: 31, height: 28 };");
    expect(bar).toContain("icon: { minWidth: ICON_BOX.width, minHeight: ICON_BOX.height, ");
    expect(count).toContain("left: ICON_BOX.width / 2 - 1,");
    expect(count).toContain("top: -5,");
  });

  it("nulle part ailleurs un côté n'est posé en pourcentage (le « 1 » d'un prix qui baisse, à la largeur juste, excepté)", () => {
    const sides = appSources().flatMap(({ name, code }) => [...code.matchAll(/\b(?:left|right|start|end): ?["`](?!\$\{number\})[^"`]*%/g)].map((match) => `${name} ${match[0]}`));
    // La pastille du « S » : sa place est un point (0 × 0) dans une vue qui remplit le cadre de la photo, mesuré en points ;
    // la photo rétrécit au lâcher, la pastille la suit sans calcul.
    expect(sides.sort()).toEqual(["components/piece-light.tsx left: `${center.x * 100}%", 'components/rolling-price.tsx right: "100%', "lib/piece-image.ts left: `${(100 - width) / 2}%"]);
  });
});

// ---------------------------------------------------------------- 4. l'onglet « déjà trouvées » sur l'iPhone SE

describe("iPhone SE : l'onglet des pièces tient à l'écran", () => {
  const HEIGHT = 667;
  const TOP_INSET = 20;
  const floor = read("components/found-floor.tsx");
  const low = Number(/const TAB_LOW_HEIGHT = (\d+);/.exec(floor)![1]);

  it("sa ligne finissait au bord même de l'écran ; elle remonte, la vidéo garde sa taille", () => {
    const frame = officialFrame(375, HEIGHT - TOP_INSET, "video", false, null);
    const lineBottom = TOP_INSET + 44 + frame.height + OFFICIAL_GAP + CONTROLS_HEIGHT + OFFICIAL_LINE_HEIGHT;
    expect(lineBottom).toBeGreaterThan(HEIGHT - 2);
    expect(lineBottom).toBeLessThanOrEqual(HEIGHT);
    const tabBottom = lineBottom - OFFICIAL_LINE_LIFT - (OFFICIAL_LINE_HEIGHT - low) / 2;
    expect(HEIGHT - tabBottom).toBeGreaterThanOrEqual(4);
  });

  it("seulement sans barre d'accueil ; les autres iPhone gardent l'onglet validé ; la page d'attente a la même ligne", () => {
    const spot = read("components/official-spot.tsx");
    expect(spot).toContain("<View style={[styles.line, insets.bottom > 0 ? null : styles.lineAtEdge, tabWrapped ? styles.lineWrapped : null]}>");
    expect(read("components/official-gate.tsx")).toContain("<View style={[styles.line, insets.bottom > 0 ? null : styles.lineAtEdge]}>");
    expect(floor).toContain("const low = atEdge && !wrapped;");
    expect(floor).toContain("const TAB_HEIGHT = 46;");
  });

  it("44 points sous le doigt, sans monter sur « Lecture » ; ses mots y tiennent à leur plus grande taille", () => {
    expect(floor).toContain("const LOW_HIT_SLOP = { bottom: 4 };");
    expect(low + 4).toBe(44);
    const scale = Number(/const TAB_LOW_MAX_SCALE = ([\d.]+);/.exec(floor)![1]);
    expect((18 + 17) * scale).toBeLessThan(low);
  });
});
