// Build 9, lot « recherche précise » : mesure de l'effet d'une catégorie de la
// liste fermée (« sac », « robe »…) envoyée avec l'image à Google Lens, avant
// d'allumer LENS_CATEGORY_ENABLED. Pour chaque pièce du fondateur : l'image
// seule, puis l'image et le mot de sa catégorie, par le chemin exact de l'app
// (scripts/lib/essai-lens.ts) ; on compare le rang de la bonne proposition
// (mots attendus dans son site ou son titre). 2 crédits par pièce, 6 pièces
// (12 crédits) au plus par passage ; un verdict seulement à partir de 5 pièces.
//
//   pnpm --filter backend mesure-categorie <pieces.json> [--langue fr|en]               plan seul (aucun appel)
//   pnpm --filter backend mesure-categorie <pieces.json> [--langue fr|en] --confirmer   appels réels
//
// <pieces.json> : hors de Git ([{ nom, categorie, image, zone?, attendu: [mots] }]).
// Garde-fous (comme mesure-texte) : sans --confirmer, aucun appel, pas même la
// page d'état ; base de développement seulement ; aucun appel si la page
// d'état de SerpApi n'annonce pas Google Lens opérationnel ; total des crédits
// annoncé avant le premier appel ; arrêt net à la première panne ; images
// effacées du stockage (essaiLens) et du Mac ; relevé sans contenu personnel
// (nom de la pièce, catégorie, rangs, nombres) dans docs/, hors de Git.
// Aucune IA, aucun autre prestataire.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { env } from "../src/env.js";
import type { ProviderVisualMatch } from "../src/services/searchProvider.js";
import { toVisualMatches } from "../src/services/visualSearch.js";
import { assertDevSupabaseUrl } from "./lib/dev-database.js";
import { afficher, commeImportee, essaiLens, releverReponses } from "./lib/essai-lens.js";
import { lireEtatLens } from "./lib/essai-pieces.js";
import { bilanPiece, ligneBilan, lignesDuPlan, lireOptions, lirePiecesCategorie, planMesure, propositionsDe, verdictCategorie, type BilanPiece, type PlanMesure, type PropositionLue } from "./lib/mesure-categorie.js";

/** Relevés (sans contenu personnel) : dans docs/, hors de Git. */
const DOSSIER_RELEVES = fileURLToPath(new URL("../../../docs/mesure-categorie/", import.meta.url));

type Ecrire = (ligne: string) => void;

/** Les recherches réelles, pièce par pièce ; arrêt net à la première panne. */
async function mesurer(plan: PlanMesure, ecrire: Ecrire): Promise<BilanPiece[]> {
  assertDevSupabaseUrl(env.SUPABASE_URL, "apps/backend/.env (SUPABASE_URL)");
  const etat = await lireEtatLens();
  ecrire(`Google Lens chez SerpApi (page d'état) : ${etat}.`);
  if (etat !== "operational") throw new Error(`SerpApi n'annonce pas Google Lens opérationnel (« ${etat} ») : mesure reportée, aucun crédit dépensé.`);
  ecrire(`Premier appel : ${plan.credits} crédit(s) SerpApi au plus pour ce passage.`);
  const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const releve = releverReponses();
  mkdirSync(DOSSIER_RELEVES, { recursive: true });
  const fichierReleve = join(DOSSIER_RELEVES, `releve-${plan.langue}-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`);
  const travail = mkdtempSync(join(tmpdir(), "spotto-mesure-categorie-"));
  const bilans: BilanPiece[] = [];
  let engages = 0;
  try {
    for (const piece of plan.pieces) {
      const sousDossier = join(travail, piece.nom);
      mkdirSync(sousDossier, { recursive: true });
      const photo = (await commeImportee(piece.image)).data;
      const lues: PropositionLue[][] = [];
      for (const { essai } of plan.etapes.filter((etape) => etape.piece === piece)) {
        ecrire(`→ ${essai.titre}`);
        engages += 1;
        const resultat = await essaiLens(admin, photo, essai, piece.zone ?? null, sousDossier, releve);
        afficher(resultat);
        // Les propositions brutes écrites par essaiLens, gardées et rangées comme par le serveur.
        const brutes = JSON.parse(readFileSync(join(sousDossier, `essai-${essai.numero}.json`), "utf8")) as ProviderVisualMatch[];
        lues.push(propositionsDe(toVisualMatches(brutes, plan.locale.country)));
      }
      bilans.push(bilanPiece(piece, lues[0] ?? [], lues[1] ?? []));
      writeFileSync(fichierReleve, `${JSON.stringify({ langue: plan.langue, bilans }, null, 2)}\n`);
    }
  } catch (error) {
    throw new Error(`panne pendant la mesure, arrêtée (${engages} crédit(s) engagé(s), pièces terminées : ${bilans.length}) — ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    rmSync(travail, { recursive: true, force: true });
    ecrire("Images et réponses effacées du Mac.");
  }
  ecrire(`Relevé, sans contenu personnel : ${fichierReleve}`);
  ecrire(`Terminé : ${engages} crédit(s) SerpApi utilisé(s).`);
  return bilans;
}

/** Le plan toujours ; les appels seulement avec --confirmer. */
export async function principal(argv: readonly string[], ecrire: Ecrire = console.log): Promise<void> {
  const options = lireOptions(argv);
  const pieces = lirePiecesCategorie(JSON.parse(readFileSync(options.manifeste, "utf8")));
  const plan = planMesure(pieces, options.langue);
  for (const ligne of lignesDuPlan(plan)) ecrire(ligne);
  if (!options.confirmer) {
    ecrire("Aucun appel lancé (ajoutez --confirmer, seulement avec l'accord écrit du fondateur pour ces crédits).");
    return;
  }
  const bilans = await mesurer(plan, ecrire);
  for (const bilan of bilans) ecrire(ligneBilan(bilan));
  const verdict = verdictCategorie(bilans);
  ecrire(`Verdict de la règle pour LENS_CATEGORY_ENABLED : « ${verdict.verdict} » — ${verdict.raison}. Cet outil n'allume rien : le fondateur décide, dans Render.`);
}

if (process.argv[1]?.endsWith("mesure-categorie.ts")) {
  principal(process.argv.slice(2)).catch((error: unknown) => {
    console.error(`Erreur : ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
