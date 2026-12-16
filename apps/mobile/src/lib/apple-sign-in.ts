// « Continuer avec Apple » (décision du fondateur du 16 décembre 2026 : « Sign in with Apple » prêt avant la version 1,
// rien d'allumé sans sa phrase). Préparé derrière l'option EXPO_PUBLIC_FEATURE_APPLE_SIGN_IN (lib/features.ts),
// éteinte par défaut, et sur l'app iPhone seulement.
// Aucune nouvelle dépendance : le module natif d'Apple (expo-apple-authentication) n'est pas installé ; on passe par
// le fournisseur « apple » de Supabase (signInWithOAuth, flux PKCE du client : lib/supabase.ts) dans la fenêtre de
// connexion sécurisée d'iOS (expo-web-browser, openAuthSessionAsync, déjà installé). La fenêtre rend l'adresse de
// retour de l'app avec un code à usage unique, que seul cet iPhone peut échanger contre la session (il garde la clé
// de l'échange) : exchangeCodeForSession. La session ouverte, le layout racine mène à la « Dernière étape » pour un
// nouveau compte (nom d'utilisateur, âge et conditions), comme après une inscription par e-mail.
// Réglages à faire par le fondateur chez Apple et dans Supabase (identifiants, clé, adresse de retour autorisée) :
// voir sa fiche « Sign in with Apple ». Le jeton d'Apple doit aussi être révoqué à la suppression du compte (règle
// 5.1.1(v) de l'App Store) : à faire côté serveur avant d'allumer l'option.
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { parseConfirmationUrl } from "./email-confirmation";
import { afterForeignScreen } from "./foreign-screen";
import { supabase } from "./supabase";

/** Chemin de retour de la fenêtre d'Apple (« spotto://connexion-apple ») : à ajouter aux « Redirect URLs » de Supabase.
 * Ce n'est pas un écran : la fenêtre de connexion d'iOS le capte avant qu'il n'ouvre l'app. */
export const APPLE_RETURN_PATH = "connexion-apple";

export type AppleSignInOutcome =
  /** La session est ouverte (onAuthStateChange mène à l'écran suivant). */
  | { kind: "signed_in" }
  /** Le membre a fermé la fenêtre : rien à dire. */
  | { kind: "cancelled" }
  /** Refus d'Apple ou de Supabase, réseau absent : le message d'erreur de Supabase (anglais), ou null. */
  | { kind: "failed"; message: string | null };

/** Ouvre la connexion avec Apple et, au retour, ouvre la session. */
export async function signInWithApple(): Promise<AppleSignInOutcome> {
  const returnUrl = Linking.createURL(APPLE_RETURN_PATH);
  const { data, error } = await supabase.auth.signInWithOAuth({ provider: "apple", options: { redirectTo: returnUrl, skipBrowserRedirect: true } });
  if (error || !data.url) return { kind: "failed", message: error?.message ?? null };
  // Un écran qui n'est pas à nous : à sa fermeture, la barre d'état est réaffirmée (lib/foreign-screen.ts).
  const result = await afterForeignScreen(WebBrowser.openAuthSessionAsync(data.url, returnUrl));
  if (result.type !== "success") return { kind: "cancelled" };
  // Le même lecteur que le lien de confirmation des e-mails : « ?code=… » (flux PKCE) ou « ?error=… ».
  const link = parseConfirmationUrl(result.url);
  if (link.kind !== "code") return { kind: "failed", message: null };
  const exchanged = await supabase.auth.exchangeCodeForSession(link.code);
  return exchanged.error ? { kind: "failed", message: exchanged.error.message } : { kind: "signed_in" };
}
