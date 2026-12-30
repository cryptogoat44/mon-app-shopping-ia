import { useRef, useState } from "react";
import { ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { BIO_LINK_MAX_LENGTH, BIO_MAX_LENGTH, BIO_MAX_LINES, normalizeBio } from "@monapp/shared-types";
import { useAuth } from "@/lib/auth-context";
import { ApiError, updateMyProfile } from "@/lib/api";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { useToast } from "@/lib/toast-context";
import { confirmDestructive } from "@/lib/confirm";
import { useBackGesture } from "@/lib/use-back-gesture";
import { ErrorMessage } from "@/components/error-message";
import { Avatar } from "@/components/avatar";
import { AvatarPhotoFlow } from "@/components/avatar-photo-flow";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { bioCounter, bioError, nextBioInput } from "@/lib/bio-input";
import { bioLinkError, linkToSend } from "@/lib/bio-link";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";

const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

// « Modifier le profil » : la photo, le nom d'utilisateur, le nom affiché, la bio et le lien.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») :
// - la barre des écrans poussés (R11 : « ‹ » de 44 pt, le titre de la barre, un filet quand la page passe dessous) ;
// - R6 : tant que le formulaire diffère du profil enregistré, le geste de retour est coupé et « ‹ » demande d'abord
//   (alerte au centre : « Abandonner les modifications ? ») ; rien n'est perdu sans le vouloir ;
// - les champs communs (R8 : pleins, arrondis, le libellé dans le champ et lu par VoiceOver) ; « Suivant » passe au
//   champ d'après ; chaque erreur sous son champ (R28) ; le compteur de la bio sous elle ;
// - la photo : le menu d'iOS accroché à elle (R2, components/avatar-photo-flow.tsx) ;
// - « Enregistrer » : le bouton plein commun, occupé pendant l'envoi (R9, R25) ; enregistré : le petit toucher de
//   réussite, comme pour les autres enregistrements (R17).
export default function EditProfileScreen() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  // Les phrases sous un champ : alignées sur sa saisie (20 de chaque côté en plus de la marge).
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const hintWidth = contentWidth(windowWidth) - 2 * space.page;
  const { showToast } = useToast();
  const { scrolled, scrollProps } = useScrolledUnder();

  const [username, setUsername] = useState(profile?.username ?? "");
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [error, setError] = useState<string | null>(null);
  // Les erreurs d'un champ, sous lui (R28).
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const counter = bioCounter(bio);
  const bioIssue = bioError(bio);
  // Lien en bio (migration 0049) : le champ n'existe que si le serveur connaît
  // les liens (`linkUrl` dans le profil). Vérifié tout de suite avec la règle
  // du serveur, qui reste seul juge ; envoyé seulement s'il change.
  const linkShown = profile?.linkUrl !== undefined;
  const [link, setLink] = useState(profile?.linkUrl ?? "");
  const linkIssue = linkShown ? bioLinkError(link) : null;
  const blocked = bioIssue !== null || linkIssue !== null;
  const displayNameRef = useRef<TextInput>(null);
  const bioRef = useRef<TextInput>(null);
  const linkRef = useRef<TextInput>(null);

  // Le formulaire diffère-t-il du profil enregistré ? (R6 : revenir le perdrait.)
  const dirty =
    username !== (profile?.username ?? "") ||
    displayName !== (profile?.displayName ?? "") ||
    bio !== (profile?.bio ?? "") ||
    (linkShown && link !== (profile?.linkUrl ?? ""));
  useBackGesture(!dirty && !submitting);
  const saveDisabled = !username || !displayName || blocked;

  function safeBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/profile");
  }

  /** « ‹ » : avec des modifications, l'alerte au centre d'abord ; seul « Abandonner » revient sans enregistrer. */
  function handleBack() {
    if (!dirty || submitting) {
      if (!submitting) safeBack();
      return;
    }
    confirmDestructive({ title: t.editProfile.discardTitle, message: t.editProfile.discardLine, confirmLabel: t.editProfile.discard, onConfirm: safeBack });
  }

  async function handleSubmit() {
    setError(null);
    setUsernameError(null);
    setDisplayNameError(null);

    const normalizedUsername = username.trim().toLowerCase();
    if (!USERNAME_REGEX.test(normalizedUsername)) {
      setUsernameError(t.editProfile.usernameError);
      return;
    }
    if (!displayName.trim()) {
      setDisplayNameError(t.editProfile.displayNameError);
      return;
    }
    if (bioIssue) {
      setError(bioIssue);
      return;
    }
    if (linkIssue) {
      setError(linkIssue);
      return;
    }

    setSubmitting(true);
    const linkUrl = linkToSend(profile?.linkUrl, link);
    const changes = {
      username: normalizedUsername,
      displayName: displayName.trim(),
      bio: normalizeBio(bio),
      ...(linkUrl !== undefined ? { linkUrl } : {}),
    };
    try {
      await updateMyProfile(changes);
      await refreshProfile();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.editProfile.saved);
      safeBack();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setUsernameError(t.editProfile.usernameTaken);
      } else {
        setError(e instanceof ApiError ? e.message : t.editProfile.saveError);
      }
    }
    // Plus de `finally` (le compilateur React ne sait pas le lire) ; l'erreur ne relance rien, rendu aux mêmes moments.
    setSubmitting(false);
  }

  return (
    <SafeAreaView style={styles.screen}>
      <PushedHeader onBack={handleBack} title={t.editProfile.title} scrolled={scrolled} />
      <View style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          {...scrollProps}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}

          <AvatarPhotoFlow label={t.profile.changeAvatar}>
            <View style={styles.photoRow}>
              <Avatar uri={profile?.avatarUrl} userId={profile?.id ?? ""} displayName={displayName || profile?.displayName} username={username} size={72} />
              <Text style={styles.photoLinkLabel}>{profile?.avatarUrl ? t.editProfile.changePhoto : t.editProfile.addPhoto}</Text>
            </View>
          </AvatarPhotoFlow>

          <TextField
            label={t.editProfile.username}
            labelAbove
            autoCapitalize="none"
            autoCorrect={false}
            // Build 11 (revue des champs, 14 décembre 2026) : le pseudo n'a que des lettres sans accent, des chiffres et
            // « _ » (clavier ASCII, sans émojis) ; il est public : l'iPhone n'y propose ni l'adresse e-mail enregistrée
            // avec le mot de passe, ni une fiche de contact.
            keyboardType="ascii-capable"
            textContentType="none"
            autoComplete="off"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => displayNameRef.current?.focus()}
            value={username}
            onChangeText={(value) => {
              setUsername(value);
              setUsernameError(null);
            }}
            maxLength={20}
            error={usernameError}
            containerStyle={styles.field}
          />
          <TextField
            label={t.editProfile.displayName}
            labelAbove
            inputRef={displayNameRef}
            autoCapitalize="words"
            // Un nom de personne : l'iPhone peut proposer le sien (sa fiche de contact).
            textContentType="name"
            autoComplete="name"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => bioRef.current?.focus()}
            value={displayName}
            onChangeText={(value) => {
              setDisplayName(value);
              setDisplayNameError(null);
            }}
            maxLength={60}
            error={displayNameError}
            containerStyle={styles.field}
          />
          <TextField
            label={t.editProfile.bio}
            labelAbove
            inputRef={bioRef}
            value={bio}
            onChangeText={(typed) => setBio((previous) => nextBioInput(previous, typed))}
            maxLength={Math.max(BIO_MAX_LENGTH, bio.length)}
            multiline
            autoCapitalize="sentences"
            accessibilityHint={t.editProfile.bioHint(BIO_MAX_LENGTH, BIO_MAX_LINES)}
            error={bioIssue}
          />
          {/* Sous la bio : la règle (tant qu'elle passe), puis le compteur, à droite. */}
          <View style={[styles.underBio, fontScale > 1.6 ? styles.underBioLarge : null]}>
            {bioIssue ? <View style={styles.flex} /> : <Text style={[styles.hint, fontScale > 1.6 ? styles.hintLarge : null]} maxFontSizeMultiplier={wordSafeMaxScale(t.editProfile.bioHint(BIO_MAX_LENGTH, BIO_MAX_LINES), font.caption, hintWidth)}>{t.editProfile.bioHint(BIO_MAX_LENGTH, BIO_MAX_LINES)}</Text>}
            <Text style={[styles.counter, counter.over ? styles.counterOver : null, fontScale > 1.6 ? styles.counterLarge : null]} accessibilityLabel={counter.label} accessibilityLiveRegion="polite" testID="compteur-bio">
              {counter.text}
            </Text>
          </View>
          {linkShown ? (
            <View style={styles.field}>
              <TextField
                label={t.profilePins.linkLabel}
                labelAbove
                inputRef={linkRef}
                value={link}
                onChangeText={setLink}
                keyboardType="url"
                inputMode="url"
                textContentType="URL"
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                maxLength={BIO_LINK_MAX_LENGTH + 20}
                accessibilityHint={t.profilePins.linkHelp}
                returnKeyType="done"
                onSubmitEditing={() => {
                  if (!saveDisabled && !submitting) void handleSubmit();
                }}
                error={linkIssue}
                testID="champ-lien"
              />
              {linkIssue ? null : <Text style={styles.hint} maxFontSizeMultiplier={wordSafeMaxScale(t.profilePins.linkHelp, font.caption, hintWidth)}>{t.profilePins.linkHelp}</Text>}
            </View>
          ) : null}

          {/* Occupé : la roue à la place du libellé ; VoiceOver lit « Enregistrement… ». */}
          <Button
            fullWidth
            label={t.editProfile.save}
            accessibilityLabel={submitting ? t.editProfile.saving : undefined}
            loading={submitting}
            disabled={saveDisabled}
            onPress={handleSubmit}
            style={styles.cta}
          />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  flex: { flex: 1 },
  // R19 : 16 pt de marge sur les côtés, comme les autres écrans poussés ; la largeur du contenu gardée sur le site.
  content: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.danger, marginBottom: space.md },
  // Version 6 : 20 entre deux champs, chacun sous son libellé.
  field: { marginBottom: space.page },
  hint: { flex: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs, paddingHorizontal: space.page },
  underBio: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, marginBottom: space.page },
  // Grand texte : le compteur sous la règle, chacun sur toute la largeur.
  hintLarge: { flexGrow: 0, flexShrink: 0, flexBasis: "auto" },
  underBioLarge: { flexDirection: "column", gap: 0 },
  counter: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontVariant: ["tabular-nums"], marginTop: space.xs, paddingRight: space.page },
  counterLarge: { paddingLeft: space.page },
  counterOver: { color: color.erreur, fontWeight: weight.semibold },
  // La photo et « Changer la photo » : un seul déclencheur, celui du menu de la photo.
  photoRow: { flexDirection: "row", alignItems: "center", gap: space.md, marginBottom: space.lg, minHeight: 72 },
  photoLinkLabel: { ...lienSouligne, fontSize: font.button, lineHeight: lineHeight.button, color: color.vert, fontWeight: weight.semibold, alignSelf: "center" },
  cta: { marginTop: space.sm },
}));
