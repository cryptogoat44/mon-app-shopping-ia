import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setActiveLocale, t } from "../src/i18n";
import { authErrorKey, translateAuthError } from "../src/lib/auth-errors";
import { forgetEmail, rememberEmail, rememberedEmail } from "../src/lib/remembered-email";
import {
  RESEND_COOLDOWN_MS,
  missingFieldsText,
  missingSignUpFields,
  displayNameAfterUsername,
  secondsUntil,
  serverWaitSeconds,
  signUpOutcome,
  type SignUpForm,
} from "../src/lib/signup-help";

// Lot « premier essai » : inscription sans accroc — ce qui manque quand
// « Créer mon compte » est grisé, « Renvoyer l'e-mail » avec une minute
// d'attente, le compte qui existe déjà, l'e-mail repris d'un écran à l'autre.

const empty: SignUpForm = { email: "", password: "" };
const complete: SignUpForm = { email: "camille@exemple.fr", password: "secret-123" };

afterEach(() => {
  setActiveLocale("fr");
  forgetEmail();
});

describe("« Créer mon compte » grisé : dire ce qui manque", () => {
  it("tout, dans l'ordre de l'écran, au départ ; rien une fois le formulaire rempli", () => {
    expect(missingSignUpFields(empty)).toEqual(["email", "password"]);
    expect(missingSignUpFields(complete)).toEqual([]);
  });

  it("un e-mail fait d'espaces manque encore", () => {
    expect(missingSignUpFields({ ...complete, email: "   " })).toEqual(["email"]);
  });

  it("une phrase dans la langue active, avec « et » avant le dernier élément ; rien quand tout est là", () => {
    expect(missingFieldsText(["password"])).toBe("Pour continuer, il reste à choisir un mot de passe.");
    expect(missingFieldsText(missingSignUpFields(empty))).toBe(
      "Pour continuer, il reste à indiquer votre e-mail et choisir un mot de passe."
    );
    expect(missingFieldsText([])).toBeNull();
    setActiveLocale("en");
    expect(missingFieldsText(["email", "password"])).toBe("To continue, enter your email and choose a password.");
  });

  it("la règle des 8 caractères est écrite dès le départ, dans les deux langues", () => {
    expect(t.firstTry.signUp.passwordHint).toBe("Au moins 8 caractères");
    setActiveLocale("en");
    expect(t.firstTry.signUp.passwordHint).toBe("At least 8 characters");
  });
});

describe("« Renvoyer l'e-mail » : une minute entre deux envois", () => {
  it("une minute, comme le délai de Supabase par adresse", () => {
    expect(RESEND_COOLDOWN_MS).toBe(60_000);
  });

  it("secondes restantes arrondies au-dessus ; 0 sans envoi récent ou une fois l'attente passée", () => {
    const sentAt = 1_000_000;
    expect(secondsUntil(null, sentAt)).toBe(0);
    expect(secondsUntil(sentAt + RESEND_COOLDOWN_MS, sentAt)).toBe(60);
    expect(secondsUntil(sentAt + RESEND_COOLDOWN_MS, sentAt + 59_001)).toBe(1);
    expect(secondsUntil(sentAt + RESEND_COOLDOWN_MS, sentAt + 60_000)).toBe(0);
    expect(secondsUntil(sentAt + RESEND_COOLDOWN_MS, sentAt + 90_000)).toBe(0);
  });

  it("refus « trop tôt » de Supabase : l'attente qu'il impose ; tout autre refus : null", () => {
    expect(serverWaitSeconds("For security purposes, you can only request this after 42 seconds.")).toBe(42);
    expect(serverWaitSeconds("For security purposes, you can only request this after 1 second.")).toBe(1);
    expect(serverWaitSeconds("Email rate limit exceeded")).toBeNull();
    expect(serverWaitSeconds("Network request failed")).toBeNull();
  });

  it("libellé du bouton pendant l'attente (espace insécable avant « s »)", () => {
    expect(t.firstTry.signUp.resendIn(42)).toBe("Renvoyer l'e-mail dans 42\u00a0s");
    setActiveLocale("en");
    expect(t.firstTry.signUp.resendIn(42)).toBe("Resend the email in 42\u00a0s");
  });
});

describe("réponse de Supabase à l'inscription", () => {
  const identity = { identity_id: "i1", provider: "email" };

  it("session ouverte (confirmation par e-mail coupée) : connecté", () => {
    expect(signUpOutcome({ session: { access_token: "jeton" }, user: { identities: [identity] } })).toBe("signed_in");
  });

  it("nouveau compte, sans session : l'e-mail de confirmation est parti", () => {
    expect(signUpOutcome({ session: null, user: { identities: [identity] } })).toBe("confirmation_sent");
  });

  it("compte factice sans identité : l'adresse a déjà un compte, aucun e-mail ne partira", () => {
    expect(signUpOutcome({ session: null, user: { identities: [] } })).toBe("already_registered");
  });

  it("identités absentes ou compte absent : prudence, on attend l'e-mail comme avant", () => {
    expect(signUpOutcome({ session: null, user: {} })).toBe("confirmation_sent");
    expect(signUpOutcome({ session: null, user: { identities: null } })).toBe("confirmation_sent");
    expect(signUpOutcome({ session: null, user: null })).toBe("confirmation_sent");
  });
});

