import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { VaultCategory } from "@monapp/shared-types";
import { addVaultItemFromPhoto } from "@/lib/api";
import { importPhotoForSpotter } from "@/lib/image-import";
import { useFormAboveKeyboard } from "@/lib/use-form-above-keyboard";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { vaultChanged } from "@/lib/vault-changes";
import {
  VAULT_TITLE_MAX_LENGTH,
  checkNewVaultItem,
  vaultCategoryChoices,
  vaultFormIssueMessage,
  vaultSaveErrorMessage,
  type VaultFormIssue,
} from "@/lib/vault-form";
import { confirmDestructive } from "@/lib/confirm";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { CameraIcon } from "@/components/icons";
import { Button } from "@/components/button";
import { BAR_TEXT_MAX_SCALE, HeaderButton } from "@/components/screen-header";
import { pressOnce } from "@/lib/press-lock";
import { SpotImage } from "@/components/spot-image";
import { ActionLine, ActionLines } from "@/components/action-line";
import { PhotoEdge } from "@/components/photo-edge";
import { TextField } from "@/components/text-field";
import { useToast } from "@/lib/toast-context";
import { useStableHandlers } from "@/lib/use-stable-handlers";
import { useAuth } from "@/lib/auth-context";
import { vaultFormNote } from "@/lib/friend-shelves";
import { ErrorMessage } from "@/components/error-message";
import { themedStyles } from "@/theme/themed-styles";

// Lot 2 (Vault) : ajouter à la main une pièce qu'on possède déjà — une photo
// de la galerie, un titre et une catégorie, tous obligatoires (mêmes règles
// que le serveur : lib/vault-form.ts). Présenté comme « Nouvelle
// publication » (feuille modale). La photo passe par le même import que
// « Changer la photo » : réduite avant l'envoi, site et iPhone. Après
// l'ajout, retour au Vault, qui se relit en reprenant la main (profil).
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») :
// - la poignée de la feuille commune (R1) ; le champ commun (R8) ; la catégorie, une ligne et son menu (version 6) ;
//   « Ajouter », le bouton principal commun, sur toute la largeur en bas du formulaire (R9, il tourne pendant l'envoi) ;
// - chaque erreur à côté de ce qu'elle concerne : la photo, le titre, la catégorie (R28) ; rien de tapé n'est perdu ;
// - « Annuler » après une saisie demande d'abord, au centre (R3 : « Abandonner cette pièce ? ») ; la feuille ne se
//   ferme plus en la glissant vers le bas tant qu'elle garde une saisie (R6), ni pendant l'envoi.

// iPhone : pendant l'envoi, et tant qu'une photo, un titre ou une catégorie sont saisis, la feuille ne se ferme pas en
// la glissant vers le bas (« Annuler » demande d'abord). Deux objets fixes : les options de l'écran ne changent qu'au
// début et à la fin d'une saisie ou d'un envoi.
const SHEET_OPEN = { gestureEnabled: true };
const SHEET_LOCKED = { gestureEnabled: false };

/** À quoi se rapporte une erreur du formulaire (R28 : elle s'affiche à côté). */
type IssueField = "photo" | "title" | "category" | "form";

function issueField(issue: VaultFormIssue): IssueField {
  if (issue === "photo_missing") return "photo";
  if (issue === "category_missing") return "category";
  return "title";
}

