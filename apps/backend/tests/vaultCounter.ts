// Règle « /api/me ne donne jamais le NOMBRE de pièces du Vault » (test de la
// vraie base userProfileAndPosts.test.ts, et ses rejeux sans base). Seul le
// réglage booléen « Montrer mon Vault à mes amis » (lot des amis, migration
// 0058) peut porter le mot « vault » ; tout autre champ qui le porte — un
// compteur, une liste, un texte — est une fuite.

/** Le seul champ de /api/me qui peut nommer le Vault, et seulement en vrai ou faux. */
export const VAULT_SETTING_KEY = "showVaultToFriends";

/** Ce qui, dans une réponse de /api/me, parle du Vault sans être le réglage
 * booléen : vide quand la règle est tenue. */
export function vaultLeaks(me: Record<string, unknown>): string[] {
  const leaks: string[] = [];
  for (const [key, value] of Object.entries(me)) {
    if (key === VAULT_SETTING_KEY) {
      if (typeof value !== "boolean") leaks.push(`${key}=${JSON.stringify(value)}`);
      continue;
    }
    const text = `${key}:${JSON.stringify(value)}`;
    if (/vault/i.test(text)) leaks.push(key);
  }
  return leaks;
}
