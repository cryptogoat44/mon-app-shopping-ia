import { useCallback, useRef, useState } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { ExchangedPiece, PostAuthor } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { ApiError, fetchExchangedPieces } from "@/lib/api";
import { PROFILE_GRID_MAX_WIDTH, rowWidth } from "@/lib/cell-width";
import { wishCardPrice } from "@/lib/conversations";
import { timeAgoSpoken } from "@/lib/format";
import { loadErrorMessage } from "@/lib/load-error";
import { openMerchantLink } from "@/lib/merchant-links";
import { pieceCaptionLayout, type PieceCaptionText } from "@/lib/piece-caption";
import { pieceCellWidth, pieceRows } from "@/lib/piece-grid";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { useNow } from "@/lib/use-clock";
import { useGoneListing } from "@/lib/use-gone-listing";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { ChevronIcon, TagIcon } from "@/components/icons";
import { LoadFailure } from "@/components/load-failure";
import { GoneListing } from "@/components/gone-listing";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { PERSON_AVATAR, PERSON_GAP, PERSON_ROW, PersonLine } from "@/components/person-line";
import { PhotoEdge } from "@/components/photo-edge";
import { PieceCaption } from "@/components/piece-caption";
import { PieceRow } from "@/components/piece-grid";
import { sentDay } from "@/components/received-pieces";
import { AppRefreshControl, LoadingIndicator } from "@/components/refresh-control";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { SpotImage } from "@/components/spot-image";
import { TextTabs } from "@/components/text-tabs";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Pièces échangées (version 8 ; demande du fondateur, 23 décembre 2026 : « pouvoir accéder au profil de la personne à qui on
// parle dans message, mais aussi pouvoir consulter toutes les pièces qu'on s'est déjà envoyé de manière très simple ») :
// un écran poussé, ouvert depuis la barre d'une conversation. En haut, la personne : un toucher ouvre son profil. Dessous,
// les pièces des deux membres, de la plus récente à la plus ancienne, dans la grille commune ; trois onglets : Toutes,
// Reçues, Envoyées. Toucher une photo ouvre la boutique, comme son lien. La suite se charge en descendant.

type Section = "all" | "received" | "sent";
const FROM: Record<Section, "me" | "them" | undefined> = { all: undefined, received: "them", sent: "me" };
type Page = { pieces: ExchangedPiece[]; hasOlder: boolean };

export default function ExchangedPiecesScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!id) return <Redirect href="/messages" />;
  return <ExchangedPieces key={id} conversationId={id} />;
}

