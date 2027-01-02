/** Une lecture lancée d'avance, en même temps qu'une autre qui décide si elle
 * servira (lot « vitesse du serveur », 31 décembre 2026). Son échec est levé là
 * où on l'attend, à la même place qu'avant ; si on ne l'attend finalement pas
 * (la réponse est « introuvable »), il ne dérange personne. Pour des LECTURES
 * seulement : jamais une écriture, jamais un appel payant. */
export function readAhead<T>(read: Promise<T>): Promise<T> {
  read.catch(() => undefined);
  return read;
}
