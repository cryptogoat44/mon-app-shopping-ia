import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { PrivacyLevel, VaultCategory, VaultItemDetail } from "@monapp/shared-types";
import { color, font, radius, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { ApiError, changeVaultItemPhoto, deleteVaultItem, fetchVaultItem, sharePurchasePost, updateVaultItem } from "@/lib/api";
import { importPhotoForSpotter } from "@/lib/image-import";
import { PrivateAccountNote } from "@/components/private-account-note";
import { PieceTile } from "@/components/piece-tile";
import type { ZoomState } from "@/components/image-viewer";
import { PRIVACY_LEVELS } from "@/lib/vault-labels";
import { VerifiedIcon } from "@/components/icons";
import { useToast } from "@/lib/toast-context";
import { useAuth } from "@/lib/auth-context";
import { vaultItemNote } from "@/lib/friend-shelves";
import { Skeleton } from "@/components/skeleton";
import { ErrorMessage } from "@/components/error-message";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { PieceExtraActions } from "@/components/piece-extra-actions";
import { SegmentedChoice } from "@/components/segmented-choice";
import { VAULT_TITLE_MAX_LENGTH, checkVaultEdit, vaultCategoryChoices, vaultFormIssueMessage, vaultSaveErrorMessage } from "@/lib/vault-form";
import { vaultChanged } from "@/lib/vault-changes";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { themedStyles } from "@/theme/themed-styles";

// Décision du fondateur (journal, 2026-09-23, décision 1) : retirer un
// objet partagé supprime aussi ses publications "achat" — on le dit avant
// la confirmation, jamais après.
function removeConfirmText(purchasePostCount: number): string {
  if (purchasePostCount === 0) return t.vaultItem.removeConfirm;
  if (purchasePostCount === 1) return t.vaultItem.removeConfirmWithPost;
  return t.vaultItem.removeConfirmWithPosts(purchasePostCount);
}

export default function VaultItemDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { showToast } = useToast();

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
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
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
  const [editError, setEditError] = useState<string | null>(null);
  // Garde immédiate contre un double appui sur « Enregistrer ».
  const savingRef = useRef(false);
  // Écran quitté pendant l'enregistrement (« ‹ Vault ») : l'échec se dit
  // quand même, par un message flottant.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Relu à chaque retour sur l'écran : une publication supprimée depuis son
  // détail rend la pièce de nouveau partageable (Lot F).
  useFocusEffect(
    useCallback(() => {
      fetchVaultItem(id)
        .then(setItem)
        .catch((e) => setError(e instanceof ApiError ? e.message : t.vaultItem.loadError));
    }, [id])
  );

  function startEdit() {
    if (!item) return;
    setDraftTitle(item.title);
    setDraftCategory(item.category);
    setEditError(null);
    setEditing(true);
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
      setEditError(vaultFormIssueMessage(checked.issue));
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
      showToast(t.vaultItem.saved);
    } catch (e) {
      const message = vaultSaveErrorMessage(e, t.vaultItem.updateError);
      if (mountedRef.current) setEditError(message);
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

  if (!item) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.content}>
          {error ? (
            <ErrorMessage style={styles.errorText}>{error}</ErrorMessage>
          ) : (
            <>
              <Skeleton style={styles.image} />
              <Skeleton style={{ width: "60%", height: 20, marginBottom: space.xs }} />
              <Skeleton style={{ width: "35%", height: 14, marginBottom: space.lg }} />
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        scrollEnabled={zoomState !== "zooming"}
      >
        <Pressable
          onPress={safeBack}
          hitSlop={12}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel={t.vaultItem.backLabel}
        >
          <Text style={styles.backLabel}>‹ {t.vaultItem.back}</Text>
        </Pressable>

        {error ? <ErrorMessage style={styles.banner}>{error}</ErrorMessage> : null}

        {/* Image entière, en haute définition quand elle existe, dans la grande tuile « Écrin » (components/piece-tile.tsx). */}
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
        <Pressable
          onPress={handleChangePhoto}
          disabled={changingPhoto || busy}
          hitSlop={8}
          style={styles.changePhoto}
          accessibilityRole="button"
        >
          <Text style={styles.changePhotoLabel}>{changingPhoto ? t.vaultItem.changingPhoto : t.vaultItem.changePhoto}</Text>
        </Pressable>

        {editing ? (
          <View style={styles.editBox}>
            <Text style={styles.label}>{t.vaultForm.titleLabel}</Text>
            {/* « Modifier » disparaît à l'ouverture : le titre prend le
                focus (clavier et lecteur d'écran), sinon il retombait en
                haut de la page sur le site et n'importe où avec VoiceOver. */}
            <TextInput
              autoFocus
              style={styles.input}
              value={draftTitle}
              onChangeText={changeDraftTitle}
              placeholder={t.vaultForm.titlePlaceholder}
              placeholderTextColor={color.acier}
              maxLength={VAULT_TITLE_MAX_LENGTH}
              returnKeyType="done"
              editable={!saving}
              accessibilityLabel={t.vaultForm.titleLabel}
            />
            <Text style={styles.label}>{t.vaultForm.categoryLabel}</Text>
            <SegmentedChoice
              label={t.vaultForm.categoryLabel}
              options={vaultCategoryChoices()}
              value={draftCategory}
              onChange={chooseDraftCategory}
              disabled={saving}
            />
            {editError ? <ErrorMessage style={styles.editError}>{editError}</ErrorMessage> : null}
            <View style={styles.editButtons}>
              <Pressable accessibilityRole="button" onPress={cancelEdit} disabled={saving} hitSlop={12}>
                <Text style={styles.cancelLabel}>{t.vaultItem.cancel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                aria-busy={saving}
                onPress={handleSave}
                disabled={saving}
                style={[styles.saveButton, saving ? styles.saveButtonDisabled : null]}
              >
                <Text style={[styles.saveLabel, saving ? styles.saveLabelDisabled : null]}>{saving ? t.vaultItem.saving : t.vaultItem.save}</Text>
              </Pressable>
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
              <Pressable
                onPress={startEdit}
                disabled={busy}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={t.vaultItem.editLabel}
              >
                <Text style={styles.editLinkLabel}>{t.vaultItem.edit}</Text>
              </Pressable>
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
            d'autres, on la partage, avec la confidentialité choisie pour cette
            publication. Seule exception, choisie par le membre : « Montrer mon
            Vault à mes amis » (migration 0058) ; la phrase le dit alors. */}
        <Text style={styles.privateNote}>{vaultItemNote(profile)}</Text>
        {item.sharedPost ? (
          // Déjà partagée (Lot F) : l'état réel, jamais un choix reproposé
          // comme si rien ne s'était passé. Une pièce ne se partage qu'une
          // fois à la fois : pour la montrer autrement, on supprime d'abord
          // la publication (depuis son détail).
          <View style={styles.sharedBox}>
            <Text style={styles.sharedTitle}>{t.vaultItem.sharedState(t.vaultLabels.privacy[item.sharedPost.privacy])}</Text>
            <Pressable
              onPress={() => router.push({ pathname: "/publication", params: { id: item.sharedPost!.id } })}
              hitSlop={8}
              accessibilityRole="link"
            >
              <Text style={styles.sharedLink}>{t.vaultItem.viewPost}</Text>
            </Pressable>
            <Text style={styles.sharedHint}>{t.vaultItem.shareAgainHint}</Text>
          </View>
        ) : (
          <>
            <Text style={styles.label}>{t.vaultItem.shareVisibility}</Text>
            <View style={styles.pillRow} accessibilityRole="radiogroup">
              {PRIVACY_LEVELS.map((level) => (
                <Pressable
                  key={level}
                  hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
                  style={[styles.privacyPill, sharePrivacy === level ? styles.privacyPillActive : null]}
                  onPress={() => setSharePrivacy(level)}
                  disabled={sharing}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: sharePrivacy === level }}
                >
                  <Text style={[styles.privacyLabel, sharePrivacy === level ? styles.privacyLabelActive : null]}>
                    {t.vaultLabels.privacy[level]}
                  </Text>
                </Pressable>
              ))}
            </View>
            {/* Compte privé : « Public » ne veut alors dire que « mes abonnés ». */}
            <PrivateAccountNote style={styles.privateAccountNote} />
            <Pressable
              accessibilityRole="button"
              style={[styles.shareButton, sharing ? styles.shareButtonDisabled : null]}
              onPress={handleShare}
              disabled={sharing}
            >
              <Text style={[styles.shareLabel, sharing ? styles.shareLabelDisabled : null]}>{sharing ? t.vaultItem.sharing : t.vaultItem.share}</Text>
            </Pressable>
          </>
        )}

        {!confirmingDelete ? (
          <Pressable accessibilityRole="button" onPress={() => setConfirmingDelete(true)} disabled={busy} hitSlop={12} style={styles.removeRow}>
            <Text style={styles.deleteLabel}>{t.vaultItem.remove}</Text>
          </Pressable>
        ) : (
          <View style={styles.confirmRow}>
            <Text style={styles.confirmText} accessibilityRole="alert">
              {removeConfirmText(item.purchasePostCount)}
            </Text>
            <View style={styles.confirmButtons}>
              <Pressable accessibilityRole="button" onPress={() => setConfirmingDelete(false)} disabled={busy} hitSlop={12}>
                <Text style={styles.cancelLabel}>{t.vaultItem.cancel}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={handleDelete} disabled={busy} hitSlop={12}>
                <Text style={styles.deleteLabel}>{busy ? t.vaultItem.removing : t.vaultItem.confirm}</Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { padding: space.lg, paddingBottom: space.xxl, maxWidth: 480, alignSelf: "center", width: "100%" },
  back: { marginBottom: space.lg },
  backLabel: { color: color.encre, fontSize: font.secondary },
  errorText: { color: color.danger, fontSize: font.body, textAlign: "center" },
  banner: { fontSize: font.secondary, color: color.danger, marginBottom: space.md },
  // Squelette de chargement : la forme de la grande tuile (components/piece-tile.tsx).
  image: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.piece, borderCurve: "continuous" },
  changePhoto: { alignSelf: "center", minHeight: 40, justifyContent: "center", marginBottom: space.sm },
  changePhotoLabel: { fontSize: font.caption, color: color.acier, fontWeight: "600" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.xs },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, flexShrink: 1 },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, marginBottom: space.lg },
  subtitle: { fontSize: font.secondary, color: color.acier, flexShrink: 1 },
  editLinkLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
  editBox: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.md, padding: space.md, marginBottom: space.lg },
  input: { borderBottomWidth: 1, borderBottomColor: color.filet, paddingVertical: 10, fontSize: font.body, color: color.encre, marginBottom: space.md },
  editError: { fontSize: font.secondary, marginTop: space.md },
  editButtons: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: space.lg, marginTop: space.md },
  saveButton: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: 44, paddingHorizontal: space.lg, justifyContent: "center" },
  saveButtonDisabled: { backgroundColor: color.inactif },
  saveLabel: { color: color.blanc, fontSize: font.secondary, fontWeight: "600" },
  saveLabelDisabled: { color: color.surInactif },
  merchant: { marginBottom: space.lg },
  extraActions: { marginTop: space.sm },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: color.plinthe,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  verifiedBadgeText: { color: color.vert, fontSize: font.caption, fontWeight: "600" },
  label: { fontSize: font.caption, color: color.acier, marginBottom: 10 },
  sharedBox: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.md, padding: space.md, marginBottom: space.lg, gap: 6 },
  sharedTitle: { fontSize: font.secondary, fontWeight: "600", color: color.encre },
  sharedLink: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
  sharedHint: { fontSize: font.caption, color: color.acier, lineHeight: 18 },
  privateNote: { fontSize: font.caption, color: color.acier, lineHeight: 18, marginBottom: space.md },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: space.xs, marginBottom: space.lg },
  privateAccountNote: { marginTop: -space.md, marginBottom: space.lg },
  privacyPill: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.full, paddingVertical: 6, paddingHorizontal: 12 },
  privacyPillActive: { backgroundColor: color.vert, borderColor: color.vert },
  privacyLabel: { fontSize: font.caption, color: color.acier },
  privacyLabelActive: { color: color.blanc, fontWeight: "600" },
  shareButton: {
    backgroundColor: color.vert,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: space.lg,
  },
  shareButtonDisabled: { backgroundColor: color.inactif, borderColor: color.inactif },
  shareLabelDisabled: { color: color.surInactif },
  shareLabel: { color: color.blanc, fontSize: font.secondary, fontWeight: "600" },
  removeRow: { alignItems: "center" },
  deleteLabel: { color: color.danger, fontSize: font.secondary, fontWeight: "600" },
  confirmRow: {
    backgroundColor: color.plinthe,
    borderRadius: radius.md,
    padding: space.md,
  },
  confirmText: { fontSize: font.secondary, color: color.encre, marginBottom: space.sm },
  confirmButtons: { flexDirection: "row", gap: space.lg },
  cancelLabel: { color: color.acier, fontSize: font.secondary, fontWeight: "600" },
}));
