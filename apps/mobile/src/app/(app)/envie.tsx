import { formatPrice } from "@/lib/format";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { PRIVACY_LEVELS, type PrivacyLevel, type WishAlertState, type WishlistItemDetail } from "@monapp/shared-types";
import { ApiError, addVaultItemFromMatch, deleteWishlistItem, fetchWishAlert, fetchWishAlertsStatus, fetchWishlistItem, republishWish } from "@/lib/api";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { wishShareHint } from "@/lib/friend-shelves";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import { alertDetails, bellOn, bellVisible, canReportWish, priceDropNow, type StockReportTarget } from "@/lib/wish-alerts";
import { searchCountryFrom } from "@/lib/foreign-shop";
import { keepAlertAllowed, turnOffKeepAlert, turnOnKeepAlert } from "@/lib/keep-alert";
import { addToVaultFromQuestion, noStepFor, targetOfWish } from "@/lib/purchase-question";
import { ShopWatchContext, usePurchaseQuestion } from "@/lib/use-purchase-question";
import { vaultChanged } from "@/lib/vault-changes";
import { FROM_ALERT } from "@/lib/push-state";
import { shareWishOutside } from "@/lib/share-wish";
import { confirmDestructive } from "@/lib/confirm";
import { shareOutsideInMenu, wishShareActions } from "@/lib/wish-menu";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { lienSouligne } from "@/theme/accent";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import { PrivateAccountNote } from "@/components/private-account-note";
import { PlusIcon, ShareIcon } from "@/components/icons";
import { ProductFrame } from "@/components/product-frame";
import { ZoomTarget } from "@/components/zoom-transition";
import type { ZoomState } from "@/components/image-viewer";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { ErrorMessage } from "@/components/error-message";
import { WishBoughtButton } from "@/components/wish-bought-button";
import { PieceExtraActions } from "@/components/piece-extra-actions";
import { AddToCollectionSheet } from "@/components/add-to-collection-sheet";
import { WishAlertButton, WishAlertSheet } from "@/components/wish-alert-sheet";
import { StockReportLink, StockReportSheet } from "@/components/stock-report-sheet";
import { PurchaseQuestionSheet, type PurchaseQuestionActions } from "@/components/purchase-question-sheet";
import { ACTION_ROW_ICON_SIZE, ActionCell, ActionCellMenu, ActionRow } from "@/components/action-row";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { SegmentedChoice } from "@/components/segmented-choice";
import { Skeleton } from "@/components/skeleton";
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
//   catégories), « Alerte », « Collections », « Partager » (le menu d'iOS des cibles : envoyer à quelqu'un sur Spotto,
//   dans une conversation, hors de Spotto) ; le site garde ses trois boutons de partage, qui partent dans le geste ;
// - R14 : « Publier sur mon profil, visible par » dans le choix commun, forme compacte ; R9 : les boutons communs ;
// - R3, R17 : « Retirer de mes Envies » pose la question au centre (une ligne de plus si sa publication part aussi), et
//   la vibration de réussite accompagne le retrait, comme les autres suppressions.
export default function WishlistItemScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  // Build 11 (point 15) : « Alerte enregistrée » couvrait « Voir chez … » ; le message passe au-dessus du bouton principal.
  const keepToastClear = useToastKeepClear();
  const { profile, session } = useAuth();
  const [item, setItem] = useState<WishlistItemDetail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState<PrivacyLevel>(profile?.defaultPrivacy ?? "followers");
  const [republishing, setRepublishing] = useState(false);
  // Lot messages : « Envoyer dans une conversation », si la messagerie est disponible.
  const messages = useMessagesStatus();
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
    sheetOpen: alertSheet || collectionSheet || stockReport !== null,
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

  async function handleRepublish() {
    if (!item) return;
    setRepublishing(true);
    setError(null);
    try {
      const post = await republishWish(item.id, privacy);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.wishlistItem.republished);
      setItem((current) => (current ? { ...current, sharedPost: { id: post.id, privacy: post.privacy, createdAt: post.createdAt } } : current));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.wishlistItem.republishError);
    } finally {
      setRepublishing(false);
    }
  }

  async function handleShareOutside() {
    if (!item) return;
    const outcome = await shareWishOutside(item);
    if (outcome === "copied") showToast(t.wishlistItem.linkCopied);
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

  /** « Retirer de mes Envies » : l'alerte au centre (R3) ; une ligne de plus quand sa publication part aussi. */
  function askRemove(wish: WishlistItemDetail) {
    confirmDestructive({
      title: t.wishlistItem.removeConfirm,
      message: wish.sharedPost ? t.wishlistItem.removeConfirmWithPost : undefined,
      confirmLabel: t.wishlistItem.confirm,
      onConfirm: () => void handleRemove(),
    });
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

  // Le partage : sur l'iPhone, la case « Partager » ouvre le menu d'iOS des cibles ; le site garde ses boutons
  // (lib/wish-menu.ts : un menu y lancerait le partage hors du geste).
  const shareInMenu = shareOutsideInMenu();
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
        <ScrollView {...scrollProps} contentContainerStyle={styles.content} scrollEnabled={zoomState !== "zooming"}>
          {/* Croquis 33 « Transitions comme Instagram » : la case touchée dans les Envies grandit jusqu'ici (iPhone). */}
          <ZoomTarget>
            <ProductFrame hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} edgeColor={item.edgeColor} accessibilityLabel={item.title} fullResolution onZoomStateChange={setZoomState} enlargeable />
          </ZoomTarget>
          <Text style={styles.title} accessibilityRole="header">{item.title}</Text>
          {(() => {
            const details = alertDetails(alertState, getActiveLocale());
            const meta = <Text style={styles.meta}>{[item.merchantName, displayPrice(item)].filter(Boolean).join(" · ")}</Text>;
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
                    {details.lastPrice && details.stock ? <Text style={styles.alertDetail}>{" · "}</Text> : null}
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
              ...(shareInMenu ? [t.wishlistItem.share] : []),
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
            {shareInMenu ? (
              <ActionCellMenu
                icon={(tint) => <ShareIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
                label={t.wishlistItem.share}
                menuLabel={t.wishlistItem.shareTitle}
                actions={wishShareActions({
                  sendToSomeone: () => router.push({ pathname: "/envoyer-envie", params: { id: item.id } }),
                  sendToConversation: messages.enabled ? () => router.push({ pathname: "/choisir-conversation", params: { wishId: item.id } }) : null,
                  shareOutside: item.merchantUrl ? () => void handleShareOutside() : null,
                })}
                testID="partager-envie"
              />
            ) : null}
          </ActionRow>
          {/* « Plus disponible ? » (discret), centré juste sous la rangée, pour une pièce reconnue. */}
          <View style={styles.alerts}>
            {canReportWish(alerts, alertState) ? (
              <StockReportLink pieceName={item.title} onPress={() => setStockReport({ kind: "wish", id: item.id, title: item.title })} style={styles.stockReport} />
            ) : null}
          </View>

          <View style={styles.shareSection}>
            <Text style={styles.sectionTitle} accessibilityRole="header">{t.wishlistItem.shareTitle}</Text>
            <Text style={styles.hint}>{wishShareHint(profile)}</Text>

            {item.sharedPost ? (
              // Déjà sur le profil : l'état réel, jamais un choix reproposé.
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
            ) : (
              <>
                <Text style={styles.label}>{t.wishlistItem.republishVisibility}</Text>
                {/* Charte (R14) : le choix commun, forme compacte (32 pt dessinés, 44 pt sous le doigt). */}
                <SegmentedChoice
                  label={t.wishlistItem.republishVisibility}
                  options={PRIVACY_LEVELS.map((level) => ({ value: level, label: t.vaultLabels.privacy[level] }))}
                  value={privacy}
                  onChange={setPrivacy}
                  disabled={republishing}
                  compact
                />
                {/* Compte privé : « Public » ne veut alors dire que « mes abonnés ». */}
                <PrivateAccountNote />
                <Button variant="secondary" label={t.wishlistItem.republish} onPress={handleRepublish} loading={republishing} style={styles.republishButton} />
              </>
            )}

            {/* Le site : les cibles du partage en boutons, chacune dans le geste même (sur l'iPhone : la case « Partager »). */}
            {shareInMenu ? null : (
              <>
                <Button variant="secondary" label={t.wishlistItem.sendToSomeone} onPress={() => router.push({ pathname: "/envoyer-envie", params: { id: item.id } })} />
                {messages.enabled ? (
                  <Button
                    variant="secondary"
                    label={t.messages.sendToConversation}
                    onPress={() => router.push({ pathname: "/choisir-conversation", params: { wishId: item.id } })}
                    testID="envoyer-dans-conversation"
                  />
                ) : null}
                {item.merchantUrl ? <Button variant="secondary" label={t.wishlistItem.shareOutside} onPress={handleShareOutside} /> : null}
              </>
            )}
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
  meta: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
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
  sectionTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  label: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
  republishButton: { marginTop: space.xs },
  // Un encadré de contenu (R27 : le rayon des cartes).
  sharedBox: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, gap: 6 },
  sharedTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  sharedLink: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: weight.semibold, alignSelf: "flex-start" },
  remove: { alignSelf: "center" },
}));
