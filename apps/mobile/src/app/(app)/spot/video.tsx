import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { closeSpotter } from "@/lib/spot-navigation";
import { prepareErrorMessage } from "@/lib/spot-flow";
import { getSpotVideo, holdSpotVideo, importSpotVideo, letGoSpotVideo, startSearchFromFrame, videoImportMessage } from "@/lib/spot-video";
import { clampTime, filmstripTimes, formatClock, formatClockTenths, type FramePreview, type OpenedVideo } from "@/lib/video-timeline";
import { useBackGesture } from "@/lib/use-back-gesture";
import { VideoScrubber } from "@/components/video-scrubber";
import { ErrorMessage } from "@/components/error-message";
import { Button } from "@/components/button";
import { LoadFailure } from "@/components/load-failure";
import { MediaPreparing } from "@/components/media-preparing";
import { SpotDraftMissing, SpotFlowHeader } from "@/components/spot-flow-header";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

const STRIP_COUNT = 8;
const THUMBNAIL_EDGE = 160;
const PREVIEW_EDGE = 900;
/** Pas des boutons « − 0,1 s » et « + 0,1 s » (lot 4, temps 1 bis). */
const FINE_STEP_MS = 100;

/** Grande image du moment choisi : une seule extraction à la fois, la plus récente demandée. */
function useFramePreview(video: OpenedVideo | null, onError: () => void) {
  const [preview, setPreview] = useState<FramePreview | null>(null);
  const pending = useRef<number | null>(null);
  const running = useRef(false);
  async function drain(source: OpenedVideo) {
    running.current = true;
    while (pending.current !== null) {
      const time = pending.current;
      pending.current = null;
      try {
        setPreview(await source.preview(time, PREVIEW_EDGE));
      } catch {
        onError();
      }
    }
    running.current = false;
  }
  function request(time: number) {
    pending.current = time;
    if (video && !running.current) void drain(video);
  }
  return { preview, request, reset: () => setPreview(null) };
}

