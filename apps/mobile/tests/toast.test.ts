import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FLOATING_BAR, tabBarSpace } from "../src/lib/tab-bar-metrics";
import { createKeepClearRegistry, TOAST_HEIGHT, toastBottom, toastRest } from "../src/lib/toast-placement";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

// iPhone à Face ID (zones sûres 59 en haut, 34 en bas), 852 pt de haut.
const IPHONE = { insetBottom: 34, insetTop: 59, windowHeight: 852 };

// Message flottant (lib/toast-context.tsx) : un partage reçu pendant une
// saisie ou dans une feuille (« Nouvelle publication ») était dit sous le
// clavier ou sous la feuille, donc invisible (contre-vérification du lot
// « partager vers Spotto »).
describe("place du message flottant", () => {
  it("sans clavier : 16 pt au-dessus de la barre d'onglets, calculé comme elle (plus de 110 écrits en dur)", () => {
    // Build 11 (point 15) : la même place que le bandeau d'annonces, d'après les mesures de la pilule.
    expect(toastBottom({ insetBottom: 34 })).toBe(tabBarSpace(34));
    expect(toastBottom({ insetBottom: 34 })).toBe(102);
    expect(toastBottom({ insetBottom: 0 })).toBe(88);
    expect(toastRest(0, FLOATING_BAR.webHeight)).toBe(90);
    // Le haut de la pilule est toujours 16 pt plus bas que le message.
    for (const inset of [0, 20, 34]) expect(toastRest(inset) - FLOATING_BAR.height - FLOATING_BAR.contentGap).toBe(Math.max(12, inset - 8));
    const placement = read("src/lib/toast-placement.ts");
    expect(placement).toContain('import { FLOATING_BAR, tabBarSpace } from "./tab-bar-metrics";');
    expect(placement).not.toContain("TOAST_BOTTOM");
    expect(placement).not.toMatch(/=\s*110\b/);
  });

  it("clavier de l'iPhone ouvert (environ 290 à 340 pt) : juste au-dessus du clavier", () => {
    for (const keyboard of [291, 336, 346]) {
      expect(toastBottom({ ...IPHONE, keyboardHeight: keyboard })).toBeGreaterThan(keyboard);
      expect(toastBottom({ ...IPHONE, keyboardHeight: keyboard })).toBeLessThanOrEqual(keyboard + 24);
    }
  });

  it("simple barre de clavier (clavier physique branché) ou valeur illisible : rien ne bouge", () => {
    for (const keyboard of [44, -10, Number.NaN]) expect(toastBottom({ ...IPHONE, keyboardHeight: keyboard })).toBe(toastRest(34));
  });
});

