import { useCallback, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { ReceivedPiece } from "@monapp/shared-types";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { getActiveLocale, t } from "@/i18n";
import { ApiError, fetchReceivedPieces, removeReceivedPiece } from "@/lib/api";
import { loadErrorMessage } from "@/lib/load-error";
import { formatPrice, timeAgoSpoken } from "@/lib/format";
import type { Locale } from "@/lib/preferences";
import { recentDayCompact } from "@/lib/recent-searches";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { useNow } from "@/lib/use-clock";
import { useGoneListing } from "@/lib/use-gone-listing";
import { useToast } from "@/lib/toast-context";
import { confirmDestructive } from "@/lib/confirm";
import { copyWishLink, shareWishOutside } from "@/lib/share-wish";
import type { MenuAction } from "@/lib/native-menus";
import { MoreIcon, SendIcon, iconEdge } from "@/components/icons";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { SendSheet } from "@/components/send-sheet";
import { useSheetContent } from "@/components/sheet";
import { Button } from "@/components/button";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { GoneListing } from "@/components/gone-listing";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { PhotoEdge } from "@/components/photo-edge";
import { PieceCaption, PieceCaptionAction } from "@/components/piece-caption";
import { PieceGrid } from "@/components/piece-grid";
import { useReportBlock } from "@/components/report-block-menu";
import { SpotImage } from "@/components/spot-image";
import { ImageUnavailable } from "@/components/image-unavailable";
import { themedStyles } from "@/theme/themed-styles";
import { PROFILE_GRID_MAX_WIDTH } from "@/lib/cell-width";
import { PIECE_CAPTION, pieceCaptionLayout, type PieceCaptionText } from "@/lib/piece-caption";
import { pieceCellWidth } from "@/lib/piece-grid";
import { asOneWord, wordSafeMaxScale } from "@/lib/text-fit";

// Pièces reçues (lot 5, 5.C ; croquis 40) : l'onglet Reçues d'Enregistrements, ouvert aussi depuis l'Activité.
// Version 6 : la case commune, sur deux colonnes : la copie de la photo (jamais l'adresse d'origine), le nom, le prix et
// « ••• » à sa droite, la boutique, puis « De Léo Martin, hier » (son profil).
// Une seule liste d'actions (croquis 24), par « ••• » ou par un appui long : Envoyer, « Supprimer cette pièce » (la copie
// de la photo est effacée), « Signaler cette pièce › motif », « Bloquer ce compte » ; Supprimer et Bloquer passent par
// l'alerte au centre (R3).
type CellProps = {
  piece: ReceivedPiece;
  neighbour: ReceivedPiece | null;
  width: number;
  onRemoved: (id: string) => void;
  actionsFor: (piece: ReceivedPiece, remove: () => void) => MenuAction[];
};

function ReceivedCell({ piece, neighbour, width, onRemoved, actionsFor }: CellProps) {
  const router = useRouter();
  const { showToast } = useToast();
  // Une seule suppression à la fois, vue tout de suite (l'alerte peut être confirmée deux fois très vite).
  const removing = useRef(false);
  // Points 70 et 74 : l'heure de l'horloge commune (lib/use-clock.ts, useNow) : « il y a 5 min » suit le temps.
  const now = useNow();
  // Retour du fondateur (30 décembre 2026) : l'annonce a été retirée par la boutique. Dit sur cet écran seulement.
  const gone = useGoneListing(piece.directUrl ?? piece.merchantUrl);
  const { fontScale } = useWindowDimensions();
  const locale = getActiveLocale();
  const captionOf = (one: ReceivedPiece): PieceCaptionText => ({
    name: one.title,
    price: one.priceMin === null ? null : formatPrice(one.priceMin, one.currency, locale),
    action: true,
  });
  const text = captionOf(piece);
  const layout = pieceCaptionLayout(text, neighbour ? captionOf(neighbour) : null, width, fontScale);
  // Sans prix, sa ligne disparaît : « ••• » se pose au bout de la suivante, qui lui laisse sa place.
  const lineWidth = text.price ? width : width - PIECE_CAPTION.action;
  const sent = `${t.received.from(piece.sender.displayName)}, ${sentDay(piece.createdAt, locale, new Date(now))}`;

  async function handleRemove() {
    if (removing.current) return;
    removing.current = true;
    try {
      await removeReceivedPiece(piece.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.received.removed);
      onRemoved(piece.id);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.received.removeError);
    } finally {
      removing.current = false;
    }
  }

  // Rien n'est supprimé avant le bouton rouge de l'alerte (R3).
  const askRemove = () =>
    confirmDestructive({ title: t.received.removeConfirm, confirmLabel: t.received.removeConfirmCta, onConfirm: () => void handleRemove() });
  const actions = actionsFor(piece, askRemove);

  return (
    <View testID={`piece-recue-${piece.id}`}>
      <ActionContextMenu actions={actions} width={width}>
        {(menu) => (
          // L'appui long seulement : les liens de la case (profil, boutique) restent chacun lus par VoiceOver, qui a les
          // mêmes actions sur « ••• ».
          <Pressable onLongPress={menu.onLongPress} accessible={false}>
            <View style={styles.photo}>
              {/* Image retirée par la modération (lot 5, partie B) : « Image indisponible ». */}
              {piece.imageThumbUrl === null ? (
                <ImageUnavailable variant="tile" />
              ) : (
                <SpotImage hdUri={null} fallbackUri={piece.imageThumbUrl} style={styles.fill} fit="cover" accessibilityLabel={piece.title} />
              )}
              <PhotoEdge corner={radius.tile} />
            </View>
            <PieceCaption text={text} layout={layout} />
          </Pressable>
        )}
      </ActionContextMenu>
      <PieceCaptionAction layout={layout}>
        <ActionMenu label={t.received.options(piece.title)} actions={actions} testID={`options-piece-recue-${piece.id}`}>
          {/* Son dessin finit au bord de la photo, dans la même zone de 44 pt. */}
          <View style={styles.more}>
            <MoreIcon size={18} tint={color.acier} />
          </View>
        </ActionMenu>
      </PieceCaptionAction>
      {/* La mention « Lien affilié » est affichée par le lien lui-même. */}
      {text.price ? null : <View style={styles.noPrice} />}
      {piece.merchantUrl ? (
        <MerchantLinkButton url={piece.merchantUrl} pieceUrl={piece.directUrl} merchantName={piece.merchantName} matchId={piece.productMatchId} context="received" isAffiliate={piece.isAffiliate} compact cell explain={false} maxWidth={lineWidth} />
      ) : null}
      {gone ? <GoneListing photos={[piece.imageUrl, piece.imageThumbUrl]} small width={width} /> : null}
      {/* Qui l'a envoyée, et quand, sur une ligne ; posée sur le bas de la zone du lien, dont elle garde l'écart. */}
      <Pressable
        onPress={() => router.push({ pathname: "/profil", params: { id: piece.sender.id } })}
        hitSlop={{ bottom: 20 }}
        style={withPressed([styles.sender, { maxWidth: piece.merchantUrl ? width : lineWidth }])}
        accessibilityRole="link"
        // Qui l'a envoyée, quand, le prix, en mots entiers ; ouvrir le profil en indice (analyse VoiceOver du 16 décembre
        // 2026 : le temps et le prix n'étaient pas lus).
        accessibilityLabel={[t.received.from(piece.sender.displayName), timeAgoSpoken(piece.createdAt, locale, now), text.price].filter(Boolean).join(", ")}
        accessibilityHint={t.common.viewProfile(piece.sender.displayName)}
      >
        <Text style={styles.senderText} maxFontSizeMultiplier={wordSafeMaxScale(sent, font.caption, width)}>
          {sent}
        </Text>
      </Pressable>
    </View>
  );
}