// Choix de l'image au curseur (lot 4). Décision du fondateur du 16 décembre
// 2026 (au soir) : plus d'analyse automatique par l'IA (« entourer va beaucoup
// plus vite ») — c'est LE chemin de toute vidéo du téléphone : le membre
// choisit le moment, puis entoure la pièce (spot/ciblage.tsx), où il peut
// préciser laquelle s'il y en a plusieurs. Tout se passe sur l'appareil ;
// « Utiliser cette image » prépare cette seule image, comme une photo
// importée — même coût, et rien ne part avant « Spotter cette pièce ».
export default function VideoFrameScreen() {
  const router = useRouter();
  const { height: windowHeight } = useWindowDimensions();
  const [video, setVideo] = useState<OpenedVideo | null>(() => getSpotVideo());
  const [thumbnails, setThumbnails] = useState<FramePreview[] | null>(null);
  const [timeMs, setTimeMs] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<"frame" | "video" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // La forme de l'image : elle est montrée à sa taille, coins arrondis, sans bandes grises autour.
  const [ratio, setRatio] = useState<number | null>(null);
  // La largeur du cadre de l'image : l'attente commune (MediaPreparing) se dessine à sa taille exacte.
  const [boxWidth, setBoxWidth] = useState(0);
  const frame = useFramePreview(video, () => setMessage(t.video.frameError));
  // Build 11, troisième vague (lib/back-gesture.ts) : glisser depuis le bord gauche revient en arrière, comme « Retour »
  // (la frise, plus à l'intérieur, garde son curseur) ; coupé pendant que l'image choisie part (« Entourez la pièce »
  // s'ouvrirait sur un écran déjà quitté) ou qu'une autre vidéo s'ouvre.
  useBackGesture(busy === null);

  // La vidéo reste ouverte tant qu'un écran du parcours en a besoin (voir
  // spot-video.ts) ; le dernier à partir la libère (copie effacée sur iPhone).
  useEffect(() => {
    holdSpotVideo();
    return letGoSpotVideo;
  }, []);

  // Frise et première image, à chaque nouvelle vidéo (ou nouvel essai).
  useEffect(() => {
    if (!video) return;
    let cancelled = false;
    setStatus("loading");
    setThumbnails(null);
    frame.reset();
    video
      .filmstrip(filmstripTimes(video.durationMs, STRIP_COUNT), THUMBNAIL_EDGE)
      .then((images) => {
        if (cancelled) return;
        setThumbnails(images);
        // Le curseur part du début de la vidéo.
        const first = clampTime(0, video.durationMs);
        setTimeMs(first);
        frame.request(first);
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
    // Une préparation par vidéo et par essai.
  }, [video, attempt]);

  if (!video) {
    return (
      <SpotDraftMissing />
    );
  }

  function moveTo(time: number) {
    if (!video) return;
    const next = clampTime(time, video.durationMs);
    setTimeMs(next);
    setMessage(null);
    frame.request(next);
  }

  async function handleUse() {
    setBusy("frame");
    setMessage(null);
    try {
      const draft = await startSearchFromFrame(timeMs);
      // Build 11 : `moment` : « Entourez la pièce » proposera « Choisir un autre moment » (retour ici).
      router.push({ pathname: "/spot/ciblage", params: { searchId: draft.searchId ?? "", moment: "1" } });
    } catch (error) {
      setMessage(error instanceof Error && error.message.startsWith("video_") ? t.video.frameError : prepareErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleAnother() {
    setBusy("video");
    setMessage(null);
    try {
      const result = await importSpotVideo();
      if (result.kind === "ready") setVideo(getSpotVideo());
      else setMessage(videoImportMessage(result));
    } finally {
      setBusy(null);
    }
  }

  const previewHeight = Math.min(Math.max(windowHeight * 0.42, 260), 440);
  const ready = status === "ready";
  const shown = frame.preview !== null && status !== "error";
  const imageWidth = ratio !== null && boxWidth > 0 ? Math.min(boxWidth, previewHeight * ratio) : null;

  return (
    <SafeAreaView style={styles.screen}>
      {/* Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter. */}
      <SpotFlowHeader onBack={() => router.back()} onClose={() => closeSpotter(router)} gutter={space.page} />

      <ScrollView contentContainerStyle={styles.content} scrollEnabled={!dragging} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <Text style={styles.title} accessibilityRole="header">
          {t.video.title}
        </Text>
        <Text style={styles.caption}>{t.video.caption}</Text>

        <View style={[styles.previewBox, { height: previewHeight }]} onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)}>
          {/* Toujours en place, même vide : sur iPhone, une image arrivée en même temps
              que le composant pouvait s'afficher agrandie et rognée (expo-image appliquait
              « contain » après elle). Masquée tant qu'il n'y a pas d'image à montrer. */}
          <Image
            source={frame.preview}
            style={[styles.fill, imageWidth !== null && ratio !== null ? { width: imageWidth, height: imageWidth / ratio } : null, shown ? null : styles.hidden]}
            contentFit="contain"
            onLoad={(event) => (event.source.width > 0 && event.source.height > 0 ? setRatio(event.source.width / event.source.height) : undefined)}
            accessible={shown}
            accessibilityLabel={shown ? t.video.frameLabel(formatClockTenths(timeMs, t.video.decimalSeparator)) : undefined}
          />
          {/* Charte d'homogénéité (R25, 16 décembre 2026) : l'attente commune des médias (la plinthe à la taille du cadre,
              la ligne fine et « Préparation de la vidéo… »), comme le lecteur ; plus de rond qui tourne. */}
          {!shown && status === "loading" && boxWidth > 0 ? (
            <View style={styles.overlay}>
              <MediaPreparing kind="video" progress={null} width={boxWidth} height={previewHeight} />
            </View>
          ) : null}
        </View>

        {status === "error" ? (
          // Charte d'homogénéité (R16) : l'état « erreur » commun, la phrase puis « Réessayer ».
          <LoadFailure message={t.video.loadError} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <>
            <Text style={styles.clock}>
              {formatClockTenths(timeMs, t.video.decimalSeparator)} / {formatClock(video.durationMs)}
            </Text>
            <VideoScrubber
              durationMs={video.durationMs}
              timeMs={timeMs}
              thumbnails={thumbnails}
              count={STRIP_COUNT}
              onChange={(time) => moveTo(time)}
              onDragChange={setDragging}
            />
            {/* Croquis 23 (validé le 15 décembre 2026) : les deux pas, dans le petit bouton commun (36 pt dessinés, 44 pt sous
                le doigt ; le lecteur officiel, lui, a « ‹ » « › » de 0,05 s : components/player-controls.tsx). */}
            <View style={styles.fineRow}>
              {([-1, 1] as const).map((direction) => (
                <Pressable
                  key={direction}
                  style={({ pressed }) => [styles.fineTouch, pressed ? pressedStyle : null]}
                  onPress={() => moveTo(timeMs + direction * FINE_STEP_MS)}
                  disabled={!ready}
                  accessibilityRole="button"
                  accessibilityLabel={direction < 0 ? t.video.stepBack : t.video.stepForward}
                  accessibilityState={{ disabled: !ready }}
                >
                  <View style={styles.fine}>
                    <Text style={[styles.fineLabel, ready ? null : styles.fineLabelOff]}>{direction < 0 ? t.video.stepBackShort : t.video.stepForwardShort}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </>
        )}

        {message ? <ErrorMessage style={styles.message}>{message}</ErrorMessage> : null}

        {/* Charte d'homogénéité (R9, R25) : les boutons communs ; occupés, la roue à la place du libellé (même largeur). */}
        <Button
          label={t.video.use}
          onPress={handleUse}
          disabled={!ready || busy === "video"}
          loading={busy === "frame"}
          accessibilityLabel={busy === "frame" ? t.video.using : t.video.use}
          fullWidth
          style={styles.primary}
        />
        <Button variant="tertiary" label={t.video.another} onPress={handleAnother} disabled={busy === "frame"} loading={busy === "video"} style={styles.secondary} />
        <Text style={styles.privacy}>{t.video.privacy}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Charte d'homogénéité (R19, 16 décembre 2026) : 20 pt de marge, comme les autres écrans du Spotter.
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, color: color.encre, lineHeight: serifLineHeight.title },
  caption: { fontSize: font.caption, color: color.acier, marginTop: space.xs, lineHeight: lineHeight.caption },
  previewBox: { marginTop: space.cell, alignItems: "center", justifyContent: "center" },
  fill: { width: "100%", height: "100%", borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },
  hidden: { opacity: 0 },
  overlay: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  clock: { fontSize: font.caption, color: color.acier, textAlign: "center", marginVertical: space.sm, fontVariant: ["tabular-nums"] },
  fineRow: { flexDirection: "row", justifyContent: "center", gap: space.md, marginTop: space.sm },
  // Le petit bouton gris commun (components/button.tsx) : 36 pt dessinés, 44 pt sous le doigt, sans filet.
  fineTouch: { minHeight: size.touchTarget, minWidth: size.touchTarget, alignItems: "center", justifyContent: "center" },
  fine: { minHeight: size.buttonCompact, minWidth: 88, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: color.pose, alignItems: "center", justifyContent: "center" },
  fineLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, fontVariant: ["tabular-nums"] },
  fineLabelOff: { color: color.acier },
  message: { fontSize: font.caption, marginTop: space.md },
  primary: { marginTop: space.page },
  secondary: { marginTop: space.xs, alignSelf: "center" },
  privacy: { fontSize: font.caption, color: color.acier, marginTop: space.cell, lineHeight: lineHeight.caption },
}));
