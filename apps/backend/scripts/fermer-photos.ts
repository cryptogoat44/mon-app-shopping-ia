// « Photos vraiment privées » (migration 0074) : ferme les espaces post-media et
// vault-media, où les photos des membres s'ouvraient pour qui connaissait leur
// adresse. Vaut d'un coup pour toutes les photos déjà enregistrées. À lancer à
// la main, depuis apps/backend :
//
//   npx tsx scripts/fermer-photos.ts                 (essai à blanc : compte, ne change rien)
//   npx tsx scripts/fermer-photos.ts --fermer        (ferme, vérifie, rouvre si quelque chose cloche)
//   npx tsx scripts/fermer-photos.ts --rouvrir       (retour en arrière, immédiat)
//   (ajouter --production si la base visée n'est pas celle d'essai)
//
// ⚠️ Dans cet ordre, sinon plus aucune photo ne s'affiche :
// 1. le site et le serveur de cette version en ligne ;
// 2. la migration 0074, puis attendre un jour : les écrans déjà ouverts finissent
//    de se servir de leurs anciennes adresses ;
// 3. ce script. Un serveur plus ancien ne sait pas signer : ne pas y revenir sans
//    rouvrir d'abord.
//
// La base visée est toujours affichée ; aucune adresse de photo ni rien de secret.
import "dotenv/config";
import { closePhotos, photosRequest, reopenPhotos, reportPhotos, type PhotosTools } from "./lib/fermer-photos.js";
import { describeTarget, serviceClient } from "./lib/tryon-admin.js";

async function main(): Promise<void> {
  const { client, project } = serviceClient(process.env);
  console.log(describeTarget(project));
  const request = photosRequest(process.argv.slice(2), project);
  if (typeof request === "object") throw new Error(request.refused);
  const tools: PhotosTools = { client, fetch, say: (line) => console.log(line), wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
  if (request === "report") return reportPhotos(tools);
  if (!(await (request === "close" ? closePhotos(tools) : reopenPhotos(tools)))) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Erreur inattendue.");
  process.exitCode = 1;
});
