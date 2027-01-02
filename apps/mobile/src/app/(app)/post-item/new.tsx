import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, BackHandler, Image, Keyboard, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { PEOPLE_TAGS_MAX, POST_PHOTOS_MAX, type PrivacyLevel, type PublicProfile, type VaultItem } from "@monapp/shared-types";
import { useAuth } from "@/lib/auth-context";
import { ApiError, addPostPhoto, createLifestylePost, fetchVault, searchUsers, sharePurchasePost } from "@/lib/api";
import { usePostExtrasStatus } from "@/lib/use-post-extras-status";
import { UPLOAD_IDLE, isRetryableUploadError, mergePicked, photoAdded, photoFailed, postCreated, remainingSlots, removePhotoAt, retryPhoto, skipPhoto, startUpload, uploadBusy, uploadMessage, type UploadState } from "@/lib/post-upload";
import { Avatar } from "@/components/avatar";
import { PERSON_ROW, PersonLine, PersonLineSkeleton } from "@/components/person-line";
import { PrivateAccountNote } from "@/components/private-account-note";
import { SpotImage } from "@/components/spot-image";
import { PRIVACY_LEVELS } from "@/lib/vault-labels";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { getRecentlySpotted } from "@/api/client";
import type { Piece } from "@/api/types";
import { CameraIcon, CloseIcon, PlusIcon, iconEdge } from "@/components/icons";
import { useToast } from "@/lib/toast-context";
import { useStableHandlers } from "@/lib/use-stable-handlers";
import { useAnnounce } from "@/lib/accessibility";
import { confirmDestructive } from "@/lib/confirm";
import { loadErrorMessage } from "@/lib/load-error";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { ActionLine, ActionLines } from "@/components/action-line";
import { FadeInImage } from "@/components/fade-in-image";
import { PhotoEdge } from "@/components/photo-edge";
import { BAR_TEXT_MAX_SCALE, HeaderButton } from "@/components/screen-header";
import { pressOnce } from "@/lib/press-lock";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { TextTabs } from "@/components/text-tabs";
import { Skeleton } from "@/components/skeleton";
import { VerifiedMark } from "@/components/verified-mark";
import { TextField } from "@/components/text-field";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows } from "@/components/sheet";
import { afterForeignScreen } from "@/lib/foreign-screen";
import { SearchField } from "@/components/search-field";

// iPhone : pendant l'envoi (la publication, puis les photos 2 à 5), la
// feuille ne se ferme pas non plus en la glissant vers le bas, comme
// « Annuler » (vault-item/new.tsx fait de même). Deux objets fixes : les
// options de l'écran ne changent qu'au début et à la fin d'un envoi.
// Charte d'homogénéité (R6, 16 décembre 2026) : ni tant qu'une saisie est là (photos, légende, pièces, personnes, pièce
// du Vault) : « Annuler » demande d'abord.
const SHEET_OPEN = { gestureEnabled: true };
const SHEET_LOCKED = { gestureEnabled: false };

/** « Retirer » une photo : 28 pt dessinés, 44 pt sous le doigt (R13). */
const REMOVE_HIT_SLOP = 8;
/** L'écart entre deux photos choisies, et la part de la largeur que prend chacune : la suivante dépasse à droite. */
const PHOTOS_GAP = space.sm;
const PHOTO_SHARE = 0.7;

