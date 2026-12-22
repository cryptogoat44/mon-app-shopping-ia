import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { PEOPLE_TAGS_MAX, POST_PHOTOS_MAX, type PrivacyLevel, type PublicProfile, type VaultItem } from "@monapp/shared-types";
import { useAuth } from "@/lib/auth-context";
import { ApiError, addPostPhoto, createLifestylePost, fetchVault, searchUsers, sharePurchasePost } from "@/lib/api";
import { usePostExtrasStatus } from "@/lib/use-post-extras-status";
import {
  UPLOAD_IDLE,
  isRetryableUploadError,
  mergePicked,
  photoAdded,
  photoFailed,
  postCreated,
  remainingSlots,
  removePhotoAt,
  retryPhoto,
  skipPhoto,
  startUpload,
  uploadBusy,
  uploadMessage,
  type UploadState,
} from "@/lib/post-upload";
import { Avatar } from "@/components/avatar";
import { PrivateAccountNote } from "@/components/private-account-note";
import { SpotImage } from "@/components/spot-image";
import { PRIVACY_LEVELS } from "@/lib/vault-labels";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { pressedStyle, withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { getRecentlySpotted } from "@/api/client";
import type { Piece } from "@/api/types";
import { CameraIcon, CloseIcon, PlusIcon, SearchIcon } from "@/components/icons";
import { useToast } from "@/lib/toast-context";
import { useAnnounce } from "@/lib/accessibility";
import { confirmDestructive } from "@/lib/confirm";
import { loadErrorMessage } from "@/lib/load-error";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { SegmentedChoice } from "@/components/segmented-choice";
import { TextTabs } from "@/components/text-tabs";
import { Skeleton } from "@/components/skeleton";
import { TextField } from "@/components/text-field";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows } from "@/components/sheet";
import { afterForeignScreen } from "@/lib/foreign-screen";

// iPhone : pendant l'envoi (la publication, puis les photos 2 à 5), la
// feuille ne se ferme pas non plus en la glissant vers le bas, comme
// « Annuler » (vault-item/new.tsx fait de même). Deux objets fixes : les
// options de l'écran ne changent qu'au début et à la fin d'un envoi.
// Charte d'homogénéité (R6, 16 décembre 2026) : ni tant qu'une saisie est là (photos, légende, pièces, personnes, pièce
// du Vault) : « Annuler » demande d'abord.
const SHEET_OPEN = { gestureEnabled: true };
const SHEET_LOCKED = { gestureEnabled: false };

/** Une case de la bande des photos : 22 pt dessinés, 44 pt sous le doigt (R13). */
const STRIP_REMOVE_HIT_SLOP = 11;
/** Les pastilles « + Identifier… » : 32 pt dessinés + 6 au-dessus et au-dessous, 44 pt sous le doigt (R13). */
const CHIP_HIT_SLOP = { top: 6, bottom: 6 };

