// Build 9, lot « Instagram prévisible » (décision 1 bis : « Oui »), branché par le lot « branchement » : avant
// d'afficher une publication Instagram dans l'app iPhone, savoir si elle se lira. Monté SEULEMENT par
// components/official-gate.tsx, autour de l'écran du lecteur officiel d'Instagram (après l'accord pour Instagram).
// - Le lecteur officiel est monté TOUT DE SUITE (`children`, sous son propre voile « Préparation… ») et, en même
//   temps : la pré-lecture des oui/non par le téléphone (lib/instagram-precheck.ts, seulement avec l'accord du lecteur
//   d'Instagram : la règle du build 6) et les pièces déjà trouvées depuis la vidéo (GET /api/video-links/pieces).
// - La pré-lecture est attendue au plus IG_PRECHECK_WAIT_MS, puis le lecteur continue sans elle. Ce qu'elle dit est une
//   LECTURE parmi d'autres (`onRead`) : l'appelant les compte avec celles du lecteur et la réponse de Meta
//   (lib/instagram-verdict.ts). Avant le 1er janvier 2027, son « non » mettait la carte à lui seul, et pour de bon.
// - Un « non » est relu d'ici, sous « Préparation… » ; quand les lectures s'accordent, la carte « À voir dans
//   Instagram » (components/instagram-elsewhere-card.tsx) prend la place du lecteur, et le téléphone vérifie encore
//   derrière elle, aussi au retour dans l'app : un seul « oui » rend la place au lecteur.
// - Cas inconnu (mur de connexion, réseau, page changée) : jamais la carte, on ne dit jamais « réservée ».
import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, AppState, Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useRouter } from "expo-router";
import { normalizeVideoLink } from "@monapp/shared-types";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { duration, easing } from "@/theme/motion";
import { lienDansUnePhrase } from "@/theme/accent";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { fetchFoundPieces } from "@/lib/api";
import { precheckInstagram } from "@/lib/instagram-precheck";
import { playabilityKind, playabilityVerdict } from "@/lib/instagram-playability";
import { IG_CARD_LOOKS_MAX, igCard, igDisputed, igNextLook, type IgReading, type IgReadings } from "@/lib/instagram-verdict";
import { isNetworkError } from "@/lib/network-error";
import { readPlayerConsent } from "@/lib/player-access";
import { autoRetryBudget } from "@/lib/player-patience";
import { PLAYER_CONSENT_GATE } from "@/lib/spot-flags";
import { closeSpotter } from "@/lib/spot-navigation";
import { pendingVideoLinks } from "@/lib/pending-video-link-store";
import { InstagramElsewhereCard, type FoundPiecesState } from "@/components/instagram-elsewhere-card";
import { SpotFlowHeader } from "@/components/spot-flow-header";
import { themedStyles } from "@/theme/themed-styles";

/** L'attente la plus longue de la pré-lecture ; au-delà, le lecteur continue sans elle. */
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
/** Le fondu court commun (theme/motion.ts ; 200 ms avant). */
const FADE_MS = duration.quick;

/** Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter, la même que le lecteur. */
function TopBar({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  return <SpotFlowHeader onBack={onBack} onClose={() => closeSpotter(router)} />;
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

/** `readings` : toutes les lectures, comptées par l'appelant ; `paused` : l'écran est recouvert, rien ne part ; `held` : le
 * membre a une pièce entourée ou une recherche en cours sur le lecteur, la carte attend qu'il ait fini. */
export function InstagramPrecheckGate({ url, readings, paused, held, onRead, children }: { url: string; readings: IgReadings; paused: boolean; held: boolean; onRead: (reading: IgReading) => void; children: ReactNode }) {
  const router = useRouter();
  const link = normalizeVideoLink(url);
  const openUrl = link?.canonicalUrl ?? url;
  /** La première lecture est finie, ou l'attente passée. */
  const [settled, setSettled] = useState(false);
  /** Les lectures du téléphone faites avant la carte, et derrière elle. */
  const [looks, setLooks] = useState(0);
  const [cardLooks, setCardLooks] = useState(0);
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
    let late = false;
    loadPieces();
    const timer = setTimeout(() => {
      late = true;
      setSettled(true);
    }, IG_PRECHECK_WAIT_MS);
    void (async () => {
      // Le téléphone ne contacte Instagram qu'avec l'accord du lecteur d'Instagram (règle du build 6) ; sans lui,
      // aucune pré-lecture, rien n'est compté, et l'écran du build 8 demande l'accord comme avant.
      const consent = PLAYER_CONSENT_GATE ? (await readPlayerConsent()).instagram : true;
      if (run.signal.aborted) return;
      if (consent) {
        const precheck = await precheckInstagram(url, { signal: run.signal });
        if (run.signal.aborted) return;
        if (precheck.playable === true) setKnownKind(precheck.kind);
        if (precheck.playable === true) setKnownAspect(precheck.aspect);
        track("ig_playability", { verdict: playabilityVerdict(precheck), source: "precheck", kind: playabilityKind(precheck), late: late ? "yes" : "no" });
        setLooks(1);
        onRead(precheck);
      }
      clearTimeout(timer);
      setSettled(true);
    })();
    return () => {
      run.abort();
      clearTimeout(timer);
      piecesRun.current?.abort();
    };
    // Une visite par lien (lecteur.tsx monte un nouvel écran pour un autre lien).
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  const cardReason = held ? null : igCard(readings);
  const carded = cardReason !== null;
  // Un « non » relu, puis la carte vérifiée : une lecture à la fois, comptée avec les autres essais automatiques de l'heure.
  const wait = igNextLook({ readings, looks, cardLooks });
  const watched = !paused && !held && (wait !== null || (carded && cardLooks < IG_CARD_LOOKS_MAX && !igDisputed(readings)));
  useEffect(() => {
    if (!watched) return;
    const run = new AbortController();
    let gone = false;
    const look = () => {
      if (gone) return;
      gone = true;
      const now = Date.now();
      const allowed = autoRetryBudget.waitMs("look", now) === 0;
      if (allowed) autoRetryBudget.take("look", now);
      void (allowed ? precheckInstagram(url, { signal: run.signal }) : Promise.resolve(null)).then((precheck) => {
        if (run.signal.aborted) return;
        if (carded) setCardLooks((count) => count + 1);
        else setLooks((count) => count + 1);
        // La sorte et le format d'abord : le lecteur rouvert prend le bon cadre dès son montage.
        if (precheck?.playable === true) {
          setKnownKind(precheck.kind);
          setKnownAspect(precheck.aspect);
        }
        if (precheck) onRead(precheck);
      });
    };
    const timer = wait === null ? null : setTimeout(look, wait);
    // De retour dans l'app (après Instagram, ou une capture) : la carte vérifie tout de suite.
    const app = AppState.addEventListener("change", (next) => {
      if (carded && next === "active") look();
    });
    return () => {
      run.abort();
      if (timer) clearTimeout(timer);
      app.remove();
    };
  }, [watched, wait, carded, looks, cardLooks, url, onRead]);

  // « Votre prochaine capture d'écran (dans les 10 minutes) sera associée à cette vidéo » : le lien est mis en attente.
  useEffect(() => {
    if (!carded) return;
    void pendingVideoLinks.hold({ url: openUrl, platform: "instagram", creatorHandle: link?.creatorHandle ?? null });
    // Une fois, quand la carte arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carded]);
  // La carte arrive en fondu (gardé sous « Réduire les animations » : un fondu, pas un mouvement).
  useEffect(() => {
    if (cardReason !== null) Animated.timing(opacity, { toValue: 1, duration: FADE_MS, easing: easing.standard, useNativeDriver: Platform.OS !== "web" }).start();
  }, [cardReason, opacity]);

  const preRead = useMemo(() => ({ aspect: knownAspect, settled }), [knownAspect, settled]);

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
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          <InstagramElsewhereCard url={openUrl} reason={cardReason} pieces={pieces} onRetry={loadPieces} />
        </ScrollView>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  fill: { flex: 1 },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  hintLine: { minHeight: size.touchTarget, justifyContent: "center" },
  hintText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  hintLink: { ...lienDansUnePhrase, color: color.vert },
}));
