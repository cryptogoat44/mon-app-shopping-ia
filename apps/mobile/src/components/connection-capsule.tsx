import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePathname } from "expo-router";
import { t } from "@/i18n";
import { connectivity, type ConnectionState } from "@/lib/connectivity";
import { useConnectionChecking, useConnectionState, useConnectivityWatch } from "@/lib/use-connectivity";
import { color, font, lineHeight, radius, serifLineHeight, size, space, weight } from "@/theme/tokens";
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

/** La place de la capsule, sous la zone du haut : sous la barre d'une racine d'onglet (le grand titre, la plus haute
 * des barres, components/screen-header.tsx), 8 pt plus bas. La même sur tous les écrans. */
export const CAPSULE_TOP = space.md + serifLineHeight.display + space.sm + space.sm;
/** Le fondu court commun (theme/motion.ts), le même que les autres messages qui paraissent sur place. */
const FADE_MS = duration.quick;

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

  useAnnouncements(state);

  if (!shown) return null;
  const offline = shown === "offline";
  return (
    <View pointerEvents="box-none" style={[styles.place, { top: insets.top + CAPSULE_TOP }]}>
      <Animated.View style={{ opacity }}>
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
              {`${t.connectivity.offline} · `}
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
  place: { position: "absolute", left: space.md, right: space.md, alignItems: "center", zIndex: 20 },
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