// Nouvelle publication. Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène,
// élégante… Je ne veux que tu rates aucun endroit ») :
// - la poignée de la feuille commune (R1) ; « Publier », le bouton principal commun, sur toute la largeur en bas du
//   formulaire, comme « Ajouter » d'une pièce du Vault (R9, R19 : sous le pouce ; il tourne sur place pendant l'envoi) ;
// - Version 6 : « Une photo | Une pièce de mes achats » en onglets ; les photos choisies en 4:5, côte à côte, chacune
//   retirable, puis « Ajouter » ; identifier et « Qui peut voir » en lignes communes (components/action-line.tsx), la
//   visibilité dans un menu ; la légende : le champ commun, qui grandit avec le texte (R8) ; « Réessayer » et « Continuer sans cette photo » : les boutons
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
  // `achat` : la pièce vient d'être achetée (la fête, components/purchase-party.tsx) ; elle est déjà choisie, et rien n'est
  // publié sans « Publier ».
  const { achat: bought } = useLocalSearchParams<{ achat?: string }>();
  const [mode, setMode] = useState<"photo" | "vault">(bought ? "vault" : "photo");
  const [vaultItems, setVaultItems] = useState<VaultItem[] | null>(null);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [vaultItemId, setVaultItemId] = useState<string | null>(bought ?? null);

  function loadVault() {
    setVaultError(null);
    fetchVault()
      .then((page) => setVaultItems(page.items))
      .catch(() => {
        setVaultItems(null);
        setVaultError(t.publish.vaultLoadError);
      });
  }

  useEffect(() => {
    if (bought) loadVault();
  }, [bought]);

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
    // La légende en cours d'écriture : son clavier couvrirait la feuille (elle n'a pas de champ, elle se pose en bas).
    Keyboard.dismiss();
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
      const words = caption.trim() || undefined;
      try {
        await sharePurchasePost(vaultItemId, privacy, words);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        showToast(t.publish.published);
        if (mountedRef.current) safeBack();
      } catch (e) {
        const message = e instanceof ApiError ? e.message : t.publish.error;
        if (!mountedRef.current) showToast(message);
        else setError(message);
      }
      // Plus de `finally` (le compilateur React ne sait pas le lire) ; l'erreur ne relance rien, rendu aux mêmes moments.
      setSubmitting(false);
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
    // Les pièces de ce picker proviennent toujours d'une recherche
    // récente (getRecentlySpotted), jamais du Vault — voir
    // docs/points-de-vigilance.md pour le sélecteur Vault, pas encore
    // ajouté à cette étape.
    const taggedPieces = pieces.map((piece) => ({ productMatchId: piece.id }));
    const peopleTags = extras.peopleTags ? people.map((person) => person.id) : [];
    try {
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

  const { width: windowWidth, fontScale } = useWindowDimensions();
  // Grand texte : le titre prend ce que « Annuler » lui laisse, au lieu d'être coupé.
  const largeText = fontScale > 1.15;
  // Très grand texte : deux pièces par rangée au lieu de trois.
  const vaultLarge = fontScale > 1.6;
  const room = contentWidth(windowWidth);
  const photoWidth = Math.round(room * PHOTO_SHARE);
  const busy = submitting || uploadBusy(upload);
  const progress = uploadMessage(upload);
  // L'envoi des photos 2 à 5 et son échec, dits aussi sur l'iPhone (analyse VoiceOver du 16 décembre 2026).
  useAnnounce(progress);
  // Une saisie à ne pas perdre sans le demander (R3, R6).
  const dirty = photos.length > 0 || caption.trim().length > 0 || pieces.length > 0 || people.length > 0 || vaultItemId !== (bought ?? null);
  // Ni soi-même, ni une personne déjà choisie.
  const peopleCandidates = peopleResults?.filter((person) => person.id !== profile?.id && !people.some((chosen) => chosen.id === person.id)) ?? null;

  /** « Annuler » : rien de saisi, la feuille se ferme ; sinon, la question au centre, et seul « Abandonner » ferme. */
  function askDiscard() {
    if (!dirty) return safeBack();
    confirmDestructive({ title: t.publish.discardTitle, message: t.publish.discardLine, confirmLabel: t.publish.discard, onConfirm: safeBack });
  }

  // Deux touchers rapides sur « Annuler » ne ferment qu'une fois.
  const cancelLock = useRef(false);

  // Android : le bouton retour pose la même question tant qu'une saisie est là (l'envoi en cours, lui, va au bout).
  const latest = useStableHandlers({ askDiscard });
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !dirty || busy) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        latest.askDiscard();
        return true;
      });
      return () => subscription.remove();
    }, [dirty, busy, latest])
  );

  return (
    <View style={styles.sheet}>
      <Stack.Screen options={busy || dirty ? SHEET_LOCKED : SHEET_OPEN} />
      <View style={styles.handle} />
      <View style={styles.nav}>
        <View style={largeText ? null : styles.navSide}>
          <HeaderButton label={t.publish.cancel} onPress={() => void pressOnce(cancelLock, askDiscard, () => {})} disabled={busy} />
        </View>
        <Text style={[styles.navTitle, largeText ? styles.navTitleLarge : null]} accessibilityRole="header" numberOfLines={largeText ? 2 : 1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
          {t.publish.title}
        </Text>
        {largeText ? null : <View style={styles.navSide} />}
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
                      style={withPressed([styles.vaultCell, vaultLarge ? styles.vaultCellLarge : null])}
                      onPress={() => setVaultItemId(item.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: chosen }}
                      // Le site ne lit pas accessibilityState (react-native-web) : l'état coché passe par aria-checked.
                      aria-checked={chosen}
                      accessibilityLabel={[item.title, item.verified ? t.profile.verified : null].filter(Boolean).join(", ")}
                    >
                      <View style={styles.vaultThumb}>
                        <SpotImage hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} style={styles.photoPreview} fit="cover" size="small" />
                        <PhotoEdge corner={radius.tileSmall} />
                        {item.verified ? <VerifiedMark /> : null}
                        {chosen ? <View pointerEvents="none" style={styles.vaultChosen} /> : null}
                      </View>
                      <Text style={[styles.vaultTitle, chosen ? styles.vaultTitleChosen : null]} numberOfLines={vaultLarge ? undefined : 2} maxFontSizeMultiplier={wordSafeMaxScale(item.title, font.caption, room * (vaultLarge ? 0.48 : 0.32))}>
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
            {photos.length === 0 ? (
              <Pressable
                style={withPressed(styles.photoEmpty)}
                onPress={handlePickPhoto}
                accessibilityRole="button"
                accessibilityLabel={extras.carousel ? t.carousel.addPhotos : t.publish.addPhoto}
              >
                <CameraIcon size={24} tint={color.encre} />
                <Text style={styles.photoLabel}>{extras.carousel ? t.carousel.addPhotos : t.publish.addPhoto}</Text>
              </Pressable>
            ) : extras.carousel ? (
              // Plusieurs photos (migration 0047) : dans l'ordre, chacune retirable, puis la case qui en ajoute.
              <ScrollView horizontal showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} style={styles.photos} contentContainerStyle={styles.photosContent} keyboardShouldPersistTaps="handled">
                {photos.map((uri, index) => (
                  <View key={uri} style={[styles.photo, { width: photoWidth }]}>
                    <Image source={{ uri }} style={styles.photoPreview} accessibilityLabel={t.carousel.position(index + 1, photos.length)} />
                    <PhotoEdge corner={radius.photo} />
                    <Pressable
                      style={withPressed(styles.photoRemove)}
                      onPress={() => setPhotos((current) => removePhotoAt(current, index))}
                      hitSlop={REMOVE_HIT_SLOP}
                      accessibilityRole="button"
                      accessibilityLabel={t.carousel.removePhoto(index + 1)}
                    >
                      <CloseIcon size={14} tint={color.surImage} />
                    </Pressable>
                  </View>
                ))}
                {remainingSlots(photos) > 0 ? (
                  <Pressable style={withPressed([styles.photoAdd, { width: room - photoWidth - PHOTOS_GAP }])} onPress={handlePickPhoto} accessibilityRole="button" accessibilityLabel={t.carousel.addMorePhotos}>
                    <PlusIcon size={24} tint={color.encre} />
                  </Pressable>
                ) : null}
              </ScrollView>
            ) : (
              <>
                <Pressable style={withPressed([styles.photo, { width: photoWidth }])} onPress={handlePickPhoto} accessibilityRole="button" accessibilityLabel={t.publish.changePhoto}>
                  <Image source={{ uri: imageUri! }} style={styles.photoPreview} accessibilityLabel={t.publish.selectedPhoto} />
                  <PhotoEdge corner={radius.photo} />
                </Pressable>
                <Button variant="tertiary" label={t.publish.changePhoto} onPress={handlePickPhoto} style={styles.changePhoto} />
              </>
            )}
          </>
        )}

        <TextField
          label={t.publish.captionPlaceholder}
          value={caption}
          onChangeText={setCaption}
          multiline
          // Version 6 : le texte posé sur la page ; la photo est le seul bloc. Le site part de deux lignes : une seule.
          bare
          {...(Platform.OS === "web" ? { rows: 1 } : null)}
          maxLength={280}
          autoCapitalize="sentences"
          textContentType="none"
          autoComplete="off"
        />

        <ActionLines style={styles.lines}>
          {mode === "photo" ? (
            <>
              <ActionLine label={t.publish.addPiece} onPress={openPicker} testID="identifier-une-piece" />
              {pieces.length > 0 ? (
                <View style={styles.chosenList}>
                  {pieces.map((piece) => (
                    <Chosen
                      key={piece.id}
                      name={piece.name}
                      leading={<FadeInImage source={{ uri: piece.imageUrl }} corner="vignette" style={styles.thumb} />}
                      removeLabel={t.publish.removePiece(piece.name)}
                      onRemove={() => removePieceTag(piece.id)}
                    />
                  ))}
                </View>
              ) : null}
            </>
          ) : null}
          {/* Identifier des personnes (migration 0047) : le serveur ne garde que celles qui l'acceptent et voient la publication. */}
          {mode === "photo" && extras.peopleTags ? (
            <>
              <ActionLine label={t.carousel.tagPeople} detail={t.carousel.peopleNote} onPress={() => setPeopleOpen(true)} disabled={people.length >= PEOPLE_TAGS_MAX} testID="identifier-des-personnes" />
              {people.length > 0 ? (
                <View style={styles.chosenList}>
                  {people.map((person) => (
                    <Chosen
                      key={person.id}
                      name={person.displayName}
                      leading={<Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={40} />}
                      removeLabel={t.carousel.removePerson(person.displayName)}
                      onRemove={() => removePerson(person.id)}
                    />
                  ))}
                </View>
              ) : null}
            </>
          ) : null}
          <ActionLine
            label={t.publish.visibility}
            value={t.vaultLabels.privacy[privacy]}
            menu={{ title: t.publish.visibility, actions: PRIVACY_LEVELS.map((level) => ({ key: level, label: t.vaultLabels.privacy[level], checked: level === privacy, onPress: () => setPrivacy(level) })) }}
            testID="visibilite-publication"
          />
        </ActionLines>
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
                  detail={piece.material ?? undefined}
                  onPress={() => addPieceTag(piece)}
                  leading={<FadeInImage source={{ uri: piece.imageUrl }} corner="vignette" style={styles.thumb} />}
                />
              ))}
            </SheetRows>
          )}
        </ScrollView>
      </Sheet>

      {/* Retours du build 2 : la feuille remonte au-dessus du clavier de l'iPhone (comme wish-alert-sheet.tsx) ;
          sans cela, le champ et ce qu'on y tape restaient cachés dessous (avoidKeyboard). Sur le site, une simple vue.
          Charte (R5) : le champ des recherches de l'app (components/search-field.tsx). */}
      <Sheet visible={peopleOpen} onClose={() => setPeopleOpen(false)} avoidKeyboard style={vaultLarge ? styles.peopleSheetLarge : styles.modalSheet} title={t.carousel.tagPeople}>
        <SearchField
          value={peopleQuery}
          onChangeText={setPeopleQuery}
          placeholder={t.carousel.searchPeople}
          placeholderShort={t.messages.search}
          accessibilityLabel={t.carousel.searchPeople}
          autoFocus
          style={styles.searchField}
        />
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
                <PersonLine person={person} />
              </Pressable>
            ))
          )}
        </ScrollView>
      </Sheet>
    </View>
  );
}

