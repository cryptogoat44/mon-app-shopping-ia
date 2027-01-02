import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, AppState, Keyboard, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, type KeyboardEvent, type View } from "react-native";
import { useIsFocused, usePathname } from "expo-router";
import { FullWindowOverlay } from "react-native-screens";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { duration, easing } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";
import { FLOATING_BAR } from "./tab-bar-metrics";
import { createKeepClearRegistry, toastBottom, TOAST_HEIGHT, toastOnNavigation, type KeepClearFrame, type KeepClearRegistry } from "./toast-placement";

// Petite confirmation flottante pour les actions qui n'ont pas déjà leur
// propre retour visuel (ex. un bouton qui change de libellé). Un seul
// toast affiché à la fois — une nouvelle demande remplace la précédente.
// Croquis 56 « Le petit message » (validé par le fondateur le 16 décembre 2026, retour du build 11 n° 14 : « Alerte
// désactivée » était trop gros, trop visible, et durait trop longtemps) :
// - un message seulement quand il reste quelque chose à faire (« Annuler ») ou à dire ; un bouton qui garde son état
//   (la cloche d'une alerte, un interrupteur) change d'icône et de libellé, avec un petit retour haptique, sans message ;
// - une petite capsule sombre (environ 40 pt de haut, aussi large que son texte), texte clair, « Annuler » en
//   demi-gras à sa droite, au-dessus de la barre d'onglets (la place commune, lib/toast-placement.ts) ;
// - 4 s ; glisser vers le bas l'efface ; VoiceOver l'annonce. Un seul composant pour toute l'app (ToastBubble).
const VISIBLE_DURATION_MS = 4000;
// Le fondu court commun (theme/motion.ts, analyse « mouvement » du 16 décembre 2026 : 180, 220 et 120 ms avant),
// sur le fil de l'affichage (le site n'en a pas).
const FADE_IN_MS = duration.quick;
const FADE_OUT_MS = duration.quick;
const useNativeDriver = Platform.OS !== "web";
/** Écran quitté (build 11) : le message s'efface plus vite, pendant que l'écran suivant arrive. */
const LEAVE_FADE_MS = duration.quick;
/** Croquis 41 : un message qui porte « Annuler », VoiceOver allumé : au moins ce temps, pour aller jusqu'au bouton. */
const ACTION_WITH_SCREEN_READER_MS = 10000;
/** Croquis 56 : la hauteur de la capsule (une ligne) ; ses bouts sont des demi-cercles. */
const CAPSULE_HEIGHT = 40;
/** Croquis 56, glisser vers le bas : le geste commence au-delà de ce déplacement (un toucher reste un toucher)… */
const SWIPE_START = 6;
/** … et efface le message au-delà de cette distance, ou lancé assez vite vers le bas. */
const SWIPE_DISMISS = 24;
const SWIPE_VELOCITY = 0.4;

/** Croquis 41 « Annuler plutôt que confirmer » (validé par le fondateur le 16 décembre 2026) : UNE action au plus dans
 * le message (« Annuler »), à droite du texte. */
export interface ToastAction {
  label: string;
  onPress: () => void;
  /** Ce que fait le bouton, pour VoiceOver. */
  accessibilityHint?: string;
}

export interface ToastOptions {
  /** Durée d'affichage d'un message plus long à lire (4 s sinon, croquis 56). */
  durationMs?: number;
  /** Croquis 41 : le bouton du message (« Annuler »). Toucher le bouton efface aussi le message. */
  action?: ToastAction;
  /** Croquis 41 : appelé une seule fois, quand le message s'en va, quelle qu'en soit la raison : temps écoulé, autre
   * message, écran quitté, app passée en arrière-plan, bouton touché. Ce qui attendait sa fin part alors
   * (lib/undo-removal.ts : l'appel qui retire vraiment). */
  onHide?: () => void;
}