// Build 11 (point 15, décision du fondateur du 14 décembre 2026) : « Alerte enregistrée » couvrait « Voir chez … »,
// « Notifications activées » la zone d'écriture d'une conversation. Jamais par-dessus ce qu'un écran déclare.
describe("jamais par-dessus la zone d'écriture ni le bouton principal", () => {
  const covers = (bottom: number, frame: { y: number; height: number }) =>
    IPHONE.windowHeight - frame.y - frame.height < bottom + TOAST_HEIGHT && IPHONE.windowHeight - frame.y > bottom;

  it("conversation, clavier ouvert : au-dessus de la zone d'écriture posée sur le clavier, pas sur elle", () => {
    const keyboard = 336;
    const composer = { y: IPHONE.windowHeight - keyboard - 60, height: 60 };
    const bottom = toastBottom({ ...IPHONE, keyboardHeight: keyboard, keepClear: [composer] });
    expect(covers(bottom, composer)).toBe(false);
    expect(bottom).toBe(keyboard + 60 + FLOATING_BAR.contentGap);
    // Avant : posé à 16 pt du clavier, en plein sur la zone d'écriture.
    expect(covers(toastBottom({ ...IPHONE, keyboardHeight: keyboard }), composer)).toBe(true);
  });

  it("conversation, clavier fermé : la zone d'écriture (réponse citée comprise) reste dégagée", () => {
    for (const height of [52, 110]) {
      const composer = { y: IPHONE.windowHeight - 34 - height, height };
      const bottom = toastBottom({ ...IPHONE, keepClear: [composer] });
      expect(covers(bottom, composer)).toBe(false);
      expect(bottom - (34 + height)).toBeGreaterThanOrEqual(8);
    }
  });

  it("fiche d'une envie : « Voir chez … » à la hauteur du message, le message passe au-dessus ; ailleurs, il ne bouge pas", () => {
    const button = { y: IPHONE.windowHeight - 176, height: 52 };
    expect(covers(toastRest(34), button)).toBe(true);
    const bottom = toastBottom({ ...IPHONE, keepClear: [button] });
    expect(covers(bottom, button)).toBe(false);
    expect(bottom).toBe(176 + FLOATING_BAR.contentGap);
    // Le bouton plus haut que le message, ou sorti de l'écran par le défilement : rien ne bouge.
    for (const elsewhere of [{ y: 300, height: 52 }, { y: -80, height: 52 }, { y: IPHONE.windowHeight + 10, height: 52 }]) {
      expect(toastBottom({ ...IPHONE, keepClear: [elsewhere] })).toBe(toastRest(34));
    }
  });

  it("plusieurs vues : au-dessus de toutes celles qu'il couvrirait, en montant de l'une à l'autre", () => {
    const composer = { y: IPHONE.windowHeight - 34 - 60, height: 60 };
    const button = { y: composer.y - 60, height: 52 };
    const bottom = toastBottom({ ...IPHONE, keepClear: [button, composer] });
    expect(covers(bottom, composer)).toBe(false);
    expect(covers(bottom, button)).toBe(false);
  });

  it("refusé : passer sous l'heure ; sans place au-dessus, il garde sa place ; vue sans hauteur ou mesure illisible : ignorée", () => {
    const tall = { y: 120, height: 700 };
    expect(toastBottom({ ...IPHONE, keepClear: [tall] })).toBe(toastRest(34));
    expect(toastBottom({ ...IPHONE, keepClear: [{ y: 700, height: 0 }, { y: Number.NaN, height: 50 }] })).toBe(toastRest(34));
    // Sans hauteur de fenêtre connue : la place habituelle.
    expect(toastBottom({ insetBottom: 34, keepClear: [{ y: 700, height: 52 }] })).toBe(toastRest(34));
  });

  it("les vues déclarées : ajoutées, retirées une seule fois, chaque changement prévenu", () => {
    const registry = createKeepClearRegistry<string>();
    let changes = 0;
    const stop = registry.subscribe(() => (changes += 1));
    const remove = registry.add("zone d'écriture");
    expect(registry.views()).toEqual(["zone d'écriture"]);
    remove();
    remove();
    expect(registry.views()).toEqual([]);
    expect(changes).toBe(2);
    stop();
    registry.add("bouton");
    expect(changes).toBe(2);
  });
});