/** Une pièce ou une personne identifiée : sa photo, son nom, la croix qui la retire. */
function Chosen({ leading, name, removeLabel, onRemove }: { leading: ReactNode; name: string; removeLabel: string; onRemove: () => void }) {
  const { width, fontScale } = useWindowDimensions();
  return (
    <View style={styles.chosen}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {leading}
      </View>
      <Text style={styles.chosenName} numberOfLines={fontScale > 1.6 ? undefined : 2} maxFontSizeMultiplier={wordSafeMaxScale(name, font.secondary, contentWidth(width) - 40 - size.touchTarget - 2 * space.cell)}>
        {name}
      </Text>
      <Pressable onPress={onRemove} style={withPressed(styles.chosenRemove)} accessibilityRole="button" accessibilityLabel={removeLabel}>
        <CloseIcon size={16} tint={color.acier} />
      </Pressable>
    </View>
  );
}

/** Les lignes d'une feuille à venir (R25) : la forme des lignes communes, jamais une roue seule. */
function SheetSkeleton() {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map((index) => (
        <View key={index} style={styles.skeletonRow}>
          <Skeleton style={styles.thumb} />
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
          <PersonLineSkeleton />
        </View>
      ))}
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
  navTitleLarge: { flex: 1, marginRight: space.sm },
  body: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.lg },
  modes: { marginBottom: space.md },
  hint: { fontSize: font.caption, color: color.acier, marginBottom: space.md, lineHeight: lineHeight.caption },
  emptyNote: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginVertical: space.md },
  // Trois cases par rangée, 6 d'écart, en 4:5 (la grille du profil) ; la pièce choisie : un trait sur sa photo, son nom en gras.
  vaultGrid: { flexDirection: "row", flexWrap: "wrap", columnGap: "1.7%", rowGap: space.md },
  vaultCell: { width: "32.2%" },
  vaultCellLarge: { width: "49.1%" },
  vaultThumb: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  vaultChosen: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.tileSmall, borderCurve: "continuous", borderWidth: 3, borderColor: color.encre },
  vaultSkeleton: { width: "32.2%", aspectRatio: 4 / 5, borderRadius: radius.tileSmall },
  vaultTitle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: space.xs },
  vaultTitleChosen: { fontWeight: weight.semibold },
  // Retours du build 3 (« tout est espacé ») : la place vide reste basse, 168 points.
  photoEmpty: { width: "100%", minHeight: 168, backgroundColor: color.plinthe, borderRadius: radius.photo, borderCurve: "continuous", alignItems: "center", justifyContent: "center", gap: space.sm, padding: space.md },
  // Les photos passent sous les marges en défilant.
  photos: { marginHorizontal: -space.page, flexGrow: 0 },
  photosContent: { paddingHorizontal: space.page, gap: PHOTOS_GAP },
  photo: { aspectRatio: 1, backgroundColor: color.plinthe, borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },
  photoRemove: { position: "absolute", top: space.sm, right: space.sm, width: 28, height: 28, borderRadius: radius.full, backgroundColor: color.voileImage, alignItems: "center", justifyContent: "center" },
  photoAdd: { borderRadius: radius.photo, borderCurve: "continuous", backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  changePhoto: { alignSelf: "flex-start", marginLeft: -space.sm },
  photoPreview: { width: "100%", height: "100%" },
  photoLabel: { textAlign: "center", fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  lines: { marginTop: space.sm },
  chosenList: { paddingBottom: space.sm },
  chosen: { minHeight: size.settingsRow, flexDirection: "row", alignItems: "center", gap: space.cell },
  chosenName: { flex: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  // La croix de 16 finit sur la marge ; 44 pt sous le doigt.
  chosenRemove: { width: size.touchTarget, height: size.touchTarget, marginRight: -iconEdge("close", 16), alignItems: "flex-end", justifyContent: "center" },
  thumb: { width: 40, height: 40, borderRadius: radius.vignette },
  privateAccountNote: { marginTop: space.sm },
  publish: { marginTop: space.lg },
  // Feuille « Identifier des personnes » : posée au-dessus du clavier ; sur un petit iPhone, la liste rétrécit et défile.
  modalSheet: { paddingBottom: space.md, maxHeight: "70%", flexShrink: 1 },
  // Très grand texte : le titre prend trois lignes ; toute la place au-dessus du clavier, pour que le champ reste visible.
  peopleSheetLarge: { paddingBottom: space.md, maxHeight: "100%", flexShrink: 1 },
  peopleList: { flexShrink: 1 },
  emptyPicker: { fontSize: font.secondary, color: color.acier, textAlign: "center", padding: space.xl, lineHeight: lineHeight.secondary },
  skeletonRow: { minHeight: size.sheetRow, flexDirection: "row", alignItems: "center", gap: space.cell, paddingHorizontal: space.page },
  skeletonLabel: { width: "45%", height: 14 },
  // Le champ des recherches de l'app (components/search-field.tsx).
  searchField: { marginHorizontal: space.page, marginBottom: space.sm },
  peopleError: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", padding: space.md },
  // La ligne commune (components/person-line.tsx).
  personRow: { ...PERSON_ROW, paddingHorizontal: space.page },
  // L'envoi des photos 2 à 5 : une ligne, sans cadre.
  progress: { paddingHorizontal: space.page, paddingVertical: space.sm, gap: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  progressLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  progressText: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  progressActions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
}));