interface ToastContextValue {
  showToast: (message: string, options?: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
// Build 11 (point 15) : ce que le message ne couvre jamais, déclaré par les écrans (useToastKeepClear).
const KeepClearContext = createContext<KeepClearRegistry<View> | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  // Chaque message a son numéro : sur l'iPhone, sa couche est posée au-dessus
  // de ce qui est ouvert au moment où il s'affiche.
  const [toast, setToast] = useState<{ id: number; message: string; action: ToastAction | null } | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastId = useRef(0);
  const [keepClear] = useState(() => createKeepClearRegistry<View>());
  // Build 11, troisième vague (lib/toast-placement.ts, toastOnNavigation) : le message affiché, depuis quand, et s'il a
  // déjà passé un changement d'écran.
  const shown = useRef<{ id: number; at: number; carried: boolean } | null>(null);
  // Croquis 41 : ce qui attend la fin du message affiché (options.onHide), appelé une seule fois (`finish`).
  const ending = useRef<(() => void) | null>(null);
  const screenReader = useRef(false);
  useEffect(() => {
    if (Platform.OS === "web") return;
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((enabled) => {
        if (alive) screenReader.current = enabled;
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", (enabled) => {
      screenReader.current = enabled;
    });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);

  /** Le message affiché s'en va : ce qui attendait sa fin part, une seule fois. */
  const finish = useCallback(() => {
    const pending = ending.current;
    ending.current = null;
    pending?.();
  }, []);

  /** Effacer tout de suite le message affiché (bouton touché, app en arrière-plan). */
  const hideNow = useCallback(() => {
    const current = shown.current;
    finish();
    if (hideTimer.current) clearTimeout(hideTimer.current);
    shown.current = null;
    Animated.timing(opacity, { toValue: 0, duration: LEAVE_FADE_MS, easing: easing.standard, useNativeDriver }).start(() => {
      if (current) setToast((previous) => (previous?.id === current.id ? null : previous));
    });
  }, [finish, opacity]);

  const showToast = useCallback(
    (text: string, options?: ToastOptions) => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      // Croquis 41 : un message remplacé s'en va : ce qui attendait sa fin part maintenant.
      finish();
      ending.current = options?.onHide ?? null;
      const action = options?.action ?? null;
      lastId.current += 1;
      const id = lastId.current;
      shown.current = { id, at: Date.now(), carried: false };
      setToast({ id, message: text, action });
      // Les lecteurs d'écran ne voyaient pas passer ces confirmations
      // (audit Lot Q, A11Y-03). Sur le web, la zone annoncée ci-dessous (aria-live)
      // s'en charge. Sur l'iPhone, l'annonce attend la fin de la précédente (analyse VoiceOver du 16 décembre 2026) :
      // « Pièce envoyée » suivi du retour au résultat était coupé par l'annonce du changement d'écran.
      if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
      else if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(text);
      opacity.setValue(0);
      Animated.timing(opacity, { toValue: 1, duration: FADE_IN_MS, easing: easing.standard, useNativeDriver }).start();
      const wait = options?.durationMs ?? VISIBLE_DURATION_MS;
      hideTimer.current = setTimeout(() => {
        if (shown.current?.id === id) finish();
        // Un message arrivé pendant que celui-ci disparaît reste affiché.
        Animated.timing(opacity, { toValue: 0, duration: FADE_OUT_MS, easing: easing.standard, useNativeDriver }).start(() => {
          if (shown.current?.id === id) shown.current = null;
          setToast((current) => (current?.id === id ? null : current));
        });
      }, action && screenReader.current ? Math.max(wait, ACTION_WITH_SCREEN_READER_MS) : wait);
    },
    [opacity, finish]
  );

  // Croquis 41 : l'app passe en arrière-plan (ou, sur l'iPhone, le sélecteur d'apps s'ouvre) avec un message qui
  // attend sa fin : il s'en va, et ce qui attendait part tout de suite (un retrait n'attend pas une app fermée).
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" || (Platform.OS === "ios" && state === "inactive")) {
        if (ending.current) hideNow();
      }
    });
    return () => subscription.remove();
  }, [hideNow]);
  // Les messages démontés (app rechargée) : ce qui attendait la fin du message affiché part aussi.
  useEffect(() => () => finish(), [finish]);

  // Build 11, troisième vague (croquis 18) : « Recherche supprimée. » restait sur l'écran ouvert juste après. À chaque
  // changement d'écran (onglet, pièce ouverte, retour), le message affiché s'efface, sauf celui que le même geste vient
  // de montrer (« Pièce envoyée » puis le retour au résultat) : il passe une fois sur l'écran d'arrivée.
  const pathname = usePathname();
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    const current = shown.current;
    if (!current) return;
    if (toastOnNavigation(Date.now() - current.at, current.carried) === "keep") {
      shown.current = { ...current, carried: true };
      return;
    }
    shown.current = null;
    // Croquis 41 : écran quitté, le message s'en va : ce qui attendait sa fin part.
    finish();
    if (hideTimer.current) clearTimeout(hideTimer.current);
    Animated.timing(opacity, { toValue: 0, duration: LEAVE_FADE_MS, easing: easing.standard, useNativeDriver }).start(() =>
      setToast((previous) => (previous?.id === current.id ? null : previous))
    );
  }, [pathname, opacity]);

  // Valeur stable : les écrans qui s'en servent ne sont pas redessinés à chaque message.
  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      <KeepClearContext.Provider value={keepClear}>
        {children}
        {toast ? (
          <ToastBubble
            key={toast.id}
            message={toast.message}
            action={toast.action}
            onAction={() => {
              toast.action?.onPress();
              hideNow();
            }}
            // Croquis 56 : glissé vers le bas, le message s'en va comme à la fin de son temps (ce qui attendait part).
            onDismiss={hideNow}
            opacity={opacity}
            keepClear={keepClear}
          />
        ) : null}
      </KeepClearContext.Provider>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast doit être utilisé à l'intérieur de ToastProvider.");
  return ctx;
}