describe("erreurs de Supabase reconnues", () => {
  it("« e-mail non confirmé » et « compte existant » : reconnus, pour proposer la suite", () => {
    expect(authErrorKey("Email not confirmed")).toBe("emailNotConfirmed");
    expect(authErrorKey("User already registered")).toBe("alreadyRegistered");
    expect(authErrorKey("Something unexpected")).toBeNull();
  });

  it("traduction inchangée : le cas connu, sinon le message générique", () => {
    expect(translateAuthError("Email not confirmed")).toBe(t.auth.errors.emailNotConfirmed);
    expect(translateAuthError("Something unexpected")).toBe(t.common.genericError);
    // Essai dans le simulateur du 1er janvier 2027 : le code email_address_invalid de Supabase, adresse entre guillemets.
    expect(translateAuthError('Email address "prenom@exemple.test" is invalid')).toBe(t.auth.errors.invalidEmail);
    expect(translateAuthError("Unable to validate email address: invalid format")).toBe(t.auth.errors.invalidEmail);
    expect(translateAuthError("Email rate limit exceeded")).toBe(t.auth.errors.rateLimited);
  });
});

describe("e-mail repris d'un écran à l'autre (en mémoire seulement)", () => {
  it("sans espaces autour ; vide au départ, après « oubli » ou pour un champ vidé", () => {
    expect(rememberedEmail()).toBe("");
    rememberEmail("  camille@exemple.fr ");
    expect(rememberedEmail()).toBe("camille@exemple.fr");
    rememberEmail("   ");
    expect(rememberedEmail()).toBe("");
    rememberEmail("camille@exemple.fr");
    forgetEmail();
    expect(rememberedEmail()).toBe("");
  });
});

// Lot « simplicité » (n° 9, oui du fondateur le 30 novembre) : inscription plus courte.
describe("inscription plus courte", () => {
  const SRC = join(__dirname, "../src");
  const signUp = readFileSync(join(SRC, "app/sign-up.tsx"), "utf8");
  // Build 11 (croquis 9 et 13 « Connexion ») : le champ et son œil, communs à la connexion, l'inscription et au mot de passe.
  // Charte d'homogénéité (R8, 16 décembre 2026) : ce champ est devenu celui de toute l'app (components/text-field.tsx).
  const authForm = readFileSync(join(SRC, "components/text-field.tsx"), "utf8");
  const completeProfile = readFileSync(join(SRC, "app/complete-profile.tsx"), "utf8");

  it("un e-mail et un mot de passe suffisent ; aucune case à cocher, et la phrase acceptée est écrite juste au-dessus du bouton", () => {
    expect(missingSignUpFields(complete)).toEqual([]);
    expect(signUp).not.toContain("confirmPassword");
    expect(signUp).not.toContain("t.auth.reset.mismatch");
    // Demande du fondateur du 1er janvier 2027 : plus aucune case ; « Créer mon compte » accepte la phrase, avec l'âge du pays.
    const agreement = "<SignupAgreement text={t.auth.signUp.agreement(rules.minimumAge)} />";
    for (const screen of [signUp, completeProfile]) expect(screen).not.toMatch(/CheckboxRow|analytics/i);
    expect(signUp.split(agreement)).toHaveLength(2);
    expect(signUp.indexOf(agreement)).toBeLessThan(signUp.indexOf("label={t.auth.signUp.cta}"));
    expect(signUp).toContain("rememberSignupConsents(email, rules.minimumAge);");
    expect(completeProfile).toContain("{needsConsents ? <SignupAgreement text={t.completeProfile.agreement(rules.minimumAge)} /> : null}");
    expect(completeProfile).toContain('await acceptConsents(["terms", "privacy_policy", "age_declaration"]);');
    // Le mot de passe fort d'iOS continue de marcher.
    expect(signUp).toContain('textContentType="newPassword"');
  });

  // Build 11 (croquis 9 et 13, validés le 14 décembre 2026) : l'œil devient une icône (ouvert / barré), dans le champ
  // commun (components/auth-form.tsx) ; son nom, lu par VoiceOver, dit l'action dans ses deux états.
  it("l'œil : caché par défaut, icône de 44 pt, nom lu par VoiceOver dans les deux états ; le mot de passe de l'inscription l'a", () => {
    expect(authForm).toContain("const [passwordShown, setPasswordShown] = useState(false);");
    expect(authForm).toContain("secureTextEntry={secure && !passwordShown}");
    expect(authForm).toContain("accessibilityLabel={passwordShown ? t.auth.hidePassword : t.auth.showPassword}");
    expect(authForm).toContain("<EyeIcon crossed={passwordShown} />");
    expect(authForm).toMatch(/eye: \{ minHeight: 44, minWidth: 44,/);
    expect(signUp).toMatch(/<AuthField\s+label=\{t\.auth\.password\}\s+secure\b/);
    setActiveLocale("fr");
    expect([t.auth.showPassword, t.auth.hidePassword]).toEqual(["Afficher le mot de passe", "Masquer le mot de passe"]);
    setActiveLocale("en");
    expect([t.auth.showPassword, t.auth.hidePassword]).toEqual(["Show the password", "Hide the password"]);
  });

  it("« Dernière étape » : le nom affiché suit le nom d'utilisateur ; refusé : écraser un nom que le membre a touché (même vidé)", () => {
    expect(displayNameAfterUsername("camille_b", "", false)).toBe("camille_b");
    expect(displayNameAfterUsername(" camille ", "camill", false)).toBe("camille");
    expect(displayNameAfterUsername("camille_b", "Camille B.", true)).toBe("Camille B.");
    expect(displayNameAfterUsername("camille_b", "", true)).toBe("");
    expect(completeProfile).toContain("setDisplayName((current) => displayNameAfterUsername(value, current, displayNameTouched));");
    expect(completeProfile).toContain("useState(() => Boolean(profile?.displayName))");
    // Toujours obligatoire s'il est vidé.
    expect(completeProfile).toContain("if (!displayName.trim()) {");
  });
});
