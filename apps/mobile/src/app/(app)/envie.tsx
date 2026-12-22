import { formatPrice } from "@/lib/format";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { WishAlertState, WishlistItemDetail } from "@monapp/shared-types";
import { ApiError, addVaultItemFromMatch, deleteWishlistItem, fetchWishAlert, fetchWishAlertsStatus, fetchWishlistItem } from "@/lib/api";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { useUndoableRemoval } from "@/lib/use-undo-removal";
import { useAuth } from "@/lib/auth-context";
import { wishShareHint } from "@/lib/friend-shelves";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import { alertDetails, bellOn, bellVisible, canReportWish, priceDropNow, type StockReportTarget } from "@/lib/wish-alerts";
import { searchCountryFrom } from "@/lib/foreign-shop";
import { keepAlertAllowed, turnOffKeepAlert, turnOnKeepAlert } from "@/lib/keep-alert";
import { addToVaultFromQuestion, noStepFor, targetOfWish } from "@/lib/purchase-question";
import { ShopWatchContext, usePurchaseQuestion } from "@/lib/use-purchase-question";
import { vaultChanged } from "@/lib/vault-changes";
import { FROM_ALERT } from "@/lib/push-state";
import { confirmDestructive } from "@/lib/confirm";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { withPressed } from "@/theme/pressed";
import { lienSouligne } from "@/theme/accent";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import { PlusIcon, SendIcon } from "@/components/icons";
import { ProductFrame } from "@/components/product-frame";
import { ZoomTarget } from "@/components/zoom-transition";
import type { ZoomState } from "@/components/image-viewer";
import { useBackGesture } from "@/lib/use-back-gesture";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { ErrorMessage } from "@/components/error-message";
import { WishBoughtButton } from "@/components/wish-bought-button";
import { PieceExtraActions } from "@/components/piece-extra-actions";
import { AddToCollectionSheet } from "@/components/add-to-collection-sheet";
import { WishAlertButton, WishAlertSheet } from "@/components/wish-alert-sheet";
import { StockReportLink, StockReportSheet } from "@/components/stock-report-sheet";
import { PurchaseQuestionSheet, type PurchaseQuestionActions } from "@/components/purchase-question-sheet";
import { ACTION_ROW_ICON_SIZE, ActionCell, ActionRow } from "@/components/action-row";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { Skeleton } from "@/components/skeleton";
import { useWishSendSheet } from "@/components/send-sheet";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { themedStyles } from "@/theme/themed-styles";

function displayPrice(item: WishlistItemDetail): string | null {
  if (item.priceMin === null) return null;
  return formatPrice(item.priceMin, item.currency, getActiveLocale());
}

