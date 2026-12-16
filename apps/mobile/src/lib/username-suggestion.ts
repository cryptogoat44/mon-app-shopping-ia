// « Dernière étape » (croquis 31, validé par le fondateur le 16 décembre 2026) : un nom d'utilisateur proposé à partir
// de l'e-mail du compte, que le membre peut changer (comme Instagram), au lieu d'un champ vide à inventer.
// « camille.dupont+mode@exemple.fr » → « camille_dupont ». Rien n'est proposé quand l'e-mail ne donne pas un nom
// valable, ni pour une adresse masquée d'Apple (une suite de lettres au hasard).
// Logique pure, testée. Imports relatifs : fichier testé par vitest.

/** La règle du nom d'utilisateur : la même que la « Dernière étape », « Modifier le profil » et le serveur
 * (apps/backend/src/routes/me.ts). */
export const USERNAME_RULE = /^[a-z0-9_]{3,20}$/;

/** « Masquer mon adresse e-mail » (Se connecter avec Apple) : l'adresse relais ne dit rien du membre. */
const APPLE_RELAY_DOMAIN = "privaterelay.appleid.com";

/** Le nom proposé pour cet e-mail, ou null. Les lettres accentuées perdent leur accent, tout autre signe devient un
 * tiret bas (un seul à la suite, aucun au début ni à la fin), 20 caractères au plus. */
export function suggestUsername(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at <= 0) return null;
  if (email.slice(at + 1).trim().toLowerCase() === APPLE_RELAY_DOMAIN) return null;
  // « camille+mode@… » : l'étiquette après le « + » n'est pas le nom.
  const local = email.slice(0, at).trim().split("+")[0] ?? "";
  const name = local
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20)
    .replace(/_+$/, "");
  return USERNAME_RULE.test(name) ? name : null;
}
