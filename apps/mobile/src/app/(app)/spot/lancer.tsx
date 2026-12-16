import { useCallback, useEffect, useState } from "react";
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { CropRect } from "@monapp/shared-types";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { closeSpotter } from "@/lib/spot-navigation";
import type { Size } from "@/lib/crop-geometry";
import { WHOLE_IMAGE_ZONE, zoneFromCrop, type PieceZone } from "@/lib/piece-trace";
import { draftImageUri, getDraft, leaveLaunchScreen, updateDraft } from "@/lib/spot-draft";
import { getSpotVideo, holdSpotVideo, letGoSpotVideo } from "@/lib/spot-video";
import { useSpotQuestion, type SpotQuestionMedia } from "@/lib/use-spot-question";
import { searchUnderway } from "@/lib/back-gesture";
import { useBackGesture } from "@/lib/use-back-gesture";
import { clampTime, formatClock, type FramePreview } from "@/lib/video-timeline";
import { LaunchPreview, PhotoFrame } from "@/components/spot-launch-views";
import { SpotQuestion, SpotQuestionLimits, SpotQuestionWaiting } from "@/components/spot-question";
import { visualCaptureCaption } from "@/lib/visual-capture-texts";
import { importPhotoForSpotter } from "@/lib/image-import";
import { beginPhotoSearch } from "@/lib/video-context";
import { photoPickerEntry } from "@/lib/journey-entries";
import { ErrorMessage } from "@/components/error-message";
import { themedStyles } from "@/theme/themed-styles";

const PREVIEW_EDGE = 900;

type Media = SpotQuestionMedia;

function initialMedia(source: string | undefined): Media {
  return source === "photo" ? { source: "photo", video: null, draft: getDraft() } : { source: "video", video: getSpotVideo(), draft: null };
}

/** Photo dont la zone est déjà connue (moment d'une vidéo, entouré sur
 * l'écran des moments ; retour sur cet écran après une recherche annulée) :
 * elle est retracée, modifiable. Sinon, rien tant que la personne n'a pas
 * entouré la pièce. */
function initialZone(media: Media): PieceZone | null {
  const crop = media.source === "photo" ? (media.draft?.crop ?? null) : null;
  if (!crop) return null;
  return isWholeImage(crop) ? { ...WHOLE_IMAGE_ZONE } : zoneFromCrop(crop);
}

const isWholeImage = (crop: CropRect) => crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1;

/** Aperçu : une image du milieu de la vidéo, ou la photo elle-même. */
function useLaunchPreview({ video, draft }: Media) {
  const [state, setState] = useState<{ source: FramePreview | null; failed: boolean }>({ source: null, failed: false });
  useEffect(() => {
    if (!video) {
      setState({ source: draft?.localImageUri ? { uri: draft.localImageUri } : null, failed: !draft?.localImageUri });
      return;
    }
    let cancelled = false;
    setState({ source: null, failed: false });
    // Une vignette « de frise » : gardée jusqu'à la libération de la vidéo (sur le
    // site, les grandes images du curseur sont oubliées au fil des déplacements).
    video
      .filmstrip([clampTime(video.durationMs / 2, video.durationMs)], PREVIEW_EDGE)
      .then(([source]) => !cancelled && setState({ source: source ?? null, failed: !source }))
      .catch(() => !cancelled && setState({ source: null, failed: true }));
    return () => {
      cancelled = true;
    };
  }, [video, draft]);
  return state;
}

/** Parcours perdu (page rechargée sur le site) : on repart proprement. */
function MissingView() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.centered}>
        <Text style={styles.lead}>{t.preview.missing}</Text>
        <Pressable style={styles.primary} onPress={() => closeSpotter(router)} accessibilityRole="button">
          <Text style={styles.primaryLabel}>{t.preview.back}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

