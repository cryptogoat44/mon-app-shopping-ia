// Demander à FASHN d'effacer la trace des essais (migration 0073) : une fois
// par mois, tant que FASHN n'a pas accordé l'effacement automatique.
//
// 1. Sortir la liste : les essais des mois terminés, et tout de suite ceux des
//    comptes supprimés et des accords retirés.
//      npx tsx scripts/fashn-effacement.ts --dossier ~/Desktop
// 2. Envoyer le fichier à FASHN, en pièce jointe du message affiché.
// 3. Une fois le message ENVOYÉ, effacer ces numéros du serveur (sans retour) :
//      npx tsx scripts/fashn-effacement.ts --fait ~/Desktop/fashn-effacement-2027-01-02.txt
//    (sur la production : ajouter --production)
//
// Un numéro ne dit rien de personne : ni nom, ni compte, ni image. Le script
// n'écrit jamais à FASHN lui-même. La base visée est toujours affichée ; rien
// de secret n'est affiché.
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { readAll } from "../src/lib/pagedReads.js";
import { hasFlag, optionValue, describeTarget, isInsideDirectory, serviceClient } from "./lib/tryon-admin.js";
import { erasureMessage, jobsOf, listedUntil } from "./lib/fashn-effacement.js";

const REPOSITORY = resolve(import.meta.dirname, "../../..");
const ROWS = z.array(z.object({ job: z.string() }));
const AT_ONCE = 200;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const { client, project } = serviceClient(process.env);
  console.log(describeTarget(project));
  const jobs = () => client.from("tryon_provider_jobs");

  const done = optionValue(args, "--fait");
  if (done) {
    if (!project.isDev && !hasFlag(args, "--production")) throw new Error("Refusé : ce n'est pas spotto-dev-2. Ajoutez --production si le message est bien parti.");
    const listed = jobsOf(readFileSync(done, "utf8"));
    let erased = 0;
    for (let start = 0; start < listed.length; start += AT_ONCE) {
      const { data, error } = await jobs().delete().eq("provider", "fashn").in("job", listed.slice(start, start + AT_ONCE)).select("job");
      if (error) throw new Error(`Effacement interrompu après ${erased} numéro(s) : relancez la même commande.`);
      erased += ROWS.parse(data).length;
    }
    console.log(`${erased} numéro(s) effacé(s) du serveur, sur ${listed.length} dans le fichier.`);
    return;
  }

  const folder = optionValue(args, "--dossier");
  if (!folder) throw new Error("Dites où écrire la liste : --dossier ~/Desktop");
  if (isInsideDirectory(folder, REPOSITORY)) throw new Error("Refusé : ce dossier est dans le projet, qui est public. Choisissez-en un autre.");
  const now = new Date();
  const read = async (which: "past" | "detached") =>
    ROWS.parse(
      await readAll(
        "Numéros des essais",
        () => {
          const all = jobs().select("job", { count: "exact" }).eq("provider", "fashn");
          return which === "past" ? all.lt("created_at", listedUntil(now)) : all.is("user_id", null);
        },
        ["job"]
      )
    );
  const [past, detached] = [await read("past"), await read("detached")];
  const listed = [...new Set([...past, ...detached].map((row) => row.job))];
  if (listed.length === 0) {
    console.log("Aucun numéro à demander : rien à envoyer à FASHN ce mois-ci.");
    return;
  }
  const file = join(resolve(folder), `fashn-effacement-${now.toISOString().slice(0, 10)}.txt`);
  writeFileSync(file, `${listed.join("\n")}\n`, { flag: "wx" });
  console.log(`${listed.length} numéro(s), dont ${detached.length} de comptes supprimés ou d'accords retirés, dans :\n${file}\n`);
  console.log(`Message à envoyer à FASHN, avec ce fichier en pièce jointe :\n\n${erasureMessage(listed.length)}\n`);
  console.log(`Une fois envoyé : npx tsx scripts/fashn-effacement.ts --fait ${file}${project.isDev ? "" : " --production"}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Erreur inattendue.");
  process.exitCode = 1;
});