describe("message flottant sur l'iPhone", () => {
  const source = read("src/lib/toast-context.tsx");

  it("dans une couche au-dessus de toute l'app (feuilles comprises), qui ne retient pas VoiceOver", () => {
    expect(source).toMatch(/import \{ FullWindowOverlay \} from "react-native-screens"/);
    // Sans ce réglage, VoiceOver resterait enfermé dans le message tant qu'il est affiché.
    expect(source).toMatch(/<FullWindowOverlay unstable_accessibilityContainerViewIsModal=\{false\}>/);
    // Une couche par message : posée au-dessus de ce qui est ouvert à ce moment-là.
    expect(source).toMatch(/<ToastBubble\s+key=\{toast\.id\}/);
    // VoiceOver lit le message par l'annonce, pas une seconde fois dans la couche.
    expect(source).toMatch(/announceForAccessibility\(text\)/);
    // Analyse VoiceOver du 16 décembre 2026 : sur l'iPhone, en file, pour ne pas être coupée par un changement d'écran.
    expect(source).toContain('if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });');
    // Croquis 41 : sauf un message qui porte « Annuler » : VoiceOver doit pouvoir atteindre le bouton.
    expect(source).toContain("accessibilityElementsHidden={ios && !action}");
  });

  it("suit le clavier tant qu'il est affiché, et accepte une durée pour les messages longs", () => {
    for (const event of ["keyboardWillShow", "keyboardDidShow", "keyboardWillHide", "keyboardDidHide"]) expect(source).toContain(`"${event}"`);
    expect(source).toMatch(/const bottom = toastBottom\(\{\s*insetBottom: insets\.bottom,/);
    expect(source).toContain("keyboardHeight,");
    expect(source).toContain("barHeight: Platform.OS === \"web\" ? FLOATING_BAR.webHeight : FLOATING_BAR.height,");
    expect(source).toContain("<Animated.View pointerEvents=\"box-none\" style={[styles.place, { opacity, bottom }]}>");
    expect(source).toMatch(/options\?\.durationMs \?\? VISIBLE_DURATION_MS/);
  });

  // Croquis 56 « Le petit message » (validé par le fondateur le 16 décembre 2026 ; retour du build 11 n° 14 : « Alerte
  // désactivée » trop gros, trop visible, trop long).
  it("croquis 56 : une petite capsule sombre (40 pt, aussi large que son texte), 4 s, glisser vers le bas l'efface", () => {
    // Plus la grande pilule blanche étirée d'un bord à l'autre : la capsule est centrée sur sa ligne.
    expect(source).toContain('place: { position: "absolute", left: space.page, right: space.page, alignItems: "center" },');
    const capsule = source.slice(source.indexOf("  toast: {"), source.indexOf("  toastText:"));
    expect(capsule).toContain("minHeight: CAPSULE_HEIGHT,");
    expect(capsule).toContain("borderRadius: CAPSULE_HEIGHT / 2,");
    expect(capsule).toContain("backgroundColor: color.capsule,");
    expect(capsule).toContain('maxWidth: "100%",');
    expect(capsule).not.toMatch(/left:|right:|radius\.full|color\.encre/);
    expect(source).toContain("const CAPSULE_HEIGHT = 40;");
    expect(source).toContain("toastText: { flexShrink: 1, color: color.surNuit,");
    // Sombre dans les deux thèmes, le texte clair lisible dessus (tests/contrast.test.ts).
    expect(read("src/theme/tokens.ts")).toMatch(/capsule: "#232322"[\s\S]*capsule: "#2A2A28"/);
    // 4 s (avant 2,2 s) ; « Annuler » a le même temps (lib/undo-removal.ts).
    expect(source).toContain("const VISIBLE_DURATION_MS = 4000;");
    // Glisser vers le bas : la capsule suit le doigt (jamais vers le haut) et s'efface comme à la fin de son temps.
    expect(source).toContain("onPanResponderMove: (_event, gesture) => drag.setValue(Math.max(0, gesture.dy)),");
    expect(source).toContain("if (gesture.dy > SWIPE_DISMISS || gesture.vy > SWIPE_VELOCITY) dismissRef.current();");
    expect(source).toContain("onDismiss={hideNow}");
    expect(source).toContain("style={[styles.toast, action ? styles.toastWithAction : null, { transform: [{ translateY: drag }] }]}");
  });

  it("build 11 (point 15) : les vues déclarées sont mesurées dans la fenêtre, à l'arrivée, à chaque changement et clavier posé", () => {
    expect(source).toContain("view.measureInWindow(");
    expect(source).toContain("registry.subscribe(measure)");
    expect(source).toMatch(/Keyboard\.addListener\("keyboardDidShow", measure\), Keyboard\.addListener\("keyboardDidHide", measure\)/);
    expect(source).toContain("keepClear: keepClearFrames,");
    // Seulement l'écran au premier plan : un écran recouvert ou quitté ne compte plus.
    const hook = source.slice(source.indexOf("export function useToastKeepClear"), source.indexOf("function useKeepClearFrames"));
    expect(hook).toContain("const focused = useIsFocused();");
    expect(hook).toContain("if (!registry || !focused || !view) return;");
    expect(hook).toContain("return registry.add(view);");
  });

  it("les écrans du constat déclarent ce qui doit rester dégagé", () => {
    // Fiche d'une envie : « Voir chez … » (et sa mention), après « Alerte enregistrée ».
    expect(read("src/app/(app)/envie.tsx")).toMatch(/<View style=\{styles\.merchant\} ref=\{keepToastClear\}>/);
    // Conversation : la zone d'écriture, après « Notifications activées ».
    expect(read("src/app/(app)/conversation.tsx")).toMatch(/<View style=\{styles\.footerInner\} ref=\{keepToastClear\}>/);
    // Résultat : « Voir chez … » de la grande carte.
    // Charte d'homogénéité (R9, 16 décembre 2026) : le bouton commun ne prend pas de référence ; la vue qui le porte, si.
    // Croquis 29 : la même vue est aussi mesurée (la pastille « prix · Voir chez … » de la barre du haut).
    // Version 9 : cette vue monte à sa place à l'arrivée des résultats (components/rise.tsx) ; elle passe la référence et
    // la mesure à la vue qu'elle dessine.
    expect(read("src/app/(app)/spot/result.tsx")).toContain("<Rise active={arriving} order={2} delay={ARRIVAL_RISE_MS} style={styles.primary} ref={keepToastClear} onLayout={measureBuyButton}>");
    expect(read("src/components/rise.tsx")).toContain("<Animated.View ref={ref} onLayout={onLayout} style={[style,");
  });
});