/** Le jour, au milieu d'une ligne : « aujourd'hui », « hier », « 9 nov. ». VoiceOver lit la phrase entière. */
export function sentDay(iso: string, locale: Locale, now: Date, onDate: (date: string) => string = (date) => date): string {
  const day = recentDayCompact(iso, locale, now);
  return day === t.retrouverPieces.today ? t.wishAlerts.newsToday : day === t.retrouverPieces.yesterday ? t.wishAlerts.newsYesterday : asOneWord(onDate(asOneWord(day)));
}

/** Les pièces reçues, lues depuis le serveur : l'écran qui les montre pose la liste (ScrollView) et son « tirer pour
 * rafraîchir » (R24) avec `load`, puis `<ReceivedPieces list={…} />` dedans. Relues à chaque retour
 * sur l'écran. */
export function useReceivedPieces() {
  const [pieces, setPieces] = useState<ReceivedPiece[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const load = useCallback(
    (): Promise<RefreshOutcome> =>
      fetchReceivedPieces()
        .then((page) => {
          setPieces(page.pieces);
          setNextCursor(page.nextCursor);
          setError(null);
          setMoreError(null);
          return "done" as const;
        })
        .catch((e) => {
          setError(loadErrorMessage(e, t.received.loadError));
          return "failed" as const;
        }),
    []
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await fetchReceivedPieces(nextCursor);
      setPieces((current) => [...(current ?? []), ...page.pieces]);
      setNextCursor(page.nextCursor);
    } catch (e) {
      setMoreError(loadErrorMessage(e, t.received.loadMoreError));
    } finally {
      setLoadingMore(false);
    }
  }

  return { pieces, setPieces, nextCursor, error, loadingMore, moreError, load, loadMore };
}

export type ReceivedPiecesList = ReturnType<typeof useReceivedPieces>;

