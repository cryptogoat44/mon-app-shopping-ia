import { useCallback, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { ReceivedPiece } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { getActiveLocale, t } from "@/i18n";
import { ApiError, fetchReceivedPieces, removeReceivedPiece } from "@/lib/api";
import { loadErrorMessage } from "@/lib/load-error";
import { formatPrice, timeAgo, timeAgoSpoken } from "@/lib/format";
import { useNow } from "@/lib/use-clock";
import { useToast } from "@/lib/toast-context";
import { confirmDestructive } from "@/lib/confirm";
import { copyWishLink, shareWishOutside } from "@/lib/share-wish";
import type { MenuAction } from "@/lib/native-menus";
import { MoreIcon, SendIcon } from "@/components/icons";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { SendSheet } from "@/components/send-sheet";
import { useSheetContent } from "@/components/sheet";
import { Button } from "@/components/button";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { useReportBlock } from "@/components/report-block-menu";
import { SpotImage } from "@/components/spot-image";
import { ImageUnavailable } from "@/components/image-unavailable";
import { themedStyles } from "@/theme/themed-styles";
import { rowWidth } from "@/lib/cell-width";

// Charte d'homogénéité (16 décembre 2026, règles R2, R3, R4, R9, R16, R24 ; croquis 24 « Publication », validé par le
// fondateur le même jour : « « ••• » ou appui long sur la publication → ce menu d'iOS (le même partout : profils,
// commentaires, pièces reçues). Bloquer → alerte au centre. »). Une pièce reçue a UNE liste d'actions : « Supprimer
// cette pièce » (en rouge ; la copie de l'image est effacée, d'où « Supprimer », glossaire R30), « Signaler cette
// pièce › motif » et « Bloquer ce compte » (en rouge). Elle s'ouvre par « ••• » (menu déroulant d'iOS, 44 pt) ou par un
// appui long sur la pièce (menu contextuel d'iOS) ; ailleurs que sur l'iPhone, la feuille commune. Supprimer et
// Bloquer passent par l'alerte au centre (lib/confirm.ts) : plus de boîte de confirmation dans la ligne.
function PieceRow({ piece, onRemoved, actionsFor }: { piece: ReceivedPiece; onRemoved: (id: string) => void; actionsFor: (piece: ReceivedPiece, remove: () => void) => MenuAction[] }) {
  const router = useRouter();
  const { showToast } = useToast();
  // Une seule suppression à la fois, vue tout de suite (l'alerte peut être confirmée deux fois très vite).
  const removing = useRef(false);
  const price = piece.priceMin === null ? null : formatPrice(piece.priceMin, piece.currency, getActiveLocale());
  // Points 70 et 74 : l'heure de l'horloge commune (lib/use-clock.ts, useNow), comme le Fil : « il y a 5 min » suit le temps.
  const now = useNow();
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la ligne dans le menu d'appui
  // long d'iOS, calculée dès le premier rendu (lib/cell-width.ts : la liste, 480 pt au plus, ses marges de 20 pt, moins
  // l'écart et la zone de 44 pt du « ••• », comptée entière : jamais plus large que la case).
  const { width: windowWidth } = useWindowDimensions();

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
    <View style={styles.row} testID={`piece-recue-${piece.id}`}>
      <View style={styles.rowMain}>
        <ActionContextMenu actions={actions} width={rowWidth(windowWidth, { beside: space.xs + size.touchTarget })}>
          {(menu) => (
            // L'appui long seulement : les liens de la ligne (profil, boutique) restent chacun lus par VoiceOver, qui a
            // les mêmes actions sur « ••• ».
            <Pressable onLongPress={menu.onLongPress} accessible={false} style={styles.rowPress}>
              <View style={styles.thumb}>
                {/* Image retirée par la modération (lot 5, partie B) : « Image indisponible ». */}
                {piece.imageThumbUrl === null ? (
                  <ImageUnavailable variant="thumb" />
                ) : (
                  <SpotImage hdUri={null} fallbackUri={piece.imageThumbUrl} style={styles.fill} fit="cover" accessibilityLabel={piece.title} />
                )}
              </View>
              <View style={styles.rowText}>
                <Text style={styles.title} numberOfLines={2}>
                  {piece.title}
                </Text>
                <Pressable
                  onPress={() => router.push({ pathname: "/profil", params: { id: piece.sender.id } })}
                  hitSlop={6}
                  style={withPressed()}
                  accessibilityRole="link"
                  // Ce qui est écrit (qui l'a envoyée, quand, le prix), en mots entiers ; ouvrir le profil en indice
                  // (analyse VoiceOver du 16 décembre 2026 : le temps et le prix n'étaient pas lus).
                  accessibilityLabel={[t.received.from(piece.sender.displayName), timeAgoSpoken(piece.createdAt, getActiveLocale(), now), price].filter(Boolean).join(", ")}
                  accessibilityHint={t.common.viewProfile(piece.sender.displayName)}
                >
                  <Text style={styles.meta}>
                    {[t.received.from(piece.sender.displayName), timeAgo(piece.createdAt, getActiveLocale(), now), price].filter(Boolean).join(", ")}
                  </Text>
                </Pressable>
                {/* La mention « Lien affilié » est affichée par le bouton lui-même. */}
                {piece.merchantUrl ? (
                  <MerchantLinkButton
                    url={piece.merchantUrl}
                    merchantName={piece.merchantName}
                    matchId={piece.productMatchId}
                    context="received"
                    isAffiliate={piece.isAffiliate}
                    compact
                  />
                ) : null}
              </View>
            </Pressable>
          )}
        </ActionContextMenu>
      </View>
      {/* La vue autour place la zone de 44 pt (sur l'iPhone, le menu d'iOS l'enveloppe). */}
      <View style={styles.more}>
        <ActionMenu label={t.received.options(piece.title)} actions={actions} testID={`options-piece-recue-${piece.id}`}>
          <MoreIcon size={22} tint={color.acier} />
        </ActionMenu>
      </View>
    </View>
  );
}