// Parcours unique du Spotter (lot 4 ter) : après le choix d'une vidéo ou
// d'une photo, un seul écran — l'aperçu, « Que cherchez-vous ? » (clavier
// ouvert seulement si la personne touche le champ, retours du build 4),
// « Lancer ». Tout le reste s'enchaîne seul jusqu'aux résultats.
export default function LaunchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ source?: string; query?: string; auto?: string }>();
  const { height: windowHeight } = useWindowDimensions();
  const [media, setMedia] = useState(() => initialMedia(params.source));
  // Photo : la zone entourée (rien tant que la pièce n'est pas entourée) ; le
  // défilement s'arrête pendant le tracé.
  const [zone, setZone] = useState<PieceZone | null>(() => initialZone(media));
  // Le cadre affiché est encore celui de l'IA (jamais retouché par la personne).
  const [zoneFromAi, setZoneFromAi] = useState(() => media.draft?.zoneByAi === true && initialZone(media) !== null);
  // Retours du build 5 : capture large d'iOS ouverte avec toute l'image choisie (jamais retouchée par la personne) ;
  // build 9 (lot 7a) : iOS a envoyé tout l'écran (personne n'a entouré).
  const [zoneFromCapture, setZoneFromCapture] = useState(() => media.draft?.zoneByCapture === true && initialZone(media) !== null);
  const [dragging, setDragging] = useState(false);
  // Lot 7A : la taille de l'image (règle « silhouette »).
  const [imageSize, setImageSize] = useState<Size | null>(() => media.draft?.imageSize ?? null);
  const preview = useLaunchPreview(media);
  /** La personne entoure la pièce (ou choisit l'image entière) : la zone est la sienne, plus celle de l'IA. */
  const changeZone = (next: PieceZone) => {
    setZone(next);
    if (zoneFromAi) {
      setZoneFromAi(false);
      updateDraft({ zoneByAi: false });
    }
    if (zoneFromCapture) {
      setZoneFromCapture(false);
      updateDraft({ zoneByCapture: false });
    }
  };
  // Lot « socle » du build 7 : tout ce qui est sous l'image (la question, les limites, « Chercher cette pièce », le
  // lancement et l'attente) vient du bloc partagé lib/use-spot-question.ts + components/spot-question.tsx. La taille de
  // la photo en vient aussi : s'il manque de la place, c'est la photo qui rétrécit, jamais le bouton qui sort.
  const question = useSpotQuestion({ media, setMedia, params, preview, zone, zoneFromAi, imageSize });
  const { photoHeight, measureHint, measureCaption, wordsFocused, setWordsFocused, scrollRef, wordsWhenWide } = question;
  // Build 11, troisième vague (lib/back-gesture.ts) : la question posée, glisser depuis le bord gauche revient en arrière,
  // comme « Retour » (le cadre à entourer, plus à l'intérieur, garde son tracé) ; coupé pendant la recherche et son
  // attente : « Annuler » ou « Fermer ».
  useBackGesture(!searchUnderway(question.flow));

  // Build 11 (décision du fondateur du 15 décembre 2026, « Croquis 22 23 validés » ; sa plainte : « Changer de photo… je
  // retourne exactement au même endroit ») : une photo de la photothèque (`fromLibrary`) : « Choisir une autre photo »
  // rouvre le sélecteur et remplace la photo ICI MÊME (nouveau brouillon, zone effacée, mots gardés) ; annulé, rien ne
  // change ; la photo n'a pas pu être lue, on le dit sous la photo.
  const [picking, setPicking] = useState(false);
  const [pickMessage, setPickMessage] = useState<string | null>(null);
  async function chooseAnotherPhoto() {
    setPickMessage(null);
    setPicking(true);
    try {
      const picked = await importPhotoForSpotter();
      if (picked.kind === "unavailable") return setPickMessage(t.common.photoUnavailable);
      if (picked.kind !== "picked") return;
      const draft = await beginPhotoSearch(picked, Platform.OS === "web" ? "web" : "app", { entry: photoPickerEntry(Platform.OS) });
      setMedia({ source: "photo", video: null, draft });
      setZone(null);
      setZoneFromAi(false);
      setZoneFromCapture(false);
      setImageSize(draft.imageSize ?? null);
    } finally {
      setPicking(false);
    }
  }

  // La vidéo reste ouverte tant que cet écran est dans le parcours (résultats,
  // corrections) ; le dernier écran à partir la libère (copie effacée sur iPhone).
  useEffect(() => {
    holdSpotVideo();
    return letGoSpotVideo;
  }, []);
  // Écran quitté (« ‹ », ou retiré de la pile) : l'image à ne pas garder
  // (instantané du lecteur, capture de la recherche d'image d'iOS) est effacée
  // avec son brouillon. Les résultats s'ouvrent par-dessus cet écran : il
  // reste en place pendant la recherche, et après un échec (« Relancer »).
  useEffect(() => leaveLaunchScreen, []);
  // Une autre vidéo choisie entre-temps (depuis le curseur) : c'est elle qui compte.
  useFocusEffect(
    useCallback(() => {
      const current = getSpotVideo();
      if (media.source === "video" && current && current !== media.video) setMedia({ source: "video", video: current, draft: null });
    }, [media])
  );

  if (!media.video && !media.draft) return <MissingView />;
  const photoUri = media.source === "photo" && media.draft ? draftImageUri(media.draft) : null;
  // L'attente de la recherche, en plein écran : rendue par le bloc partagé (components/spot-question.tsx).
  if (question.flow.phase.kind === "working") return <SpotQuestionWaiting question={question} />;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <Pressable onPress={() => router.back()} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
          <Text style={styles.back}>‹ {t.common.back}</Text>
        </Pressable>
        <Pressable onPress={question.flow.close} style={[styles.navSide, styles.navRight]} accessibilityRole="button">
          <Text style={styles.close}>{t.spotter.close}</Text>
        </Pressable>
      </View>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        scrollEnabled={!dragging}
        keyboardShouldPersistTaps="handled"
        // Retours du build 5 (« on ne peut pas en ressortir ») : un glissé de la page ferme le clavier ; les mots restent.
        // Pas sur le site : react-native-web ferme le clavier à TOUT défilement (même quand la photo rétrécit au focus).
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        automaticallyAdjustKeyboardInsets
        onScroll={question.onScroll}
        scrollEventThrottle={32}
        onContentSizeChange={question.onContentSizeChange}
      >
        <SpotQuestionLimits question={question} style={styles.limits} />
        {question.flow.phase.kind === "ask" && photoUri ? (
          <View>
            <PhotoFrame
              // Une autre photo choisie : un cadre neuf (tracé et taille de l'image d'avant oubliés).
              key={photoUri}
              uri={photoUri}
              zone={zone}
              onChange={changeZone}
              onDragChange={setDragging}
              // Lot « fidélité aux maquettes » : la photo la plus grande possible, champ et bouton visibles sans défiler.
              height={photoHeight}
              onHintMeasure={measureHint}
              onCaptionMeasure={measureCaption}
              onImageSize={setImageSize}
              // Lot 7A : avec la précision par écrit, la question « Plusieurs pièces… » (au-dessus du champ) remplace ce conseil.
              wideHint={!zoneFromAi && !wordsWhenWide}
              // Build 9 (lot 7a) : capture d'iOS de tout l'écran — la phrase franche « iOS a envoyé tout l'écran… ».
              caption={zoneFromAi ? t.targeting.aiCaption : zoneFromCapture ? visualCaptureCaption(media.draft?.visualCapture?.sent) : t.targeting.caption}
              another={media.draft?.fromLibrary === true ? { label: t.targeting.anotherPhoto, onPress: () => void chooseAnotherPhoto(), busy: picking } : undefined}
            />
            {pickMessage ? <ErrorMessage style={styles.pickMessage}>{pickMessage}</ErrorMessage> : null}
            {/* Retours du build 5 : champ touché, un toucher sur le titre, la photo ou « Utiliser toute l'image » ferme
                seulement le clavier — sans tracer ni changer la zone ; les mots restent. */}
            {wordsFocused ? (
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => {
                  Keyboard.dismiss();
                  setWordsFocused(false);
                }}
                accessible={false}
                importantForAccessibility="no"
                testID="spot-words-shield"
              />
            ) : null}
          </View>
        ) : question.flow.phase.kind === "ask" ? (
          <LaunchPreview
            source={preview.source}
            failed={preview.failed}
            duration={media.video ? formatClock(media.video.durationMs) : null}
            height={Math.min(Math.max(windowHeight - 640, 110), 300)}
          />
        ) : null}
        <SpotQuestion question={question} photoShown={Boolean(photoUri)} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  centered: { flex: 1, justifyContent: "center", paddingHorizontal: space.xl, gap: space.lg },
  nav: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  navRight: { alignItems: "flex-end" },
  close: { fontSize: font.body, fontWeight: "400", color: color.encre },
  // « ‹ Retour » écrit en toutes lettres : le geste « glisser pour revenir » ne part que du bord gauche (build 11).
  back: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: 480, alignSelf: "center", width: "100%" },
  limits: { marginTop: 0, marginBottom: space.md },
  pickMessage: { marginTop: space.xs },
  lead: { fontSize: font.secondary, color: color.acier, lineHeight: 21 },
  primary: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: 52, alignItems: "center", justifyContent: "center" },
  primaryLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
}));
