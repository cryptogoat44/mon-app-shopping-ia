import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Keyboard, Platform, Text, useWindowDimensions, type KeyboardEvent, type View } from "react-native";
import { useIsFocused, usePathname } from "expo-router";
import { FullWindowOverlay } from "react-native-screens";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, radius, space } from "@/theme/tokens";
import { duration, easing } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";
import { FLOATING_BAR } from "./tab-bar-metrics";
import { createKeepClearRegistry, toastBottom, TOAST_HEIGHT, toastOnNavigation, type KeepClearFrame, type KeepClearRegistry } from "./toast-placement";

// Petite confirmation flottante pour les actions qui n'ont pas déjà leur
// propre retour visuel (ex. un bouton qui change de libellé). Un seul
// toast affiché à la fois — une nouvelle demande remplace la précédente.
const VISIBLE_DURATION_MS = 2200;
// Le fondu court commun (theme/motion.ts, analyse « mouvement » du 16 décembre 2026 : 180, 220 et 120 ms avant),
// sur le fil de l'affichage (le site n'en a pas).
const FADE_IN_MS = duration.quick;
const FADE_OUT_MS = duration.quick;
const useNativeDriver = Platform.OS !== "web";
/** Écran quitté (build 11) : le message s'efface plus vite, pendant que l'écran suivant arrive. */
const LEAVE_FADE_MS = duration.quick;

export interface ToastOptions {
  /** Durée d'affichage d'un message plus long à lire (2,2 s sinon). */
  durationMs?: number;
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
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastId = useRef(0);
  const [keepClear] = useState(() => createKeepClearRegistry<View>());
  // Build 11, troisième vague (lib/toast-placement.ts, toastOnNavigation) : le message affiché, depuis quand, et s'il a
  // déjà passé un changement d'écran.
  const shown = useRef<{ id: number; at: number; carried: boolean } | null>(null);

  const showToast = useCallback(
    (text: string, options?: ToastOptions) => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      lastId.current += 1;
      const id = lastId.current;
      shown.current = { id, at: Date.now(), carried: false };
      setToast({ id, message: text });
      // Les lecteurs d'écran ne voyaient pas passer ces confirmations
      // (audit Lot Q, A11Y-03). Sur le web, la zone annoncée ci-dessous (aria-live)
      // s'en charge. Sur l'iPhone, l'annonce attend la fin de la précédente (analyse VoiceOver du 16 décembre 2026) :
      // « Pièce envoyée » suivi du retour au résultat était coupé par l'annonce du changement d'écran.
      if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
      else if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(text);
      opacity.setValue(0);
      Animated.timing(opacity, { toValue: 1, duration: FADE_IN_MS, easing: easing.standard, useNativeDriver }).start();
      hideTimer.current = setTimeout(() => {
        // Un message arrivé pendant que celui-ci disparaît reste affiché.
        Animated.timing(opacity, { toValue: 0, duration: FADE_OUT_MS, easing: easing.standard, useNativeDriver }).start(() => {
          if (shown.current?.id === id) shown.current = null;
          setToast((current) => (current?.id === id ? null : current));
        });
      }, options?.durationMs ?? VISIBLE_DURATION_MS);
    },
    [opacity]
  );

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
        {toast ? <ToastBubble key={toast.id} message={toast.message} opacity={opacity} keepClear={keepClear} /> : null}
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
export function useToastKeepClear(): (view: View | null) => void {
  const registry = useContext(KeepClearContext);
  const focused = useIsFocused();
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    if (!registry || !focused || !view) return;
    return registry.add(view);
  }, [registry, focused, view]);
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
 * pas lu une seconde fois. */
function ToastBubble({ message, opacity, keepClear }: { message: string; opacity: Animated.Value; keepClear: KeepClearRegistry<View> }) {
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
  const bubble = (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden={ios}
      onLayout={(event) => setToastHeight(event.nativeEvent.layout.height)}
      style={[styles.toast, { opacity, bottom }]}
    >
      <Text style={styles.toastText} accessibilityLiveRegion="polite">
        {message}
      </Text>
    </Animated.View>
  );
  if (!ios) return bubble;
  return <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{bubble}</FullWindowOverlay>;
}

const styles = themedStyles(() => ({
  toast: {
    position: "absolute",
    left: space.xl,
    right: space.xl,
    backgroundColor: color.encre,
    borderRadius: radius.full,
    paddingVertical: 12,
    paddingHorizontal: space.lg,
    alignItems: "center",
  },
  toastText: { color: color.blanc, fontSize: font.secondary, fontWeight: "600" },
}));