// Détail d'une Envie (Lot Q, bloc 3, UX-04) : l'image entière, « Voir chez
// … » (lien affilié signalé) et « Retirer de mes Envies ». Lot 5 (5.C) :
// partager l'envie, toujours par un geste volontaire — la republier sur son
// profil (confidentialité au choix), l'envoyer à une personne sur Spotto, ou
// la partager hors de l'app (mention « lien affilié » quand c'est le cas).
// Lot « Retrouver ses pièces » : « Voir chez … » devient le bouton principal
// et « Je l'ai achetée » le suit — garder puis acheter quelques jours plus
// tard ; republier passe en bouton secondaire.
// Lot 2 (alertes prix et stock) : la cloche de l'envie et « Plus
// disponible ? », seulement si le serveur a les alertes et reconnaît la
// pièce (`trackable`). Pas de cloche pour une pièce achetée (`bought` du
// serveur, ou `inVault` juste après « Je l'ai achetée ») : aucune alerte ne
// partirait. Ouverte par une alerte (`from=alerte`) : le clic vers la
// boutique est compté « price_alert ». Nouvelle version (0041) : la
// notification ne dit plus ni la pièce, ni la boutique, ni le prix ; la fiche
// montre ce qui a changé, chargé depuis le serveur (la cloche : dernier prix
// vu dans votre pays, et l'état du stock quand il est connu).
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») :
// - R11 : la barre commune des écrans poussés (« ‹ » de 44 pt, nommé « Retour aux Envies »), 16 pt de marge ;
// - R16, R25 : pendant la lecture, la forme de la fiche en squelette ; en échec, la phrase et « Réessayer » ;
// - R7 : sous « Voir chez … », UNE rangée d'actions comme sous un résultat (croquis 10) : « Je l'ai achetée » (menu des
//   catégories), « Alerte », « Collections », « Envoyer » ;
// - croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience » n° 12) :
//   « Envoyer » ouvre la feuille commune (components/send-sheet.tsx), sur l'iPhone comme sur le site : une personne →
//   l'envie part dans vos Messages (l'ancien « Envoyer dans une conversation » ; serveur sans messagerie : dans ses
//   « Reçues », l'ancien « Envoyer à quelqu'un sur Spotto »), puis « Publier sur mon profil » (la visibilité dans le
//   menu d'iOS, la vôtre par défaut cochée), « Copier le lien », « Partager vers… ». Elle remplace le menu « Partager »
//   et les boutons empilés (choix de visibilité, « Publier sur mon profil », trois boutons de partage du site) ; sous
//   la rangée ne restent que l'état d'une envie déjà publiée (« Sur votre profil · … », « Voir la publication ») et
//   la phrase sur qui voit vos Envies ; R9 : les boutons communs ;
// - R3, R17 : « Retirer de mes Envies » pose la question au centre quand sa publication partirait aussi (définitif), et
//   la vibration de réussite accompagne le retrait, comme les autres suppressions ;
// - croquis 41 « Annuler plutôt que confirmer » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience »
//   n° 11) : sans publication, l'envie se retire tout de suite, sans question ; l'écran revient aux Envies avec
//   « Retirée de vos Envies · Annuler » pendant 5 s (lib/use-undo-removal.ts : l'envie est cachée, et le serveur ne
//   l'efface qu'à la fin du message — « Annuler » la rend telle quelle, alerte et collections comprises).
export default function WishlistItemScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  // Build 11 (point 15) : « Alerte enregistrée » couvrait « Voir chez … » ; le message passe au-dessus du bouton principal.
  const keepToastClear = useToastKeepClear();
  const { width: windowWidth } = useWindowDimensions();
  const { profile, session } = useAuth();
  const [item, setItem] = useState<WishlistItemDetail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [removing, setRemoving] = useState(false);
  // Croquis 41 : retirer avec « Annuler » (le message court ; l'appel au serveur à sa fin).
  const removeWithUndo = useUndoableRemoval();
  const [error, setError] = useState<string | null>(null);
  // Croquis 39 : la feuille « Envoyer » de cette envie (components/send-sheet.tsx) ; publiée, l'état réel s'affiche.
  const send = useWishSendSheet({
    onPublished: (_wishId, post) => setItem((current) => (current ? { ...current, sharedPost: { id: post.id, privacy: post.privacy, createdAt: post.createdAt } } : current)),
  });
  // Lot collections : « Ajouter à une collection », si les collections sont disponibles.
  const collections = useCollectionsStatus();
  const [collectionSheet, setCollectionSheet] = useState(false);
  // Lot 2 : la cloche (null : pas encore lue, ou alertes indisponibles).
  const alerts = useWishAlertsStatus();
  const [alertState, setAlertState] = useState<WishAlertState | null>(null);
  const [alertSheet, setAlertSheet] = useState(false);
  const [stockReport, setStockReport] = useState<StockReportTarget | null>(null);
  // Zoom à deux doigts sur place (retours du build 3) : la page ne défile pas pendant le pincement.
  const [zoomState, setZoomState] = useState<ZoomState>("idle");
  // Relecture finale du lot 6 (point 66 : revenir en glissant n'importe où, à partir d'iOS 26) : sauf tant que l'image
  // est pincée ou tenue agrandie (le doigt resté posé la déplace, de côté aussi), jusqu'à son retour en place.
  useBackGesture(zoomState === "idle");
  const { scrolled, scrollProps } = useScrolledUnder();
  // Parcours 3 : « Vous l'avez achetée ? » au retour de la boutique, depuis le
  // bouton principal d'une Envie qui a sa proposition d'origine
  // (lib/use-purchase-question.ts) ; jamais pour une pièce déjà au Vault
  // (`inVault`, ou cloche « achetée » : la même pièce achetée depuis un autre
  // résultat), ni par-dessus une autre feuille.
  const country = searchCountryFrom(acceptLanguage());
  const purchase = usePurchaseQuestion({
    userId: session?.user.id ?? null,
    screenTarget: item ? targetOfWish(item) : null,
    owned: () => item?.inVault === true || alertState?.bought === true,
    sheetOpen: alertSheet || collectionSheet || stockReport !== null || send.isOpen,
  });

  const loadAlert = useCallback(async () => {
    if (!id) return;
    try {
      const status = await fetchWishAlertsStatus();
      setAlertState(status.available ? await fetchWishAlert(id) : null);
    } catch {
      // Sans réponse : ni cloche ni « Plus disponible », l'envie reste affichée.
      setAlertState(null);
    }
  }, [id]);

  const load = useCallback(async () => {
    if (!id) return;
    void loadAlert();
    try {
      setItem(await fetchWishlistItem(id));
      setState("ready");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setState("not_found");
      // Build 11 (erreurs, point 7) : relue au retour sur l'écran, une envie déjà affichée reste à l'écran si la
      // relecture échoue (réseau faible) ; jamais la page entière remplacée par une erreur. Hors ligne : la capsule.
      else setState((current) => (current === "ready" ? current : "error"));
    }
  }, [id, loadAlert]);

  // Relu à chaque retour sur l'écran : une publication supprimée depuis son
  // détail rend l'envie de nouveau republiable.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/profile");
  }

  async function handleRemove() {
    if (!item || removing) return;
    setRemoving(true);
    setError(null);
    try {
      await deleteWishlistItem(item.id);
      // Charte (R17) : la vibration de réussite, comme les autres suppressions (Vault, pièces reçues).
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.wishlistItem.removed);
      goBack();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.wishlistItem.removeError);
      setRemoving(false);
    }
  }

  /** « Retirer de mes Envies ». Sa publication partirait aussi (définitif) : l'alerte au centre d'abord (R3), avec sa
   * ligne. Sinon (croquis 41) : retirée tout de suite, « Annuler » 5 s sur l'écran d'où l'on venait. */
  function askRemove(wish: WishlistItemDetail) {
    if (wish.sharedPost) {
      confirmDestructive({
        title: t.wishlistItem.removeConfirm,
        message: t.wishlistItem.removeConfirmWithPost,
        confirmLabel: t.wishlistItem.confirm,
        onConfirm: () => void handleRemove(),
      });
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    removeWithUndo({
      kind: "wish",
      id: wish.id,
      send: () => deleteWishlistItem(wish.id),
      message: t.wishlistItem.removed,
      failedMessage: (e) => (e instanceof ApiError ? e.message : t.wishlistItem.removeError),
    });
    goBack();
  }

  /** Parcours 3 : ce que « Vous l'avez achetée ? » fait pour cette Envie
   * (gardée, et son Envie connue : « Non » propose seulement de suivre son prix). */
  function questionActions(wish: WishlistItemDetail, matchId: string): PurchaseQuestionActions {
    const piece = { real: true, alertTrackable: alertState?.trackable === true, priceFrom: wish.priceMin, currency: wish.currency };
    const context = { country, bought: wish.inVault === true || alertState?.bought === true };
    return {
      addToVault: async (category) => {
        const outcome = await addToVaultFromQuestion({ matchId, title: wish.title, imageUrl: wish.imageUrl }, category, { add: addVaultItemFromMatch, changed: vaultChanged });
        if (outcome.kind === "added") {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          setItem((current) => (current ? { ...current, inVault: true } : current));
        }
        return outcome;
      },
      noStep: () => noStepFor({ kept: true, wishKnown: true, alertPossible: keepAlertAllowed(alerts, piece, context), alertOn: bellOn(alertState) }),
      // Déjà gardée : « Garder » n'est jamais proposé ici.
      keep: async () => null,
      turnOnAlert: async () => {
        const saved = await turnOnKeepAlert(wish.id, piece, context, "question");
        if (saved) setAlertState(saved);
        return saved !== null;
      },
      turnOffAlert: async () => {
        const off = await turnOffKeepAlert(wish.id);
        if (off) void loadAlert();
        return off;
      },
    };
  }

  const screen = (
    <SafeAreaView style={styles.screen}>
      <PushedHeader onBack={goBack} backLabel={t.wishlistItem.backLabel} scrolled={scrolled} />

      {state !== "ready" || !item ? (
        state === "loading" ? (
          // La forme de la fiche (R25) : l'image, le titre, la ligne du prix, le bouton principal.
          <View style={styles.content} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Skeleton style={styles.skeletonImage} />
            <Skeleton style={styles.skeletonTitle} />
            <Skeleton style={styles.skeletonMeta} />
            <Skeleton style={styles.skeletonButton} />
          </View>
        ) : state === "not_found" ? (
          <EmptyState title={t.wishlistItem.notFound} action={{ label: t.common.back, onPress: goBack, variant: "tertiary" }} style={styles.state} />
        ) : (
          <View style={styles.state}>
            <LoadFailure message={t.wishlist.loadError} onRetry={load} />
          </View>
        )
      ) : (
        <ScrollView {...scrollProps} contentContainerStyle={styles.content} scrollEnabled={zoomState !== "zooming"} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          {/* Croquis 33 « Transitions comme Instagram » : la case touchée dans les Envies grandit jusqu'ici (iPhone). */}
          <ZoomTarget>
            <ProductFrame hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} edgeColor={item.edgeColor} accessibilityLabel={item.title} fullResolution onZoomStateChange={setZoomState} enlargeable />
          </ZoomTarget>
          {/* Recette à la plus grande taille du texte (point 69 : « Escar / pins ») : le nom ne grandit que tant que chacun de
              ses mots tient sur la largeur du contenu (lib/text-fit.ts) ; il passe à la ligne entre eux. */}
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(item.title, font.title, contentWidth(windowWidth), "serif")}>
            {item.title}
          </Text>
          {(() => {
            const details = alertDetails(alertState, getActiveLocale());
            const meta = (
              <Text style={styles.meta}>
                {displayPrice(item) ? <Text style={styles.price}>{displayPrice(item)}</Text> : null}
                {item.merchantName ? `${displayPrice(item) ? "\u2002" : ""}${item.merchantName}` : ""}
              </Text>
            );
            if (!details.lastPrice && !details.stock) return <View style={styles.priceRow}>{meta}</View>;
            // Parcours 3 : « Baisse de prix » au-dessus du dernier prix vu, même interrupteur coupé (lib/wish-alerts.ts).
            const drop = priceDropNow(alerts, alertState, { priceFrom: item.priceMin, currency: item.currency }, { country, inVault: item.inVault === true });
            // Maquette « Écrin » 6 : la boutique et le prix à gauche, le dernier prix vu et le stock à droite, sur la même ligne (rien n'est coupé : la rangée passe à la ligne).
            return (
              <>
                {drop ? (
                  <Text style={styles.priceDrop} testID="baisse-de-prix">
                    {t.wishAlerts.priceDrop}
                  </Text>
                ) : null}
                <View style={styles.priceRow}>
                  {meta}
                  <Text style={styles.alertDetails}>
                    {details.lastPrice ? (
                      // Lot « finitions de l'œil » (maquette 6) : le libellé en gris, la valeur en clair.
                      <Text style={styles.alertDetail} testID="dernier-prix-vu">
                        {lastSeenParts(details.lastPrice).label ? <Text style={styles.alertDetailLabel}>{lastSeenParts(details.lastPrice).label}</Text> : null}
                        {lastSeenParts(details.lastPrice).value}
                      </Text>
                    ) : null}
                    {details.lastPrice && details.stock ? <Text style={styles.alertDetail}>{", "}</Text> : null}
                    {details.stock ? (
                      <Text style={[styles.alertDetail, alertState?.stock === "sold_out" ? styles.alertSoldOut : null]} testID="etat-du-stock">
                        {details.stock}
                      </Text>
                    ) : null}
                  </Text>
                </View>
              </>
            );
          })()}

          <View style={styles.merchant} ref={keepToastClear}>
            {item.merchantUrl ? (
              <MerchantLinkButton
                url={item.affiliateUrl ?? item.merchantUrl}
                merchantName={item.merchantName}
                matchId={item.productMatchId}
                context={from === FROM_ALERT ? "price_alert" : "wishlist"}
                isAffiliate={isAffiliateLink(item)}
                primary
                externalIcon
              />
            ) : null}
            {/* Actions propres au site, rien sur iPhone (components/piece-extra-actions). */}
            <PieceExtraActions
              matchId={item.productMatchId}
              imageUrls={[item.imageHdUrl, item.imageUrl]}
              buyUrl={item.affiliateUrl ?? item.merchantUrl}
              title={item.title}
              style={styles.extraActions}
            />
          </View>

          {/* Charte (R7, croquis 10) : la rangée d'actions sous la pièce, des pictogrammes nus et leur petit libellé, à parts
              égales (deux par rangée en grand texte). Lot 2 : la cloche, jamais pour une pièce achetée (aucune alerte ne
              partirait). « Je l'ai achetée » : sa roue pendant l'ajout, son message en cas d'échec. */}
          <ActionRow
            labels={[
              ...(item.productMatchId ? [t.result.markAsBought] : []),
              ...(bellVisible(alerts, alertState, item.inVault) ? [bellOn(alertState) ? t.wishAlerts.cellOn : t.wishAlerts.cellOff] : []),
              ...(collections.enabled ? [t.wishlistItem.collectionsCell] : []),
              t.sendSheet.title,
            ]}
            style={styles.actions}
          >
            {item.productMatchId ? <WishBoughtButton item={item} onAdded={() => setItem((current) => (current ? { ...current, inVault: true } : current))} /> : null}
            {bellVisible(alerts, alertState, item.inVault) ? <WishAlertButton title={item.title} state={alertState} onPress={() => setAlertSheet(true)} /> : null}
            {collections.enabled ? (
              <ActionCell
                icon={(tint) => <PlusIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
                label={t.wishlistItem.collectionsCell}
                accessibilityLabel={t.collections.addToCollection}
                onPress={() => setCollectionSheet(true)}
                testID="ajouter-a-une-collection"
              />
            ) : null}
            {/* Croquis 39 : « Envoyer », la feuille commune (components/send-sheet.tsx). */}
            <ActionCell
              icon={(tint) => <SendIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
              label={t.sendSheet.title}
              onPress={() => send.open(item)}
              testID="envoyer-envie"
            />
          </ActionRow>
          {/* « Plus disponible ? » (discret), centré juste sous la rangée, pour une pièce reconnue. */}
          <View style={styles.alerts}>
            {canReportWish(alerts, alertState) ? (
              <StockReportLink pieceName={item.title} onPress={() => setStockReport({ kind: "wish", id: item.id, title: item.title })} style={styles.stockReport} />
            ) : null}
          </View>

          {/* Croquis 39 : publier, envoyer et partager passent par « Envoyer » ; ici, qui voit vos Envies et, une fois
              l'envie publiée, son état réel (jamais un choix reproposé). */}
          <View style={styles.shareSection}>
            <Text style={styles.hint}>{wishShareHint(profile)}</Text>
            {item.sharedPost ? (
              <View style={styles.sharedBox}>
                <Text style={styles.sharedTitle}>{t.wishlistItem.sharedState(t.vaultLabels.privacy[item.sharedPost.privacy])}</Text>
                <Pressable
                  onPress={() => router.push({ pathname: "/publication", params: { id: item.sharedPost!.id } })}
                  hitSlop={8}
                  style={withPressed()}
                  accessibilityRole="link"
                >
                  <Text style={styles.sharedLink}>{t.wishlistItem.viewPost}</Text>
                </Pressable>
                <Text style={styles.hint}>{t.wishlistItem.shareAgainHint}</Text>
              </View>
            ) : null}
          </View>

          {error ? <ErrorMessage style={styles.message}>{error}</ErrorMessage> : null}
          {/* Charte (R3) : la question au centre ; rien n'est retiré avant son bouton rouge. */}
          <Button variant="destructive" label={t.wishlistItem.remove} onPress={() => askRemove(item)} loading={removing} style={styles.remove} testID="retirer-envie" />
          {collections.enabled ? <AddToCollectionSheet wishId={item.id} visible={collectionSheet} onClose={() => setCollectionSheet(false)} /> : null}
          {alerts.available ? (
            <>
              <WishAlertSheet wish={{ id: item.id, title: item.title }} state={alertState} visible={alertSheet} onClose={() => setAlertSheet(false)} onSaved={setAlertState} />
              <StockReportSheet target={stockReport} onClose={() => setStockReport(null)} onReported={() => void loadAlert()} />
            </>
          ) : null}
        </ScrollView>
      )}
      {/* Croquis 39 « Un seul Envoyer » : la feuille commune pour cette envie (toujours posée : ce qui la suit attend la
          fin de sa fermeture). */}
      {send.sheet}
      {/* Parcours 3 : « Vous l'avez achetée ? » au retour de la boutique. */}
      <PurchaseQuestionSheet
        question={purchase.question}
        actions={purchase.question && item?.productMatchId ? questionActions(item, item.productMatchId) : null}
        onClose={purchase.close}
      />
    </SafeAreaView>
  );
  // Parcours 3 : le bouton principal (« Voir chez … », components/merchant-link-button.tsx) guette le retour par ce contexte.
  return <ShopWatchContext.Provider value={purchase.watch}>{screen}</ShopWatchContext.Provider>;
}

