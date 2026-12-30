import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePathname } from "expo-router";
import { t } from "@/i18n";
import { capsuleRoom } from "@/lib/capsule-room";
import { connectivity, type ConnectionState } from "@/lib/connectivity";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { useConnectionChecking, useConnectionState, useConnectivityWatch } from "@/lib/use-connectivity";
import { HEADER_HEIGHT } from "@/components/screen-header";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { pressedStyle } from "@/theme/pressed";
import { duration } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 35 « Hors ligne, un seul message » (validé par le fondateur le 16 décembre 2026 : « Croquis 34 à 38
// validés ») : « Une seule capsule, toujours au même endroit, dans toute l'app. Elle part seule quand le réseau
// revient. » En haut, centrée, juste sous la barre du haut d'un onglet : « Pas de connexion · Réessayer » (un point gris,
// « Réessayer » en demi-gras ; toute la capsule se touche), ou « Spotto se réveille… » avec une petite roue quand le
// membre attend un appel depuis plus de 6 s et que le serveur gratuit redémarre (« Fini les roues qui tournent sans
// explication. »). Pas de verre (R15 : le verre est pour la barre et les messages) : la surface, un filet, une ombre
// douce. Elle paraît et part en fondu (aussi sous « Réduire les animations ») ; VoiceOver l'entend une fois, et
// « De nouveau en ligne » quand le réseau revient. Montée UNE fois, à la racine (app/_layout.tsx), par-dessus la
// navigation ; la logique : lib/connectivity.ts.

/** La place de la capsule, sous la zone du haut : sous la barre de l'écran (la même hauteur partout,
 * components/screen-header.tsx), 8 pt plus bas. La même sur tous les écrans, sauf ceux de `IN_BAR_ON`. */
export const CAPSULE_TOP = HEADER_HEIGHT + space.sm;
/** Le fondu court commun (theme/motion.ts), le même que les autres messages qui paraissent sur place. */
const FADE_MS = duration.quick;

/** La connexion et l'inscription : leur titre commence juste sous la barre, où la capsule le couvrait (simulateur du fondateur sur
 * 5e8f1b9, 26 décembre 2026). Elle s'y pose dans la barre, à droite de « ‹ » et jamais sur lui : le titre se lit toujours. Aux tailles
 * de texte d'accessibilité, trop haute pour la barre, elle garde sa place partout. */
const IN_BAR_ON = new Set(["/sign-in", "/sign-up", "/mot-de-passe-oublie", "/nouveau-mot-de-passe"]);
const IN_BAR_TOP = (HEADER_HEIGHT - size.buttonCompact) / 2;
/** La place de « ‹ », gardée des deux côtés : la capsule reste au milieu. */
const IN_BAR_SIDE = size.touchTarget + space.sm;

/** Sur l'écran « Connexion à Spotto… » du démarrage, qui dit déjà ce qui se passe : rien de plus. */
const HIDDEN_ON = new Set(["/connexion"]);

/** La sonde et les écouteurs (retour dans l'app, réseau du navigateur), branchés une fois pour toute l'app, dès le
 * lancement (app/_layout.tsx) : aussi pendant le démarrage, où la capsule n'est pas encore affichée. */
export function ConnectivityWatch() {
  useConnectivityWatch();
  return null;
}

export function ConnectionCapsule() {
  const state = useConnectionState();
  const checking = useConnectionChecking();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const inBar = IN_BAR_ON.has(pathname) && fontScale < ACCESSIBILITY_TEXT_SCALE_FROM;
  const wanted: Exclude<ConnectionState, "online"> | null = state === "online" || HIDDEN_ON.has(pathname) ? null : state;
  // Ce qui est montré : la capsule voulue, ou la dernière pendant qu'elle part en fondu.
  const [shown, setShown] = useState(wanted);
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (wanted) {
      setShown(wanted);
      Animated.timing(opacity, { toValue: 1, duration: FADE_MS, useNativeDriver: Platform.OS !== "web" }).start();
      return;
    }
    Animated.timing(opacity, { toValue: 0, duration: FADE_MS, useNativeDriver: Platform.OS !== "web" }).start(({ finished }) => {
      if (finished) setShown(null);
    });
  }, [wanted, opacity]);

  // La place qu'elle prend sous la barre : les écrans dont elle couvrirait la première ligne la lui laissent (lib/capsule-room.ts).
  const [height, setHeight] = useState(0);
  useEffect(() => {
    capsuleRoom.set(wanted && !inBar && height > 0 ? space.sm + height : 0);
  }, [wanted, inBar, height]);

  useAnnouncements(state);

  if (!shown) return null;
  const offline = shown === "offline";
  return (
    <View pointerEvents="box-none" style={[styles.place, inBar ? styles.inBar : null, { top: insets.top + (inBar ? IN_BAR_TOP : CAPSULE_TOP) }]}>
      <Animated.View style={{ opacity }} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
        {offline ? (
          <Pressable
            onPress={() => connectivity.retryNow()}
            disabled={checking}
            hitSlop={(size.touchTarget - size.buttonCompact) / 2}
            accessibilityRole="button"
            accessibilityLabel={`${t.connectivity.offlineLabel}. ${t.connectivity.retry}`}
            accessibilityHint={t.connectivity.retryHint}
            accessibilityState={{ busy: checking }}
            style={({ pressed }) => [styles.capsule, pressed ? pressedStyle : null]}
            testID="capsule-hors-ligne"
          >
            {checking ? <ActivityIndicator size="small" color={color.acier} style={styles.spinner} /> : <View style={styles.dot} />}
            <Text style={styles.text}>
              {`${t.connectivity.offline}\u2002`}
              <Text style={styles.action}>{t.connectivity.retry}</Text>
            </Text>
          </Pressable>
        ) : (
          <View style={styles.capsule} accessibilityRole="text" accessibilityLiveRegion="polite" testID="capsule-reveil">
            <ActivityIndicator size="small" color={color.acier} style={styles.spinner} />
            <Text style={styles.text}>
              {t.connectivity.waking}
            </Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

/** VoiceOver : la connexion perdue, le réveil du serveur, puis « De nouveau en ligne », une fois chacun (le site lit la
 * zone annoncée de la capsule). */
function useAnnouncements(state: ConnectionState): void {
  const previous = useRef<ConnectionState>(state);
  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (Platform.OS === "web" || before === state) return;
    const text = state === "offline" ? t.connectivity.offlineLabel : state === "waking" ? t.connectivity.waking : before === "offline" ? t.connectivity.backOnline : null;
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [state]);
}

const styles = themedStyles(() => ({
  place: { position: "absolute", left: space.page, right: space.page, alignItems: "center", zIndex: 20 },
  inBar: { left: IN_BAR_SIDE, right: IN_BAR_SIDE },
  capsule: {
    minHeight: size.buttonCompact,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.full,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    shadowColor: color.ombre,
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  dot: { width: space.sm, height: space.sm, borderRadius: radius.full, backgroundColor: color.acier },
  spinner: { transform: [{ scale: 0.8 }] },
  text: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  action: { fontWeight: weight.semibold },
}));
