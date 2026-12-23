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
import { PieceCaption } from "@/components/piece-caption";
import { SectionTitle } from "@/components/section-title";
import { pieceCaptionLayout, type PieceCaptionLayout, type PieceCaptionText } from "@/lib/piece-caption";
import { listRowPress, withPressed } from "@/theme/pressed";
import { color, radius, space } from "@/theme/tokens";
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

/** Une pièce : la photo, puis la légende commune (le nom, le prix, « 128 fois »). */
function MostSpottedTile({ piece, layout, onOpen }: { piece: MostSpottedPiece; layout: PieceCaptionLayout; onOpen: () => void }) {
  const text = caption(piece);
  return (
    <Pressable
      {...listRowPress}
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={t.spotter.mostSpottedLabel(piece.productName, text.price ?? null, piece.members)}
      accessibilityHint={t.spotter.mostSpottedHint}
      style={withPressed(styles.tile)}
    >
      <FadeInImage source={{ uri: piece.imageUrl }} style={styles.photo} corner="tile" />
      <PieceCaption text={text} layout={layout} />
    </Pressable>
  );
}

function caption(piece: MostSpottedPiece): PieceCaptionText {
  return {
    name: piece.productName,
    price: piece.priceMin !== null ? formatPrice(piece.priceMin, piece.currency, getActiveLocale()) : null,
    detail: t.spotter.mostSpottedTimes(piece.members),
  };
}

/** Le plus long d'une liste de textes (aucun : null). */
const longest = (texts: readonly (string | null | undefined)[]) => texts.reduce<string | null>((kept, text) => (text && text.length > (kept?.length ?? 0) ? text : kept), null);

/** La section, ou rien (aucune pièce, ou le serveur ne la donne pas). */
export function MostSpottedSection({ pieces }: { pieces: readonly MostSpottedPiece[] | null }) {
  const router = useRouter();
  // Plus grande taille du texte (point 69) : le surtitre des groupes ne grandit que tant que chacun de ses mots, en
  // capitales espacées, tient sur la largeur du contenu.
  const { fontScale } = useWindowDimensions();
  if (!pieces || pieces.length === 0) return null;
  // Une seule mise en page pour toute la rangée, d'après les textes les plus longs : les prix à la même hauteur.
  const captions = pieces.map(caption);
  const widest = { name: longest(captions.map((text) => text.name)) ?? "", price: longest(captions.map((text) => text.price)), detail: longest(captions.map((text) => text.detail)) };
  const layout = pieceCaptionLayout(widest, null, TILE_WIDTH, fontScale);
  return (
    <View testID="plus-spottees">
      <SectionTitle title={t.spotter.mostSpottedTitle} />
      {/* La rangée va jusqu'au bord droit de l'écran (croquis 52) : elle reprend la marge de la page et la rend dedans. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.row} showsVerticalScrollIndicator={false}>
        {pieces.map((piece) => (
          <MostSpottedTile key={piece.productKey} piece={piece} layout={layout} onOpen={() => router.push(mostSpottedPieceRoute(piece))} />
        ))}
      </ScrollView>
    </View>
  );
}

/** Une pièce : une photo 4:5, comme les cases. */
const TILE_WIDTH = 140;

const styles = themedStyles(() => ({
  scroll: { marginHorizontal: -space.page },
  row: { paddingHorizontal: space.page, gap: space.cell },
  tile: { width: TILE_WIDTH },
  photo: { width: TILE_WIDTH, aspectRatio: 4 / 5, borderRadius: radius.tile, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
}));
