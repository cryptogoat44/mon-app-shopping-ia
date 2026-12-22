import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { PrivacyLevel, VaultCategory, VaultItemDetail } from "@monapp/shared-types";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, changeVaultItemPhoto, deleteVaultItem, fetchVaultItem, sharePurchasePost, updateVaultItem } from "@/lib/api";
import { importPhotoForSpotter } from "@/lib/image-import";
import { PrivateAccountNote } from "@/components/private-account-note";
import { PieceTile } from "@/components/piece-tile";
import type { ZoomState } from "@/components/image-viewer";
import { PRIVACY_LEVELS } from "@/lib/vault-labels";
import { VerifiedIcon } from "@/components/icons";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { vaultItemNote } from "@/lib/friend-shelves";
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
import { PieceExtraActions } from "@/components/piece-extra-actions";
import { SegmentedChoice } from "@/components/segmented-choice";
import { VAULT_TITLE_MAX_LENGTH, checkVaultEdit, vaultCategoryChoices, vaultFormIssueMessage, vaultSaveErrorMessage } from "@/lib/vault-form";
import { vaultChanged } from "@/lib/vault-changes";
import { isAffiliateLink } from "@/lib/affiliate-link";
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

// Une pièce du Vault. Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène,
// élégante… Je ne veux que tu rates aucun endroit ») :
// - la barre commune des écrans poussés (« ‹ » de 44 pt, R11), toujours là, chargement et échec compris ; l'échec
//   dit ce qui s'est passé, avec « Réessayer » (R16) ;
// - « Modifier » : le champ commun (R8) et les pastilles compactes (R14) ; « Annuler » et « Enregistrer », les boutons
//   communs (R9) ; pendant la modification, le geste de retour par le bord est coupé (il perdrait le titre tapé, R6) ;
// - « Publier sur mon profil » : les pastilles compactes et le bouton principal commun, que les messages flottants ne
//   couvrent jamais (R10) ;
// - « Supprimer la pièce » demande d'abord, au centre (R3 : la question, la ligne sur ses publications, « Annuler » et
//   « Supprimer » en rouge) ; seule l'alerte supprime ;
// - le petit « succès » d'iOS à chaque enregistrement : titre, photo, publication, suppression (R17).
// Ouverte avec `edit=1` (appui long sur la case du Vault, « Modifier »), elle s'ouvre sur la modification.
export default function VaultItemDetailScreen() {
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  const keepToastClear = useToastKeepClear();
  const { scrolled, scrollProps } = useScrolledUnder();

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
    } finally {
      setChangingPhoto(false);
    }
  }

  function safeBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/profile");
  }

  const [item, setItem] = useState<VaultItemDetail | null>(null);
  // L'échec de la lecture (écran sans pièce) ; `error` : l'échec d'un geste, sur une pièce affichée.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Zoom à deux doigts sur place (retours du build 3) : la page ne défile pas pendant le pincement.
  const [zoomState, setZoomState] = useState<ZoomState>("idle");
  const [changingPhoto, setChangingPhoto] = useState(false);
  const { profile } = useAuth();
  const [sharePrivacy, setSharePrivacy] = useState<PrivacyLevel>(profile?.defaultPrivacy ?? "followers");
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

  // R6 : le geste de retour par le bord reste, sauf pendant une modification (il perdrait le titre tapé) ou son envoi.
  // Relecture finale du lot 6 (point 66 : n'importe où à partir d'iOS 26) : coupé aussi tant que l'image est pincée ou
  // tenue agrandie (le doigt resté posé la déplace, de côté aussi), jusqu'à son retour en place.
  useBackGesture(!editing && !saving && zoomState === "idle");

  function startEditOf(current: VaultItemDetail) {
    setDraftTitle(current.title);
    setDraftCategory(current.category);
    setEditError(null);
    setEditing(true);
  }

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
      .catch((e) => setLoadError(loadErrorMessage(e, t.vaultItem.loadError)));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  function startEdit() {
    if (item) startEditOf(item);
  }

  function cancelEdit() {
    setEditing(false);
    setEditError(null);
  }

  // Le message d'erreur disparaît dès que la personne corrige le formulaire.
  function changeDraftTitle(value: string) {
    setDraftTitle(value);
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
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function handleShare() {
    if (!item) return;
    setSharing(true);
    setError(null);
    try {
      const post = await sharePurchasePost(item.id, sharePrivacy);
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
    } finally {
      setSharing(false);
    }
  }

  async function handleDelete() {
    if (!item) return;
    setBusy(true);
    setError(null);
    try {
      await deleteVaultItem(item.id);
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

  const header = <PushedHeader onBack={safeBack} backLabel={t.vaultItem.backLabel} scrolled={scrolled} />;

  if (!item) {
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
            <Skeleton style={styles.image} />
            <Skeleton style={styles.titleSkeleton} />
            <Skeleton style={styles.subtitleSkeleton} />
          </View>
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      {header}
      <ScrollView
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

        {/* Image entière, en haute définition quand elle existe, dans la grande tuile « Écrin » (components/piece-tile.tsx). */}
        {/* Croquis 33 « Transitions comme Instagram » : la case touchée dans Mes achats grandit jusqu'ici (iPhone). */}
        <ZoomTarget>
          <PieceTile
            variant="hero"
            enlargeable
            hdUri={item.imageHdUrl}
            fallbackUri={item.imageUrl}
            edgeColor={item.edgeColor}
            accessibilityLabel={item.title}
            fullResolution
            onZoomStateChange={setZoomState}
          />
        </ZoomTarget>
        <Button
          variant="tertiary"
          label={t.vaultItem.changePhoto}
          onPress={handleChangePhoto}
          loading={changingPhoto}
          disabled={busy}
          style={styles.changePhoto}
        />

        {editing ? (
          <View style={styles.editBox}>
            {/* « Modifier » disparaît à l'ouverture : le titre prend le
                focus (clavier et lecteur d'écran), sinon il retombait en
                haut de la page sur le site et n'importe où avec VoiceOver. */}
            <TextField
              autoFocus
              label={t.vaultForm.titleLabel}
              value={draftTitle}
              onChangeText={changeDraftTitle}
              maxLength={VAULT_TITLE_MAX_LENGTH}
              autoCapitalize="sentences"
              textContentType="none"
              autoComplete="off"
              returnKeyType="done"
              onSubmitEditing={() => void handleSave()}
              editable={!saving}
              error={editError?.field === "title" ? editError.message : null}
            />
            <Text style={styles.label}>{t.vaultForm.categoryLabel}</Text>
            <SegmentedChoice
              compact
              label={t.vaultForm.categoryLabel}
              options={vaultCategoryChoices()}
              value={draftCategory}
              onChange={chooseDraftCategory}
              disabled={saving}
            />
            {editError && editError.field !== "title" ? <ErrorMessage style={styles.editError}>{editError.message}</ErrorMessage> : null}
            <View style={styles.editButtons}>
              <Button variant="tertiary" label={t.vaultItem.cancel} onPress={cancelEdit} disabled={saving} />
              <Button label={t.vaultItem.save} onPress={handleSave} loading={saving} />
            </View>
          </View>
        ) : (
          <>
            <View style={styles.titleRow}>
              <Text style={styles.title} accessibilityRole="header">{item.title}</Text>
              {item.verified ? (
                <View style={styles.verifiedBadge}>
                  <VerifiedIcon size={13} tint={color.vert} />
                  <Text style={styles.verifiedBadgeText}>{t.profile.verified}</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.subtitle}>{t.vaultLabels.categories[item.category]}</Text>
              <Button variant="tertiary" label={t.vaultItem.edit} accessibilityLabel={t.vaultItem.editLabel} onPress={startEdit} disabled={busy} style={styles.editLink} />
            </View>
          </>
        )}

        {item.merchantUrl ? (
          <View style={styles.merchant}>
            <MerchantLinkButton
              url={item.affiliateUrl ?? item.merchantUrl}
              merchantName={item.merchantName}
              matchId={item.productMatchId}
              context="vault"
              isAffiliate={isAffiliateLink(item)}
            />
            {/* Actions propres au site, rien sur iPhone (components/piece-extra-actions). */}
            <PieceExtraActions
              matchId={item.productMatchId}
              imageUrls={[item.imageHdUrl, item.imageUrl]}
              buyUrl={item.affiliateUrl ?? item.merchantUrl}
              title={item.title}
              category={item.category}
              style={styles.extraActions}
            />
          </View>
        ) : null}

        {/* Décision 5 du Lot Q : le Vault est privé. Pour montrer une pièce à
            d'autres, on la publie sur son profil, avec la confidentialité choisie
            pour cette publication. Seule exception, choisie par le membre :
            « Montrer mon Vault à mes amis » (migration 0058) ; la phrase le dit alors. */}
        <Text style={styles.privateNote}>{vaultItemNote(profile)}</Text>
        {item.sharedPost ? (
          // Déjà publiée (Lot F) : l'état réel, jamais un choix reproposé
          // comme si rien ne s'était passé. Une pièce ne se publie qu'une
          // fois à la fois : pour la montrer autrement, on supprime d'abord
          // la publication (depuis son détail).
          <View style={styles.sharedBox}>
            <Text style={styles.sharedTitle}>{t.vaultItem.sharedState(t.vaultLabels.privacy[item.sharedPost.privacy])}</Text>
            <Button
              variant="tertiary"
              label={t.vaultItem.viewPost}
              onPress={() => router.push({ pathname: "/publication", params: { id: item.sharedPost!.id } })}
              style={styles.viewPost}
            />
            <Text style={styles.sharedHint}>{t.vaultItem.shareAgainHint}</Text>
          </View>
        ) : (
          <>
            <Text style={styles.label}>{t.vaultItem.shareVisibility}</Text>
            <SegmentedChoice
              compact
              label={t.vaultItem.shareVisibility}
              options={PRIVACY_LEVELS.map((level) => ({ value: level, label: t.vaultLabels.privacy[level] }))}
              value={sharePrivacy}
              onChange={setSharePrivacy}
              disabled={sharing}
            />
            {/* Compte privé : « Public » ne veut alors dire que « mes abonnés ». */}
            <PrivateAccountNote style={styles.privateAccountNote} />
            {/* R10 : les messages flottants (« Photo mise à jour », « Modifications enregistrées ») passent au-dessus. */}
            <View ref={keepToastClear} style={styles.share}>
              <Button label={t.vaultItem.share} onPress={handleShare} loading={sharing} disabled={busy} fullWidth />
            </View>
          </>
        )}

        <Button variant="destructive" label={t.vaultItem.remove} onPress={() => askDelete(item)} loading={busy} disabled={editing || saving} style={styles.remove} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  centered: { flex: 1, justifyContent: "center" },
  // R19 : 20 pt de marge, la largeur du contenu gardée sur le site.
  content: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  banner: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginBottom: space.md },
  // Squelette de chargement : la forme de la grande tuile (components/piece-tile.tsx).
  image: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.photo, borderCurve: "continuous" },
  titleSkeleton: { width: "60%", height: 20, marginTop: space.md, marginBottom: space.xs },
  subtitleSkeleton: { width: "35%", height: 14 },
  changePhoto: { alignSelf: "center", marginBottom: space.xs },
  titleRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space.sm, marginBottom: space.xs },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, flexShrink: 1 },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, marginBottom: space.lg },
  subtitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, flexShrink: 1 },
  // Le texte seul du bouton commun rejoint le bord du contenu.
  editLink: { marginRight: -space.sm },
  editBox: { borderWidth: StyleSheet.hairlineWidth, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, marginBottom: space.lg },
  editError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.md },
  editButtons: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: space.md, marginTop: space.md },
  merchant: { marginBottom: space.lg },
  extraActions: { marginTop: space.sm },
  // R12 : un badge qui porte du texte sur la surface et son filet (la plinthe ne porte jamais de texte).
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  verifiedBadgeText: { color: color.vert, fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: "600" },
  label: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.md, marginBottom: space.sm },
  sharedBox: { borderWidth: StyleSheet.hairlineWidth, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, marginBottom: space.lg, gap: space.xs },
  sharedTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  viewPost: { alignSelf: "flex-start", marginLeft: -space.sm },
  sharedHint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  privateNote: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginBottom: space.xs },
  privateAccountNote: { marginTop: space.sm },
  share: { marginTop: space.md, marginBottom: space.lg },
  remove: { alignSelf: "center" },
}));