export default function NewVaultItemScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const { profile } = useAuth();
  const { fontScale } = useWindowDimensions();
  const largeText = fontScale > 1.15;
  // Très grand texte : « Ajouter une photo » prend la largeur, « Changer la photo » passe sous la photo.
  const hugeText = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const scrollRef = useFormAboveKeyboard(fontScale < 1.4);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<VaultCategory | null>(null);
  const [error, setError] = useState<{ field: IssueField; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Garde immédiate contre un double appui : l'état `submitting` ne
  // désactive le bouton qu'au rendu suivant.
  const submittingRef = useRef(false);
  // Feuille quittée pendant l'envoi (retour du navigateur, sur le site) : la
  // pièce est quand même ajoutée et le profil se relit (lib/vault-changes.ts) ;
  // on le dit, ou on dit l'échec, par un message flottant, sans naviguer.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Une saisie à ne pas perdre sans le demander (R3, R6).
  const dirty = imageUri !== null || title.trim().length > 0 || category !== null;

  function safeBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/profile");
  }

  /** « Annuler » : rien de saisi, la feuille se ferme ; sinon, la question au centre, et seul « Abandonner » ferme. */
  function askDiscard() {
    if (!dirty) {
      safeBack();
      return;
    }
    confirmDestructive({ title: t.vaultForm.discardTitle, message: t.vaultForm.discardLine, confirmLabel: t.vaultForm.discard, onConfirm: safeBack });
  }

  // Deux touchers rapides sur « Annuler » ne ferment qu'une fois.
  const cancelLock = useRef(false);

  // Android : le bouton retour pose la même question tant qu'une saisie est là (l'envoi en cours va au bout).
  const latest = useStableHandlers({ askDiscard });
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !dirty || submitting) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        latest.askDiscard();
        return true;
      });
      return () => subscription.remove();
    }, [dirty, submitting, latest])
  );

  // Le message d'erreur disparaît dès que la personne corrige le formulaire.
  function changeTitle(value: string) {
    setTitle(value);
    setError(null);
  }

  function chooseCategory(value: VaultCategory) {
    setCategory(value);
    setError(null);
    // Tout est rempli : le clavier du titre laisse voir « Ajouter ».
    Keyboard.dismiss();
  }

  async function handlePickPhoto() {
    setError(null);
    const picked = await importPhotoForSpotter();
    if (picked.kind === "unavailable") return setError({ field: "photo", message: t.common.photoUnavailable });
    if (picked.kind !== "picked") return;
    setImageUri(picked.uri);
  }

  async function handleSubmit() {
    if (submittingRef.current) return;
    setError(null);
    const checked = checkNewVaultItem({ imageUri, title, category });
    if (!checked.ok) {
      setError({ field: issueField(checked.issue), message: vaultFormIssueMessage(checked.issue) });
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await addVaultItemFromPhoto(checked.value);
      // Prévenu avant le retour : sous la feuille, le profil se relira en
      // reprenant la main (une seule lecture) ; déjà revenu au premier plan
      // (feuille quittée pendant l'envoi), il se relit tout de suite.
      vaultChanged();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.vaultForm.added);
      // Le bouton reste désactivé jusqu'à la fermeture : jamais d'ajout en double.
      if (mountedRef.current) safeBack();
    } catch (e) {
      const message = vaultSaveErrorMessage(e, t.vaultForm.addError);
      if (!mountedRef.current) return showToast(message);
      setError({ field: "form", message });
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const errorFor = (field: IssueField) => (error?.field === field ? error.message : null);
  const photoError = errorFor("photo");
  const categoryError = errorFor("category");
  const formError = errorFor("form");

  return (
    <View style={styles.sheet}>
      <Stack.Screen options={submitting || dirty ? SHEET_LOCKED : SHEET_OPEN} />
      <View style={styles.handle} />
      <View style={styles.nav}>
        {/* Pas d'annulation pendant l'envoi : l'ajout ne peut plus être retenu. */}
        <View style={largeText ? null : styles.navSide}>
          <HeaderButton label={t.vaultForm.cancel} onPress={() => void pressOnce(cancelLock, askDiscard, () => {})} disabled={submitting} />
        </View>
        <Text style={[styles.navTitle, largeText ? styles.navTitleLarge : null]} accessibilityRole="header" numberOfLines={largeText ? 2 : 1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
          {t.vaultForm.title}
        </Text>
        {largeText ? null : <View style={styles.navSide} />}
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {imageUri ? (
          <View style={[styles.photoRow, hugeText ? styles.photoRowHuge : null]}>
            {/* Image entière, comme sur l'écran de la pièce. */}
            <View style={[styles.photo, styles.photoFilled, styles.photoShape]}>
              <SpotImage fallbackUri={imageUri} style={styles.photoPreview} accessibilityLabel={t.vaultForm.photoLabel} />
              <PhotoEdge corner={radius.photo} />
            </View>
            <Button variant="tertiary" label={t.vaultForm.changePhoto} onPress={handlePickPhoto} disabled={submitting} style={styles.changePhoto} />
          </View>
        ) : (
          <Pressable
            style={withPressed([styles.photo, styles.photoEmpty, hugeText ? styles.photoEmptyHuge : styles.photoShape])}
            onPress={handlePickPhoto}
            disabled={submitting}
            accessibilityRole="button"
            accessibilityLabel={t.vaultForm.addPhoto}
          >
            <CameraIcon size={24} tint={color.encre} />
            <Text style={styles.photoHint}>{t.vaultForm.addPhoto}</Text>
          </Pressable>
        )}
        {photoError ? <ErrorMessage style={styles.fieldError}>{photoError}</ErrorMessage> : null}

        <TextField
          label={t.vaultForm.titleLabel}
          value={title}
          onChangeText={changeTitle}
          maxLength={VAULT_TITLE_MAX_LENGTH}
          autoCapitalize="sentences"
          textContentType="none"
          autoComplete="off"
          returnKeyType="done"
          editable={!submitting}
          error={errorFor("title")}
          containerStyle={styles.titleField}
        />

        <ActionLines style={styles.category}>
          <ActionLine
            label={t.vaultForm.categoryLabel}
            value={category ? t.vaultLabels.categories[category] : t.vaultForm.categoryNone}
            valueChosen={category !== null}
            menu={{ actions: vaultCategoryChoices().map((choice) => ({ key: choice.value, label: choice.label, checked: choice.value === category, onPress: () => chooseCategory(choice.value) })) }}
            disabled={submitting}
            testID="categorie-de-la-piece"
          />
        </ActionLines>
        {categoryError ? <ErrorMessage style={styles.categoryError}>{categoryError}</ErrorMessage> : null}

        {formError ? <ErrorMessage style={styles.error}>{formError}</ErrorMessage> : null}

        {/* Étagères des amis (migration 0058) : la phrase suit « Montrer mon Vault à mes amis ». */}
        <Text style={styles.note}>{vaultFormNote(profile)}</Text>
        <Button label={t.vaultForm.submit} onPress={handleSubmit} loading={submitting} fullWidth style={styles.cta} />
      </ScrollView>
    </View>
  );
}

const styles = themedStyles(() => ({
  sheet: { flex: 1, backgroundColor: color.porcelaine },
  // La poignée de la feuille commune (components/sheet.tsx) : 36 × 5, même couleur, même place.
  handle: { width: size.sheetHandle.width, height: size.sheetHandle.height, borderRadius: size.sheetHandle.height / 2, backgroundColor: color.filet, alignSelf: "center", marginTop: space.sm },
  nav: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.cell, paddingTop: space.xs },
  // Les deux côtés de la même largeur : le titre tombe au milieu.
  navSide: { flex: 1, alignItems: "flex-start" },
  navTitle: { flexShrink: 1, fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre, textAlign: "center" },
  // Grand texte : le titre prend ce que « Annuler » lui laisse.
  navTitleLarge: { flex: 1, marginRight: space.sm },
  body: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  note: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.md },
  // Cadre 4:5 de l'écran de la pièce, en petit, calé sur la marge comme en
  // modification : le formulaire tient entier au-dessus du clavier.
  photo: {
    width: 160,
    borderRadius: radius.photo,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  // Sans photo : la même place, vide.
  photoEmpty: { backgroundColor: color.plinthe, gap: space.sm },
  photoEmptyHuge: { width: "100%", minHeight: 200, padding: space.page },
  photoShape: { aspectRatio: 4 / 5 },
  photoFilled: { backgroundColor: color.plinthe },
  photoPreview: { width: "100%", height: "100%" },
  photoHint: { textAlign: "center", fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  // La photo, puis « Changer la photo » à côté d'elle, en bas.
  photoRow: { flexDirection: "row", alignItems: "flex-end", gap: space.sm },
  photoRowHuge: { flexDirection: "column", alignItems: "flex-start" },
  changePhoto: { flexShrink: 1 },
  titleField: { marginTop: space.page },
  category: { marginTop: space.sm },
  // Sous la photo et sous la ligne de la catégorie, à gauche comme elles.
  fieldError: { fontSize: font.caption, lineHeight: lineHeight.caption, marginTop: space.xs },
  categoryError: { fontSize: font.caption, lineHeight: lineHeight.caption, marginTop: space.xs },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.lg },
  cta: { marginTop: space.lg },
}));
