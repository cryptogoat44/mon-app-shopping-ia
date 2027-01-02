import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { PrivacyLevel, VaultCategory, VaultItemDetail } from "@monapp/shared-types";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, changeVaultItemPhoto, deleteVaultItem, fetchVaultItem, sharePurchasePost, updateVaultItem } from "@/lib/api";
import { importPhotoForSpotter } from "@/lib/image-import";
import { PrivateAccountNote } from "@/components/private-account-note";
import { ProductFrame } from "@/components/product-frame";
import type { ZoomState } from "@/components/image-viewer";
import { PRIVACY_LEVELS } from "@/lib/vault-labels";
import { CameraIcon, EditIcon, NewPostIcon } from "@/components/icons";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { isVaultDetail, knownVaultItems } from "@/lib/known-content";
import { vaultItemNote, vaultShownNow } from "@/lib/friend-shelves";
import { confirmDestructive } from "@/lib/confirm";
import { useBackGesture } from "@/lib/use-back-gesture";
import { loadErrorMessage } from "@/lib/load-error";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { TryonCell } from "@/components/tryon-cell";
import { TryonWindow } from "@/components/tryon-window";
import { ACTION_ROW_ICON_SIZE, ActionCell, ActionCellMenu, ActionRow } from "@/components/action-row";
import { ActionLine, ActionLines } from "@/components/action-line";
import { VAULT_TITLE_MAX_LENGTH, checkVaultEdit, vaultCategoryChoices, vaultFormIssueMessage, vaultSaveErrorMessage } from "@/lib/vault-form";
import { vaultChanged } from "@/lib/vault-changes";
import { piecePhotoPlace, type PiecePhotoPlace } from "@/lib/piece-photo";
import { useFormAboveKeyboard } from "@/lib/use-form-above-keyboard";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { tryonText } from "@/i18n/tryon";
import { pieceToTry } from "@/lib/tryon-cabin";
import { useTryonEntry } from "@/lib/use-tryon-entry";
import { themedStyles } from "@/theme/themed-styles";
import { ZoomTarget } from "@/components/zoom-transition";

// Décision du fondateur (journal, 2026-09-23, décision 1) : retirer un
// objet partagé supprime aussi ses publications "achat" — on le dit avant
// la confirmation, jamais après.
// Charte d'homogénéité (R3, 16 décembre 2026) : c'est la ligne sous la question de l'alerte au centre ; rien quand
// aucune publication ne montre la pièce.
function removeConfirmLine(purchasePostCount: number): string | undefined {
  if (purchasePostCount === 0) return undefined;
  if (purchasePostCount === 1) return t.vaultItem.removeConfirmWithPost;
  return t.vaultItem.removeConfirmWithPosts(purchasePostCount);
}

