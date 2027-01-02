import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { PostAuthor, SharedCollectionItem, SharedCollectionPage } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { getActiveLocale, t } from "@/i18n";
import { ApiError, fetchSharedCollection, keepSharedItem } from "@/lib/api";
import { canReportCollection, sharedItemImage, sharedItemPrice } from "@/lib/collections";
import { loadErrorMessage } from "@/lib/load-error";
import { useAuth } from "@/lib/auth-context";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useGoneListing } from "@/lib/use-gone-listing";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { useToast } from "@/lib/toast-context";
import type { MenuAction } from "@/lib/native-menus";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { PROFILE_GRID_MAX_WIDTH, rowWidth } from "@/lib/cell-width";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { MoreIcon } from "@/components/icons";
import { ImageUnavailable } from "@/components/image-unavailable";
import { PhotoEdge } from "@/components/photo-edge";
import { LoadFailure } from "@/components/load-failure";
import { GoneListing } from "@/components/gone-listing";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { useReportBlock } from "@/components/report-block-menu";
import { HEADER_ICON_SIZE, PushedHeader, barIconEdge, useScrolledUnder } from "@/components/screen-header";
import { Skeleton } from "@/components/skeleton";
import { SpotImage } from "@/components/spot-image";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";

/** La largeur de la photo d'une envie (4:5). */
const PHOTO_WIDTH = 112;

const keptWord = (alreadyKept: boolean | undefined): string => (alreadyKept ? t.collections.alreadyKept : t.collections.kept);

/** Une envie de la collection d'un ami : son image, son titre, sa boutique et son prix, « Garder » et « En parler ».
 * Charte d'homogénéité (16 décembre 2026) : « Garder » et « En parler » sont la rangée d'actions commune (R7 : icônes
 * avec un petit libellé, sans cadre, 44 pt sous le doigt) ; « Garder » change tout de suite et revient en arrière avec
 * un message si le serveur refuse (R26) ; l'appui long sur la ligne ouvre le menu d'iOS avec ces mêmes gestes (R4).
 * Version 6 : la photo en 4:5, tout le reste à sa droite, du vide entre deux envies ; une seule pastille,
 * « Garder », puis « En parler » en texte, au bas de la photo ; la boutique n'est écrite qu'une fois, dans son lien. */
