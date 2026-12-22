import { useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Link, useRouter } from "expo-router";
import { LinkPressable } from "@/components/link-pressable";
import { useAuth } from "@/lib/auth-context";
import { confirmDestructive } from "@/lib/confirm";
import { ApiError, acceptConsents, recordAnalyticsChoice, updateMyProfile } from "@/lib/api";
import { forgetSignupConsents, hasSignupConsents, signupAnalyticsChoice } from "@/lib/signup-consents";
import { setAnalyticsUser, track } from "@/lib/analytics";
import { getActiveLocale, t } from "@/i18n";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { ErrorMessage } from "@/components/error-message";
import { CHECKBOX_SIZE, CheckboxRow } from "@/components/checkbox-row";
import { AuthScreen } from "@/components/auth-form";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/button";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { themedStyles } from "@/theme/themed-styles";
import { takeSignupFromLook } from "@/lib/look-page";
import { displayNameAfterUsername, missingFieldsText, missingProfileFields } from "@/lib/signup-help";
import { suggestUsername } from "@/lib/username-suggestion";
import { usePendingSharedItem } from "@/lib/use-shared-item";

const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

// « Dernière étape » : le nom d'utilisateur et le nom affiché, après la création du compte.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») :
// - la page des écrans de connexion (components/auth-form.tsx, croquis 9 et 13) : le contenu en haut dès la première
//   image, rien ne saute quand le clavier s'ouvre (avant : centré, tout remontait) ;
// - les champs communs (R8 : pleins, arrondis, le libellé dans le champ et lu par VoiceOver) ; « Suivant » passe au nom
//   affiché, qui envoie ; une erreur se dit sous son champ (R28) ;
// - « Continuer », le bouton plein commun (R9) ;
// - plus d'impasse (R18) : « Se déconnecter » en bas, après l'alerte au centre (R3), pour un compte qui ne veut pas
//   finir maintenant ; et « Aide » à côté (« Aide et contact », ouverte sans profil complet : on peut y écrire à
//   l'équipe, y compris pour supprimer le compte). Analyse « parcours » du 16 décembre 2026 : c'était le seul écran
//   sans sortie ;
// - la règle du nom d'utilisateur dès le départ, sous son champ (« Visible par tous »), et ce qui manque encore sous
//   « Continuer » grisé, comme à l'inscription (R28 ; analyse « premier lancement » du 16 décembre 2026).
export default function CompleteProfileScreen() {
  const router = useRouter();
  const { session, profile, refreshProfile, signOut } = useAuth();
  // Un partage reçu avant le compte attend Spotter : on le rappelle ici, il s'ouvrira juste après (analyse « premier
  // lancement » du 16 décembre 2026 ; un partage refusé, lui, n'attend rien).
  const pendingShared = usePendingSharedItem();
  const sharedWaiting = pendingShared !== null && pendingShared.kind !== "refused";
  // Cases déjà cochées à l'inscription, dans cette session : on ne les
  // redemande pas. Sinon (compte créé ailleurs, autre appareil, page
  // rechargée…), elles sont affichées et obligatoires.
  const [needsConsents] = useState(() => !hasSignupConsents(session?.user.email));
  const [ageChecked, setAgeChecked] = useState(false);
  const [documentsChecked, setDocumentsChecked] = useState(false);
  // Facultatif : choix de l'inscription si elle vient d'avoir lieu, sinon décoché.
  const [analyticsChecked, setAnalyticsChecked] = useState(() => signupAnalyticsChoice(session?.user.email));
  const consentsMissing = needsConsents && (!ageChecked || !documentsChecked);
  // Croquis 31 (validé par le fondateur le 16 décembre 2026) : un nom d'utilisateur proposé à partir de l'e-mail
  // (lib/username-suggestion.ts), que le membre peut changer ; le nom affiché le suit comme s'il l'avait tapé (sauf un
  // nom affiché déjà là). Rien de proposé (e-mail qui ne donne pas un nom valable, adresse masquée d'Apple) : vide.
  const [suggested] = useState(() => suggestUsername(session?.user.email));
  const [username, setUsername] = useState(suggested ?? "");
  const [displayName, setDisplayName] = useState(profile?.displayName || (suggested ?? ""));
  // Lot « simplicité » : le nom affiché suit le nom d'utilisateur, tant que le membre n'y a pas touché.
  const [displayNameTouched, setDisplayNameTouched] = useState(() => Boolean(profile?.displayName));
  const [error, setError] = useState<string | null>(null);
  // Les erreurs d'un champ, sous lui (R28).
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const displayNameRef = useRef<TextInput>(null);
  const ctaDisabled = submitting || !username || !displayName || consentsMissing;
  // Ce qui manque encore, dit sous « Continuer » tant qu'il est grisé (et lu par VoiceOver sur le bouton).
  const missingText = missingFieldsText(missingProfileFields({ username, displayName, needsConsents, ageChecked, consentChecked: documentsChecked }));

  function askSignOut() {
    confirmDestructive({
      title: t.settings.signOutConfirm,
      confirmLabel: t.settings.signOut,
      onConfirm: () => {
        setSigningOut(true);
        void signOut().finally(() => setSigningOut(false));
      },
    });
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
    if (needsConsents && !ageChecked) {
      setError(t.auth.signUp.ageRequired);
      return;
    }
    if (needsConsents && !documentsChecked) {
      setError(t.auth.signUp.consentRequired);
      return;
    }

    setSubmitting(true);
    try {
      // Consentements (cases de l'inscription dans cette session, ou cases
      // de cet écran) enregistrés ici, premier moment où une session existe,
      // AVANT d'ouvrir l'app : sans preuve enregistrée (avec la version
      // acceptée), pas d'accès (audit Lot Q, PRO-04).
      await acceptConsents(["terms", "privacy_policy", "age_declaration"]);
      // Choix « statistiques d'usage » toujours enregistré (accord ou refus) :
      // la demande discrète ne sera donc jamais montrée à ce compte.
      await recordAnalyticsChoice(analyticsChecked);
      forgetSignupConsents();
      await updateMyProfile({ username: normalizedUsername, displayName: displayName.trim() });
      if (session?.user.id) {
        setAnalyticsUser(session.user.id, analyticsChecked);
        track("signup_completed", { locale: getActiveLocale() });
        // Inscription partie de « Trouver la mienne » (page look) dans cette session de l'onglet.
        if (takeSignupFromLook()) track("look_signup", {});
      }
      await refreshProfile();
      // Le layout racine redirige automatiquement vers (app) une fois le profil complet.
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setUsernameError(t.editProfile.usernameTaken);
      } else if (e instanceof ApiError && e.body.error === "content_not_allowed") {
        // Chantier 3 : nom refusé par le filtre des mots interdits (message du serveur, dans la langue de l'app).
        setError(e.message);
      } else {
        setError(t.common.genericError);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthScreen
      footer={
        <View style={styles.footerRow}>
          {/* Sans compte complet aussi : « Aide et contact » (le nom lu dit aussi « contact »). */}
          <Button variant="tertiary" label={t.welcome.help} accessibilityLabel={t.help.entry} onPress={() => router.push("/aide")} />
          <Button variant="tertiary" label={t.settings.signOut} onPress={askSignOut} loading={signingOut} />
        </View>
      }
    >
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>{t.completeProfile.title}</Text>
      <Text style={styles.subtitle}>{suggested ? t.completeProfile.suggested : t.completeProfile.subtitle}</Text>
      {sharedWaiting ? <Text style={styles.sharedWaiting}>{t.completeProfile.sharedWaiting}</Text> : null}

      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}

      <TextField
        label={t.editProfile.username}
        autoCapitalize="none"
        autoCorrect={false}
        // Build 11 (revue des champs, 14 décembre 2026) : comme dans « Modifier le profil », clavier ASCII et
        // aucune suggestion (le pseudo est public : jamais l'adresse e-mail que l'iPhone vient d'enregistrer).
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
          setDisplayName((current) => displayNameAfterUsername(value, current, displayNameTouched));
        }}
        maxLength={20}
        error={usernameError}
        // La règle, lue aussi par VoiceOver sur le champ ; une erreur prend sa place (sous le champ, R28).
        accessibilityHint={t.completeProfile.usernameHint}
        containerStyle={usernameError ? styles.field : styles.fieldWithHint}
      />
      {usernameError ? null : (
        <Text style={styles.fieldHint} importantForAccessibility="no" accessibilityElementsHidden>
          {t.completeProfile.usernameHint}
        </Text>
      )}
      <TextField
        label={t.editProfile.displayName}
        inputRef={displayNameRef}
        autoCapitalize="words"
        // Le nom affiché est un nom de personne : l'iPhone peut proposer le sien (fiche de contact).
        textContentType="name"
        autoComplete="name"
        returnKeyType="done"
        onSubmitEditing={() => {
          if (!ctaDisabled) void handleSubmit();
        }}
        value={displayName}
        onChangeText={(value) => {
          setDisplayNameTouched(true);
          setDisplayName(value);
          setDisplayNameError(null);
        }}
        maxLength={60}
        error={displayNameError}
        containerStyle={styles.field}
      />

      {needsConsents ? (
        <View style={styles.consents}>
          <CheckboxRow label={t.auth.signUp.ageDeclaration} checked={ageChecked} onToggle={() => setAgeChecked((c) => !c)} />
          <CheckboxRow
            style={styles.consentRow}
            label={t.auth.signUp.consent}
            checked={documentsChecked}
            onToggle={() => setDocumentsChecked((c) => !c)}
          />
          <CheckboxRow
            style={styles.consentRow}
            label={t.auth.signUp.analyticsConsent}
            checked={analyticsChecked}
            onToggle={() => setAnalyticsChecked((c) => !c)}
          />
          {/* Les deux liens côte à côte, chacun 44 pt sous le doigt, sans déborder l'un sur l'autre (R13). */}
          <View style={styles.legalLinks}>
            <Link href="/conditions" asChild>
              <LinkPressable accessibilityRole="link" style={styles.legalLinkPress}>
                <Text style={styles.legalLink}>{t.legal.readTerms}</Text>
              </LinkPressable>
            </Link>
            <Link href="/confidentialite" asChild>
              <LinkPressable accessibilityRole="link" style={styles.legalLinkPress}>
                <Text style={styles.legalLink}>{t.legal.readPrivacy}</Text>
              </LinkPressable>
            </Link>
          </View>
        </View>
      ) : null}

      {/* Occupé : la roue à la place du libellé ; VoiceOver lit « Enregistrement… ». Grisé : la raison dessous. */}
      <Button
        fullWidth
        label={t.completeProfile.continue}
        accessibilityLabel={submitting ? t.editProfile.saving : undefined}
        accessibilityHint={missingText ?? undefined}
        loading={submitting}
        disabled={!username || !displayName || consentsMissing}
        onPress={handleSubmit}
        style={styles.cta}
      />
      {missingText && !submitting ? (
        <Text style={styles.missing} accessibilityLiveRegion="polite">
          {missingText}
        </Text>
      ) : null}
    </AuthScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  subtitle: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, marginBottom: space.lg, lineHeight: lineHeight.secondary },
  error: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  // Le rappel d'un partage en attente : une information (texte de la marque), sous le sous-titre.
  sharedWaiting: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: -space.sm, marginBottom: space.lg },
  field: { marginBottom: space.sm + space.xs },
  // Le champ suivi de sa règle : la règle se colle à lui, l'écart vient après elle.
  fieldWithHint: { marginBottom: space.xs },
  fieldHint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.sm + space.xs },
  consents: { marginTop: space.xs },
  consentRow: { marginTop: space.xs },
  legalLinks: { marginLeft: CHECKBOX_SIZE + space.cell, flexDirection: "row", flexWrap: "wrap", columnGap: space.md },
  legalLinkPress: { minHeight: size.touchTarget, justifyContent: "center" },
  legalLink: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: weight.semibold, alignSelf: "flex-start" },
  cta: { marginTop: space.lg },
  missing: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.sm, textAlign: "center" },
  // « Aide » et « Se déconnecter » côte à côte en bas ; l'un sous l'autre si le texte agrandi ne tient plus (R20).
  footerRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: space.lg },
}));