/** « Dernier prix vu : 240 € » en deux parties : le libellé (le texte de la phrase sans le prix) et la valeur.
 * Phrase d'une autre forme : tout en valeur, comme avant. */
function lastSeenParts(text: string): { label: string | null; value: string } {
  const label = t.wishAlerts.lastSeenPrice("");
  return label && text.startsWith(label) && text.length > label.length ? { label, value: text.slice(label.length) } : { label: null, value: text };
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  state: { flex: 1, justifyContent: "center" },
  content: { paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  skeletonImage: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.piece },
  skeletonTitle: { width: "70%", height: 22, marginTop: space.md },
  skeletonMeta: { width: "45%", height: 13, marginTop: space.sm },
  skeletonButton: { width: "100%", height: size.button, borderRadius: radius.md, marginTop: space.md },
  message: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", marginBottom: space.sm },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, marginTop: space.md },
  priceRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: space.sm, marginTop: space.xs },
  meta: { fontSize: font.secondary, lineHeight: 26, color: color.acier },
  price: { fontSize: font.title, lineHeight: 26, fontWeight: "600", color: color.encre },
  alertDetails: { fontSize: font.caption, lineHeight: lineHeight.caption },
  alertDetail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  alertDetailLabel: { color: color.acier },
  alertSoldOut: { fontWeight: weight.semibold },
  // Parcours 3 : « Baisse de prix », en vert (le seul accent).
  priceDrop: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: weight.semibold, marginTop: space.xs },
  merchant: { marginTop: space.md, marginBottom: 0 },
  extraActions: { marginTop: space.sm },
  actions: { marginTop: space.sm },
  alerts: { marginBottom: space.md },
  stockReport: { alignSelf: "center", marginTop: 0 },
  shareSection: { borderTopWidth: 1, borderTopColor: color.filet, paddingTop: space.lg, marginBottom: space.lg, gap: space.sm },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  // Un encadré de contenu (R27 : le rayon des cartes).
  sharedBox: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, gap: 6 },
  sharedTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  sharedLink: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: weight.semibold, alignSelf: "flex-start" },
  remove: { alignSelf: "center" },
}));