export function ReceivedPieces({ list }: { list: ReceivedPiecesList }) {
  const { pieces, setPieces, nextCursor, error, loadingMore, moreError, load, loadMore } = list;
  // Signaler et Bloquer : les actions communes (components/report-block-menu.tsx), Bloquer confirmé au centre.
  const { actionsFor: reportBlockActions } = useReportBlock();
  const { showToast } = useToast();
  // Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : « Envoyer » une pièce reçue ouvre la
  // feuille commune. Le serveur ne sait pas encore la faire suivre dans une conversation (la carte d'un message part
  // d'une de VOS Envies ou d'un de VOS résultats) : la feuille n'a que « Copier le lien » et « Partager vers… », le lien
  // de la boutique et sa mention « lien affilié » (lib/share-wish.ts).
  const [sendTarget, setSendTarget] = useState<ReceivedPiece | null>(null);
  const sendShown = useSheetContent(sendTarget);
  const sendLink = sendShown ? receivedShareLink(sendShown) : null;
  const { width: windowWidth } = useWindowDimensions();
  const cellWidth = pieceCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);

  /** La liste d'actions d'une pièce (la même pour « ••• », l'appui long et VoiceOver). */
  function actionsFor(piece: ReceivedPiece, remove: () => void): MenuAction[] {
    return [
      ...(piece.merchantUrl ? [{ key: "send", label: t.sendSheet.title, systemImage: "paperplane" as const, onPress: () => setSendTarget(piece) }] : []),
      { key: "remove", label: t.received.remove, systemImage: "trash", destructive: true, onPress: remove },
      ...reportBlockActions(
        { userId: piece.sender.id, pieceId: piece.id },
        {
          name: piece.sender.displayName,
          // Signalée : elle disparaît aussitôt ; compte bloqué : toutes ses pièces aussi.
          onReported: () => setPieces((current) => (current ?? []).filter((p) => p.id !== piece.id)),
          onBlocked: (blockedId) => setPieces((current) => (current ?? []).filter((p) => p.sender.id !== blockedId)),
        }
      ),
    ];
  }

  if (pieces === null && error) return <LoadFailure message={error} onRetry={() => void load()} />;
  if (pieces === null) {
    return (
      // VoiceOver : un seul élément « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
      <View style={[styles.list, styles.loading]} {...loadingAccessibility()}>
        {[0, 1].map((i) => (
          <Skeleton key={i} style={[styles.photo, { width: cellWidth }]} />
        ))}
      </View>
    );
  }

  if (pieces.length === 0) {
    // Croquis 26 « Un écran vide » : l'icône fine, un titre court, une phrase ; rien à faire ici, donc aucune action.
    return (
      <EmptyState
        icon={<SendIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
        title={t.received.emptyTitle}
        message={t.received.empty}
        style={styles.empty}
        testID="pieces-recues-vide"
      />
    );
  }

  return (
    <View style={styles.list}>
      <PieceGrid
        items={pieces}
        keyOf={(piece) => piece.id}
        maxWidth={PROFILE_GRID_MAX_WIDTH}
        renderCell={(piece, { width, neighbour }) => (
          <ReceivedCell piece={piece} neighbour={neighbour} width={width} actionsFor={actionsFor} onRemoved={(id) => setPieces((current) => (current ?? []).filter((p) => p.id !== id))} />
        )}
      />
      {moreError ? <ErrorMessage style={styles.moreError}>{moreError}</ErrorMessage> : null}
      {nextCursor ? <Button variant="secondary" label={t.received.loadMore} onPress={loadMore} loading={loadingMore} style={styles.loadMore} /> : null}
      <SendSheet
        visible={sendTarget !== null}
        onClose={() => setSendTarget(null)}
        card={null}
        actions={
          sendLink
            ? {
                copyLink: () => {
                  void copyWishLink(sendLink).then((copied) => {
                    if (copied) showToast(t.wishlistItem.linkCopied);
                  });
                },
                shareTo: () => {
                  void shareWishOutside(sendLink).then((outcome) => {
                    if (outcome === "copied") showToast(t.wishlistItem.linkCopied);
                  });
                },
              }
            : {}
        }
      />
    </View>
  );
}

/** Le lien d'une pièce reçue tel que le partage d'une envie l'attend : quand le lien à ouvrir est affilié, le serveur
 * donne à côté celui de la boutique (`directUrl`), et c'est lui qui part hors de l'app (lib/affiliate-link.ts). */
function receivedShareLink(piece: ReceivedPiece) {
  return {
    title: piece.title,
    merchantName: piece.merchantName,
    affiliateUrl: piece.isAffiliate ? piece.merchantUrl : null,
    merchantUrl: piece.isAffiliate ? (piece.directUrl ?? null) : piece.merchantUrl,
  };
}

const styles = themedStyles(() => ({
  list: { paddingHorizontal: space.page, paddingTop: space.page, paddingBottom: space.xxl, maxWidth: PROFILE_GRID_MAX_WIDTH, alignSelf: "center", width: "100%" },
  loading: { flexDirection: "row", justifyContent: "space-between" },
  empty: { flex: 1, justifyContent: "center" },
  photo: { aspectRatio: 4 / 5, borderRadius: radius.tile, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  // L'écart de la ligne du prix, gardé sans elle : « ••• » est en face de la ligne suivante.
  noPrice: { height: PIECE_CAPTION.price },
  sender: { alignSelf: "flex-start" },
  more: { marginRight: -2 * iconEdge("more", 18) },
  senderText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  moreError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.md },
  loadMore: { alignSelf: "center", marginTop: space.section },
}));
