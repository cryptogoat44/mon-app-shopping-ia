// Build 9, lot « Instagram prévisible » (décision 1 bis : « Oui ») : avant d'afficher une publication Instagram dans
// l'app iPhone, savoir si elle se lira. Monté SEULEMENT par app/(app)/spot/lecteur.tsx, derrière
// INSTAGRAM_ELSEWHERE_CARD (éteint) : éteint, rien de ce fichier n'est appelé.
// - Sous le voile « Préparation… » (MediaPreparing), en même temps : la pré-lecture des oui/non par le téléphone
//   (lib/instagram-precheck.ts, seulement avec l'accord du lecteur d'Instagram : la règle du build 6) et les pièces
//   déjà trouvées depuis la vidéo (GET /api/video-links/pieces).
// - La pré-lecture est attendue au plus IG_PRECHECK_WAIT_MS. Non lisible → la carte « À voir dans Instagram »
//   (components/instagram-elsewhere-card.tsx) ; lisible, inconnu ou trop tard → `children`, l'écran du build 8, tel
//   quel. Un verdict arrivé après l'attente n'est PAS appliqué : il est seulement compté (`late`).
// - Cas inconnu (mur de connexion, réseau, page changée) : jamais la carte, on ne dit jamais « réservée ». La ligne
//   passagère « La vidéo ne démarre pas ? » (InstagramNotStartingLine) n'a pas de place dans l'écran du build 8 : elle
//   n'est pas montrée ici ; le lot du lecteur Instagram la posera sous le lecteur officiel.
// Le lot « branchement » fera tourner la pré-lecture en même temps que le lecteur officiel.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { normalizeVideoLink } from "@monapp/shared-types";
import { color, font, size, space } from "@/theme/tokens";
import { lienDansUnePhrase } from "@/theme/accent";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { fetchFoundPieces } from "@/lib/api";
import { precheckInstagram } from "@/lib/instagram-precheck";
import { igCardDecision, playabilityKind, playabilityVerdict, type IgCardReason } from "@/lib/instagram-playability";
import { isNetworkError } from "@/lib/network-error";
import { readPlayerConsent } from "@/lib/player-access";
import { isInstagramPost } from "@/lib/player-state";
import { PLAYER_CONSENT_GATE } from "@/lib/spot-flags";
import { closeSpotter } from "@/lib/spot-navigation";
import { pendingVideoLinks } from "@/lib/pending-video-link-store";
import { MediaPreparing } from "@/components/media-preparing";
import { InstagramElsewhereCard, type FoundPiecesState } from "@/components/instagram-elsewhere-card";
import { themedStyles } from "@/theme/themed-styles";

/** L'attente la plus longue de la pré-lecture ; au-delà, l'écran du build 8, et le verdict tardif n'est que compté. */
export const IG_PRECHECK_WAIT_MS = 1_500;
/** Hauteur de la barre « ‹ Retour / Fermer » et de la place sous le cadre (croquis v3 : 4 + 108 + 44). */
const NAV_HEIGHT = 44;
const BELOW_FRAME = 156;
const FADE_MS = 200;

type GateState = { kind: "waiting" } | { kind: "card"; reason: IgCardReason } | { kind: "children" };