function ExchangedPieces({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const cellWidth = pieceCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);
  const { scrolled, scrollProps, reset: hideHairline } = useScrolledUnder();
  const [section, setSection] = useState<Section>("all");
  const [other, setOther] = useState<PostAuthor | null>(null);
  // Chaque onglet garde ce qu'il a lu : y revenir ne recharge rien à l'écran.
  const [pages, setPages] = useState<Partial<Record<Section, Page>>>({});
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  // La lecture en cours : une réponse arrivée après un changement d'onglet ne remplace rien.
  const run = useRef(0);

  const load = useCallback(
    async (which: Section): Promise<RefreshOutcome> => {
      const mine = ++run.current;
      setError(null);
      setMoreError(null);
      try {
        const page = await fetchExchangedPieces(conversationId, { from: FROM[which] });
        if (mine !== run.current) return "failed";
        setOther(page.other);
        setPages((current) => ({ ...current, [which]: { pieces: page.pieces, hasOlder: page.hasOlder } }));
        return "done";
      } catch (e) {
        if (mine !== run.current) return "failed";
        // La conversation n'est plus visible (compte bloqué, supprimé) : l'écran le dit, il ne propose pas de réessayer.
        if (e instanceof ApiError && e.body.error === "conversation_not_found") setGone(true);
        else setError(loadErrorMessage(e, t.exchanged.loadError));
        return "failed";
      }
    },
    [conversationId]
  );

  // Relues à chaque retour sur l'écran, sans rien effacer.
  useFocusEffect(
    useCallback(() => {
      void load(section);
    }, [load, section])
  );

  const page = pages[section];
  const back = () => (router.canGoBack() ? router.back() : router.replace("/messages"));

  function choose(next: Section) {
    if (next === section) return;
    hideHairline();
    setSection(next);
  }

  async function loadMore() {
    const last = page?.pieces.at(-1);
    if (!page?.hasOlder || !last || loadingMore) return;
    const mine = run.current;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const older = await fetchExchangedPieces(conversationId, { from: FROM[section], before: last.createdAt });
      if (mine === run.current) setPages((current) => ({ ...current, [section]: { pieces: [...page.pieces, ...older.pieces], hasOlder: older.hasOlder } }));
    } catch (e) {
      if (mine === run.current) setMoreError(loadErrorMessage(e, t.exchanged.loadError));
    }
    setLoadingMore(false);
  }

  const name = other?.displayName ?? "";
  const emptyText = section === "received" ? t.exchanged.emptyReceived(name) : section === "sent" ? t.exchanged.emptySent(name) : t.exchanged.empty(name);
  // Rien d'échangé du tout : les onglets n'ont rien à trier.
  const nothingAtAll = pages.all?.pieces.length === 0;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]} testID="pieces-echangees">
      <PushedHeader onBack={back} title={t.exchanged.title} scrolled={scrolled} maxWidth={PROFILE_GRID_MAX_WIDTH} />
      {gone ? (
        <EmptyState title={t.messages.notFound} action={{ label: t.common.back, onPress: back, variant: "tertiary" }} />
      ) : !page && error ? (
        <LoadFailure message={error} onRetry={() => void load(section)} />
      ) : (
        <FlatList
          {...scrollProps}
          data={page ? pieceRows(page.pieces, 2) : []}
          keyExtractor={(row) => row[0]!.id}
          contentContainerStyle={styles.content}
          refreshControl={<AppRefreshControl onRefresh={() => load(section)} />}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.6}
          ListHeaderComponent={
            <View style={styles.head}>
              {other ? (
                <Pressable
                  onPress={() => router.push({ pathname: "/profil", params: { id: other.id } })}
                  style={withPressed(styles.person)}
                  accessibilityRole="link"
                  accessibilityLabel={t.common.viewProfile(other.displayName)}
                  testID="pieces-echangees-profil"
                >
                  <PersonLine person={other} textMaxWidth={rowWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH }) - PERSON_AVATAR - 2 * PERSON_GAP - 18} />
                  <ChevronIcon direction="right" size={18} tint={color.acier} />
                </Pressable>
              ) : null}
              {other && !nothingAtAll ? (
                <TextTabs
                  gutter={0}
                  label={t.exchanged.tabsLabel}
                  options={[
                    { value: "all", label: t.exchanged.all },
                    { value: "received", label: t.exchanged.received },
                    { value: "sent", label: t.exchanged.sent },
                  ]}
                  value={section}
                  onChange={choose}
                  testID="pieces-echangees-onglets"
                />
              ) : null}
            </View>
          }
          ListEmptyComponent={
            page ? (
              <EmptyState
                icon={<TagIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
                title={t.exchanged.emptyTitle}
                message={emptyText}
                style={styles.empty}
                testID="pieces-echangees-vide"
              />
            ) : (
              <View style={styles.loading} {...loadingAccessibility()}>
                {[0, 1].map((i) => (
                  <Skeleton key={i} style={[styles.photo, { width: cellWidth }]} />
                ))}
              </View>
            )
          }
          renderItem={({ item: [left, right] }) => (
            <PieceRow
              width={cellWidth}
              left={<ExchangedCell piece={left!} neighbour={right ?? null} width={cellWidth} />}
              right={right ? <ExchangedCell piece={right} neighbour={left!} width={cellWidth} /> : undefined}
            />
          )}
          ListFooterComponent={
            loadingMore ? <LoadingIndicator style={styles.footer} /> : moreError ? <LoadFailure message={moreError} onRetry={() => void loadMore()} /> : null
          }
        />
      )}
    </SafeAreaView>
  );
}

