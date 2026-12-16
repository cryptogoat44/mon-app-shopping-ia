import { useState } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { color, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { closeSpotter } from "@/lib/spot-navigation";
import { Button } from "@/components/button";
import { SpotDraftMissing, SpotFlowHeader } from "@/components/spot-flow-header";
import { PhotoFrame } from "@/components/spot-launch-views";
import { previousZone, zoneReady, type PieceZone } from "@/lib/piece-trace";
import { draftImageUri, getDraft, updateDraft } from "@/lib/spot-draft";
import { themedStyles } from "@/theme/themed-styles";

// Étape 2 : l'utilisateur entoure la pièce (seule cette zone part à
// l'analyse, sans mots depuis le petit lot, 2026-10-25 ; les mots tapés sous
// la photo, s'il y en a, trient encore les propositions : petit lot 2). Aucun
// crédit consommé : c'est « Lancer l'identification » qui engage la recherche.
// Comme pour une photo (lot entourer la pièce), il attend la zone : entourée
// au doigt, ou l'image entière.
// Croquis 42 « Mauvais résultat : un seul endroit » (validé par le fondateur le 16 décembre 2026) : « Entourer à
// nouveau » depuis les résultats (`again`) ne repart plus d'une image sans tracé : la zone de la recherche précédente
// est redessinée, modifiable (son tracé s'il est connu, sinon son rectangle) ; un nouveau tracé la remplace. Ailleurs
// (moment d'une vidéo de la galerie), rien n'est tracé d'avance.
export default function TargetingScreen() {
  const router = useRouter();
  // `moment` : l'image vient du choix du moment d'une vidéo de la galerie (spot/video.tsx, juste dessous).
  const { searchId, moment, again } = useLocalSearchParams<{ searchId?: string; moment?: string; again?: string }>();
  const { height: windowHeight } = useWindowDimensions();
  const draft = getDraft();
  const imageUri = draft ? draftImageUri(draft) : null;

  const [zone, setZone] = useState<PieceZone | null>(() => (again === "1" && draft ? previousZone(draft.crop, draft.circle) : null));
  const [dragging, setDragging] = useState(false);

  // Brouillon perdu (page rechargée sur le web avec une photo importée,
  // qui ne vit que dans cet onglet) : on repart proprement.
  if (!draft || !imageUri) return <SpotDraftMissing />;

  const ready = zoneReady(zone);
  function handleLaunch() {
    if (!zoneReady(zone)) return;
    // La zone entourée ici est celle de la personne, plus celle de l'IA.
    // Précision par écrit (lot 7A) : aucun champ ni note ici — les mots du brouillon ne partent jamais vers les boutiques.
    updateDraft({ crop: zone.crop, circle: zone, zoneByAi: false, wordsShopAnnounced: false, pieceAiAsked: false });
    router.push({ pathname: "/spot/analysis", params: { searchId: searchId ?? "" } });
  }

  const cropHeight = Math.min(Math.max(windowHeight * 0.48, 300), 460);

  return (
    <SafeAreaView style={styles.screen}>
      {/* Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter. */}
      <SpotFlowHeader onBack={() => router.back()} onClose={() => closeSpotter(router)} />

      <View style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} scrollEnabled={!dragging} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <PhotoFrame
            uri={imageUri}
            zone={zone}
            onChange={setZone}
            onDragChange={setDragging}
            onImageSize={(size) => updateDraft({ imageSize: size })}
            wideHint
            height={cropHeight}
            // Build 11 (décision du fondateur du 15 décembre 2026, « Croquis 22 23 validés ») : l'image d'une vidéo de la
            // galerie : « Choisir un autre moment » revient au choix du moment (la vidéo et le curseur y sont restés).
            // Pas après « Recadrer » (l'écran du moment n'est alors pas dessous).
            another={moment === "1" ? { label: t.targeting.anotherMoment, onPress: () => router.back() } : undefined}
          />

          <Button label={t.targeting.launch} onPress={handleLaunch} disabled={!ready} fullWidth style={styles.primary} />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  flex: { flex: 1 },
  // Charte d'homogénéité (R19, 16 décembre 2026) : 16 pt de marge, comme les autres écrans du Spotter.
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  primary: { marginTop: space.lg },
}));