// Nouvelle publication. Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène,
// élégante… Je ne veux que tu rates aucun endroit ») :
// - la poignée de la feuille commune (R1) ; « Publier », le bouton principal commun, sur toute la largeur en bas du
//   formulaire, comme « Ajouter » d'une pièce du Vault (R9, R19 : sous le pouce ; il tourne sur place pendant l'envoi) ;
// - « Une photo | Une pièce de mon Vault » et « Qui peut voir » : les pastilles compactes communes (R14) ; la légende :
//   le champ commun, qui grandit avec le texte (R8) ; « Réessayer » et « Continuer sans cette photo » : les boutons
//   compacts communs ;
// - « Annuler » après une saisie demande d'abord, au centre (R3 : « Abandonner cette publication ? ») ;
// - les deux feuilles (« Identifier une pièce », « Identifier des personnes ») : la feuille type (croquis 27), titre
//   centré, lignes communes, sans « Fermer » ; pendant la lecture, des lignes-squelettes (R25) ; un échec le dit, avec
//   « Réessayer » (R16) ; la recherche de personnes a le champ des recherches (loupe, croix qui efface).
export default function NewPostScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const { showToast } = useToast();
  // Feuille quittée pendant l'envoi (retour du navigateur, sur le site) :
  // l'envoi va au bout sans elle. À la fin, un message flottant, sans
  // naviguer (on retirerait l'écran ouvert entre-temps) ; une photo manquée
  // arrête la suite, et le message le dit.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function safeBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/profile");
  }
  const [caption, setCaption] = useState("");
  const [privacy, setPrivacy] = useState<PrivacyLevel>(profile?.defaultPrivacy ?? "followers");
  // Plusieurs photos et identifications (migration 0047), seulement si le serveur sait les garder.
  const extras = usePostExtrasStatus();
  const [photos, setPhotos] = useState<string[]>([]);
  const imageUri = photos[0] ?? null;
  const [people, setPeople] = useState<PublicProfile[]>([]);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [peopleResults, setPeopleResults] = useState<PublicProfile[] | null>(null);
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [upload, setUpload] = useState<UploadState>(UPLOAD_IDLE);
  // Les photos de l'envoi en cours, figées au moment de « Publier ».
  const sending = useRef<string[]>([]);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [recentPieces, setRecentPieces] = useState<Piece[] | null>(null);
  const [piecesError, setPiecesError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Lot F : une publication « achat » se fait aussi d'ici, à partir d'une
  // pièce du Vault (auparavant seulement depuis le détail de la pièce).
  const [mode, setMode] = useState<"photo" | "vault">("photo");
  const [vaultItems, setVaultItems] = useState<VaultItem[] | null>(null);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [vaultItemId, setVaultItemId] = useState<string | null>(null);

  function loadVault() {
    setVaultError(null);
    fetchVault()
      .then((page) => setVaultItems(page.items))
      .catch(() => {
        setVaultItems(null);
        setVaultError(t.publish.vaultLoadError);
      });
  }

  function chooseMode(next: "photo" | "vault") {
    setMode(next);
    setError(null);
    if (next === "vault" && vaultItems === null) loadVault();
  }

  async function handlePickPhoto() {
    // Aucune autorisation demandée : le sélecteur ne remet que les photos choisies.
    if (extras.carousel) {
      const slots = remainingSlots(photos);
      if (slots === 0) return;
      const result = await afterForeignScreen(
        ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 0.8,
          allowsMultipleSelection: true,
          selectionLimit: slots,
          orderedSelection: true,
        })
      );
      if (result.canceled) return;
      setPhotos((current) => mergePicked(current, result.assets.map((asset) => asset.uri)));
      return;
    }
    const result = await afterForeignScreen(ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 }));
    if (result.canceled || !result.assets[0]) return;
    setPhotos([result.assets[0].uri]);
  }

  // Identifier des personnes : la recherche de membres, après une courte pause de frappe. Un échec le dit (jamais
  // « aucun profil trouvé » à la place d'une recherche ratée).
  useEffect(() => {
    if (!peopleOpen) return;
    const query = peopleQuery.trim();
    if (query.length < 2) {
      setPeopleResults(null);
      setPeopleLoading(false);
      setPeopleError(null);
      return;
    }
    let cancelled = false;
    setPeopleLoading(true);
    setPeopleError(null);
    const timer = setTimeout(() => {
      searchUsers(query)
        .then((found) => {
          if (!cancelled) setPeopleResults(found);
        })
        .catch((e) => {
          if (cancelled) return;
          setPeopleResults(null);
          setPeopleError(loadErrorMessage(e, t.peopleSearch.error));
        })
        .finally(() => {
          if (!cancelled) setPeopleLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [peopleQuery, peopleOpen]);

  function addPerson(person: PublicProfile) {
    setPeople((current) => (current.some((p) => p.id === person.id) || current.length >= PEOPLE_TAGS_MAX ? current : [...current, person]));
    setPeopleOpen(false);
    setPeopleQuery("");
    setPeopleResults(null);
  }

  function removePerson(id: string) {
    setPeople((current) => current.filter((p) => p.id !== id));
  }

  function finishPublishing() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    showToast(t.publish.published);
    setUpload(UPLOAD_IDLE);
    if (mountedRef.current) safeBack();
  }

  /** Les photos 2 à 5, l'une après l'autre ; s'arrête sur une photo manquée (l'écran propose alors la suite). */
  async function continueUpload(start: UploadState) {
    let state = start;
    while (state.step === "adding") {
      try {
        await addPostPhoto(state.postId, sending.current[state.index - 1]!);
        state = photoAdded(state);
      } catch (e) {
        state = photoFailed(state, isRetryableUploadError(e));
      }
      setUpload(state);
    }
    if (state.step === "done") finishPublishing();
    // Plus d'écran pour proposer « Réessayer » : la publication reste avec les photos déjà envoyées.
    else if (state.step === "failed" && !mountedRef.current) showToast(t.carousel.uploadStopped);
  }

  function loadRecentPieces() {
    setPiecesError(null);
    getRecentlySpotted()
      .then(setRecentPieces)
      .catch((e) => {
        setRecentPieces(null);
        setPiecesError(loadErrorMessage(e, t.publish.piecesLoadError));
      });
  }

  function openPicker() {
    setPickerOpen(true);
    if (recentPieces === null) loadRecentPieces();
  }

  function addPieceTag(piece: Piece) {
    setPieces((current) => (current.some((p) => p.id === piece.id) ? current : [...current, piece]));
    setPickerOpen(false);
  }

  function removePieceTag(id: string) {
    setPieces((current) => current.filter((p) => p.id !== id));
  }

  async function handleSubmit() {
    setError(null);
    if (mode === "vault") {
      if (!vaultItemId) {
        setError(t.publish.choosePiece);
        return;
      }
      setSubmitting(true);
      try {
        await sharePurchasePost(vaultItemId, privacy, caption.trim() || undefined);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        showToast(t.publish.published);
        if (mountedRef.current) safeBack();
      } catch (e) {
        const message = e instanceof ApiError ? e.message : t.publish.error;
        if (!mountedRef.current) showToast(message);
        else setError(message);
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (!imageUri) {
      setError(t.publish.photoRequired);
      return;
    }

    // La publication part avec la photo 1, exactement comme avant ; les
    // photos 2 à 5 lui sont ajoutées ensuite, une par une (lib/post-upload.ts).
    sending.current = extras.carousel ? photos.slice(0, POST_PHOTOS_MAX) : [imageUri];
    const creating = startUpload(sending.current.length);
    setUpload(creating);
    let postId: string;
    try {
      // Les pièces de ce picker proviennent toujours d'une recherche
      // récente (getRecentlySpotted), jamais du Vault — voir
      // docs/points-de-vigilance.md pour le sélecteur Vault, pas encore
      // ajouté à cette étape.
      const taggedPieces = pieces.map((piece) => ({ productMatchId: piece.id }));
      const peopleTags = extras.peopleTags ? people.map((person) => person.id) : [];
      postId = (await createLifestylePost({ caption: caption.trim(), imageUri, privacy, taggedPieces, peopleTags })).id;
    } catch (e) {
      const message = e instanceof ApiError ? e.message : t.publish.error;
      if (!mountedRef.current) return showToast(message);
      setUpload(UPLOAD_IDLE);
      setError(message);
      return;
    }
    const next = postCreated(creating, postId);
    setUpload(next);
    await continueUpload(next);
  }

  function retryUpload() {
    const next = retryPhoto(upload);
    setUpload(next);
    void continueUpload(next);
  }

  function skipUpload() {
    const next = skipPhoto(upload);
    setUpload(next);
    if (next.step === "done") finishPublishing();
    else void continueUpload(next);
  }

  const busy = submitting || uploadBusy(upload);
  const progress = uploadMessage(upload);
  // L'envoi des photos 2 à 5 et son échec, dits aussi sur l'iPhone (analyse VoiceOver du 16 décembre 2026).
  useAnnounce(progress);
  // Une saisie à ne pas perdre sans le demander (R3, R6).
  const dirty = photos.length > 0 || caption.trim().length > 0 || pieces.length > 0 || people.length > 0 || vaultItemId !== null;
  // Ni soi-même, ni une personne déjà choisie.
  const peopleCandidates = peopleResults?.filter((person) => person.id !== profile?.id && !people.some((chosen) => chosen.id === person.id)) ?? null;

  /** « Annuler » : rien de saisi, la feuille se ferme ; sinon, la question au centre, et seul « Abandonner » ferme. */
  function askDiscard() {
    if (!dirty) return safeBack();
    confirmDestructive({ title: t.publish.discardTitle, message: t.publish.discardLine, confirmLabel: t.publish.discard, onConfirm: safeBack });
  }

  // Android : le bouton retour pose la même question tant qu'une saisie est là (l'envoi en cours, lui, va au bout).
  const askDiscardRef = useRef(askDiscard);
  askDiscardRef.current = askDiscard;
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !dirty || busy) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        askDiscardRef.current();
        return true;
      });
      return () => subscription.remove();
    }, [dirty, busy])
  );

  return (
    <View style={styles.sheet}>
      <Stack.Screen options={busy || dirty ? SHEET_LOCKED : SHEET_OPEN} />
      <View style={styles.handle} />
      <View style={styles.nav}>
        <View style={styles.navSide}>
          <Button variant="tertiary" label={t.publish.cancel} onPress={askDiscard} disabled={busy} style={styles.cancel} />
        </View>
        <Text style={styles.navTitle} accessibilityRole="header" numberOfLines={1}>
          {t.publish.title}
        </Text>
        <View style={styles.navSide} />
      </View>

      {/* Envoi des photos 2 à 5 : l'écran reste ouvert jusqu'à la dernière (lib/post-upload.ts). */}
      {progress ? (
        <View style={styles.progress} accessibilityLiveRegion="polite" testID="envoi-photos">
          <View style={styles.progressLine}>
            {upload.step === "failed" ? null : <ActivityIndicator color={color.encre} />}
            <Text style={styles.progressText}>{progress}</Text>
          </View>
          {upload.step === "failed" ? (
            <View style={styles.progressActions}>
              {upload.retryable ? (
                <Button variant="secondary" size="compact" label={t.common.retry} onPress={retryUpload} />
              ) : null}
              <Button variant="secondary" size="compact" label={t.carousel.publishWithout} onPress={skipUpload} />
            </View>
          ) : null}
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        pointerEvents={busy ? "none" : "auto"}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        <View style={styles.modes}>
          <TextTabs
            gutter={0}
            label={t.publish.modeLabel}
            options={[
              { value: "photo", label: t.publish.modePhoto },
              { value: "vault", label: t.publish.modeVault },
            ]}
            value={mode}
            onChange={chooseMode}
          />
        </View>

        {mode === "vault" ? (
          <>
            <Text style={styles.hint}>{t.publish.vaultHint}</Text>
            {vaultError ? (
              <EmptyState variant="error" message={vaultError} onRetry={loadVault} />
            ) : vaultItems === null ? (
              // La forme de la grille à venir (R25).
              <View style={styles.vaultGrid} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {[0, 1, 2].map((index) => (
                  <Skeleton key={index} style={styles.vaultSkeleton} />
                ))}
              </View>
            ) : vaultItems.length === 0 ? (
              <Text style={styles.emptyNote}>{t.publish.vaultEmpty}</Text>
            ) : (
              <View style={styles.vaultGrid} accessibilityRole="radiogroup" accessibilityLabel={t.publish.choosePiece}>
                {vaultItems.map((item) => {
                  const chosen = vaultItemId === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      style={withPressed([styles.vaultCell, chosen ? styles.vaultCellActive : null])}
                      onPress={() => setVaultItemId(item.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: chosen }}
                      // Le site ne lit pas accessibilityState (react-native-web) : l'état coché passe par aria-checked.
                      aria-checked={chosen}
                      accessibilityLabel={item.title}
                    >
                      <View style={styles.vaultThumb}>
                        <SpotImage hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} style={styles.photoPreview} fit="cover" size="small" />
                      </View>
                      <Text style={styles.vaultTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </>
        ) : (
          <>
            <Pressable
              style={({ pressed }) => [imageUri ? styles.photoFilled : styles.photoEmpty, pressed ? pressedStyle : null]}
              onPress={handlePickPhoto}
              disabled={extras.carousel && remainingSlots(photos) === 0}
              accessibilityRole="button"
              accessibilityLabel={extras.carousel ? (imageUri ? t.carousel.addMorePhotos : t.carousel.addPhotos) : imageUri ? t.publish.changePhoto : t.publish.addPhoto}
            >
              {imageUri ? (
                <Image source={{ uri: imageUri }} style={styles.photoPreview} accessibilityLabel={t.publish.selectedPhoto} />
              ) : (
                <>
                  <CameraIcon size={30} tint={color.acier} />
                  <Text style={styles.photoLabel}>{extras.carousel ? t.carousel.addPhotos : t.publish.addPhoto}</Text>
                </>
              )}
            </Pressable>
            {/* Plusieurs photos (migration 0047) : la bande des photos choisies, dans l'ordre, chacune retirable. */}
            {extras.carousel && photos.length > 0 ? (
              <View style={styles.strip}>
                {photos.map((uri, index) => (
                  <View key={uri} style={styles.stripCell}>
                    <Image source={{ uri }} style={styles.photoPreview} accessibilityLabel={t.carousel.position(index + 1, photos.length)} />
                    <Pressable
                      style={withPressed(styles.stripRemove)}
                      onPress={() => setPhotos((current) => removePhotoAt(current, index))}
                      hitSlop={STRIP_REMOVE_HIT_SLOP}
                      accessibilityRole="button"
                      accessibilityLabel={t.carousel.removePhoto(index + 1)}
                    >
                      <CloseIcon size={12} tint={color.surImage} strokeWidth={2.4} />
                    </Pressable>
                  </View>
                ))}
                {remainingSlots(photos) > 0 ? (
                  <Pressable style={withPressed([styles.stripCell, styles.stripAdd])} onPress={handlePickPhoto} accessibilityRole="button" accessibilityLabel={t.carousel.addMorePhotos}>
                    <PlusIcon size={22} tint={color.acier} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </>
        )}

        <TextField
          label={t.publish.captionPlaceholder}
          value={caption}
          onChangeText={setCaption}
          multiline
          maxLength={280}
          autoCapitalize="sentences"
          textContentType="none"
          autoComplete="off"
          containerStyle={styles.caption}
        />

        {mode === "photo" ? (
          <>
            <Text style={styles.label}>{t.publish.piecesLabel}</Text>
            <View style={styles.tags}>
              {pieces.map((piece) => (
                <View key={piece.id} style={styles.tag}>
                  <View style={styles.tagDot} />
                  <Text style={styles.tagLabel}>{piece.name}</Text>
                  <Pressable
                    onPress={() => removePieceTag(piece.id)}
                    hitSlop={16}
                    style={withPressed(styles.tagRemove)}
                    accessibilityRole="button"
                    accessibilityLabel={t.publish.removePiece(piece.name)}
                  >
                    <CloseIcon size={12} tint={color.acier} />
                  </Pressable>
                </View>
              ))}
              <Pressable accessibilityRole="button" style={withPressed(styles.addTag)} hitSlop={CHIP_HIT_SLOP} onPress={openPicker}>
                <PlusIcon size={14} tint={color.acier} />
                <Text style={styles.addTagLabel}>{t.publish.addPiece}</Text>
              </Pressable>
            </View>
            {/* Identifier des personnes (migration 0047) : le serveur ne garde que celles qui l'acceptent et voient la publication. */}
            {extras.peopleTags ? (
              <>
                <Text style={styles.label}>{t.carousel.tagPeople}</Text>
                <View style={styles.tags}>
                  {people.map((person) => (
                    <View key={person.id} style={styles.tag}>
                      <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={20} />
                      <Text style={styles.tagLabel}>{person.displayName}</Text>
                      <Pressable onPress={() => removePerson(person.id)} hitSlop={16} style={withPressed(styles.tagRemove)} accessibilityRole="button" accessibilityLabel={t.carousel.removePerson(person.displayName)}>
                        <CloseIcon size={12} tint={color.acier} />
                      </Pressable>
                    </View>
                  ))}
                  {people.length < PEOPLE_TAGS_MAX ? (
                    <Pressable accessibilityRole="button" style={withPressed(styles.addTag)} hitSlop={CHIP_HIT_SLOP} onPress={() => setPeopleOpen(true)} testID="identifier-des-personnes">
                      <PlusIcon size={14} tint={color.acier} />
                      <Text style={styles.addTagLabel}>{t.carousel.tagPeople}</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.peopleNote}>{t.carousel.peopleNote}</Text>
              </>
            ) : null}
          </>
        ) : null}

        <Text style={styles.label}>{t.publish.visibility}</Text>
        <SegmentedChoice
          compact
          label={t.publish.visibility}
          options={PRIVACY_LEVELS.map((level) => ({ value: level, label: t.vaultLabels.privacy[level] }))}
          value={privacy}
          onChange={setPrivacy}
        />
        {/* Compte privé : « Public » ne veut alors dire que « mes abonnés ». */}
        <PrivateAccountNote style={styles.privateAccountNote} />

        {/* R28 : l'échec dit sa raison juste au-dessus de « Publier » ; rien de ce qui est saisi n'est perdu. */}
        {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
        <Button
          label={t.publish.publish}
          onPress={handleSubmit}
          loading={busy}
          disabled={mode === "photo" ? !imageUri : !vaultItemId}
          fullWidth
          style={styles.publish}
          testID="publier"
        />
      </ScrollView>

      {/* Build 11 (troisième vague, 15 décembre 2026) : les deux feuilles passent par la feuille partagée
          (components/sheet.tsx) : le voile en fondu, la feuille qui monte, glisser vers le bas pour fermer. */}
      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} style={styles.modalSheet} title={t.publish.addPiece}>
        <ScrollView style={styles.peopleList} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          {piecesError ? (
            <EmptyState variant="error" message={piecesError} onRetry={loadRecentPieces} />
          ) : recentPieces === null ? (
            <SheetSkeleton />
          ) : recentPieces.length === 0 ? (
            <Text style={styles.emptyPicker}>{t.publish.noRecentPieces}</Text>
          ) : (
            <SheetRows>
              {recentPieces.map((piece) => (
                <SheetRow
                  key={piece.id}
                  label={piece.name}
                  accessibilityLabel={piece.material ? `${piece.name}, ${piece.material}` : piece.name}
                  onPress={() => addPieceTag(piece)}
                  leading={<View style={styles.pickerDot} />}
                  trailing={piece.material ? <Text style={styles.pickerRowMaterial} numberOfLines={1}>{piece.material}</Text> : undefined}
                />
              ))}
            </SheetRows>
          )}
        </ScrollView>
      </Sheet>

      {/* Retours du build 2 : la feuille remonte au-dessus du clavier de l'iPhone (comme wish-alert-sheet.tsx) ;
          sans cela, le champ et ce qu'on y tape restaient cachés dessous (avoidKeyboard). Sur le site, une simple vue.
          Charte (R5) : le champ des recherches de l'app (plein, coins de 12, loupe, croix qui efface). */}
      <Sheet visible={peopleOpen} onClose={() => setPeopleOpen(false)} avoidKeyboard style={styles.modalSheet} title={t.carousel.tagPeople}>
        <View style={styles.searchBar}>
          <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
          <TextInput
            style={styles.searchInput}
            placeholder={t.carousel.searchPeople}
            placeholderTextColor={color.acierSurPlinthe}
            value={peopleQuery}
            onChangeText={setPeopleQuery}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            // Build 11 (revue des champs, 14 décembre 2026) : un champ de recherche, jamais la bulle « Remplir » d'iOS.
            textContentType="none"
            autoComplete="off"
            importantForAutofill="no"
            keyboardAppearance={getActiveScheme()}
            autoFocus
            accessibilityLabel={t.carousel.searchPeople}
            returnKeyType="search"
          />
          {peopleQuery.length > 0 ? (
            <Pressable onPress={() => setPeopleQuery("")} style={withPressed(styles.clear)} accessibilityRole="button" accessibilityLabel={t.wishlist.clearSearch}>
              <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
            </Pressable>
          ) : null}
        </View>
        <ScrollView style={styles.peopleList} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          {peopleError ? (
            <ErrorMessage style={styles.peopleError}>{peopleError}</ErrorMessage>
          ) : peopleLoading ? (
            <PeopleSkeleton />
          ) : peopleCandidates?.length === 0 ? (
            <Text style={styles.emptyPicker} accessibilityLiveRegion="polite">
              {t.carousel.noPeopleFound}
            </Text>
          ) : (
            peopleCandidates?.map((person) => (
              <Pressable
                accessibilityRole="button"
                key={person.id}
                style={withPressed(styles.personRow)}
                onPress={() => addPerson(person)}
                accessibilityLabel={t.carousel.addPerson(person.displayName)}
              >
                <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={48} />
                <View style={styles.personText}>
                  <Text style={styles.personName} numberOfLines={1}>
                    {person.displayName}
                  </Text>
                  <Text style={styles.personHandle} numberOfLines={1}>
                    @{person.username}
                  </Text>
                </View>
              </Pressable>
            ))
          )}
        </ScrollView>
      </Sheet>
    </View>
  );
}

/** Les lignes d'une feuille à venir (R25) : la forme des lignes communes, jamais une roue seule. */
function SheetSkeleton() {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map((index) => (
        <View key={index} style={styles.skeletonRow}>
          <Skeleton style={styles.pickerDot} />
          <Skeleton style={styles.skeletonLabel} />
        </View>
      ))}
    </View>
  );
}

/** Les profils à venir (R25) : la forme d'un résultat de la recherche du Fil. */
function PeopleSkeleton() {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1].map((index) => (
        <View key={index} style={styles.personRow}>
          <Skeleton style={styles.avatarSkeleton} />
          <View style={styles.personText}>
            <Skeleton style={styles.nameSkeleton} />
            <Skeleton style={styles.handleSkeleton} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = themedStyles(() => ({
  sheet: { flex: 1, backgroundColor: color.porcelaine },
  // La poignée de la feuille commune (components/sheet.tsx) : 36 × 5, même couleur, même place.
  handle: { width: size.sheetHandle.width, height: size.sheetHandle.height, borderRadius: size.sheetHandle.height / 2, backgroundColor: color.filet, alignSelf: "center", marginTop: space.sm },
  nav: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.sm, paddingTop: space.xs },
  // Les deux côtés de la même largeur : le titre tombe au milieu.
  navSide: { flex: 1, alignItems: "flex-start" },
  cancel: { alignSelf: "flex-start" },
  navTitle: { flexShrink: 1, fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre, textAlign: "center" },
  body: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.lg },
  modes: { marginBottom: 12 },
  hint: { fontSize: font.caption, color: color.acier, marginBottom: space.sm, lineHeight: lineHeight.caption },
  emptyNote: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginVertical: space.md },
  vaultGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  vaultCell: { width: "31.5%", borderRadius: radius.thumb, borderCurve: "continuous", borderWidth: 2, borderColor: "transparent", padding: 2 },
  vaultCellActive: { borderColor: color.vert },
  vaultThumb: { width: "100%", aspectRatio: 1, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  vaultSkeleton: { width: "31.5%", aspectRatio: 1, borderRadius: radius.thumb },
  vaultTitle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: space.xs },
  // Retours du build 3 (« tout est espacé ») : la case vide n'est plus un grand carré gris, mais une
  // case pointillée de 168 points ; avec une photo, le carré d'avant, coins doux.
  photoEmpty: { width: "100%", height: 168, borderWidth: 1, borderStyle: "dashed", borderColor: color.filet, backgroundColor: "transparent", borderRadius: radius.piece, borderCurve: "continuous", alignItems: "center", justifyContent: "center", gap: 8 },
  photoFilled: { width: "100%", aspectRatio: 1, backgroundColor: color.plinthe, borderRadius: radius.piece, borderCurve: "continuous", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  photoPreview: { width: "100%", height: "100%" },
  photoLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  caption: { marginTop: 12 },
  label: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.md, marginBottom: space.sm },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tag: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32, borderRadius: 10, borderCurve: "continuous", backgroundColor: color.pose, paddingVertical: space.xs, paddingLeft: 6, paddingRight: 10 },
  tagDot: { width: 20, height: 20, borderRadius: radius.sm, backgroundColor: color.plinthe },
  tagLabel: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  tagRemove: { marginLeft: 2 },
  // 32 pt dessinés, 44 sous le doigt (CHIP_HIT_SLOP).
  addTag: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 32, borderRadius: 10, borderCurve: "continuous", backgroundColor: color.pose, paddingVertical: space.xs, paddingHorizontal: 12 },
  addTagLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  privateAccountNote: { marginTop: space.sm },
  publish: { marginTop: space.lg },
  // Feuille « Identifier des personnes » : posée au-dessus du clavier ; sur un petit iPhone, la liste rétrécit et défile.
  modalSheet: { paddingBottom: space.md, maxHeight: "70%", flexShrink: 1 },
  peopleList: { flexShrink: 1 },
  emptyPicker: { fontSize: font.secondary, color: color.acier, textAlign: "center", padding: space.xl, lineHeight: lineHeight.secondary },
  pickerDot: { width: 40, height: 40, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe },
  pickerRowMaterial: { maxWidth: 140, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  skeletonRow: { minHeight: size.sheetRow, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.md },
  skeletonLabel: { width: "45%", height: 14 },
  // Le champ des recherches de l'app (envoyer-envie.tsx, croquis 14) : plein, coins de 12, la loupe, la croix.
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: size.touchTarget,
    marginHorizontal: space.md,
    marginBottom: space.sm,
    backgroundColor: color.plinthe,
    borderRadius: radius.field,
    borderCurve: "continuous",
    paddingLeft: 12,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: font.secondary, color: color.encre, paddingVertical: space.sm },
  clear: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  peopleError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", padding: space.md },
  // La ligne d'un résultat de la recherche du Fil (components/profile-search.tsx) : 68 pt, photo de 48, aucun filet.
  personRow: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.md },
  personText: { flex: 1, minWidth: 0, gap: 2 },
  personName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  personHandle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  avatarSkeleton: { width: 48, height: 48, borderRadius: radius.full },
  nameSkeleton: { width: "50%", height: 13, marginBottom: 6 },
  handleSkeleton: { width: "30%", height: 11 },
  // Plusieurs photos, identifications (migration 0047). L'encadré de l'envoi : surface et filet (la plinthe ne porte
  // jamais de texte).
  progress: { marginHorizontal: space.md, marginTop: space.xs, padding: space.md, borderRadius: radius.card, borderCurve: "continuous", backgroundColor: color.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: color.filet, gap: space.sm },
  progressLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  progressText: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  progressActions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  strip: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm },
  stripCell: { width: 60, height: 60, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  stripRemove: { position: "absolute", top: 2, right: 2, width: 22, height: 22, borderRadius: radius.full, backgroundColor: color.voileImage, alignItems: "center", justifyContent: "center" },
  stripAdd: { borderWidth: 1, borderColor: color.filet, borderStyle: "dashed", alignItems: "center", justifyContent: "center", backgroundColor: "transparent" },
  peopleNote: { fontSize: font.caption, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.caption },
}));
