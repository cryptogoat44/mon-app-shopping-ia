// La fiche rouge : l'adresse d'arrêt d'urgence du site d'administration.
//
//   npx tsx scripts/fiche-rouge.ts https://adresse-du-serveur
//
// Tire un secret au hasard et écrit deux choses : la fiche à recopier ou à
// imprimer (l'adresse entière), et l'empreinte à coller chez Render dans
// ADMIN_STOP_HASH. Rien n'est écrit dans un fichier ni envoyé : fermez la
// fenêtre une fois la fiche faite. À refaire si la fiche est perdue : la
// nouvelle empreinte annule l'ancienne adresse.
import { createHash, randomInt } from "node:crypto";

// Recopiés de src/lib/admin/stop.ts, qui lit les réglages du serveur : ce script
// tourne sans aucun réglage. Leur accord est vérifié par tests/adminArret.test.ts.
export const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const LENGTH = 25;

export function makeStopSheet(server: string): { address: string; hash: string } {
  const url = new URL(server);
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) throw new Error("L'adresse du serveur commence par https:// et n'a rien après son nom.");
  const secret = Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return { address: `${url.origin}/arret/${secret.match(/.{5}/g)!.join("-")}`, hash: createHash("sha256").update(secret).digest("hex") };
}

function main(): void {
  const server = process.argv[2];
  if (!server) {
    console.error("Il manque l'adresse du serveur : npx tsx scripts/fiche-rouge.ts https://…");
    process.exit(1);
  }
  const { address, hash } = makeStopSheet(server);
  console.log(`
============================================================
  FICHE ROUGE · iPhone perdu ou volé, ou doute sérieux
============================================================

  1. Avec n'importe quel téléphone, ouvrez cette adresse :

     ${address}

     (ni I, ni O, ni 0, ni 1 : aucune lettre ne se confond ;
      les minuscules marchent aussi)

  2. Touchez « Tout fermer ». Elle ne sait faire que cela.

  3. Passez l'iPhone en mode Perdu : icloud.com/find

  L'app continue. Pour rouvrir : votre ordinateur et le guide.

============================================================

À coller chez Render, dans ADMIN_STOP_HASH (ce n'est pas un secret) :

${hash}

Imprimez la fiche, ou recopiez-la à la main, puis fermez cette fenêtre.
N'en gardez ni photo ni copie sur l'iPhone.
`);
}

if (process.argv[1]?.endsWith("fiche-rouge.ts")) main();
