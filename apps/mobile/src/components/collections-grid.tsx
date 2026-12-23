import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import type { CollectionSummary } from "@monapp/shared-types";
import { t } from "@/i18n";
import { ActionContextMenu } from "@/components/action-menu";
import { CollectionNameSheet } from "@/components/collection-name-sheet";
import { CollectionSettingsSheet } from "@/components/collection-settings-sheet";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { FadeInImage } from "@/components/fade-in-image";
import { BookmarkIcon, PlusIcon } from "@/components/icons";
import { LoadFailure } from "@/components/load-failure";
import { PhotoEdge } from "@/components/photo-edge";
import { PieceCaption } from "@/components/piece-caption";
import { PieceRow } from "@/components/piece-grid";
import { AppRefreshControl, LoadingIndicator } from "@/components/refresh-control";
import type { HeaderScrollProps } from "@/components/screen-header";
import { COLLECTION_COVER_GAP, useCollectionCovers } from "@/components/wishlist-collections-row";
import { fetchCollections } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { COLLECTION_COVERS_READ_MAX } from "@/lib/collection-covers";
import { collectionCount, collectionNote, collectionState } from "@/lib/collections";
import type { MenuAction } from "@/lib/native-menus";
import { pieceCaptionLayout, type PieceCaptionText } from "@/lib/piece-caption";
import { pieceCellWidth, pieceRows } from "@/lib/piece-grid";
import { savedCollectionRoute } from "@/lib/saved-hub";
import { savedListRoute } from "@/lib/saved-posts";
import { useToast } from "@/lib/toast-context";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { forgetWishlist } from "@/lib/wishlist-cache";
import { listRowPress, withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : l'onglet Collections d'Enregistrements. Toutes les collections d'un coup d'œil, en deux colonnes de
// couvertures (les premières envies de chacune) ; plus de rangée de pastilles. Toucher une couverture ouvre la collection
// (son écran, components/wishlist-panel.tsx) ; appui long : « Publications rangées ici » et « Gérer » (R4).
// Aucune collection : l'écran vide commun (croquis 26) et « Nouvelle collection ».

export function CollectionsGrid({ scrollProps }: { scrollProps: HeaderScrollProps }) {
  const router = useRouter();
  const { showToast } = useToast();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const status = useCollectionsStatus();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const cellWidth = pieceCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const [collections, setCollections] = useState<CollectionSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState<CollectionSummary | null>(null);
  // Les couvertures sont lues par groupes, à mesure que la liste descend (jamais des dizaines d'appels d'un coup).
  const [coversRead, setCoversRead] = useState(COLLECTION_COVERS_READ_MAX);
  const covers = useCollectionCovers(userId, collections ?? [], coversRead);

  const load = useCallback(
    () =>
      fetchCollections()
        .then((loaded) => {
          setCollections(loaded);
          setFailed(false);
        })
        // En échec : les collections déjà là restent.
        .catch(() => setFailed(true)),
    []
  );
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  // Une collection créée ici : ajoutée au bout, la liste va jusqu'à elle.
  const list = useRef<FlatList<CollectionSummary[]>>(null);
  const known = useRef<number | null>(null);
  const total = collections?.length ?? null;
  useEffect(() => {
    if (known.current !== null && total !== null && total > known.current) list.current?.scrollToEnd({ animated: true });
    known.current = total;
  }, [total]);

  async function handleRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  /** L'appui long : ses publications rangées (seulement quand le serveur les connaît) et « Gérer ». */
  function actionsOf(collection: CollectionSummary): MenuAction[] {
    return [
      ...(status.savedPosts
        ? [{ key: "posts", label: t.collections.ownOptionsPosts, systemImage: "bookmark" as const, onPress: () => router.push(savedListRoute(collection.id)) }]
        : []),
      { key: "manage", label: t.collections.manage, systemImage: "pencil", onPress: () => setManaging(collection) },
    ];
  }

  const captionOf = (collection: CollectionSummary): PieceCaptionText => ({ name: collection.name, detail: collectionCount(collection) });

  function cell(collection: CollectionSummary, neighbour: CollectionSummary | undefined) {
    const text = captionOf(collection);
    const layout = pieceCaptionLayout(text, neighbour ? captionOf(neighbour) : null, cellWidth, fontScale);
    // Privée : rien à dire (c'est la règle) ; montrée à vos amis, ou masquée : écrit sous le nombre d'envies.
    const note = collection.visibility === "friends" || collection.hidden ? collectionNote(collection) : null;
    return (
      <ActionContextMenu actions={actionsOf(collection)} title={collectionState(collection)} width={cellWidth}>
        {(menu) => (
          <Pressable
            {...listRowPress}
            onPress={() => router.push(savedCollectionRoute(collection.id))}
            {...menu}
            style={withPressed()}
            accessibilityRole="button"
            accessibilityLabel={[t.collections.openCollection(collection.name, collection.itemCount), note].filter(Boolean).join(", ")}
            testID={`collection-${collection.id}`}
          >
            <Cover urls={covers.get(collection.id) ?? []} id={collection.id} />
            <PieceCaption text={text} layout={layout} shop={note} />
          </Pressable>
        )}
      </ActionContextMenu>
    );
  }

  return (
    <>
      <CollectionNameSheet
        visible={creating}
        onClose={() => setCreating(false)}
        onCreated={(collection) => {
          setCreating(false);
          showToast(t.collections.created);
          setCollections((current) => [...(current ?? []), collection]);
        }}
      />
      <CollectionSettingsSheet
        collection={managing}
        onClose={() => setManaging(null)}
        onChanged={(updated) => {
          setManaging(updated);
          setCollections((current) => current?.map((collection) => (collection.id === updated.id ? updated : collection)) ?? current);
        }}
        onDeleted={(id) => {
          forgetWishlist(userId, id);
          setManaging(null);
          setCollections((current) => current?.filter((collection) => collection.id !== id) ?? current);
        }}
      />
      <FlatList
        ref={list}
        data={pieceRows(collections ?? [])}
        keyExtractor={(row) => row.map((collection) => collection.id).join("-")}
        contentContainerStyle={[styles.content, collections && collections.length > 0 ? null : styles.emptyContent]}
        refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />}
        {...scrollProps}
        renderItem={({ item: [left, right] }) => <PieceRow width={cellWidth} left={cell(left!, right)} right={right ? cell(right, left) : undefined} />}
        ListHeaderComponent={
          total ? (
            <View style={styles.head}>
              <Text style={styles.count}>{t.collections.count(total)}</Text>
              <Pressable onPress={() => setCreating(true)} style={withPressed(styles.create)} accessibilityRole="button" testID="nouvelle-collection">
                <PlusIcon size={16} tint={color.encre} />
                <Text style={styles.createLabel}>{t.collections.newCollection}</Text>
              </Pressable>
            </View>
          ) : null
        }
        ListEmptyComponent={
          collections === null && failed ? (
            <View style={styles.empty}>
              <LoadFailure message={t.collections.loadError} onRetry={() => void load()} />
            </View>
          ) : collections === null ? (
            <LoadingIndicator style={styles.loader} />
          ) : (
            <View style={styles.empty}>
              <EmptyState
                icon={<BookmarkIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                title={t.savedHub.collectionsEmptyTitle}
                message={t.savedHub.collectionsEmpty}
                action={{ label: t.collections.newCollection, onPress: () => setCreating(true) }}
                testID="collections-vide"
              />
            </View>
          )
        }
        onEndReached={() => setCoversRead((read) => (total !== null && read < total ? read + COLLECTION_COVERS_READ_MAX : read))}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
    </>
  );
}

/** Une couverture carrée : une photo entière, deux moitiés, ou une grande et deux petites. Muette pour VoiceOver. */
function Cover({ urls, id }: { urls: readonly string[]; id: string }) {
  const photo = (index: number) =>
    urls[index] ? <FadeInImage source={{ uri: urls[index] }} corner="none" style={styles.photo} recyclingKey={`${id}-${index}`} /> : null;
  // Aucune photo (collection vide) : le signet, en gris.
  if (urls.length === 0) {
    return (
      <View style={[styles.cover, styles.noPhoto]}>
        <BookmarkIcon size={24} tint={color.acier} />
      </View>
    );
  }
  return (
    <View style={styles.cover}>
      <View style={urls.length > 2 ? styles.large : styles.half}>{photo(0)}</View>
      {urls.length > 1 ? (
        <View style={styles.half}>
          {photo(1)}
          {photo(2)}
        </View>
      ) : null}
      <PhotoEdge corner={radius.tile} />
    </View>
  );
}

const styles = themedStyles(() => ({
  content: { paddingHorizontal: space.page, paddingTop: space.cell, paddingBottom: space.xxl, maxWidth: PROFILE_GRID_MAX_WIDTH, alignSelf: "center", width: "100%" },
  emptyContent: { flexGrow: 1 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  loader: { paddingVertical: space.lg, minHeight: size.touchTarget },
  head: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.md, marginBottom: space.cell },
  count: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // 44 points sous le doigt sans grandir la ligne.
  create: { maxWidth: "100%", minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", gap: space.sm, marginVertical: (lineHeight.secondary - size.touchTarget) / 2 },
  createLabel: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  cover: { aspectRatio: 1, flexDirection: "row", gap: COLLECTION_COVER_GAP, borderRadius: radius.tile, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  noPhoto: { alignItems: "center", justifyContent: "center" },
  large: { flex: 2 },
  half: { flex: 1, gap: COLLECTION_COVER_GAP },
  photo: { flex: 1, width: "100%", backgroundColor: color.plinthe },
}));
