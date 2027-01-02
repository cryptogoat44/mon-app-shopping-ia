// « Photos vraiment privées » (30 décembre 2026) : le serveur donne aux photos des membres une adresse signée qui expire,
// et en redonne une autre environ toutes les heures (lib/photoAddresses.ts du serveur). C'est toujours la même photo : le
// téléphone la garde sous son adresse d'origine, qui ne change pas, et ne la recharge pas. Une photo déjà gardée avant ce
// changement l'est aussi sous cette adresse : elle ressert telle quelle. Une photo masquée par la modération, montrée à
// son seul auteur (espace « quarantaine », migration 0069), de même.
// Logique pure, testée (tests/photo-source.test.ts).

const SIGNED = /^(https?:\/\/[^/?#]+\/storage\/v1\/object\/)sign(\/(?:post-media|vault-media|quarantaine)\/[^?#]+)\?token=/;

/** Ce qui désigne la photo, quelle que soit son adresse du moment ; une autre image : son adresse. */
export function photoKey(uri: string): string {
  const signed = SIGNED.exec(uri);
  return signed ? `${signed[1]}public${signed[2]}` : uri;
}

/** L'image à donner à expo-image (`cacheKey` : le nom sous lequel le téléphone la garde ; sans effet sur le site). */
export function photoSource(uri: string): { uri: string; cacheKey?: string } {
  const key = photoKey(uri);
  return key === uri ? { uri } : { uri, cacheKey: key };
}
