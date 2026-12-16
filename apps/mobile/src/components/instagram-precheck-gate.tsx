// Build 9, lot « Instagram prévisible » (décision 1 bis : « Oui »), branché par le lot « branchement » : avant
// d'afficher une publication Instagram dans l'app iPhone, savoir si elle se lira. Monté SEULEMENT par
// components/official-gate.tsx, autour de l'écran du lecteur officiel d'Instagram (après l'accord pour Instagram).
// - Le lecteur officiel est monté TOUT DE SUITE (`children`, sous son propre voile « Préparation… ») et, en même
//   temps : la pré-lecture des oui/non par le téléphone (lib/instagram-precheck.ts, seulement avec l'accord du lecteur
//   d'Instagram : la règle du build 6) et les pièces déjà trouvées depuis la vidéo (GET /api/video-links/pieces).
// - La pré-lecture est attendue au plus IG_PRECHECK_WAIT_MS. Non lisible → la carte « À voir dans Instagram »
//   (components/instagram-elsewhere-card.tsx) prend la place du lecteur ; lisible, inconnu ou trop tard → le lecteur,
//   qui continue. Un verdict arrivé après l'attente n'est PAS appliqué : il est seulement compté (`late`) ; le script
//   de la carte relit de toute façon les mêmes oui/non (filet), et l'appelant passe alors `unplayable`.
// - `unplayable` (de l'appelant : Meta refuse l'intégration, ou le script lit que la vidéo ne se lit pas ici) → la
//   carte, avec sa raison.
// - Cas inconnu (mur de connexion, réseau, page changée) : jamais la carte, on ne dit jamais « réservée ».
import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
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
import { PLAYER_CONSENT_GATE } from "@/lib/spot-flags";
import { closeSpotter } from "@/lib/spot-navigation";
import { pendingVideoLinks } from "@/lib/pending-video-link-store";
import { InstagramElsewhereCard, type FoundPiecesState } from "@/components/instagram-elsewhere-card";
import { themedStyles } from "@/theme/themed-styles";

/** L'attente la plus longue de la pré-lecture ; au-delà, l'écran du build 8, et le verdict tardif n'est que compté. */
export const IG_PRECHECK_WAIT_MS = 1_500;

/** Build 10 (enregistrement d'écran du fondateur du 13 décembre 2026 : à l'ouverture d'une publication de photos, la
 * mise en page d'une vidéo, « Vidéo Instagram », puis celle des photos) : la sorte de la publication lue par la
 * pré-lecture, transmise au lecteur dès qu'elle est connue (null : pas encore, ou illisible). */
export const IgKnownKindContext = createContext<"video" | "photos" | "mixed" | null>(null);
/** Build 11 (croquis 20, « Instagram mêlé en plein cadre », validé par le fondateur le 15 décembre 2026) : le format
 * de la publication lu par la pré-lecture (largeur ÷ hauteur, null : inconnu), et la pré-lecture finie (son verdict,
 * ou l'attente passée). Le lecteur d'une publication (« /p/ ») n'est monté qu'ensuite : le cadre d'une publication
 * mêlée est calculé AVANT, à son format, et ne change plus (components/official-gate.tsx). Hors de la porte : rien à
 * attendre. */
export const IgPreReadContext = createContext<{ aspect: number | null; settled: boolean }>({ aspect: null, settled: true });
/** Hauteur de la barre « ‹ Retour / Fermer » (croquis v3). */
const NAV_HEIGHT = 44;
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

export function InstagramPrecheckGate({ url, unplayable = null, children }: { url: string; unplayable?: IgCardReason | null; children: ReactNode }) {
  const router = useRouter();
  const link = normalizeVideoLink(url);
  const openUrl = link?.canonicalUrl ?? url;
  const [state, setState] = useState<GateState>({ kind: "waiting" });
  const [knownKind, setKnownKind] = useState<"video" | "photos" | "mixed" | null>(null);
  const [knownAspect, setKnownAspect] = useState<number | null>(null);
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
      if (precheck.playable === true) setKnownKind(precheck.kind);
      if (precheck.playable === true) setKnownAspect(precheck.aspect);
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

  // La carte arrive en fondu (gardé sous « Réduire les animations » : un fondu, pas un mouvement) : plus bas.

  // L'appelant sait que la vidéo ne se lit pas ici (Meta refuse l'intégration ; le script de la carte l'a lu) : la carte.
  const cardReason = state.kind === "card" ? state.reason : unplayable;
  useEffect(() => {
    if (state.kind === "card" || unplayable === null) return;
    void pendingVideoLinks.hold({ url: openUrl, platform: "instagram", creatorHandle: link?.creatorHandle ?? null });
    // Une fois, quand l'appelant le dit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unplayable]);
  useEffect(() => {
    if (cardReason !== null) Animated.timing(opacity, { toValue: 1, duration: FADE_MS, useNativeDriver: true }).start();
  }, [cardReason, opacity]);

  const preRead = useMemo(() => ({ aspect: knownAspect, settled: state.kind !== "waiting" }), [knownAspect, state.kind]);

  // Pendant la pré-lecture et ensuite : le lecteur officiel, monté tout de suite (sous son propre voile) ; build 11 :
  // celui d'une publication attend la fin de la pré-lecture (1,5 s au plus), dans la page d'attente.
  if (cardReason === null)
    return (
      <IgKnownKindContext.Provider value={knownKind}>
        <IgPreReadContext.Provider value={preRead}>{children}</IgPreReadContext.Provider>
      </IgKnownKindContext.Provider>
    );

  const back = () => {
    track("ig_not_playable_action", { action: "back" });
    router.back();
  };

  return (
    <SafeAreaView style={styles.screen}>
      <TopBar onBack={back} />
      <Animated.View style={[styles.fill, { opacity }]}>
        <ScrollView contentContainerStyle={styles.content}>
          <InstagramElsewhereCard url={openUrl} reason={cardReason} pieces={pieces} onRetry={loadPieces} />
        </ScrollView>
      </Animated.View>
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