function ItemRow({ item, owner, canTalk }: { item: SharedCollectionItem; owner: PostAuthor; canTalk: boolean }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [keeping, setKeeping] = useState(false);
  const [kept, setKept] = useState(false);
  const image = sharedItemImage(item);
  // Retour du fondateur (30 décembre 2026) : l'annonce a été retirée par la boutique. Dit sur cet écran seulement.
  const gone = useGoneListing(item.directUrl ?? item.merchantUrl);
  const price = sharedItemPrice(item, getActiveLocale());
  // La boutique est dans son lien ; sans lien, elle s'écrit sous le prix.
  const shop = item.merchantUrl ? null : item.merchantName;
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la ligne dans le menu d'appui
  // long d'iOS, calculée dès le premier rendu (lib/cell-width.ts : marges de 16 pt, 640 pt au plus).
  const { width: windowWidth, fontScale } = useWindowDimensions();
  // Grand texte : la photo au-dessus, le texte sur toute la largeur.
  const stacked = fontScale > 1.6;
  // Recette à la plus grande taille du texte (point 69 : « Escar / pins ») : le texte à côté de la photo (et de l'écart
  // de 16) ne grandit que tant que chacun de ses mots y tient (lib/text-fit.ts ; aucun effet à la taille normale).
  const textWidth = rowWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH, beside: stacked ? 0 : PHOTO_WIDTH + space.md });
  // Gardée : un mot de même longueur, rien ne passe à la ligne (VoiceOver : « Déjà dans vos Envies »).
  const keepLabel = kept ? t.result.kept : t.collections.keep;

  async function handleKeep() {
    if (keeping || kept) return;
    // R26 : « Déjà dans vos Envies » tout de suite ; la réponse du serveur fait foi.
    setKeeping(true);
    setKept(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    try {
      const result = await keepSharedItem(item.id);
      showToast(keptWord(result.alreadyKept));
    } catch (e) {
      setKept(false);
      showToast(e instanceof ApiError ? e.message : t.collections.keepError);
    }
    // Plus de `finally` (le compilateur React ne sait pas le lire) ; l'erreur ne relance rien, rendu aux mêmes moments.
    setKeeping(false);
  }

  function talk() {
    router.push({ pathname: "/conversation", params: { userId: owner.id, collectionItemId: item.id } });
  }

  // Le menu de l'appui long : les gestes de la ligne (R4). Le lien vers la boutique reste son bouton.
  const actions: MenuAction[] = [];
  if (!kept) actions.push({ key: "keep", label: t.collections.keep, systemImage: "bookmark", onPress: () => void handleKeep() });
  if (canTalk) actions.push({ key: "talk", label: t.collections.talk, systemImage: "paperplane", onPress: talk });

  return (
    <View style={styles.row} testID={`envie-ami-${item.id}`}>
      <ActionContextMenu actions={actions} width={rowWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH })}>
        {(menu) => (
          // La pièce (image et texte) porte l'appui long ; VoiceOver lit l'image et le texte, et trouve « Garder » et
          // « En parler » juste dessous, en boutons.
          <Pressable style={[styles.rowMain, stacked ? styles.rowStacked : null]} accessible={false} onLongPress={menu.onLongPress}>
            <View style={styles.photo}>
              {/* Toujours la copie faite par Spotto ; sans copie : « Image indisponible ». */}
              {image === null ? <ImageUnavailable variant="thumb" /> : <SpotImage hdUri={null} fallbackUri={image} style={styles.fill} fit="cover" accessibilityLabel={item.title} />}
              <PhotoEdge corner={radius.tileSmall} />
            </View>
            <View style={stacked ? styles.textStacked : styles.rowText}>
              <Text style={styles.itemTitle} numberOfLines={stacked ? undefined : 2} maxFontSizeMultiplier={wordSafeMaxScale(item.title, font.secondary, textWidth)}>
                {item.title}
              </Text>
              {price ? (
                <Text style={styles.price} maxFontSizeMultiplier={wordSafeMaxScale(price, font.secondary, textWidth)}>
                  {price}
                </Text>
              ) : null}
              {shop ? (
                <Text style={styles.shop} maxFontSizeMultiplier={wordSafeMaxScale(shop, font.caption, textWidth)}>
                  {shop}
                </Text>
              ) : null}
              {/* La mention « Lien affilié » est affichée par le bouton lui-même. */}
              {item.merchantUrl ? (
                <MerchantLinkButton url={item.merchantUrl} pieceUrl={item.directUrl} merchantName={item.merchantName} matchId={item.productMatchId} context="received" isAffiliate={item.isAffiliate} compact shopOnly maxWidth={textWidth} />
              ) : null}
              {gone ? <GoneListing photos={[item.imageUrl, item.imageThumbUrl]} small width={textWidth} /> : null}
              <View style={styles.actions}>
                <Button
                  variant={kept ? "tertiary" : "secondary"}
                  size="compact"
                  quiet={kept}
                  label={keepLabel}
                  accessibilityLabel={kept ? t.collections.alreadyKept : t.collections.keepLabel(item.title)}
                  onPress={() => void handleKeep()}
                  disabled={kept}
                  maxFontSizeMultiplier={wordSafeMaxScale(keepLabel, font.secondary, textWidth - 2 * space.md)}
                  style={styles.action}
                />
                {canTalk ? (
                  <Button
                    variant="tertiary"
                    size="compact"
                    label={t.collections.talk}
                    accessibilityLabel={t.collections.talkLabel(item.title, owner.displayName)}
                    onPress={talk}
                    maxFontSizeMultiplier={wordSafeMaxScale(t.collections.talk, font.secondary, textWidth - 2 * space.md)}
                    style={styles.action}
                    testID="en-parler"
                  />
                ) : null}
              </View>
            </View>
          </Pressable>
        )}
      </ActionContextMenu>
    </View>
  );
}

