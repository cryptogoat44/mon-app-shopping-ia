// Affiliation : ce que le serveur comprendrait des programmes Awin et des
// achats qu'il signale (récompenses), avant d'allumer AFFILIATE_ENABLED
// (lib/affiliation/awin.ts et awinSales.ts). Lecture seule, chez Awin seulement
// (API gratuite) : aucune base, aucun clic, rien d'écrit, aucun bonus donné.
// Des achats, seuls des nombres sont montrés : jamais un membre, une
// référence, une boutique ni un montant.
//
//   npx tsx scripts/verifier-affiliation.ts                     programmes et achats
//   npx tsx scripts/verifier-affiliation.ts https://boutique…   le lien que recevrait cette page
//
// À lancer depuis apps/backend. Lit AWIN_PUBLISHER_ID et AWIN_API_TOKEN dans
// apps/backend/.env. La clé n'est jamais affichée. Un appel toutes les
// 3,5 secondes (règle d'Awin) : une minute pour une quinzaine de boutiques.
import "dotenv/config";
import type { AwinProgramme } from "../src/lib/affiliation/awin.js";
import type { AwinSale } from "../src/lib/affiliation/awinSales.js";
import { PROGRAMMES_AFFILIATION } from "../src/listes/programmesAffiliation.js";

// Le serveur refuse de démarrer sans sa base ni SerpApi. Rien ici ne s'en sert : des valeurs vides de sens suffisent, les
// deux variables d'Awin sont les seules à remplir.
for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY", "SERPAPI_KEY"]) process.env[name] ||= "http://127.0.0.1:9";

const WHY: Record<Exclude<AwinProgramme["why"], null>, string> = {
  inactive: "programme en pause ou fermé",
  not_joined: "Spotto n'y est pas encore accepté",
  no_deep_link: "la boutique refuse les liens vers une page précise",
  deep_link_unknown: "Awin n'a pas dit si les liens vers une page précise sont permis",
  no_domain: "aucun site indiqué",
};

// L'attente du serveur entre deux appels n'empêche pas un programme de se terminer : ici, elle doit le retenir.
const tools = { wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };

/** Ce qu'on dit des achats des 31 derniers jours. */
function salesLines(sales: readonly (AwinSale | null)[]): string[] {
  const clear = sales.flatMap((sale) => sale ?? []);
  const referenced = clear.filter((sale) => sale.reference !== null);
  const counted = referenced.filter((sale) => sale.counted);
  return [
    `Awin : ${sales.length} achat(s) signalé(s) ces 31 derniers jours, dont ${sales.length - clear.length} ligne(s) illisible(s).`,
    `  ${referenced.length} avec une référence de récompense, ${clear.filter((sale) => sale.numbered).length} avec un numéro de commande.`,
    `  ${counted.filter((sale) => sale.piece !== null).length} avec la référence de la pièce, ${counted.filter((sale) => sale.amount !== null).length} avec un montant lisible (pour l'ajout automatique à Mes achats).`,
    `  ${new Set(counted.map((sale) => sale.order)).size} commande(s) à récompenser (en attente ou acceptées).`,
  ];
}

async function main() {
  const { readAwinProgrammes, usableAwinProgrammes } = await import("../src/lib/affiliation/awin.js");
  const { AwinError } = await import("../src/lib/affiliation/awinApi.js");
  const { readAwinSales } = await import("../src/lib/affiliation/awinSales.js");
  const { affiliateLinkFor, setReadProgrammes } = await import("../src/lib/affiliation/programmes.js");
  const publisherId = process.env.AWIN_PUBLISHER_ID?.trim() ?? "";
  const token = process.env.AWIN_API_TOKEN?.trim() ?? "";
  console.log(`Liste écrite à la main : ${PROGRAMMES_AFFILIATION.length} programme(s).`);
  if (!/^\d{1,12}$/.test(publisherId) || !token) {
    console.log("Awin : AWIN_PUBLISHER_ID (un nombre) ou AWIN_API_TOKEN absent de apps/backend/.env. Rien n'a été demandé.");
    process.exitCode = 1;
    return;
  }
  const account = { publisherId, token };
  const refused = (error: unknown) => {
    console.error(
      error instanceof AwinError
        ? `Awin a refusé (réponse ${error.status}). 401 ou 403 : clé à refaire dans le tableau de bord d'Awin ; 429 : trop d'appels, réessayer dans une minute.`
        : "Awin n'a pas pu être lu : connexion coupée, ou réponse illisible."
    );
    process.exitCode = 1;
    return null;
  };
  const programmes = await readAwinProgrammes(account, tools).catch(refused);
  if (!programmes) return;
  const usable = usableAwinProgrammes(programmes, publisherId);
  console.log(`Awin : ${programmes.length} programme(s) rejoint(s), ${usable.length} utilisable(s).`);
  for (const programme of programmes) console.log(`  ${programme.why === null ? "✓" : "–"} ${programme.name} : ${programme.why === null ? programme.domains.join(", ") : WHY[programme.why]}`);
  setReadProgrammes(usable);
  const page = process.argv[2];
  if (page) console.log(`\n${page}\n→ ${affiliateLinkFor(page) ?? "lien direct (aucun programme pour ce site)"}`);

  const recent = await readAwinSales(account, "recent", tools).catch(refused);
  const older = recent && (await readAwinSales(account, "older", tools).catch(refused));
  if (recent && older) console.log(`\n${salesLines([...recent, ...older]).join("\n")}`);
}

void main();
