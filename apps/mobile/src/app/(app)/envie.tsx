import { formatPrice } from "@/lib/format";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { alertCurrency, type WishAlertState, type WishlistItemDetail } from "@monapp/shared-types";
import { ApiError, addVaultItemFromMatch, deleteWishlistItem, fetchWishAlert, fetchWishAlertsStatus, fetchWishlistItem } from "@/lib/api";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { useUndoableRemoval } from "@/lib/use-undo-removal";
import { useAuth } from "@/lib/auth-context";
import { isWishDetail, knownWishes, type WishPreview } from "@/lib/known-content";
import { wishShareHint } from "@/lib/friend-shelves";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useLineReveal } from "@/lib/use-line-reveal";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import { alertAfterFailure, alertDetails, bellOn, bellVisible, canReportWish, priceDropNow, watchErrorMessage, type StockReportTarget } from "@/lib/wish-alerts";
import { searchCountryFrom } from "@/lib/foreign-shop";
import { alertLineState, keepAlertAllowed, turnOffKeepAlert, turnOnKeepAlert, type AlertLineChoice } from "@/lib/keep-alert";
import { useAlertLine } from "@/lib/use-alert-line";
import { addToVaultFromQuestion, noStepFor, targetOfWish } from "@/lib/purchase-question";
import { ShopWatchContext, usePurchaseQuestion } from "@/lib/use-purchase-question";
import { goneListings } from "@/lib/gone-listings-store";
import { useGoneListing } from "@/lib/use-gone-listing";
import { vaultChanged } from "@/lib/vault-changes";
import { FROM_ALERT } from "@/lib/push-state";
import { confirmDestructive } from "@/lib/confirm";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { piecePhotoPlace } from "@/lib/piece-photo";
import { dropShown } from "@/lib/price-roll";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import { CheckIcon, PlusIcon, SendIcon } from "@/components/icons";
import { ProductFrame } from "@/components/product-frame";
import { ZoomTarget } from "@/components/zoom-transition";
import type { ZoomState } from "@/components/image-viewer";
import { useBackGesture } from "@/lib/use-back-gesture";
import { GoneListing } from "@/components/gone-listing";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { ErrorMessage } from "@/components/error-message";
import { WishBoughtButton } from "@/components/wish-bought-button";
import { TryonCell } from "@/components/tryon-cell";
import { TryonWindow } from "@/components/tryon-window";
import { AddToCollectionSheet } from "@/components/add-to-collection-sheet";
import { WishAlertButton, WishAlertSheet } from "@/components/wish-alert-sheet";
import { PriceAlertCard } from "@/components/price-alert-card";
import { usePushOffer } from "@/components/push-offer-sheet";
import { ActionLine, ActionLines } from "@/components/action-line";
import { StockReportLink, StockReportSheet } from "@/components/stock-report-sheet";
import { PurchaseQuestionSheet, type PurchaseQuestionActions } from "@/components/purchase-question-sheet";
import { ACTION_ROW_ICON_SIZE, ActionCell, ActionRow } from "@/components/action-row";
import { EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { Rise } from "@/components/rise";
import { RollingPrice } from "@/components/rolling-price";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { Skeleton } from "@/components/skeleton";
import { useWishSendSheet } from "@/components/send-sheet";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { tryonText } from "@/i18n/tryon";
import { pieceToTry } from "@/lib/tryon-cabin";
import { useTryonEntry } from "@/lib/use-tryon-entry";
import { priceRoll } from "@/theme/motion";
import { themedStyles } from "@/theme/themed-styles";

function displayPrice(item: Pick<WishlistItemDetail, "priceMin" | "currency">): string | null {
  if (item.priceMin === null) return null;
  return formatPrice(item.priceMin, item.currency, getActiveLocale());
}

/** La cloche de cette envie ; null : les alertes ne sont pas disponibles. */
async function readAlert(id: string): Promise<WishAlertState | null> {
  const status = await fetchWishAlertsStatus();
  return status.available ? await fetchWishAlert(id) : null;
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
//   « Retirée de vos Envies · Annuler » pendant 4 s (lib/use-undo-removal.ts : l'envie est cachée, et le serveur ne
//   l'efface qu'à la fin du message — « Annuler » la rend telle quelle, alerte et collections comprises).
// Version 6 : le dessin de Résultat. La photo, le nom, le prix et sa boutique sur une ligne ; une baisse passe devant
// (« Baisse de prix, gardée à 129 € » dessous, jamais un prix barré : lib/wish-alert-news.ts) ; les faits en 13 (« Ajoutée à
// Mes achats » en tête). Trois actions égales, puis des
// lignes : « Je l'ai achetée », « Plus disponible ? », la publication quand il y en a une ; qui voit vos Envies ;
// « Retirer de mes Envies » en dernier.
export default function WishlistItemScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  // Build 11 (point 15) : « Alerte enregistrée » couvrait « Voir chez … » ; le message passe au-dessus du bouton principal.
  const keepToastClear = useToastKeepClear();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const photoPlace = piecePhotoPlace(windowWidth, windowHeight);
  const { profile, session } = useAuth();
  // Fluidité (30 décembre 2026, lib/known-content.ts) : une fiche déjà ouverte pendant cette session s'affiche tout de suite,
  // relue sans bruit derrière ; une envie touchée dans la grille, sa photo, son nom et son prix tout de suite, la suite de la
  // fiche une fois lue. Sinon, la silhouette, comme avant.
  const userId = session?.user.id;
  const [known] = useState(() => knownWishes.get(userId, id));
  const [item, setItem] = useState<WishlistItemDetail | null>(isWishDetail(known) ? known : null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">(isWishDetail(known) ? "ready" : "loading");
  const shown: WishPreview | null = state === "ready" ? item : state === "loading" ? known : null;
  useEffect(() => {
    if (item) knownWishes.keep(userId, item.id, item);
  }, [userId, item]);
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
  // Sa ligne, dans la page (components/price-alert-card.tsx), et l'explication des notifications, une seule fois.
  const alertsPushOffer = usePushOffer("alerts");
  const saveAlertLine = useAlertLine(alertsPushOffer.offer);
  const [stockReport, setStockReport] = useState<StockReportTarget | null>(null);
  // Zoom à deux doigts sur place (retours du build 3) : la page ne défile pas pendant le pincement.
  const [zoomState, setZoomState] = useState<ZoomState>("idle");
  // Relecture finale du lot 6 (point 66 : revenir en glissant n'importe où, à partir d'iOS 26) : sauf tant que l'image
  // est pincée ou tenue agrandie (le doigt resté posé la déplace, de côté aussi), jusqu'à son retour en place.
  useBackGesture(zoomState === "idle");
  const { scrolled, scrollProps: underHeader } = useScrolledUnder();
  // La ligne de l'alerte repliée sur le choix enregistré reste en vue (texte très agrandi).
  const { scrollRef, onScroll, revealFoldedLine } = useLineReveal(underHeader.onScroll);
  const scrollProps = { ...underHeader, onScroll, ref: scrollRef };
  // « Essayer » (croquis validé par le fondateur le 30 décembre 2026) : components/tryon-window.tsx.
  const tryon = useTryonEntry();
  const tryonItem = item ? tryon.itemFor({ matchId: item.productMatchId, imageUrls: [item.imageHdUrl, item.imageUrl], buyUrl: item.affiliateUrl ?? item.merchantUrl, title: item.title }) : null;
  // Parcours 3 : « Vous l'avez achetée ? » au retour de la boutique, depuis le
  // bouton principal d'une Envie qui a sa proposition d'origine
  // (lib/use-purchase-question.ts) ; jamais pour une pièce déjà au Vault
  // (`inVault`, ou cloche « achetée » : la même pièce achetée depuis un autre
  // résultat), ni par-dessus une autre feuille.
  const country = searchCountryFrom(acceptLanguage());
  // Retour du fondateur (30 décembre 2026) : une annonce retirée ouvre une page de liste. La fiche le dit et propose de
  // retrouver la pièce ; jamais pour une pièce achetée. Demander alors « Vous l'avez achetée ? » n'aurait aucun sens.
  const shopLink = item?.merchantUrl ?? null;
  const gone = useGoneListing(shopLink) && item?.inVault !== true;
  const purchase = usePurchaseQuestion({
    userId: session?.user.id ?? null,
    screenTarget: item ? targetOfWish(item) : null,
    owned: () => item?.inVault === true || alertState?.bought === true || (shopLink !== null && goneListings.isGone(shopLink)),
    sheetOpen: alertSheet || collectionSheet || stockReport !== null || send.isOpen || tryon.openFor !== null,
  });

  const loadAlert = useCallback(async () => {
    if (!id) return;
    try {
      setAlertState(await readAlert(id));
    } catch (e) {
      // Sans réponse : la cloche déjà connue reste (une relecture ratée ne vide rien) ; aucune encore : ni cloche ni
      // « Plus disponible », l'envie reste affichée.
      // (Nommé pour le compilateur React, qui refuse l'erreur d'un `catch` lue dans une fonction.)
      const failure = e;
      setAlertState((current) => alertAfterFailure(failure, current, id));
    }
  }, [id]);

  const load = useCallback(async () => {
    if (!id) return;
    void loadAlert();
    try {
      setItem(await fetchWishlistItem(id));
      setState("ready");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        knownWishes.forget(id);
        setState("not_found");
      }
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
      knownWishes.forget(item.id);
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
   * ligne. Sinon (croquis 41) : retirée tout de suite, « Annuler » 4 s sur l'écran d'où l'on venait. */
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

  /** L'alerte choisie sur la ligne de la pièce : null une fois enregistrée, ou la phrase de l'erreur. */
  async function setAlertFromPage(wishId: string, choice: AlertLineChoice): Promise<string | null> {
    try {
      setAlertState(await saveAlertLine(wishId, choice, alertState));
      return null;
    } catch (failure) {
      return watchErrorMessage(failure);
    }
  }

  /** Parcours 3 : ce que « Vous l'avez achetée ? » fait pour cette Envie
   * (gardée, et son Envie connue : « Non » propose seulement de suivre son prix). */
  function questionActions(wish: WishlistItemDetail, matchId: string): PurchaseQuestionActions {
    const piece = { real: true, alertTrackable: alertState?.trackable === true, priceFrom: wish.priceMin, currency: wish.currency };
    const context = { country, bought: wish.inVault === true || alertState?.bought === true };
    return {
      addToVault: async () => {
        const outcome = await addToVaultFromQuestion({ matchId, title: wish.title, imageUrl: wish.imageUrl }, { add: addVaultItemFromMatch, changed: vaultChanged });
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
      undone: () => {
        setItem((current) => (current ? { ...current, inVault: false } : current));
        void loadAlert();
      },
    };
  }

  const screen = (
    <SafeAreaView style={styles.screen}>
      <PushedHeader onBack={goBack} backLabel={t.wishlistItem.backLabel} scrolled={scrolled} />

      {!shown ? (
        state === "loading" ? (
          // La forme de la fiche (R25) : l'image, le titre, la ligne du prix, le bouton principal.
          <View style={styles.content} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Skeleton style={[styles.skeletonImage, photoPlace.frame]} />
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
        <ScrollView {...scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} scrollEnabled={zoomState !== "zooming"} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          {/* Croquis 33 « Transitions comme Instagram » : la case touchée dans les Envies grandit jusqu'ici (iPhone). */}
          <ZoomTarget>
            <ProductFrame hdUri={shown.imageHdUrl} fallbackUri={shown.imageUrl} edgeColor={shown.edgeColor} accessibilityLabel={shown.title} fullResolution onZoomStateChange={setZoomState} place={photoPlace} enlargeable />
          </ZoomTarget>
          {/* Recette à la plus grande taille du texte (point 69 : « Escar / pins ») : le nom ne grandit que tant que chacun de
              ses mots tient sur la largeur du contenu (lib/text-fit.ts) ; il passe à la ligne entre eux. */}
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(shown.title, font.part, contentWidth(windowWidth), "serif")}>
            {shown.title}
          </Text>
          {(() => {
            const details = alertDetails(alertState, getActiveLocale());
            // Parcours 3 : la baisse, même interrupteur coupé (lib/wish-alerts.ts).
            const drop = item !== null && priceDropNow(alerts, alertState, { priceFrom: item.priceMin, currency: item.currency }, { country, inVault: item.inVault === true });
            const kept = displayPrice(shown);
            // Même devise : le prix vu passe devant, le prix gardé est écrit dessous ; sinon, l'inverse.
            const dropped = drop && alertState && alertState.lastPrice !== null && kept !== null && alertCurrency(shown.currency, country) === alertState.lastCurrency ? formatPrice(alertState.lastPrice, alertState.lastCurrency, getActiveLocale()) : null;
            const price = dropped ?? kept;
            // La baisse se montre une fois : le prix descend, puis « Baisse de prix » monte à sa place.
            const dropId = `${shown.id} ${kept} ${dropped}`;
            const shop = shown.merchantName ? t.wishlistItem.atShop(shown.merchantName) : null;
            const beside = (text: string) => wordSafeMaxScale(text, font.secondary, contentWidth(windowWidth));
            // Le dernier prix vu : écrit seulement s'il n'est pas déjà le prix du dessus.
            const seen = details.lastPrice ? (dropped || details.lastPrice === t.wishAlerts.lastSeenPrice(kept ?? "") ? t.wishAlerts.lastSeenShort : details.lastPrice) : null;
            const bought = item?.inVault === true;
            // La baisse, en tête des faits ; même devise : avec le prix du jour où l'envie a été gardée, sur sa ligne.
            const dropWord = drop ? t.wishAlerts.priceDrop : null;
            // « Disponible » vient du dernier passage d'un membre : jamais écrit au-dessus de « Cette annonce n'est plus en ligne. ».
            const soldOut = alertState?.stock === "sold_out";
            const stock = soldOut ? t.wishAlerts.stockNone : gone ? null : details.stock;
            // Ce que la ligne du prix n'a pas déjà dit à VoiceOver.
            const spoken = [bought ? t.result.bought : null, dropped ? null : details.lastPrice, gone && !soldOut ? null : details.stock].filter(Boolean).join(", ");
            // Une seule ligne : chaque fait suit le précédent après une virgule.
            const after = (previous: boolean, text: string) => (previous ? `, ${lowerFirst(text)}` : text);
            return (
              <>
                {price || shop ? (
                  // Trois blocs : au très grand texte, « chez … » passe entier à la ligne.
                  <View style={styles.priceRow} accessible accessibilityLabel={[dropped ? t.wishAlerts.lastSeenPrice(dropped) : kept, dropped ? t.wishlistItem.keptPrice(kept!) : null, drop ? t.wishAlerts.priceDrop : null, shop].filter(Boolean).join(", ")}>
                    {price ? (
                      <RollingPrice text={price} from={dropped ? kept : null} id={dropId} style={styles.price} maxFontSizeMultiplier={wordSafeMaxScale(price, font.part, contentWidth(windowWidth))} />
                    ) : null}
                    {shop ? (
                      <Text style={styles.beside} maxFontSizeMultiplier={beside(shop)}>
                        {shop}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                {bought || dropWord || seen || stock ? (
                  <Rise key={dropped ? "baisse" : "faits"} active={dropped !== null && !dropShown(dropId)} delay={priceRoll.note} shift={priceRoll.shift}>
                    <View style={styles.facts} accessible={spoken !== ""} accessibilityElementsHidden={spoken === ""} importantForAccessibility={spoken === "" ? "no-hide-descendants" : "auto"} accessibilityLabel={spoken}>
                      {bought ? <CheckIcon size={16} tint={color.encre} /> : null}
                      <Text style={styles.fact}>
                        {bought ? (
                          <Text style={styles.first} testID="envie-achetee">
                            {t.result.bought}
                          </Text>
                        ) : null}
                        {dropWord ? (
                          <Text testID="baisse-de-prix">
                            <Text style={[styles.first, styles.firstDrop]}>{after(bought, dropWord)}</Text>
                            {dropped && kept ? `, ${t.wishlistItem.keptPrice(kept)}${seen || stock ? "\n" : ""}` : null}
                          </Text>
                        ) : null}
                        {seen ? <Text testID="dernier-prix-vu">{after(bought || (dropWord !== null && !dropped), seen)}</Text> : null}
                        {stock ? <Text testID="etat-du-stock">{after(bought || (dropWord !== null && !dropped) || seen !== null, stock)}</Text> : null}
                      </Text>
                    </View>
                  </Rise>
                ) : null}
              </>
            );
          })()}

          {item ? (
          <>
          <View style={styles.merchant} ref={keepToastClear}>
            {gone ? <GoneListing photos={[item.imageHdUrl, item.imageUrl]} style={styles.gone} /> : null}
            {item.merchantUrl ? (
              <MerchantLinkButton
                url={item.affiliateUrl ?? item.merchantUrl}
                pieceUrl={item.merchantUrl}
                merchantName={item.merchantName}
                matchId={item.productMatchId}
                context={from === FROM_ALERT ? "price_alert" : "wishlist"}
                isAffiliate={isAffiliateLink(item)}
                // Un seul bouton noir : l'annonce retirée, c'est « Retrouver cette pièce » ; le lien reste ouvrable.
                primary={!gone}
                externalIcon
              />
            ) : null}
          </View>

          {/* Charte (R7, croquis 10) : la rangée d'actions sous la pièce, des pictogrammes nus et leur petit libellé, à parts
              égales (deux par rangée en grand texte). Lot 2 : la cloche, jamais pour une pièce achetée (aucune alerte ne
              partirait). */}
          <ActionRow
            labels={[
              ...(item.productMatchId && item.inVault !== true ? [t.result.markAsBought] : []),
              ...(bellVisible(alerts, alertState, item.inVault) ? [bellOn(alertState) ? t.wishAlerts.cellOn : t.wishAlerts.cellOff] : []),
              ...(tryonItem ? [tryonText.entry.button] : []),
              ...(collections.enabled ? [t.wishlistItem.collectionsCell] : []),
              t.sendSheet.title,
            ]}
            style={styles.actions}
          >
            {item.productMatchId && item.inVault !== true ? <WishBoughtButton item={item} onAdded={() => setItem((current) => (current ? { ...current, inVault: true } : current))} /> : null}
            {bellVisible(alerts, alertState, item.inVault) ? <WishAlertButton title={item.title} state={alertState} covered={alertSheet || purchase.question !== null} onPress={() => setAlertSheet(true)} /> : null}
            {tryonItem ? <TryonCell title={item.title} onPress={() => tryon.open(tryonItem)} /> : null}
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
          {/* Retour du fondateur sur le build 15 (point 10 ; croquis validé le 28 décembre 2026) : l'alerte, sur une ligne qui ne
              s'ouvre que si on la touche (« il doit pouvoir l'ignorer »). La cloche garde sa feuille, au-dessus. */}
          {alertState && alertState.lastPrice !== null && bellVisible(alerts, alertState, item.inVault) ? (
            <PriceAlertCard
              price={alertState.lastPrice}
              currency={alertState.lastCurrency}
              soldOut={alertState.stock === "sold_out"}
              state={alertLineState(alertState, alertState.lastPrice, alertState.stock === "sold_out")}
              onChoose={(choice) => setAlertFromPage(item.id, choice)}
              onFolded={revealFoldedLine}
              style={styles.alertCard}
            />
          ) : null}
          {/* Les lignes : la publication de cette envie (croquis 39 : son état réel, jamais un choix reproposé). */}
          <ActionLines style={styles.lines}>
            {canReportWish(alerts, alertState) ? (
              <StockReportLink pieceName={item.title} onPress={() => setStockReport({ kind: "wish", id: item.id, title: item.title })} />
            ) : null}
            {item.sharedPost ? (
              <ActionLine
                label={t.wishlistItem.viewPost}
                detail={t.wishlistItem.sharedState(t.vaultLabels.privacy[item.sharedPost.privacy])}
                onPress={() => router.push({ pathname: "/publication", params: { id: item.sharedPost!.id } })}
                accessibilityRole="link"
              />
            ) : null}
          </ActionLines>
          <View style={styles.foot}>
            <Text style={styles.hint}>{wishShareHint(profile)}</Text>
            {item.sharedPost ? <Text style={styles.hint}>{t.wishlistItem.shareAgainHint}</Text> : null}
          </View>
          {/* En dernier et à l'écart ; la question au centre quand la publication partirait aussi (R3). */}
          <ActionLines style={styles.last}>
            <ActionLine label={t.wishlistItem.remove} sign="none" destructive busy={removing} onPress={() => askRemove(item)} testID="retirer-envie" />
          </ActionLines>
          {error ? <ErrorMessage style={styles.message}>{error}</ErrorMessage> : null}
          <TryonWindow
            openFor={tryon.openFor}
            piece={pieceToTry({ name: item.title, imageHdUrl: item.imageHdUrl, imageUrl: item.imageUrl, price: displayPrice(item), shop: item.merchantName }, item)}
            shop={
              item.merchantUrl ? (
                <MerchantLinkButton
                  url={item.affiliateUrl ?? item.merchantUrl}
                  pieceUrl={item.merchantUrl}
                  merchantName={item.merchantName}
                  matchId={item.productMatchId}
                  context={from === FROM_ALERT ? "price_alert" : "wishlist"}
                  isAffiliate={isAffiliateLink(item)}
                  primary
                  externalIcon
                />
              ) : null
            }
            onClose={tryon.close}
          />
          {collections.enabled ? <AddToCollectionSheet wishId={item.id} visible={collectionSheet} onClose={() => setCollectionSheet(false)} /> : null}
          {alerts.available ? (
            <>
              <WishAlertSheet wish={{ id: item.id, title: item.title }} state={alertState} visible={alertSheet} onClose={() => setAlertSheet(false)} onSaved={setAlertState} />
              <StockReportSheet target={stockReport} onClose={() => setStockReport(null)} onReported={() => void loadAlert()} />
            </>
          ) : null}
          </>
          ) : (
            // Le reste de la fiche (la boutique, les actions, sa publication) attend sa lecture.
            <Skeleton style={styles.skeletonButton} />
          )}
        </ScrollView>
      )}
      {/* Croquis 39 « Un seul Envoyer » : la feuille commune pour cette envie (toujours posée : ce qui la suit attend la
          fin de sa fermeture). */}
      {send.sheet}
      {alertsPushOffer.sheet}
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

/** La même phrase à la suite d'une autre : sa première lettre en minuscule (« Dernier prix vu », « Disponible »). */
function lowerFirst(text: string): string {
  return text.charAt(0).toLocaleLowerCase() + text.slice(1);
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  state: { flex: 1, justifyContent: "center" },
  content: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  skeletonImage: { borderRadius: radius.photo, alignSelf: "center" },
  skeletonTitle: { width: "70%", height: 22, marginTop: space.md },
  skeletonMeta: { width: "45%", height: 13, marginTop: space.sm },
  skeletonButton: { width: "100%", height: size.button, borderRadius: radius.button, marginTop: space.md },
  message: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.sm },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.part, lineHeight: serifLineHeight.part, color: color.encre, marginTop: space.md },
  priceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space.sm, marginTop: space.xs },
  price: { fontSize: font.part, lineHeight: serifLineHeight.part, fontWeight: weight.semibold, color: color.encre },
  // À la suite du prix : la boutique, en gris.
  beside: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  facts: { flexDirection: "row", alignItems: "center", columnGap: space.xs, marginTop: space.xs },
  fact: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Le premier fait, à l'encre.
  first: { color: color.encre },
  // Une baisse de prix : la couleur de Spotto.
  firstDrop: { color: color.signeMot },
  merchant: { marginTop: space.md, marginBottom: 0 },
  gone: { marginBottom: space.sm },
  alertCard: { marginTop: space.md },
  actions: { marginTop: space.sm },
  lines: { marginTop: space.sm },
  last: { marginTop: space.section },
  foot: { marginTop: space.md, gap: space.sm },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
}));
