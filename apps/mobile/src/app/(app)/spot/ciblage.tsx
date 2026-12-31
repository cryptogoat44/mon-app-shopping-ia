import { useEffect, useState } from "react";
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useLocalSearchParams, useRouter } from "expo-router";
import { color, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import type { Size } from "@/lib/crop-geometry";
import { previousZone, type PieceZone } from "@/lib/piece-trace";
import { draftImageUri, getDraft, updateDraft } from "@/lib/spot-draft";
import { searchUnderway } from "@/lib/back-gesture";
import { useBackGesture } from "@/lib/use-back-gesture";
import { useSpotQuestion, type SpotQuestionMedia } from "@/lib/use-spot-question";
import { SpotDraftMissing, SpotFlowHeader } from "@/components/spot-flow-header";
import { PhotoFrame } from "@/components/spot-launch-views";
import { SpotQuestion, SpotQuestionLimits, SpotQuestionWaiting } from "@/components/spot-question";
import { themedStyles } from "@/theme/themed-styles";

// Étape 2 : l'utilisateur entoure la pièce, sur l'image d'une vidéo de la galerie (`moment`, choisie sur spot/video.tsx,
// juste dessous) ou de nouveau sur l'image d'une recherche (`again`, « Entourer à nouveau » depuis les résultats).
// Aucun crédit consommé tant que « Spotter cette pièce » n'est pas touché.
// Croquis 42 « Mauvais résultat : un seul endroit » (validé par le fondateur le 16 décembre 2026) : « Entourer à
// nouveau » depuis les résultats (`again`) ne repart plus d'une image sans tracé : la zone de la recherche précédente
// est redessinée, modifiable (son tracé s'il est connu, sinon son rectangle) ; un nouveau tracé la remplace. Ailleurs
// (moment d'une vidéo de la galerie), rien n'est tracé d'avance.
// Croquis 48 « Un seul écran, un seul verbe » (validé par le fondateur le 16 décembre 2026) : photo, capture, vidéo de la
// galerie ou lecteur, LE MÊME écran pour entourer. Cet écran prend donc le bloc partagé de spot/lancer.tsx
// (lib/use-spot-question.ts + components/spot-question.tsx) : l'avis des limites AVANT de lancer (un membre sans
// recherche restante n'est plus refusé après coup), « Il vous reste N recherches aujourd'hui. » au-dessus du bouton, les
// mots quand la zone est large (avec leur note : ils ne partent vers les boutiques que si la note est affichée), la photo
// qui rétrécit pour que le bouton reste visible, « Spotter cette pièce », et la même attente, dans l'écran (plus de
// passage par spot/analysis.tsx). Le geste de retour suit la recherche, comme sur spot/lancer.tsx.
// Décision du fondateur du 16 décembre 2026 (au soir) : plus d'analyse automatique d'une vidéo par l'IA. Toute vidéo de
// la galerie finit ici : le moment choisi au curseur, la pièce entourée, puis, sous l'image, « Plusieurs pièces dans la
// zone ? Précisez laquelle. » et le champ des mots, comme pour une photo (précision par écrit, avec l'IA si le serveur
// l'annonce et que le membre l'a acceptée).
export default function TargetingScreen() {
  const router = useRouter();
  // `moment` : l'image vient du choix du moment d'une vidéo de la galerie (spot/video.tsx, juste dessous).
  const { moment, again } = useLocalSearchParams<{ searchId?: string; moment?: string; again?: string }>();
  const [media] = useState<SpotQuestionMedia>(() => ({ draft: getDraft() }));
  const draft = media.draft;
  const imageUri = draft ? draftImageUri(draft) : null;

  const [zone, setZone] = useState<PieceZone | null>(() => (again === "1" && draft ? previousZone(draft.crop, draft.circle) : null));
  const [dragging, setDragging] = useState(false);
  // Lot 7A : la taille de l'image (règle « silhouette » de la zone large).
  const [imageSize, setImageSize] = useState<Size | null>(() => draft?.imageSize ?? null);
  /** Le membre entoure la pièce (ou choisit l'image entière) : la zone est la sienne, jamais celle de l'IA ; son tracé
   * est gardé avec elle, pour « Entourer à nouveau » après la recherche (croquis 42). */
  const changeZone = (next: PieceZone) => {
    setZone(next);
    updateDraft({ circle: next, zoneByAi: false });
  };
  // « Entourer à nouveau » : la zone redessinée est celle du membre, plus le cadre de l'IA d'une recherche précédente.
  useEffect(() => {
    if (again === "1") updateDraft({ zoneByAi: false });
  }, [again]);
  // Le bloc partagé : la question, les limites, « Spotter cette pièce », le lancement et l'attente (spot/lancer.tsx).
  // Aucun paramètre de lancement automatique ici : rien ne part sans un geste.
  const question = useSpotQuestion({ media, params: NO_PARAMS, zone, imageSize, largePhoto: true });
  const { photoHeight, circling, toggleEnlarged, measureHint, measureCaption, wordsFocused, setWordsFocused, scrollRef, wordsWhenWide } = question;
  // Comme spot/lancer.tsx (lib/back-gesture.ts) : glisser depuis le bord gauche revient en arrière, comme « ‹ » ; coupé
  // pendant la recherche et son attente (« Annuler » ou « Fermer »).
  useBackGesture(!searchUnderway(question.flow));

  // Brouillon perdu (page rechargée sur le web avec une photo importée,
  // qui ne vit que dans cet onglet) : on repart proprement.
  if (!draft || !imageUri) return <SpotDraftMissing />;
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
        // Un glissé de la page ferme le clavier, les mots restent (pas sur le site, qui le fermerait à tout défilement).
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        automaticallyAdjustKeyboardInsets
        onScroll={question.onScroll}
        scrollEventThrottle={32}
        onContentSizeChange={question.onContentSizeChange}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        <SpotQuestionLimits question={question} style={styles.limits} />
        {question.flow.phase.kind === "ask" ? (
          <View>
            <PhotoFrame
              uri={imageUri}
              zone={question.shownZone}
              onChange={changeZone}
              onDragChange={setDragging}
              onImageSize={(size) => {
                setImageSize(size);
                updateDraft({ imageSize: size });
              }}
              // La zone est toujours celle du membre ; avec la précision par écrit (lot 7A), la question « Plusieurs
              // pièces… » au-dessus du champ remplace ce conseil, comme sur spot/lancer.tsx.
              wideHint={!wordsWhenWide}
              // La photo la plus grande possible, le bouton visible sans défiler (la photo rétrécit, jamais le bouton ne sort).
              height={photoHeight}
              titleInBar
              // Version 8 : en grand pour entourer ; entourée, un toucher l'agrandit de nouveau.
              onTap={zone ? toggleEnlarged : undefined}
              circled={!circling}
              onHintMeasure={measureHint}
              onCaptionMeasure={measureCaption}
              // Build 11 (décision du fondateur du 15 décembre 2026, « Croquis 22 23 validés ») : l'image d'une vidéo de la
              // galerie : « Choisir un autre moment » revient au choix du moment (la vidéo et le curseur y sont restés).
              // Pas après « Recadrer » (l'écran du moment n'est alors pas dessous).
              another={moment === "1" ? { label: t.targeting.anotherMoment, onPress: () => router.back() } : undefined}
            />
            {/* Champ touché : un toucher sur la photo ferme seulement le clavier, sans tracer ; les mots restent. */}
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
        <SpotQuestion question={question} photoShown />
      </ScrollView>
    </SafeAreaView>
  );
}

/** Aucun paramètre de l'adresse pour la question (ni mots de l'accueil, ni lancement automatique). */
const NO_PARAMS = {};

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Charte d'homogénéité (R19, 16 décembre 2026) : 16 pt de marge, comme les autres écrans du Spotter.
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  limits: { marginTop: 0, marginBottom: space.md },
}));