/** Les pièces reçues, lues depuis le serveur : l'écran qui les montre pose la liste (ScrollView) et son « tirer pour
 * rafraîchir » (R24) avec `refreshing` / `refresh`, puis `<ReceivedPieces list={…} />` dedans. Relues à chaque retour
 * sur l'écran. */
export function useReceivedPieces() {
  const [pieces, setPieces] = useState<ReceivedPiece[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    () =>
      fetchReceivedPieces()
        .then((page) => {
          setPieces(page.pieces);
          setNextCursor(page.nextCursor);
          setError(null);
          setMoreError(null);
        })
        .catch((e) => setError(loadErrorMessage(e, t.received.loadError))),
    []
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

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

  return { pieces, setPieces, nextCursor, error, loadingMore, moreError, load, loadMore, refreshing, refresh };
}

export type ReceivedPiecesList = ReturnType<typeof useReceivedPieces>;

// Pièces reçues (lot 5, 5.C) : la puce « Reçues » d'Enregistrements (croquis 40, 16 décembre 2026 ; ouverte aussi
// depuis l'Activité). Chaque pièce : sa copie d'image (jamais l'adresse
// d'origine), qui l'a envoyée, le lien marchand (mention « lien affilié »),
// et son menu : « Supprimer cette pièce », « Signaler cette pièce » / « Bloquer ».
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
      <View style={styles.list} {...loadingAccessibility()}>
        {[0, 1].map((i) => (
          <View key={i} style={[styles.row, styles.rowPress]}>
            <Skeleton style={styles.thumb} />
            <View style={styles.rowText}>
              <Skeleton style={{ width: "70%", height: 13, marginBottom: 6 }} />
              <Skeleton style={{ width: "40%", height: 11 }} />
            </View>
          </View>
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
        testID="pieces-recues-vide"
      />
    );
  }

  return (
    <View style={styles.list}>
      {pieces.map((piece) => (
        <PieceRow key={piece.id} piece={piece} actionsFor={actionsFor} onRemoved={(id) => setPieces((current) => (current ?? []).filter((p) => p.id !== id))} />
      ))}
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

/** Le lien d'une pièce reçue tel que le partage d'une envie l'attend : le serveur donne déjà le bon lien (affilié s'il
 * existe) et dit s'il l'est ; la mention « lien affilié » le suit alors (lib/affiliate-link.ts). */
function receivedShareLink(piece: ReceivedPiece) {
  return {
    title: piece.title,
    merchantName: piece.merchantName,
    affiliateUrl: piece.isAffiliate ? piece.merchantUrl : null,
    merchantUrl: piece.isAffiliate ? null : piece.merchantUrl,
  };
}

const styles = themedStyles(() => ({
  list: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.xs, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: color.filet },
  rowMain: { flex: 1, minWidth: 0 },
  rowPress: { flexDirection: "row", gap: space.md },
  // Charte R27 : UN rayon pour toutes les vignettes (radius.thumb).
  thumb: { width: 76, height: 76, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  meta: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // « ••• » : sa zone de 44 pt (ActionMenu) déborde dans la marge de droite, l'icône s'aligne sur le bord du contenu.
  more: { marginRight: -space.sm, marginTop: -space.sm },
  moreError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.md },
  loadMore: { alignSelf: "center", marginTop: space.md },
}));
