// Affiliation : la référence de la PIÈCE dans un lien affilié (30 décembre
// 2026, demande du fondateur : « je veux que la pièce s'ajoute aux achats toute
// seule, dès que le paiement est passé »). Quand la boutique signale l'achat,
// elle nous la rend, et la pièce est retrouvée (purchases.ts).
//
// C'est le numéro de la proposition, chiffré avec la clé du serveur et la
// référence du mois du membre : illisible pour le réseau, différente pour
// chaque membre et chaque mois. Rien à garder en base. Si la clé du serveur
// change, les liens déjà ouverts ne disent plus leur pièce : le bonus est donné
// quand même, et l'app pose sa question comme avant.
import { createCipheriv, createDecipheriv, hkdfSync } from "node:crypto";
import { env } from "../../env.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PIECE_REF = /^[a-f0-9]{32}$/;
// Un seul bloc de 16 octets, toujours différent pour une clé donnée : ECB sans remplissage convient.
const CIPHER = "aes-256-ecb";

const keyFor = (memberRef: string) => Buffer.from(hkdfSync("sha256", env.SUPABASE_SERVICE_ROLE_KEY, memberRef, "spotto-piece-achetee", 32));

/** La référence de la pièce `matchId` dans un lien qui porte `memberRef` ; null : ce n'est pas un numéro de proposition. */
export function pieceReference(matchId: string, memberRef: string): string | null {
  const id = matchId.toLowerCase();
  if (!UUID.test(id)) return null;
  const cipher = createCipheriv(CIPHER, keyFor(memberRef), null).setAutoPadding(false);
  return Buffer.concat([cipher.update(Buffer.from(id.replaceAll("-", ""), "hex")), cipher.final()]).toString("hex");
}

/** La proposition que dit une référence ; null si elle n'en a pas la forme. Fausse, elle donne un numéro que la base ne connaît pas. */
export function matchOfReference(reference: string, memberRef: string): string | null {
  if (!PIECE_REF.test(reference)) return null;
  const decipher = createDecipheriv(CIPHER, keyFor(memberRef), null).setAutoPadding(false);
  const hex = Buffer.concat([decipher.update(Buffer.from(reference, "hex")), decipher.final()]).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
