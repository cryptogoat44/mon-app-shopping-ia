import { useEffect, useState } from "react";
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import type { CropRect } from "@monapp/shared-types";
import { color, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import type { Size } from "@/lib/crop-geometry";
import { WHOLE_IMAGE_ZONE, zoneFromCrop, type PieceZone } from "@/lib/piece-trace";
import { draftImageUri, getDraft, leaveLaunchScreen, updateDraft } from "@/lib/spot-draft";
import { useSpotQuestion, type SpotQuestionMedia } from "@/lib/use-spot-question";
import { searchUnderway } from "@/lib/back-gesture";
import { useBackGesture } from "@/lib/use-back-gesture";
import { PhotoFrame } from "@/components/spot-launch-views";
import { SpotQuestion, SpotQuestionLimits, SpotQuestionWaiting } from "@/components/spot-question";
import { visualCaptureCaption } from "@/lib/visual-capture-texts";
import { importPhotoForSpotter } from "@/lib/image-import";
import { beginPhotoSearch } from "@/lib/video-context";
import { photoPickerEntry } from "@/lib/journey-entries";
import { ErrorMessage } from "@/components/error-message";
import { SpotDraftMissing, SpotFlowHeader } from "@/components/spot-flow-header";
import { themedStyles } from "@/theme/themed-styles";

type Media = SpotQuestionMedia;

/** Photo dont la zone est déjà connue (retour sur cet écran après une
 * recherche annulée, capture d'iOS remise entière) : elle est retracée,
 * modifiable. Sinon, rien tant que la personne n'a pas entouré la pièce. */
function initialZone(media: Media): PieceZone | null {
  const crop = media.draft?.crop ?? null;
  if (!crop) return null;
  return isWholeImage(crop) ? { ...WHOLE_IMAGE_ZONE } : zoneFromCrop(crop);
}

const isWholeImage = (crop: CropRect) => crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1;

/** Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique d'une vidéo par l'IA est retirée ; une
 * vidéo ne passe plus par cet écran mais par le choix du moment (spot/video.tsx), puis « Entourez la pièce »
 * (spot/ciblage.tsx). Une adresse d'avant (`source=video`, ou sans `source`) y mène tout droit. */
export default function LaunchRoute() {
  const { source } = useLocalSearchParams<{ source?: string }>();
  if (source !== "photo") return <Redirect href="/spot/video" />;
  return <LaunchScreen />;
}

// Parcours unique du Spotter (lot 4 ter) : après le choix d'une photo (ou
// d'une capture), un seul écran — la photo à entourer, les mots facultatifs
// (clavier ouvert seulement si la personne touche le champ, retours du
// build 4), « Spotter cette pièce ». Tout le reste s'enchaîne seul jusqu'aux
// résultats.
function LaunchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ query?: string; auto?: string }>();
  const [media, setMedia] = useState<Media>(() => ({ draft: getDraft() }));
  // La zone entourée (rien tant que la pièce n'est pas entourée) ; le
  // défilement s'arrête pendant le tracé.
  const [zone, setZone] = useState<PieceZone | null>(() => initialZone(media));
  // Retours du build 5 : capture large d'iOS ouverte avec toute l'image choisie (jamais retouchée par la personne) ;
  // build 9 (lot 7a) : iOS a envoyé tout l'écran (personne n'a entouré).
  const [zoneFromCapture, setZoneFromCapture] = useState(() => media.draft?.zoneByCapture === true && initialZone(media) !== null);
  const [dragging, setDragging] = useState(false);
  // Lot 7A : la taille de l'image (règle « silhouette »).
  const [imageSize, setImageSize] = useState<Size | null>(() => media.draft?.imageSize ?? null);
  /** La personne entoure la pièce (ou choisit l'image entière) : la zone est la sienne, plus celle d'iOS. */
  const changeZone = (next: PieceZone) => {
    setZone(next);
    // Croquis 42 : le tracé est gardé avec sa zone, pour « Entourer à nouveau » après la recherche.
    updateDraft({ circle: next });
    if (zoneFromCapture) {
      setZoneFromCapture(false);
      updateDraft({ zoneByCapture: false });
    }
  };
  // Lot « socle » du build 7 : tout ce qui est sous l'image (la question, les limites, « Chercher cette pièce », le
  // lancement et l'attente) vient du bloc partagé lib/use-spot-question.ts + components/spot-question.tsx. La taille de
  // la photo en vient aussi : s'il manque de la place, c'est la photo qui rétrécit, jamais le bouton qui sort.
  const question = useSpotQuestion({ media, params, zone, imageSize, largePhoto: true });
  const { photoHeight, circling, toggleEnlarged, measureHint, measureCaption, wordsFocused, setWordsFocused, scrollRef, wordsWhenWide } = question;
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
      setMedia({ draft });
      setZone(null);
      setZoneFromCapture(false);
      setImageSize(draft.imageSize ?? null);
    } finally {
      setPicking(false);
    }
  }

  // Écran quitté (« ‹ », ou retiré de la pile) : l'image à ne pas garder
  // (instantané du lecteur, capture de la recherche d'image d'iOS) est effacée
  // avec son brouillon. Les résultats s'ouvrent par-dessus cet écran : il
  // reste en place pendant la recherche, et après un échec (« Relancer »).
  useEffect(() => leaveLaunchScreen, []);

  // Parcours perdu (page rechargée sur le site) : on repart proprement (l'état commun, components/spot-flow-header.tsx).
  if (!media.draft) return <SpotDraftMissing />;
  const photoUri = draftImageUri(media.draft);
  // L'attente de la recherche, en plein écran : rendue par le bloc partagé (components/spot-question.tsx).
  if (question.flow.phase.kind === "working") return <SpotQuestionWaiting question={question} />;

  return (
    <SafeAreaView style={styles.screen}>
      {/* Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter. */}
      <SpotFlowHeader title={t.targeting.title} onBack={() => router.back()} onClose={question.flow.close} />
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
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        <SpotQuestionLimits question={question} style={styles.limits} />
        {question.flow.phase.kind === "ask" && photoUri ? (
          <View>
            <PhotoFrame
              // Une autre photo choisie : un cadre neuf (tracé et taille de l'image d'avant oubliés).
              key={photoUri}
              uri={photoUri}
              zone={question.shownZone}
              onChange={changeZone}
              onDragChange={setDragging}
              // Lot « fidélité aux maquettes » : la photo la plus grande possible, champ et bouton visibles sans défiler.
              height={photoHeight}
              titleInBar
              // Version 8 : en grand pour entourer ; entourée, un toucher l'agrandit de nouveau.
              onTap={zone ? toggleEnlarged : undefined}
              circled={!circling}
              onHintMeasure={measureHint}
              onCaptionMeasure={measureCaption}
              onImageSize={setImageSize}
              // Lot 7A : avec la précision par écrit, la question « Plusieurs pièces… » (au-dessus du champ) remplace ce conseil.
              wideHint={!wordsWhenWide}
              // Build 9 (lot 7a) : capture d'iOS de tout l'écran — la phrase franche « iOS a envoyé tout l'écran… ».
              caption={zoneFromCapture ? visualCaptureCaption(media.draft?.visualCapture?.sent) : undefined}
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
        ) : null}
        <SpotQuestion question={question} photoShown={Boolean(photoUri)} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  limits: { marginTop: 0, marginBottom: space.md },
  pickMessage: { marginTop: space.xs },
}));