/** Une vue que le message flottant ne couvre jamais tant que son écran est au
 * premier plan (build 11, point 15) : la zone d'écriture d'une conversation, le
 * bouton principal d'une fiche (« Voir chez … »). À poser en `ref` ; le message
 * passe au-dessus d'elle. Écran quitté ou recouvert : plus comptée. */
export function useToastKeepClear(place = 0): (view: View | null) => void {
  const registry = useContext(KeepClearContext);
  const focused = useIsFocused();
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    if (!registry || !focused || !view) return;
    return registry.add(view);
  }, [registry, focused, view]);
  // La vue vient d'être posée ailleurs (la zone d'écriture, une fois le clavier arrivé ou parti) : le message la remesure.
  useEffect(() => registry?.moved(), [registry, place]);
  return useCallback((node: View | null) => setView(node), []);
}

/** Où sont, dans la fenêtre, les vues déclarées : mesurées à l'arrivée du
 * message, à chaque vue ajoutée ou retirée (écran quitté) et une fois le
 * clavier ouvert ou fermé (la zone d'écriture a alors fini de bouger). */
function useKeepClearFrames(registry: KeepClearRegistry<View>): KeepClearFrame[] {
  const [frames, setFrames] = useState<KeepClearFrame[]>([]);
  useEffect(() => {
    let alive = true;
    let run = 0;
    const measure = () => {
      const current = ++run;
      const views = registry.views();
      if (views.length === 0) {
        setFrames((previous) => (previous.length === 0 ? previous : []));
        return;
      }
      const found: (KeepClearFrame | null)[] = views.map(() => null);
      views.forEach((view, index) => {
        try {
          view.measureInWindow((_x, y, _width, height) => {
            if (!alive || current !== run) return;
            found[index] = { y, height };
            setFrames(found.filter((frame): frame is KeepClearFrame => frame !== null));
          });
        } catch {
          // Vue déjà retirée de l'écran : ignorée.
        }
      });
    };
    measure();
    const unsubscribe = registry.subscribe(measure);
    const keyboard =
      Platform.OS === "ios" ? [Keyboard.addListener("keyboardDidShow", measure), Keyboard.addListener("keyboardDidHide", measure)] : [];
    return () => {
      alive = false;
      unsubscribe();
      keyboard.forEach((subscription) => subscription.remove());
    };
  }, [registry]);
  return frames;
}

/** Hauteur du clavier de l'iPhone (0 ailleurs, ou clavier fermé), suivie tant
 * que le composant est affiché : le message, et aussi le menu en verre d'un
 * message (components/message-actions-sheet.tsx), qui se pose au-dessus. */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() => (Platform.OS === "ios" ? (Keyboard.metrics()?.height ?? 0) : 0));
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    const shown = (event: KeyboardEvent) => setHeight(event.endCoordinates.height);
    const hidden = () => setHeight(0);
    const subscriptions = [
      Keyboard.addListener("keyboardWillShow", shown),
      Keyboard.addListener("keyboardDidShow", shown),
      Keyboard.addListener("keyboardWillHide", hidden),
      Keyboard.addListener("keyboardDidHide", hidden),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  return height;
}

/** Le message. Sur l'iPhone, dans une couche au-dessus de toute l'app : une
 * feuille ouverte par-dessus les écrans (« Nouvelle publication », ajout au
 * Vault) le cachait, comme le clavier, au-dessus duquel il se place. VoiceOver
 * le lit par l'annonce : la couche ne le retient pas, et le message n'y est
 * pas lu une seconde fois — sauf quand il porte un bouton (croquis 41,
 * « Annuler ») : VoiceOver doit pouvoir l'atteindre.
 * Croquis 56 : la petite capsule sombre, centrée, aussi large que son texte ;
 * glissée vers le bas, elle s'efface (le reste de la ligne laisse passer le
 * doigt). */
