import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import type { CollectionSummary } from "@monapp/shared-types";
import { t } from "@/i18n";
import { getCollectionWishlist } from "@/api/client";
import { cachedWishlist } from "@/lib/wishlist-cache";
import { collectionCount } from "@/lib/collections";
import { collectionCoverUrls, COLLECTION_COVER_CELLS, COLLECTION_COVERS_READ_MAX } from "@/lib/collection-covers";
import { frameInnerWidth, PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { captionTextWidth } from "@/lib/piece-caption";
import { FadeInImage } from "@/components/fade-in-image";
import { PlusIcon } from "@/components/icons";
import { PhotoEdge } from "@/components/photo-edge";
import { SectionTitle } from "@/components/section-title";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 57 « Les Collections dans Envies » (validé par le fondateur le 16 décembre 2026) : en haut des Envies (Profil,
// et Pièces d'Enregistrements), la rangée « Mes collections » qui défile de côté : « Nouvelle » d'abord, puis chaque
// collection ; « Tout voir » ouvre la liste.
// Version 6 : des couvertures basses (64 de haut), aussi larges que le nom, toujours lu en entier : les premières envies
// en 4:5, côte à côte ; dessous, le nom puis « 3 envies ». Les images sont celles des envies de chaque collection, lues
// une fois par session (useCollectionCovers). VoiceOver : un bouton « nom, N envies » ; les photos ne sont pas lues.

/** La hauteur d'une couverture de la rangée. */
export const COLLECTION_COVER_HEIGHT = 64;
/** L'écart entre deux photos d'une couverture. */
export const COLLECTION_COVER_GAP = 2;
/** Une photo de la couverture, en 4:5. */
const CELL_WIDTH = Math.round((COLLECTION_COVER_HEIGHT * 4) / 5);
/** La plus étroite des couvertures : deux photos. */
const COVER_MIN_WIDTH = 2 * CELL_WIDTH + COLLECTION_COVER_GAP;

/** Combien de photos tiennent, en 4:5, dans une couverture large comme son nom (quatre au plus). */
function cellsFor(name: string, fontScale: number): number {
  const width = Math.max(COVER_MIN_WIDTH, captionTextWidth(name, font.caption, fontScale));
  return Math.min(COLLECTION_COVER_CELLS, Math.max(2, Math.round((width + COLLECTION_COVER_GAP) / (CELL_WIDTH + COLLECTION_COVER_GAP))));
}

export function WishlistCollectionsRow({
  userId,
  collections,
  onCreate,
  onOpen,
  onSeeAll,
  first = false,
}: {
  userId: string | null;
  collections: readonly CollectionSummary[];
  onCreate: () => void;
  onOpen: (collection: CollectionSummary) => void;
  onSeeAll: () => void;
  /** Rien au-dessus : pas de vide avant le titre. */
  first?: boolean;
}) {
  const covers = useCollectionCovers(userId, collections);
  const { width: windowWidth, fontScale } = useWindowDimensions();
  // Un nom plus long que l'écran (texte très grand) : coupé à la largeur de la page.
  const cardMaxWidth = frameInnerWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH });
  // Une collection créée depuis la rangée : elle est ajoutée au bout ; la rangée défile jusqu'à elle.
  const row = useRef<ScrollView>(null);
  const count = useRef(collections.length);
  useEffect(() => {
    if (collections.length > count.current) row.current?.scrollToEnd({ animated: true });
    count.current = collections.length;
  }, [collections.length]);

  return (
    <View testID="mes-collections">
      <SectionTitle
        title={t.collections.rowTitle}
        first={first}
        action={collections.length > 0 ? { label: t.collections.seeAll, accessibilityLabel: t.collections.seeAllLabel, onPress: onSeeAll, testID: "collections-tout-voir" } : undefined}
      />
      {/* D'un bord à l'autre de l'écran (la liste a ses marges) ; le toucher de l'heure remonte les Envies, jamais la rangée. */}
      <ScrollView
        ref={row}
        horizontal
        scrollsToTop={false}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.row}
      >
        <Pressable onPress={onCreate} style={withPressed()} accessibilityRole="button" accessibilityLabel={t.collections.newCollection} testID="rangee-nouvelle-collection">
          <View style={styles.newCover}>
            <PlusIcon size={24} tint={color.encre} />
          </View>
          <Text style={styles.name}>{t.collections.newShort}</Text>
        </Pressable>
        {collections.map((collection) => {
          const urls = covers.get(collection.id) ?? [];
          const cells = Math.max(1, Math.min(urls.length || 1, cellsFor(collection.name, fontScale)));
          return (
            <Pressable
              key={collection.id}
              onPress={() => onOpen(collection)}
              style={withPressed({ maxWidth: cardMaxWidth })}
              accessibilityRole="button"
              accessibilityLabel={t.collections.openCollection(collection.name, collection.itemCount)}
              testID={`rangee-collection-${collection.id}`}
            >
              <View style={styles.cover}>
                {Array.from({ length: cells }, (_, index) =>
                  urls[index] ? (
                    <FadeInImage key={index} source={{ uri: urls[index] }} corner="none" style={styles.cell} recyclingKey={`${collection.id}-${index}`} />
                  ) : (
                    <View key={index} style={styles.cell} />
                  )
                )}
                <PhotoEdge corner={radius.tile} />
              </View>
              <Text style={styles.name} numberOfLines={1}>
                {collection.name}
              </Text>
              <Text style={styles.count} numberOfLines={1}>
                {collectionCount(collection)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Les vignettes de chaque collection (identifiant → adresses d'images), lues une fois par session et relues quand le
 * nombre d'envies de la collection change. En échec : des cases unies (rien n'est réessayé avant le prochain retour). */
export function useCollectionCovers(userId: string | null, collections: readonly CollectionSummary[], max: number = COLLECTION_COVERS_READ_MAX): ReadonlyMap<string, string[]> {
  const [, setVersion] = useState(0);
  const wanted = collections.slice(0, max);
  const signature = wanted.map((collection) => `${collection.id}:${collection.itemCount}`).join(",");
  useEffect(() => {
    let alive = true;
    for (const collection of wanted) {
      if (memory.get(collection.id)?.count === collection.itemCount) continue;
      // Déjà lue (la puce Collections d'Enregistrements) : ses images tout de suite, sans appel.
      const known = cachedWishlist<{ imageUrl: string }>(userId, collection.id);
      if (known && known.items.length > 0 && (known.nextCursor !== null || known.items.length === collection.itemCount)) {
        memory.set(collection.id, { count: collection.itemCount, urls: collectionCoverUrls(known.items) });
        setVersion((version) => version + 1);
        continue;
      }
      if (collection.itemCount === 0) {
        memory.set(collection.id, { count: 0, urls: [] });
        continue;
      }
      getCollectionWishlist(collection.id)
        .then((page) => {
          memory.set(collection.id, { count: collection.itemCount, urls: collectionCoverUrls(page.items) });
          if (alive) setVersion((version) => version + 1);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
    // `signature` dit tout ce qui compte dans `wanted` (identifiants et nombres) : pas de relecture à chaque rendu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, userId]);
  const shown = new Map<string, string[]>();
  for (const collection of wanted) {
    const cover = memory.get(collection.id);
    if (cover) shown.set(collection.id, cover.urls);
  }
  return shown;
}

/** Les vignettes lues pendant cette session de l'app (une collection ne change pas d'identifiant d'un compte à l'autre). */
const memory = new Map<string, { count: number; urls: string[] }>();

const styles = themedStyles(() => ({
  scroll: { marginHorizontal: -space.page },
  row: { paddingHorizontal: space.page, gap: space.cell },
  cover: { height: COLLECTION_COVER_HEIGHT, minWidth: COVER_MIN_WIDTH, borderRadius: radius.tile, borderCurve: "continuous", overflow: "hidden", flexDirection: "row", gap: COLLECTION_COVER_GAP },
  cell: { flex: 1, height: "100%", backgroundColor: color.plinthe },
  // « Nouvelle » : une action, le gris des boutons.
  newCover: { height: COLLECTION_COVER_HEIGHT, minWidth: COLLECTION_COVER_HEIGHT, borderRadius: radius.tile, borderCurve: "continuous", backgroundColor: color.pose, alignItems: "center", justifyContent: "center" },
  // En 13, comme le nombre : des couvertures courtes, la suivante dépasse toujours à droite.
  name: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: space.sm },
  count: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
