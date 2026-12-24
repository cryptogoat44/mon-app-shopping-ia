import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { t } from "@/i18n";
import { WAKING_NOTICE_AFTER_MS } from "@/lib/root-route";
import { useAnnounce } from "@/lib/accessibility";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { themedStyles } from "@/theme/themed-styles";

// Attente d'une réponse du serveur : démarrage du site, relances du
// chargement du profil (écran « connexion »). Jamais une page vide (charte,
// règle 1). Au-delà de quelques secondes, un message honnête : le serveur
// gratuit se met en veille sans visite (demande du fondateur, 2026-10-16).

/** LE message pleine page (version 6) : attente, hors ligne, mise à jour, page introuvable, page partagée disparue. Le
 * message à gauche, au milieu ; `actions` : les boutons en bas, sous le pouce, comme à l'accueil ; `header` : la barre de
 * l'écran ; `footer` : les liens posés sous les boutons. */
export function ConnectingScreen({ header, actions, footer, children }: { header?: ReactNode; actions?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen}>
      {header}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {children}
      </ScrollView>
      {actions || footer ? (
        <View style={styles.actions}>
          {actions}
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** Le titre et la phrase d'un message pleine page. */
export function PageMessage({ title, body, children }: { title: string; body?: string | null; children?: ReactNode }) {
  // Texte agrandi : aucun mot du titre ne se coupe (« momentanément » ; lib/text-fit.ts).
  const { width } = useWindowDimensions();
  const titleCap = Math.min(LARGE_TITLE_MAX_SCALE, wordSafeMaxScale(title, font.display, contentWidth(width), "serif"));
  return (
    <View accessibilityLiveRegion="polite">
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={titleCap}>
        {title}
      </Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {children}
    </View>
  );
}

/** « connecting » : les premières secondes ; « waking » : le serveur se
 * réveille ; « failed » : tous les essais ont échoué ; « offline » (build 11,
 * erreurs, point 12) : le téléphone n'a pas de réseau — dit tout de suite,
 * jamais « le serveur se réveille » pendant une minute en mode avion. */
export function ConnectingNotice({ state }: { state: "connecting" | "waking" | "failed" | "offline" }) {
  const title =
    state === "offline" ? t.connection.offlineTitle : state === "failed" ? t.connection.failedTitle : state === "waking" ? t.connection.wakingTitle : t.connection.connectingTitle;
  const body = state === "offline" ? t.connection.offlineBody : state === "failed" ? t.connection.failedBody : state === "waking" ? t.connection.wakingBody : null;
  // La zone annoncée ne parle que sur Android et sur le site : l'iPhone dit le serveur qui se réveille ou l'échec
  // par une annonce (analyse VoiceOver du 16 décembre 2026).
  useAnnounce(body ? `${title}. ${body}` : null);
  return (
    <View>
      {state === "failed" || state === "offline" ? null : <ActivityIndicator color={color.encre} style={styles.spinner} />}
      <PageMessage title={title} body={body} />
    </View>
  );
}

/** Site, pendant le démarrage (session et profil en cours de lecture). */
export function StartupWaiting() {
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaking(true), WAKING_NOTICE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <ConnectingScreen>
      <ConnectingNotice state={waking ? "waking" : "connecting"} />
    </ConnectingScreen>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { flexGrow: 1, justifyContent: "center", paddingHorizontal: space.page, paddingVertical: space.section, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  actions: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.sm, gap: space.xs, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  spinner: { alignSelf: "flex-start", marginBottom: space.page },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  body: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.secondary },
}));