function ToastBubble({
  message,
  action,
  onAction,
  onDismiss,
  opacity,
  keepClear,
}: {
  message: string;
  action: ToastAction | null;
  onAction: () => void;
  onDismiss: () => void;
  opacity: Animated.Value;
  keepClear: KeepClearRegistry<View>;
}) {
  const keyboardHeight = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keepClearFrames = useKeepClearFrames(keepClear);
  const [toastHeight, setToastHeight] = useState(TOAST_HEIGHT);
  const ios = Platform.OS === "ios";
  // Build 11 (point 15) : la même place partout, calculée comme la barre d'onglets ; au-dessus du clavier et de ce que l'écran déclare.
  const bottom = toastBottom({
    insetBottom: insets.bottom,
    insetTop: insets.top,
    barHeight: Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height,
    keyboardHeight,
    windowHeight,
    toastHeight,
    keepClear: keepClearFrames,
  });
  // Croquis 56 : la capsule suit le doigt vers le bas (jamais vers le haut) ; lâchée assez loin ou assez vite, elle
  // s'efface ; sinon elle revient à sa place. Un toucher simple (« Annuler ») reste au bouton.
  const drag = useRef(new Animated.Value(0)).current;
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const [swipe] = useState(() => {
    const settle = () => Animated.timing(drag, { toValue: 0, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > SWIPE_START && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_event, gesture) => drag.setValue(Math.max(0, gesture.dy)),
      onPanResponderRelease: (_event, gesture) => {
        if (gesture.dy > SWIPE_DISMISS || gesture.vy > SWIPE_VELOCITY) dismissRef.current();
        else settle();
      },
      onPanResponderTerminate: settle,
    });
  });
  const bubble = (
    <Animated.View pointerEvents="box-none" style={[styles.place, { opacity, bottom }]}>
      <Animated.View
        {...swipe.panHandlers}
        accessibilityElementsHidden={ios && !action}
        onLayout={(event) => setToastHeight(event.nativeEvent.layout.height)}
        style={[styles.toast, action ? styles.toastWithAction : null, { transform: [{ translateY: drag }] }]}
        testID="message-court"
      >
        <Text style={styles.toastText} accessibilityLiveRegion="polite">
          {message}
        </Text>
        {action ? (
          // Croquis 41 et 56 : « Annuler » à droite, en demi-gras, 44 pt sous le doigt (la capsule fait 40 pt) ; version 6 :
          // sans point entre les deux, l'espace et la graisse suffisent.
          <Pressable
            onPress={onAction}
            accessibilityRole="button"
            accessibilityHint={action.accessibilityHint}
            hitSlop={ACTION_HIT_SLOP}
            style={withPressed(styles.action)}
            testID="message-court-action"
          >
            <Text style={styles.actionLabel}>{action.label}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </Animated.View>
  );
  if (!ios) return bubble;
  return <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{bubble}</FullWindowOverlay>;
}

/** Les 4 pt qui manquent à « Annuler » (dans une capsule de 40 pt) pour les 44 pt sous le doigt. */
const ACTION_HIT_SLOP = { top: (size.touchTarget - CAPSULE_HEIGHT) / 2, bottom: (size.touchTarget - CAPSULE_HEIGHT) / 2 };

const styles = themedStyles(() => ({
  // La ligne du message, à la marge des écrans ; la capsule y est centrée, aussi large que son texte (jamais plus que la ligne).
  place: { position: "absolute", left: space.page, right: space.page, alignItems: "center" },
  // Croquis 56 : la petite capsule sombre des deux thèmes (jetons `capsule`, `capsuleFilet`), 40 pt de haut, ses bouts
  // en demi-cercle ; un long message passe à la ligne (rien n'est coupé), la capsule grandit.
  toast: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    maxWidth: "100%",
    minHeight: CAPSULE_HEIGHT,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: CAPSULE_HEIGHT / 2,
    borderCurve: "continuous",
    backgroundColor: color.capsule,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.capsuleFilet,
    shadowColor: color.ombre,
    shadowOpacity: 0.16,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  toastText: { flexShrink: 1, color: color.surNuit, fontSize: font.secondary, lineHeight: lineHeight.secondary },
  // Croquis 41 et 56 : « Annuler » a sa propre marge ; la capsule la rend à droite.
  toastWithAction: { paddingVertical: 0, paddingRight: space.xs, gap: space.xs },
  action: { minHeight: CAPSULE_HEIGHT, minWidth: size.touchTarget, paddingHorizontal: space.sm, alignItems: "center", justifyContent: "center" },
  actionLabel: { color: color.surNuit, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold },
}));
