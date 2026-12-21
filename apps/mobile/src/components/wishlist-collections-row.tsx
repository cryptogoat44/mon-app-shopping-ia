import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import type { CollectionSummary } from "@monapp/shared-types";
import { t } from "@/i18n";
import { getCollectionWishlist } from "@/api/client";
import { cachedWishlist } from "@/lib/wishlist-cache";
import { collectionCoverUrls, COLLECTION_COVER_CELLS, COLLECTION_COVERS_READ_MAX } from "@/lib/collection-covers";
import { Button } from "@/components/button";
import { frameInnerWidth, PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { asOneWord, OVERLINE, sideBySideMaxScale, widestWord, wordSafeMaxScale } from "@/lib/text-fit";
import { FadeInImage } from "@/components/fade-in-image";
import { PlusIcon } from "@/components/icons";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { surtitre } from "@/theme/surtitre";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 57 « Les Collections dans Envies » (validé par le fondateur le 16 décembre 2026 ; retour du build 11 n° 13 :
// « les Collections ne sont plus faciles d'accès : un accès visible mais discret ») : en haut des Envies (Profil, et la
// puce Pièces d'Enregistrements, le même panneau), une rangée « Mes collections » qui défile de côté, comme les
// « À la une » d'Instagram :
// - « + Nouvelle » d'abord (la feuille « Nouvelle collection » d'aujourd'hui), puis chaque collection : une carte de
//   92 points, ses quatre premières envies en 2 × 2, son nom et son nombre d'envies ; toucher une carte ouvre cette
//   collection dans Enregistrements (la puce Collections, les écrans d'aujourd'hui) ;
// - « Tout voir › » à droite du titre ouvre la liste des collections (la même puce) ;
// - rien de nouveau côté serveur : les vignettes sont les images des envies de chaque collection, lues par l'appel
//   d'aujourd'hui (GET /api/collections/:id/wishlist, sa première page), gardées pour la session (lib/collection-covers.ts),
//   ou prises dans les listes déjà lues (lib/wishlist-cache.ts) ;
// - VoiceOver : une carte est un bouton « nom, N envies » ; les vignettes, décoratives, ne sont pas lues.
// Texte très grand : les cartes gardent leur largeur, le nom se coupe (« … ») ; la rangée défile toujours de côté.

/** Le côté d'une carte (le croquis : 92 points). */
export const COLLECTION_CARD_SIZE = 92;
/** L'écart entre deux vignettes de la carte. */
const CELL_GAP = 2;
const CELL_SIZE = (COLLECTION_CARD_SIZE - CELL_GAP) / 2;

export function WishlistCollectionsRow({
  userId,
  collections,
  onCreate,
  onOpen,
  onSeeAll,
}: {
  userId: string | null;
  collections: readonly CollectionSummary[];
  onCreate: () => void;
  onOpen: (collection: CollectionSummary) => void;
  onSeeAll: () => void;
}) {
  const covers = useCollectionCovers(userId, collections);
  // Recette à la plus grande taille du texte (point 69 : « Tout voir › » sortait de l'écran). Le surtitre (en capitales
  // espacées, il passe à la ligne entre ses mots) et « Tout voir › » (qui ne se coupe jamais) ne grandissent que tant que le
  // plus large mot du surtitre tient à côté du bouton, sur la largeur de la liste (16 pt de marge, 640 au plus ; le bouton
  // déborde de 16 pt dans la marge, ses 16 pt de marge de chaque côté et l'écart de 8 ne grandissent pas).
  const { width: windowWidth } = useWindowDimensions();
  const titleWord = widestWord(t.collections.rowTitle.toLocaleUpperCase("fr"));
  const titleCap = sideBySideMaxScale(frameInnerWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH }) + space.md - space.sm - 2 * space.md, [
    { text: titleWord, size: OVERLINE.size, fixed: OVERLINE.shape.letterSpacing * [...titleWord].length },
    { text: collections.length > 0 ? asOneWord(t.collections.seeAll) : "", size: font.secondary },
  ]);
  // Une collection créée depuis la rangée : elle est ajoutée au bout ; la rangée défile jusqu'à elle.
  const row = useRef<ScrollView>(null);
  const count = useRef(collections.length);
  useEffect(() => {
    if (collections.length > count.current) row.current?.scrollToEnd({ animated: true });
    count.current = collections.length;
  }, [collections.length]);

  return (
    <View style={styles.section} testID="mes-collections">
      <View style={styles.titleRow}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={titleCap}>
          {t.collections.rowTitle}
        </Text>
        {collections.length > 0 ? (
          <Button variant="tertiary" size="compact" label={t.collections.seeAll} accessibilityLabel={t.collections.seeAllLabel} onPress={onSeeAll} style={styles.seeAll} testID="collections-tout-voir" maxFontSizeMultiplier={titleCap} />
        ) : null}
      </View>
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
        <Pressable onPress={onCreate} style={withPressed(styles.card)} accessibilityRole="button" accessibilityLabel={t.collections.newCollection} testID="rangee-nouvelle-collection">
          <View style={[styles.cover, styles.newCover]}>
            <PlusIcon size={24} tint={color.acier} strokeWidth={1.6} />
          </View>
          {/* Recette du lot 9 (plus grande taille du texte : « No… ») : « Nouvelle » ne grandit que tant qu'il tient entier
              dans sa case de 92 points (lib/text-fit.ts) ; aucun effet à la taille normale. */}
          <Text style={styles.newLabel} numberOfLines={1} maxFontSizeMultiplier={wordSafeMaxScale(t.collections.newShort, font.caption, COLLECTION_CARD_SIZE)}>
            {t.collections.newShort}
          </Text>
        </Pressable>
        {collections.map((collection) => {
          const urls = covers.get(collection.id) ?? [];
          return (
            <Pressable
              key={collection.id}
              onPress={() => onOpen(collection)}
              style={withPressed(styles.card)}
              accessibilityRole="button"
              accessibilityLabel={t.collections.openCollection(collection.name, collection.itemCount)}
              testID={`rangee-collection-${collection.id}`}
            >
              <View style={[styles.cover, styles.grid]}>
                {Array.from({ length: COLLECTION_COVER_CELLS }, (_, index) =>
                  urls[index] ? (
                    <FadeInImage key={index} source={{ uri: urls[index] }} corner="none" style={styles.cell} recyclingKey={`${collection.id}-${index}`} />
                  ) : (
                    <View key={index} style={styles.cell} />
                  )
                )}
              </View>
              <Text style={styles.name} numberOfLines={1}>
                {collection.name}
              </Text>
              <Text style={styles.count} numberOfLines={1}>
                {t.collections.itemCount(collection.itemCount)}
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
function useCollectionCovers(userId: string | null, collections: readonly CollectionSummary[]): ReadonlyMap<string, string[]> {
  const [, setVersion] = useState(0);
  const wanted = collections.slice(0, COLLECTION_COVERS_READ_MAX);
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
  section: { paddingBottom: space.sm },
  // « MES COLLECTIONS » à gauche (le surtitre des sections), « Tout voir › » à droite.
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: 36 },
  title: { ...surtitre, color: color.acier, flexShrink: 1 },
  // Le texte du bouton rejoint le bord droit de la grille.
  seeAll: { marginRight: -space.md },
  scroll: { marginHorizontal: -space.md },
  row: { paddingHorizontal: space.md, gap: 10, paddingTop: space.xs },
  card: { width: COLLECTION_CARD_SIZE },
  // Une vignette de la rangée : le rayon des vignettes (R27), la place unie de l'app derrière les images.
  cover: { width: COLLECTION_CARD_SIZE, height: COLLECTION_CARD_SIZE, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden" },
  newCover: { borderWidth: 1, borderStyle: "dashed", borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: CELL_GAP },
  cell: { width: CELL_SIZE, height: CELL_SIZE, backgroundColor: color.plinthe },
  newLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: 6 },
  name: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre, marginTop: 6 },
  count: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