// Une pièce de Mes achats.
// Version 6 : le dessin de Résultat. La photo, le nom, « Achat vérifié, Sacs » (ou « Achat signalé par la boutique, Sacs ») sur une ligne de 13 ; « Voir chez … » en
// noir ; trois actions égales (« Publier » et la visibilité dans son menu, comme depuis « Envoyer » ; « Modifier » ;
// « Photo »), puis la publication et qui voit vos achats ; « Supprimer la pièce » en dernier.
// « Modifier » : la photo en petit, le titre et la catégorie, un seul bouton noir ; le geste de retour par le bord est
// alors coupé (il perdrait le titre tapé, R6).
// « Supprimer la pièce » demande d'abord, au centre (R3) ; le petit « succès » d'iOS à chaque enregistrement (R17).
// Ouverte avec `edit=1` (appui long sur la case du Vault, « Modifier »), elle s'ouvre sur la modification.
export default function VaultItemDetailScreen() {
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  const keepToastClear = useToastKeepClear();
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const photoPlace = piecePhotoPlace(windowWidth, windowHeight);
  const { scrolled, scrollProps } = useScrolledUnder();
  // « Essayer » (croquis validé par le fondateur le 30 décembre 2026) : components/tryon-window.tsx.
  const tryon = useTryonEntry();

  function safeBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/profile");
  }

  // Fluidité (30 décembre 2026, lib/known-content.ts) : une pièce déjà ouverte pendant cette session s'affiche tout de suite,
  // relue sans bruit derrière ; touchée dans la grille, sa photo, son nom et sa catégorie tout de suite, la suite une fois lue.
  // Ouverte par « Modifier » (appui long) : la silhouette, puis la modification, comme avant.
  const { profile, session } = useAuth();
  const userId = session?.user.id;
  const [known] = useState(() => (edit === "1" ? null : knownVaultItems.get(userId, id)));
  const [item, setItem] = useState<VaultItemDetail | null>(isVaultDetail(known) ? known : null);
  useEffect(() => {
    if (item) knownVaultItems.keep(userId, item.id, item);
  }, [userId, item]);
  // L'échec de la lecture (écran sans pièce) ; `error` : l'échec d'un geste, sur une pièce affichée.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Zoom à deux doigts sur place (retours du build 3) : la page ne défile pas pendant le pincement.
  const [zoomState, setZoomState] = useState<ZoomState>("idle");
  const [changingPhoto, setChangingPhoto] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Lot 2 (Vault) : « Modifier » le titre et la catégorie, dans un formulaire
  // qui remplace le titre le temps de la modification.
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftCategory, setDraftCategory] = useState<VaultCategory | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<{ field: "title" | "category" | "form"; message: string } | null>(null);
  // Garde immédiate contre un double appui sur « Enregistrer ».
  const savingRef = useRef(false);
  // Écran quitté pendant l'enregistrement (« ‹ ») : l'échec se dit
  // quand même, par un message flottant.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // Ouverte par « Modifier » (appui long sur la case du Vault) : la modification s'ouvre une fois la pièce lue.
  const editAsked = useRef(edit === "1");

  const scrollRef = useFormAboveKeyboard(editing && fontScale < 1.4);

  // R6 : le geste de retour par le bord reste, sauf pendant une modification (il perdrait le titre tapé) ou son envoi.
  // Relecture finale du lot 6 (point 66 : n'importe où à partir d'iOS 26) : coupé aussi tant que l'image est pincée ou
  // tenue agrandie (le doigt resté posé la déplace, de côté aussi), jusqu'à son retour en place.
  useBackGesture(!editing && !saving && zoomState === "idle");

  const startEditOf = useCallback((current: VaultItemDetail) => {
    setDraftTitle(current.title);
    setDraftCategory(current.category);
    setEditError(null);
    setEditing(true);
  }, []);

  // Relu à chaque retour sur l'écran : une publication supprimée depuis son
  // détail rend la pièce de nouveau partageable (Lot F).
  const load = useCallback(() => {
    setLoadError(null);
    fetchVaultItem(id)
      .then((loaded) => {
        setItem(loaded);
        if (editAsked.current) {
          editAsked.current = false;
          startEditOf(loaded);
        }
      })
      .catch((e) => {
        // Supprimée ailleurs : une pièce affichée d'avance ne reste pas.
        if (e instanceof ApiError && e.status === 404) {
          knownVaultItems.forget(id);
          setItem(null);
        }
        setLoadError(loadErrorMessage(e, t.vaultItem.loadError));
      });
  }, [id, startEditOf]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // La nouvelle photo remplace l'ancienne (supprimée côté serveur si c'était
  // une photo personnelle) ; les publications « achat » suivent.
  async function handleChangePhoto() {
    if (!item) return;
    setError(null);
    const picked = await importPhotoForSpotter();
    if (picked.kind === "unavailable") return setError(t.common.photoUnavailable);
    if (picked.kind !== "picked") return;
    setChangingPhoto(true);
    try {
      const updated = await changeVaultItemPhoto(item.id, picked.uri);
      setItem((current) => {
        if (!current) return current;
        // Nouvelle photo : la couleur des bords de l'ancienne vignette ne vaut plus (lot « couleur des bords ») ; les bords prolongés de la nouvelle photo reprennent.
        const { edgeColor: _oldEdgeColor, ...rest } = current;
        return { ...rest, ...updated };
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.vaultItem.photoChanged);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.vaultItem.changePhotoError);
    }
    // Plus de `finally` (le compilateur React ne sait pas le lire) ; l'erreur ne relance rien, rendu aux mêmes moments.
    setChangingPhoto(false);
  }

  function startEdit() {
    if (item) startEditOf(item);
  }

  function cancelEdit() {
    setEditing(false);
    setEditError(null);
  }

  // Le message d'erreur disparaît dès que la personne corrige le formulaire.
  function changeDraftTitle(value: string) {
    // Le champ montre un long titre sur plusieurs lignes ; le titre, lui, n'en a qu'une.
    setDraftTitle(value.replace(/\s*\n\s*/g, " "));
    setEditError(null);
  }

  function chooseDraftCategory(value: VaultCategory) {
    setDraftCategory(value);
    setEditError(null);
  }

  // Seulement ce qui change (PATCH) ; la photo, le partage et le retrait
  // restent à part. Rien de changé : on referme sans appeler le serveur.
  async function handleSave() {
    if (!item || savingRef.current) return;
    setEditError(null);
    const checked = checkVaultEdit(item, { title: draftTitle, category: draftCategory });
    if (!checked.ok) {
      // R28 : l'erreur à côté de ce qu'elle concerne.
      setEditError({ field: checked.issue === "category_missing" ? "category" : "title", message: vaultFormIssueMessage(checked.issue) });
      return;
    }
    if (!checked.value) {
      setEditing(false);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const updated = await updateVaultItem(item.id, checked.value);
      setItem((current) => (current ? { ...current, ...updated } : current));
      setEditing(false);
      // Profil déjà revenu au premier plan : il se relit (nouveau titre).
      vaultChanged();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.vaultItem.saved);
    } catch (e) {
      const message = vaultSaveErrorMessage(e, t.vaultItem.updateError);
      if (mountedRef.current) setEditError({ field: "form", message });
      else showToast(message);
    }
    savingRef.current = false;
    setSaving(false);
  }

  async function showToFriends(friendsSee: boolean) {
    if (!item || busy || friendsSee === item.friendsSee) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateVaultItem(item.id, { friendsSee });
      setItem((current) => (current ? { ...current, ...updated } : current));
      showToast(t.vaultItem.saved);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.vaultItem.updateError);
    }
    // Pas de `finally` : le compilateur React laisserait tout l'écran de côté (tests/compilateur-react.test.ts).
    setBusy(false);
  }

  async function handleShare(privacy: PrivacyLevel) {
    if (!item || sharing) return;
    setSharing(true);
    setError(null);
    try {
      const post = await sharePurchasePost(item.id, privacy);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.vaultItem.shared);
      // L'état du partage s'affiche tout de suite ; le retrait de l'objet
      // supprimerait désormais aussi cette publication (avertissement).
      setItem((current) =>
        current
          ? {
              ...current,
              purchasePostCount: current.purchasePostCount + 1,
              sharedPost: { id: post.id, privacy: post.privacy, createdAt: post.createdAt },
            }
          : current
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.vaultItem.shareError);
    }
    setSharing(false);
  }

  async function handleDelete() {
    if (!item) return;
    setBusy(true);
    setError(null);
    try {
      await deleteVaultItem(item.id);
      knownVaultItems.forget(item.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.vaultItem.removedToast);
      safeBack();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.vaultItem.removeError);
      setBusy(false);
    }
  }

  /** « Supprimer la pièce » : la question au centre (R3) et ce qui part avec elle ; seul le bouton rouge supprime. */
  function askDelete(current: VaultItemDetail) {
    confirmDestructive({
      title: t.vaultItem.removeConfirm,
      message: removeConfirmLine(current.purchasePostCount),
      confirmLabel: t.vaultItem.confirm,
      onConfirm: () => void handleDelete(),
    });
  }

  // Ce qui s'affiche déjà : la pièce entière, ou ce que la grille en montrait.
  const shown = item ?? (loadError ? null : known);
  const category = shown ? t.vaultLabels.categories[shown.category] : "";
  // La coche seulement quand la boutique a accepté la vente ; d'ici là, des mots seulement.
  const mark = shown?.verified ? t.profile.verified : shown?.reported ? t.profile.reported : null;
  const header = <PushedHeader onBack={safeBack} backLabel={t.vaultItem.backLabel} scrolled={scrolled} />;

  if (!shown) {
    return (
      <SafeAreaView style={styles.screen}>
        {header}
        {loadError ? (
          <View style={styles.centered}>
            <LoadFailure message={loadError} onRetry={load} />
          </View>
        ) : (
          // La forme de la pièce à venir (R25) : la grande tuile, le titre, la catégorie.
          // VoiceOver : un seul élément « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
          <View style={styles.content} {...loadingAccessibility()}>
            <Skeleton style={[styles.image, photoPlace.frame]} />
            <Skeleton style={styles.titleSkeleton} />
            <Skeleton style={styles.subtitleSkeleton} />
          </View>
        )}
      </SafeAreaView>
    );
  }

  const tryonItem = item ? tryon.itemFor({ matchId: item.productMatchId, imageUrls: [item.imageHdUrl, item.imageUrl], buyUrl: item.affiliateUrl ?? item.merchantUrl, title: item.title, category: item.category }) : null;
  return (
    <SafeAreaView style={styles.screen}>
      {header}
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        scrollEnabled={zoomState !== "zooming"}
        {...scrollProps}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {error ? <ErrorMessage style={styles.banner}>{error}</ErrorMessage> : null}

        {/* Image entière, en haute définition quand elle existe, comme sur la fiche d'une envie (components/product-frame.tsx). */}
        {/* Croquis 33 « Transitions comme Instagram » : la case touchée dans Mes achats grandit jusqu'ici (iPhone). */}
        <ZoomTarget>
          <ProductFrame
            enlargeable
            hdUri={shown.imageHdUrl}
            fallbackUri={shown.imageUrl}
            edgeColor={shown.edgeColor}
            accessibilityLabel={shown.title}
            fullResolution
            onZoomStateChange={setZoomState}
            place={editing ? EDIT_PHOTO : photoPlace}
            verified={shown.verified}
          />
        </ZoomTarget>
        {editing ? (
          <View style={styles.editBox}>
            {/* « Modifier » disparaît à l'ouverture : le titre prend le
                focus (clavier et lecteur d'écran), sinon il retombait en
                haut de la page sur le site et n'importe où avec VoiceOver. */}
            <TextField
              autoFocus
              label={t.vaultForm.titleLabel}
              labelAbove
              value={draftTitle}
              onChangeText={changeDraftTitle}
              maxLength={VAULT_TITLE_MAX_LENGTH}
              // Le titre entier, dès son début ; « OK » enregistre toujours.
              multiline
              submitBehavior="blurAndSubmit"
              autoCapitalize="sentences"
              textContentType="none"
              autoComplete="off"
              returnKeyType="done"
              onSubmitEditing={() => void handleSave()}
              editable={!saving}
              error={editError?.field === "title" ? editError.message : null}
            />
            <ActionLines style={styles.editCategory}>
              <ActionLine
                label={t.vaultForm.categoryLabel}
                value={draftCategory ? t.vaultLabels.categories[draftCategory] : t.vaultForm.categoryNone}
                valueChosen={draftCategory !== null}
                menu={{ actions: vaultCategoryChoices().map((choice) => ({ key: choice.value, label: choice.label, checked: choice.value === draftCategory, onPress: () => chooseDraftCategory(choice.value) })) }}
                disabled={saving}
                testID="categorie-de-la-piece"
              />
            </ActionLines>
            {editError && editError.field !== "title" ? <ErrorMessage style={styles.editError}>{editError.message}</ErrorMessage> : null}
            <Button label={t.vaultItem.save} onPress={handleSave} loading={saving} fullWidth style={styles.save} />
            <Button variant="tertiary" label={t.vaultItem.cancel} onPress={cancelEdit} disabled={saving} style={styles.cancel} />
          </View>
        ) : (
          <>
            <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(shown.title, font.part, contentWidth(windowWidth), "serif")}>
              {shown.title}
            </Text>
            <View style={styles.facts} accessible accessibilityLabel={[mark, category].filter(Boolean).join(", ")}>
              <Text style={styles.category}>
                {mark ? <Text style={styles.markText}>{mark}</Text> : null}
                {mark ? `, ${category}` : category}
              </Text>
            </View>

            {/* La boutique, les actions, sa publication et « Supprimer » attendent la lecture de la pièce. */}
            {item ? (
            <>
            {/* R10 : les messages flottants (« Photo mise à jour », « Modifications enregistrées ») passent au-dessus. */}
            <View ref={keepToastClear}>
              {item.merchantUrl ? (
                <View style={styles.merchant}>
                  <MerchantLinkButton
                    url={item.affiliateUrl ?? item.merchantUrl}
                    merchantName={item.merchantName}
                    matchId={item.productMatchId}
                    context="vault"
                    isAffiliate={isAffiliateLink(item)}
                    primary
                    externalIcon
                  />
                </View>
              ) : null}
            </View>

            <ActionRow labels={[...(tryonItem ? [tryonText.entry.button] : []), ...(item.sharedPost ? [] : [t.vaultItem.publishCell]), t.vaultItem.edit, t.vaultItem.changePhotoCell]} style={styles.actions}>
              {tryonItem ? <TryonCell title={item.title} onPress={() => tryon.open(tryonItem)} /> : null}
              {/* Une pièce ne se publie qu'une fois à la fois ; la visibilité se choisit dans le menu. Aucune coche : rien
                  n'est publié tant qu'une ligne n'est pas touchée. */}
              {item.sharedPost ? null : (
                <ActionCellMenu
                  icon={(tint) => <NewPostIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
                  label={t.vaultItem.publishCell}
                  menuLabel={t.vaultItem.share}
                  title={t.vaultItem.shareVisibility}
                  actions={PRIVACY_LEVELS.map((level) => ({ key: level, label: t.vaultLabels.privacy[level], onPress: () => void handleShare(level) }))}
                  busy={sharing}
                  testID="publier-la-piece"
                />
              )}
              <ActionCell
                icon={(tint) => <EditIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
                label={t.vaultItem.edit}
                accessibilityLabel={t.vaultItem.editLabel}
                onPress={startEdit}
                disabled={busy}
                testID="modifier-la-piece"
              />
              <ActionCell
                icon={(tint) => <CameraIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
                label={t.vaultItem.changePhotoCell}
                accessibilityLabel={t.vaultItem.changePhoto}
                onPress={() => void handleChangePhoto()}
                disabled={busy}
                busy={changingPhoto}
                testID="changer-la-photo"
              />
            </ActionRow>
            <ActionLines style={styles.lines}>
              {/* Déjà publiée (Lot F) : l'état réel, jamais un choix reproposé ; pour la montrer autrement, sa publication. */}
              {item.sharedPost ? (
                <ActionLine
                  label={t.vaultItem.viewPost}
                  detail={t.vaultItem.sharedState(t.vaultLabels.privacy[item.sharedPost.privacy])}
                  onPress={() => router.push({ pathname: "/publication", params: { id: item.sharedPost!.id } })}
                  accessibilityRole="link"
                />
              ) : null}
              {/* Ajoutée toute seule : le membre seul la voit, tant qu'il n'en décide pas autrement ici ou dans la fête. */}
              {item.friendsSee !== undefined && vaultShownNow(profile) ? (
                <ActionLine
                  label={t.friendShelves.whoSees}
                  value={item.friendsSee ? t.friendShelves.yourFriends : t.friendShelves.onlyYou}
                  menu={{
                    actions: [false, true].map((friendsSee) => ({
                      key: friendsSee ? "friends" : "self",
                      label: friendsSee ? t.friendShelves.yourFriends : t.friendShelves.onlyYou,
                      checked: friendsSee === item.friendsSee,
                      onPress: () => void showToFriends(friendsSee),
                    })),
                  }}
                  disabled={busy}
                  testID="qui-voit-la-piece"
                />
              ) : null}
            </ActionLines>

            {/* Décision 5 du Lot Q : le Vault est privé, sauf « Montrer mon Vault à mes amis » (migration 0058), choisi par
                le membre ; la phrase le dit alors. */}
            <View style={styles.foot}>
              <Text style={styles.privateNote}>{vaultItemNote(profile, item)}</Text>
              {item.sharedPost ? <Text style={styles.privateNote}>{t.vaultItem.shareAgainHint}</Text> : null}
              {/* Compte privé : « Public » ne veut alors dire que « mes abonnés ». */}
              {item.sharedPost ? null : <PrivateAccountNote />}
            </View>
            {/* Ce qui détruit, en dernier et à l'écart. */}
            <ActionLines style={styles.last}>
              <ActionLine label={t.vaultItem.remove} sign="none" destructive disabled={busy} onPress={() => askDelete(item)} testID="supprimer-la-piece" />
            </ActionLines>
            </>
            ) : null}
          </>
        )}
      </ScrollView>
      {item ? (
      <TryonWindow
        openFor={tryon.openFor}
        piece={pieceToTry({ name: item.title, imageHdUrl: item.imageHdUrl, imageUrl: item.imageUrl, price: null, shop: item.merchantName }, item)}
        shop={
          item.merchantUrl ? (
            <MerchantLinkButton
              url={item.affiliateUrl ?? item.merchantUrl}
              merchantName={item.merchantName}
              matchId={item.productMatchId}
              context="vault"
              isAffiliate={isAffiliateLink(item)}
              primary
              externalIcon
            />
          ) : null
        }
        onClose={tryon.close}
      />
      ) : null}
    </SafeAreaView>
  );
}

/** Pendant « Modifier », la pièce en petit : le formulaire tient au-dessus du clavier. */
const EDIT_PHOTO: PiecePhotoPlace = { frame: { width: 160, height: 200 }, room: 160 };

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  centered: { flex: 1, justifyContent: "center" },
  // R19 : 16 pt de marge, la largeur du contenu gardée sur le site.
  content: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  banner: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginBottom: space.md },
  // Squelette de chargement : la place de la photo (lib/piece-photo.ts).
  image: { borderRadius: radius.photo, borderCurve: "continuous", alignSelf: "center" },
  titleSkeleton: { width: "60%", height: 20, marginTop: space.md, marginBottom: space.xs },
  subtitleSkeleton: { width: "35%", height: 14 },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.part, lineHeight: serifLineHeight.part, color: color.encre, marginTop: space.md },
  // Les faits, en 13 : l'état d'abord, à l'encre.
  facts: { flexDirection: "row", alignItems: "center", columnGap: space.xs, marginTop: space.xs },
  markText: { color: color.encre },
  category: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, flexShrink: 1 },
  editBox: { marginTop: space.page },
  editCategory: { marginTop: space.sm },
  editError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.sm },
  save: { marginTop: space.page },
  cancel: { alignSelf: "center", marginTop: space.xs },
  merchant: { marginTop: space.md },
  actions: { marginTop: space.sm },
  lines: { marginTop: space.sm },
  last: { marginTop: space.section },
  foot: { marginTop: space.md, gap: space.sm },
  privateNote: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
}));
