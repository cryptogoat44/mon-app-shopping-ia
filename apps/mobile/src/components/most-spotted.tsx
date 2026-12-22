// Build 11, croquis 52 « Les plus spottées cette semaine » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience » n° 25, « une raison d'ouvrir Spotter sans vidéo ») : sur Spotter, sous les outils, une rangée des
// pièces confirmées par la communauté cette semaine, sans aucun nom de membre ; « 128 fois » = 128 membres. Toucher une
// pièce ouvre sa page (app/(app)/spot/piece-video.tsx) : ses boutiques, sans nouvelle recherche ni crédit. Remplit
// aussi l'accueil d'un nouveau membre.
// Le serveur décide (GET /api/video-links/most-spotted, éteint par défaut : MOST_SPOTTED_ENABLED) : interrupteur coupé,
// mémoire absente, serveur plus ancien, liste vide ou réseau en panne → aucune section, aucune phrase d'échec (rien ne
// manque à Spotter sans elle). Le classement est le même pour tous : gardé en mémoire de l'app le temps de la session
// (Spotter revenu à l'écran le montre aussitôt, rien ne saute), relu au tirer-pour-actualiser de Spotter (R24).
// La rangée prend la forme de « Vos dernières captures » (croquis 32), juste au-dessus : le surtitre des groupes, une
// rangée qui va jusqu'au bord, des vignettes au rayon commun (R27, plinthe puis fondu), la pastille posée sur la photo.
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import type { MostSpottedPiece } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { fetchMostSpotted } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { mostSpottedPieceRoute } from "@/lib/most-spotted";
import { FadeInImage } from "@/components/fade-in-image";
import { listRowPress, withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { contentWidth, groupLabelMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";

/** Le dernier classement lu (le même pour tous les membres : rien de personnel), le temps de la session. */
let lastPieces: MostSpottedPiece[] | null = null;

/** Le classement de la semaine : celui déjà lu tout de suite, puis relu ; `refresh` pour le tirer-pour-actualiser. */
export function useMostSpotted() {
  const [pieces, setPieces] = useState<MostSpottedPiece[] | null>(lastPieces);
  const refresh = useCallback(async () => {
    try {
      // null : le serveur ne le donne pas (interrupteur coupé, mémoire absente, serveur plus ancien) → aucune section.
      const next = (await fetchMostSpotted()) ?? [];
      lastPieces = next;
      setPieces(next);
    } catch {
      // Réseau ou serveur en panne : ce qui est montré reste (ou rien), sans phrase d'échec.
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { pieces, refresh };
}

/** Une pièce : la photo et sa pastille « 128 fois », le nom, le prix. */
function MostSpottedTile({ piece, onOpen }: { piece: MostSpottedPiece; onOpen: () => void }) {
  const price = piece.priceMin !== null ? formatPrice(piece.priceMin, piece.currency, getActiveLocale()) : null;
  return (
    <Pressable
      {...listRowPress}
      onPress={onOpen}
      accessibilityRole="button"
      // Un seul arrêt de VoiceOver par pièce : « Mini sac noir, 375 €, spottée 128 fois cette semaine ».
      accessibilityLabel={t.spotter.mostSpottedLabel(piece.productName, price, piece.members)}
      accessibilityHint={t.spotter.mostSpottedHint}
      style={withPressed(styles.tile)}
    >
      <View style={styles.photo}>
        <FadeInImage source={{ uri: piece.imageUrl }} style={styles.photoImage} corner="thumb" />
        <View style={styles.badge}>
          {/* Plus grande taille du texte (retours du build 11, point 69) : la pastille posée sur la photo (qui ne grandit
              pas) et le prix ne grandissent que tant que chacun de leurs mots tient dans la case (lib/text-fit.ts). */}
          <Text style={styles.badgeLabel} maxFontSizeMultiplier={wordSafeMaxScale(t.spotter.mostSpottedTimes(piece.members), font.label, TILE_WIDTH - 4 * space.sm)}>
            {t.spotter.mostSpottedTimes(piece.members)}
          </Text>
        </View>
      </View>
      <Text style={styles.name} numberOfLines={1}>
        {piece.productName}
      </Text>
      {price ? (
        <Text style={styles.price} maxFontSizeMultiplier={wordSafeMaxScale(price, font.secondary, TILE_WIDTH)}>
          {price}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** La section, ou rien (aucune pièce, ou le serveur ne la donne pas). */
export function MostSpottedSection({ pieces }: { pieces: readonly MostSpottedPiece[] | null }) {
  const router = useRouter();
  // Plus grande taille du texte (point 69) : le surtitre des groupes ne grandit que tant que chacun de ses mots, en
  // capitales espacées, tient sur la largeur du contenu.
  const { width } = useWindowDimensions();
  if (!pieces || pieces.length === 0) return null;
  return (
    <View style={styles.section} testID="plus-spottees">
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={groupLabelMaxScale(t.spotter.mostSpottedTitle, contentWidth(width))}>
        {t.spotter.mostSpottedTitle}
      </Text>
      {/* La rangée va jusqu'au bord droit de l'écran (croquis 52) : elle reprend la marge de la page et la rend dedans. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.row} showsVerticalScrollIndicator={false}>
        {pieces.map((piece) => (
          <MostSpottedTile key={piece.productKey} piece={piece} onOpen={() => router.push(mostSpottedPieceRoute(piece))} />
        ))}
      </ScrollView>
    </View>
  );
}

/** Une pièce : 140 × 190 (croquis 52). */
const TILE_WIDTH = 140;
const PHOTO_HEIGHT = 190;

const styles = themedStyles(() => ({
  section: { marginTop: space.lg },
  // Le surtitre des groupes, comme « Vos dernières captures » (components/latest-screenshots.tsx) : petites capitales acier.
  title: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: space.sm },
  scroll: { marginHorizontal: -space.page },
  row: { paddingHorizontal: space.page, gap: 10 },
  tile: { width: TILE_WIDTH },
  photo: { width: TILE_WIDTH, height: PHOTO_HEIGHT, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  photoImage: { width: TILE_WIDTH, height: PHOTO_HEIGHT },
  // « 128 fois » : la pastille posée sur une photo (voile et texte toujours clair), comme « À l'instant » des captures.
  badge: {
    position: "absolute",
    left: space.sm,
    bottom: space.sm,
    borderRadius: radius.full,
    backgroundColor: color.voileImage,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  badgeLabel: { fontSize: font.label, lineHeight: lineHeight.label, color: color.surImage },
  name: { marginTop: 6, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  price: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
}));