function TopBar({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  return (
    <View style={styles.nav}>
      <Pressable onPress={onBack} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
        <Text style={styles.navLabel}>‹ {t.common.back}</Text>
      </Pressable>
      <Pressable onPress={() => closeSpotter(router)} style={[styles.navSide, styles.navRight]} accessibilityRole="button">
        <Text style={styles.navLabel}>{t.spotter.close}</Text>
      </Pressable>
    </View>
  );
}

/** « La vidéo ne démarre pas ? Ouvrir dans Instagram › » : la ligne passagère d'un cas inconnu (jamais « réservée »),
 * pour le lot du lecteur Instagram (l'écran du build 8 n'a pas de place pour elle). */
export function InstagramNotStartingLine({ url }: { url: string }) {
  const texts = t.videoLink.elsewhere;
  return (
    <Pressable onPress={() => void Linking.openURL(url).catch(() => {})} style={styles.hintLine} accessibilityRole="link" accessibilityLabel={`${texts.notStartingLead} ${texts.notStartingLink}`}>
      <Text style={styles.hintText}>
        {texts.notStartingLead} <Text style={styles.hintLink}>{texts.notStartingLink}</Text>
      </Text>
    </Pressable>
  );
}

export function InstagramPrecheckGate({ url, children }: { url: string; children: ReactNode }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const link = normalizeVideoLink(url);
  const openUrl = link?.canonicalUrl ?? url;
  const [state, setState] = useState<GateState>({ kind: "waiting" });
  const [pieces, setPieces] = useState<FoundPiecesState>({ kind: "loading" });
  const piecesRun = useRef<AbortController | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;

  const loadPieces = useCallback(() => {
    piecesRun.current?.abort();
    const run = new AbortController();
    piecesRun.current = run;
    setPieces({ kind: "loading" });
    fetchFoundPieces(url, run.signal)
      .then((list) => {
        if (!run.signal.aborted) setPieces(list === null ? { kind: "off" } : { kind: "ready", pieces: list });
      })
      .catch((error: unknown) => {
        if (!run.signal.aborted) setPieces({ kind: "failed", offline: isNetworkError(error) });
      });
  }, [url]);

  useEffect(() => {
    const run = new AbortController();
    let decided = false;
    loadPieces();
    const timer = setTimeout(() => {
      if (decided) return;
      decided = true;
      setState({ kind: "children" });
    }, IG_PRECHECK_WAIT_MS);
    void (async () => {
      // Le téléphone ne contacte Instagram qu'avec l'accord du lecteur d'Instagram (règle du build 6) ; sans lui,
      // aucune pré-lecture, rien n'est compté, et l'écran du build 8 demande l'accord comme avant.
      const consent = PLAYER_CONSENT_GATE ? (await readPlayerConsent()).instagram : true;
      if (run.signal.aborted) return;
      if (!consent) {
        if (!decided) {
          decided = true;
          clearTimeout(timer);
          setState({ kind: "children" });
        }
        return;
      }
      const precheck = await precheckInstagram(url, { signal: run.signal });
      if (run.signal.aborted) return;
      track("ig_playability", { verdict: playabilityVerdict(precheck), source: "precheck", kind: playabilityKind(precheck), late: decided ? "yes" : "no" });
      if (decided) return;
      decided = true;
      clearTimeout(timer);
      const decision = igCardDecision({ precheck, embed: "pending" });
      if (decision.show !== "card") return setState({ kind: "children" });
      // « Votre prochaine capture d'écran (dans les 10 minutes) sera associée à cette vidéo » : le lien est mis en attente.
      void pendingVideoLinks.hold({ url: openUrl, platform: "instagram", creatorHandle: link?.creatorHandle ?? null });
      setState({ kind: "card", reason: decision.reason });
    })();
    return () => {
      run.abort();
      clearTimeout(timer);
      piecesRun.current?.abort();
    };
    // Une visite par lien (lecteur.tsx monte un nouvel écran pour un autre lien).
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  // La carte arrive en fondu (gardé sous « Réduire les animations » : un fondu, pas un mouvement).
  useEffect(() => {
    if (state.kind === "card") Animated.timing(opacity, { toValue: 1, duration: FADE_MS, useNativeDriver: true }).start();
  }, [state.kind, opacity]);

  if (state.kind === "children") return <>{children}</>;

  const back = () => {
    if (state.kind === "card") track("ig_not_playable_action", { action: "back" });
    router.back();
  };

  if (state.kind === "card") {
    return (
      <SafeAreaView style={styles.screen}>
        <TopBar onBack={back} />
        <Animated.View style={[styles.fill, { opacity }]}>
          <ScrollView contentContainerStyle={styles.content}>
            <InstagramElsewhereCard url={openUrl} reason={state.reason} pieces={pieces} onRetry={loadPieces} />
          </ScrollView>
        </Animated.View>
      </SafeAreaView>
    );
  }

  // Le voile, au cadre de la vidéo (croquis v3 : hauteur sûre − 44 − 156, largeur 9/16, dans la largeur de l'écran).
  const available = screen.height - insets.top - insets.bottom - NAV_HEIGHT - BELOW_FRAME;
  const frameWidth = Math.max(0, Math.floor(Math.min(screen.width - insets.left - insets.right - 2 * space.md, (available * 9) / 16)));
  const frameHeight = Math.floor((frameWidth * 16) / 9);
  return (
    <SafeAreaView style={styles.screen}>
      <TopBar onBack={back} />
      <View style={styles.waiting}>{frameWidth > 0 ? <MediaPreparing kind={isInstagramPost(url) ? "post" : "video"} progress={null} width={frameWidth} height={frameHeight} /> : null}</View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  fill: { flex: 1 },
  nav: { height: NAV_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: 8, justifyContent: "center" },
  navRight: { alignItems: "flex-end" },
  navLabel: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  waiting: { alignItems: "center" },
  hintLine: { minHeight: size.touchTarget, justifyContent: "center" },
  hintText: { fontSize: font.caption, lineHeight: 18, color: color.acier },
  hintLink: { ...lienDansUnePhrase, color: color.vert },
}));
