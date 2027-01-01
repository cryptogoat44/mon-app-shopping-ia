// Une clé d'API collée à la main dans Render (panne du 1er janvier 2027 : la clé de SerpApi était bonne, et chaque recherche
// refusée). Un retour à la ligne, une espace ou des guillemets pris avec elle ne se voient pas à l'écran, et le service
// répond « clé invalide » à tous les appels. Une clé n'en contient jamais : ils sont retirés au démarrage du serveur.

/** Espaces et retours à la ligne, y compris ceux qui n'ont pas de largeur (absents de « \s »). */
const INVISIBLE = /[\s\u200B-\u200D\u2060\uFEFF]/g;
const QUOTES = /^["'«»“”‘’]+|["'«»“”‘’]+$/g;

/** La clé seule, sans ce qui a été collé autour. */
export function pastedKey(value: string): string {
  return value.replace(INVISIBLE, "").replace(QUOTES, "");
}