// Une collection d'un ami (lot collections) : ses envies, avec la copie de
// leur image faite par Spotto, leur prix et le lien vers la boutique ;
// « Garder » (dans mes Envies) et « En parler » (la conversation avec cet
// ami, l'envie jointe d'avance). Introuvable pour quiconque n'est pas son ami.
// Lot modération des collections : « Signaler cette collection » (ou bloquer
// son auteur), dans le menu « … » ; signalée, elle disparaît aussitôt.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») :
// - la barre commune des écrans poussés (« ‹ » de 44 pt, R11), le nom de la collection au milieu comme sur les siennes, un
//   filet dessous quand la liste passe dessous (R32) ;
// - « ••• » ouvre le menu d'iOS accroché au bouton (R2, croquis 24) : « Signaler cette collection › » et ses motifs,
//   « Bloquer » en rouge, qui demande d'abord au centre (R3) ; le site garde la feuille commune des menus ;
// - chargement : la forme des lignes à venir (R25) ; échec : la phrase et « Réessayer » (R16) ; « Afficher la suite » :
//   le bouton encadré commun (R9) ; 16 pt de marge (R19).
export default function FriendCollectionScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const messages = useMessagesStatus();
  const collections = useCollectionsStatus();
  const { session } = useAuth();
  const reportBlock = useReportBlock();
  const { scrolled, scrollProps } = useScrolledUnder();
  const [page, setPage] = useState<SharedCollectionPage | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) {
      setState("not_found");
      return;
    }
    setState("loading");
    try {
      setPage(await fetchSharedCollection(id));
      setState("ready");
    } catch (e) {
      setState(e instanceof ApiError && e.status === 404 ? "not_found" : "error");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadMore() {
    if (!id || !page?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const next = await fetchSharedCollection(id, page.nextCursor);
      setPage((current) => (current ? { ...next, items: [...current.items, ...next.items] } : next));
    } catch (e) {
      setMoreError(loadErrorMessage(e, t.collections.loadMoreError));
    }
    setLoadingMore(false);
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/feed");
  }

  const reportable = page !== null && canReportCollection(collections, page.collection.owner.id, session?.user.id);
  // Signalée, ou son auteur bloqué : elle ne vous est plus montrée.
  const menuActions =
    page !== null && reportable
      ? reportBlock.actionsFor({ userId: page.collection.owner.id, collectionId: page.collection.id }, { name: page.collection.owner.displayName, onReported: goBack, onBlocked: goBack })
      : [];
  const nav = (
    <PushedHeader
      onBack={goBack}
      backLabel={t.collections.back}
      title={state === "ready" ? page?.collection.name : undefined}
      scrolled={scrolled}
      right={
        state === "ready" && reportable ? (
          <View style={barIconEdge("more", HEADER_ICON_SIZE)}>
            <ActionMenu label={t.collections.options} actions={menuActions} testID="options-collection">
              <MoreIcon size={HEADER_ICON_SIZE} tint={color.encre} />
            </ActionMenu>
          </View>
        ) : undefined
      }
    />
  );

  if (state !== "ready" || !page) {
    return (
      <SafeAreaView style={styles.screen}>
        {nav}
        {state === "loading" ? (
          <CollectionSkeleton />
        ) : state === "not_found" ? (
          <EmptyState title={t.collections.notFound} style={styles.centered} />
        ) : (
          <View style={styles.centered}>
            <LoadFailure message={t.collections.loadError} onRetry={() => void load()} />
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { collection, items } = page;
  return (
    <SafeAreaView style={styles.screen}>
      {nav}
      <ScrollView contentContainerStyle={styles.content} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <Pressable
          onPress={() => router.push({ pathname: "/profil", params: { id: collection.owner.id } })}
          style={withPressed(styles.ownerLine)}
          accessibilityRole="link"
          accessibilityLabel={t.common.viewProfile(collection.owner.displayName)}
        >
          <Avatar uri={collection.owner.avatarUrl} userId={collection.owner.id} displayName={collection.owner.displayName} username={collection.owner.username} size={24} />
          <Text style={styles.owner}>
            {t.collections.by(collection.owner.displayName)}{", "}{t.collections.itemCount(collection.itemCount)}
          </Text>
        </Pressable>
        {items.length === 0 ? <EmptyState title={t.collections.friendEmpty} /> : null}
        {items.map((item) => (
          <ItemRow key={item.id} item={item} owner={collection.owner} canTalk={messages.enabled} />
        ))}
        {moreError ? <ErrorMessage style={styles.message}>{moreError}</ErrorMessage> : null}
        {page.nextCursor ? <Button variant="secondary" label={t.collections.loadMore} onPress={loadMore} loading={loadingMore} style={styles.more} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** La forme de la collection à venir (R25) : l'auteur, des lignes d'envies. */
function CollectionSkeleton() {
  return (
    <View style={styles.content} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Skeleton style={styles.ownerSkeleton} />
      {[0, 1, 2].map((index) => (
        <View key={index} style={[styles.row, styles.rowMain]}>
          <Skeleton style={styles.photoSkeleton} />
          <View style={styles.rowText}>
            <Skeleton style={styles.lineSkeleton} />
            <Skeleton style={styles.shortLineSkeleton} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  centered: { flex: 1, justifyContent: "center" },
  message: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", marginTop: space.xs },
  // R19 : 16 pt de marge, la largeur des grilles de profil gardée sur le site.
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: 640, alignSelf: "center", width: "100%" },
  ownerLine: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: space.sm, minHeight: size.touchTarget, marginBottom: -space.cell },
  owner: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  row: { marginTop: space.section },
  rowMain: { flexDirection: "row", gap: space.md },
  photo: { width: PHOTO_WIDTH, aspectRatio: 4 / 5, alignSelf: "flex-start", borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  fill: { width: "100%", height: "100%" },
  rowStacked: { flexDirection: "column", gap: space.sm },
  rowText: { flex: 1 },
  textStacked: {},
  // La case commune : le nom en 400, le prix en gras, la boutique en gris.
  itemTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  price: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, marginTop: space.xs },
  shop: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Au bas de la photo ; « En parler » a déjà ses 16 pt de chaque côté.
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", marginTop: "auto" },
  // Très grand texte : un bouton ne dépasse jamais sa colonne, son libellé passe à la ligne.
  action: { maxWidth: "100%" },
  more: { alignSelf: "center", marginTop: space.section },
  ownerSkeleton: { width: "40%", height: 14, marginVertical: 15 },
  photoSkeleton: { width: PHOTO_WIDTH, aspectRatio: 4 / 5, borderRadius: radius.tileSmall },
  lineSkeleton: { width: "80%", height: 14, marginBottom: space.xs },
  shortLineSkeleton: { width: "45%", height: 12 },
}));