function ExchangedCell({ piece, neighbour, width }: { piece: ExchangedPiece; neighbour: ExchangedPiece | null; width: number }) {
  const { fontScale } = useWindowDimensions();
  const now = useNow();
  const locale = getActiveLocale();
  const { wish, mine } = piece;
  const captionOf = (one: ExchangedPiece): PieceCaptionText => ({ name: one.wish.title, price: wishCardPrice(one.wish, locale), action: false });
  const text = captionOf(piece);
  const layout = pieceCaptionLayout(text, neighbour ? captionOf(neighbour) : null, width, fontScale);
  const day = sentDay(piece.createdAt, locale, new Date(now), t.exchanged.onDate);
  const when = mine ? t.exchanged.sentDay(day) : t.exchanged.receivedDay(day);
  const spokenDay = mine ? t.exchanged.sentDay(timeAgoSpoken(piece.createdAt, locale, now)) : t.exchanged.receivedDay(timeAgoSpoken(piece.createdAt, locale, now));
  const context = mine ? "wishlist" : "received";
  const { merchantUrl } = wish;
  // Retour du fondateur (30 décembre 2026) : l'annonce a été retirée par la boutique. Dit sur cet écran seulement.
  const gone = useGoneListing(wish.directUrl ?? merchantUrl);

  return (
    <View testID={`piece-echangee-${piece.id}`}>
      {/* La photo ouvre la boutique, comme le lien dessous, que VoiceOver lit (une seule fois). */}
      <Pressable
        disabled={!merchantUrl}
        onPress={merchantUrl ? () => void openMerchantLink({ matchId: wish.productMatchId, url: merchantUrl, context, pieceUrl: wish.directUrl }) : undefined}
        style={withPressed()}
        accessible
        accessibilityLabel={[wish.title, text.price, spokenDay, merchantUrl ? t.merchant.viewAt(wish.merchantName) : null, merchantUrl && wish.isAffiliate ? t.result.affiliateDisclosure : null].filter(Boolean).join(", ")}
        accessibilityRole={merchantUrl ? "link" : undefined}
      >
        <View style={styles.photo}>
          <SpotImage hdUri={null} fallbackUri={wish.imageThumbUrl} style={styles.fill} fit="cover" accessibilityLabel={wish.title} />
          <PhotoEdge corner={radius.tile} />
        </View>
        <PieceCaption text={text} layout={layout} />
      </Pressable>
      {merchantUrl ? (
        <MerchantLinkButton url={merchantUrl} pieceUrl={wish.directUrl} merchantName={wish.merchantName} matchId={wish.productMatchId} context={context} isAffiliate={wish.isAffiliate} compact cell explain={false} maxWidth={width} />
      ) : null}
      {gone ? <GoneListing photos={[wish.imageUrl, wish.imageThumbUrl]} small width={width} /> : null}
      <Text style={styles.when} maxFontSizeMultiplier={wordSafeMaxScale(when, font.caption, width)} accessibilityElementsHidden importantForAccessibility="no">
        {when}
      </Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { flexGrow: 1, paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: PROFILE_GRID_MAX_WIDTH, alignSelf: "center", width: "100%" },
  head: { paddingBottom: space.md },
  person: { ...PERSON_ROW, marginBottom: space.xs },
  loading: { flexDirection: "row", justifyContent: "space-between" },
  empty: { flex: 1, justifyContent: "center" },
  photo: { aspectRatio: 4 / 5, borderRadius: radius.tile, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  when: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  footer: { paddingVertical: space.lg },
}));
