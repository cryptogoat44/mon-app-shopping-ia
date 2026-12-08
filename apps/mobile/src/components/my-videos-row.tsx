import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { videoPlatformName } from "@monapp/shared-types";
import { color, font, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { PhotosIcon } from "@/components/icons";
import { MediaRemoveSheet } from "@/components/media-remove-sheet";
import { PieceTile } from "@/components/piece-tile";
import { track } from "@/lib/analytics";
import { remove, sweep } from "@/lib/media-library";
import type { KeptMedia } from "@/lib/media-library-rules";
import { MOMENT_TRACES } from "@/lib/player-flags";
import { useKeptMedia } from "@/lib/use-media-library";
import { useToast } from "@/lib/toast-context";
import { themedStyles } from "@/theme/themed-styles";

/** Le ménage de « Mes vidéos » attend que l'accueil soit affiché (jamais au démarrage). */
const SWEEP_DELAY_MS = 2000;

// « Mes vidéos » (build 7, lot « garder », croquis du circuit 4, écran 3) :
// sur l'accueil de Spotter, juste au-dessus de « Récemment spottées », une
// rangée d'affiches qui défile de côté — les vidéos et photos importées,
// gardées sur ce téléphone jusqu'à 30 jours. RIEN (ni titre, ni place) tant
// que rien n'est gardé, et jamais sur le site (media-library.web.ts).
// Sous chaque affiche : le nom de la plateforme (jamais son logo), puis le
// nombre de pièces cherchées ; la petite icône « photos » sur un carrousel.
// Toucher : la publication se rouvre par le même chemin qu'un lien partagé
// (spot/lecteur et son lien) ; appui long (ou action VoiceOver) : la feuille
// « Retirer cette vidéo ? ». Le ménage (expirées, fichiers abîmés, plafonds)
// passe une fois par visite, deux secondes après l'affichage de l'accueil.
// Build 9 (lot « traces », MOMENT_TRACES) : plus aucun fichier de la plateforme. L'affiche est la copie du moment
// spotté (l'image sur laquelle vous avez entouré, prise sur ce téléphone), sinon la photo de boutique de la pièce
// trouvée (la tuile de pièce de l'app), sinon le nom de la plateforme ; le toucher rouvre le lecteur officiel au
// dernier moment spotté (paramètre `search` : le lecteur montre aussitôt la copie du moment, puis reprend à l'instant).
export function MyVideosRow() {
  const router = useRouter();
  const { showToast } = useToast();
  const { items, reload, userId } = useKeptMedia();
  const [removing, setRemoving] = useState<KeptMedia | null>(null);
  // Retour sur Spotter : relue (une publication gardée ou ouverte entre-temps).
  useFocusEffect(useCallback(() => reload(), [reload]));
  useEffect(() => {
    if (!userId) return;
    const timer = setTimeout(() => void sweep(userId), SWEEP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [userId]);

  function open(item: KeptMedia) {
    track("library_reopened", { from: "list", kind: item.kind });
    track("journey_started", { entry: "link_kept", link_platform: item.platform });
    if (MOMENT_TRACES && item.lastSearchId) return router.push({ pathname: "/spot/lecteur", params: { url: item.url, search: item.lastSearchId } });
    router.push({ pathname: "/spot/lecteur", params: { url: item.url } });
  }

  async function confirmRemove(item: KeptMedia) {
    setRemoving(null);
    if (!userId) return;
    await remove(userId, item.id);
    showToast(t.retrouverPieces.library.removedOne);
  }

  if (items.length === 0) return null;
  return (
    <View style={styles.section} testID="mes-videos">
      <Text style={styles.title} accessibilityRole="header">
        {t.retrouverPieces.library.title}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroller} contentContainerStyle={styles.row}>
        {items.map((item) => (
          <KeptPoster key={item.id} item={item} onOpen={() => open(item)} onRemove={() => setRemoving(item)} />
        ))}
      </ScrollView>
      {removing ? <MediaRemoveSheet target={{ scope: "one", item: removing }} onConfirm={() => void confirmRemove(removing)} onClose={() => setRemoving(null)} /> : null}
    </View>
  );
}

function KeptPoster({ item, onOpen, onRemove }: { item: KeptMedia; onOpen: () => void; onRemove: () => void }) {
  const platform = videoPlatformName(item.platform);
  return (
    <Pressable
      style={({ pressed }) => [styles.cell, pressed ? styles.pressed : null]}
      onPress={onOpen}
      onLongPress={onRemove}
      accessibilityRole="button"
      accessibilityLabel={t.retrouverPieces.library.posterLabel(item.kind, platform, item.creatorHandle, item.pieces)}
      accessibilityHint={MOMENT_TRACES ? t.retrouverPieces.library.traces.reopenHint : t.retrouverPieces.library.reopenHint}
      accessibilityActions={[{ name: "remove", label: t.retrouverPieces.library.removeAction }]}
      onAccessibilityAction={(event) => event.nativeEvent.actionName === "remove" && onRemove()}
    >
      <View style={styles.poster}>
        {item.posterUri ? (
          <Image source={{ uri: item.posterUri }} style={styles.posterImage} contentFit="cover" recyclingKey={item.id} transition={0} accessible={false} />
        ) : item.pieceImage ? (
          <PieceTile variant="grid" size="small" fallbackUri={item.pieceImage.url} hdUri={item.pieceImage.hdUrl} aspectRatio={3 / 4} recyclingKey={item.id} style={styles.posterImage} />
        ) : (
          <View style={styles.markBox} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text style={styles.mark} numberOfLines={2}>
              {platform}
            </Text>
          </View>
        )}
        {item.kind === "photos" ? (
          <View style={styles.photosMark}>
            <PhotosIcon size={14} />
          </View>
        ) : null}
      </View>
      <Text style={styles.platform} numberOfLines={1}>
        {platform}
      </Text>
      {item.pieces > 0 ? (
        <Text style={styles.pieces} numberOfLines={1}>
          {t.retrouverPieces.library.pieces(item.pieces)}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Largeur d'une affiche (3:4), en points : quatre et un bout tiennent à 390 pt (croquis). */
const POSTER_WIDTH = 76;

const styles = themedStyles(() => ({
  section: { marginTop: space.lg },
  // Même titre que « Récemment spottées » (app/(app)/(tabs)/index.tsx).
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  // La rangée va jusqu'aux bords de l'écran (on voit qu'elle continue), alignée sur le texte au repos.
  scroller: { marginHorizontal: -space.md, marginTop: space.sm },
  row: { paddingHorizontal: space.md, gap: 10 },
  cell: { width: POSTER_WIDTH },
  pressed: { opacity: 0.7 },
  poster: { width: POSTER_WIDTH, aspectRatio: 3 / 4, borderRadius: radius.pieceGrid, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  posterImage: { width: "100%", height: "100%" },
  // Build 9 (traces), sans copie du moment ni photo de boutique : le nom de la plateforme, écrit (jamais son logo).
  markBox: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xs },
  mark: { fontSize: font.caption, lineHeight: 18, color: color.acier, textAlign: "center" },
  // La marque des carrousels de l'app (enregistrees.tsx, profil.tsx) : lisible sur une photo claire comme sombre.
  photosMark: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: radius.full, backgroundColor: color.voileImage, alignItems: "center", justifyContent: "center" },
  platform: { fontSize: font.caption, lineHeight: 18, color: color.encre, marginTop: space.xs },
  pieces: { fontSize: font.caption, lineHeight: 18, color: color.acier },
}));
