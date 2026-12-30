// La page des tendances (statistiques d'usage, migration 0066), pour le
// fondateur : un fichier HTML à ouvrir dans un navigateur, sans connexion.
// Lecture seule : ce script ne calcule rien (le serveur calcule chaque mois
// terminé, la nuit) et ne lit JAMAIS le détail par membre.
//
//   npx tsx scripts/tendances.ts                    écrit apps/backend/tendances.html
//   npx tsx scripts/tendances.ts /chemin/page.html  l'écrit ailleurs
//
// À lancer depuis apps/backend. Utilise SUPABASE_URL et la clé du serveur de
// apps/backend/.env ; la base visée est affichée, et écrite dans la page. Pour
// la production, le plus simple est Supabase : Table Editor, « tendances ».
// Un groupe de moins de 50 membres : refusé, rien n'est écrit.
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { IncompleteReadError, readAll } from "../src/lib/pagedReads.js";
import { checkedTrends, TREND_COLUMNS, trendsPage } from "./lib/tendances-page.js";
import { describeTarget, serviceClient } from "./lib/tryon-admin.js";

const MONTH_ROWS = z.array(z.object({ month: z.string().regex(/^\d{4}-\d{2}-01$/) }));

async function main(): Promise<void> {
  const { client, project } = serviceClient(process.env);
  console.log(describeTarget(project));
  const rows = checkedTrends(await readAll("Tendances", () => client.from("usage_trends").select(TREND_COLUMNS, { count: "exact" }), ["id"]));
  const months = MONTH_ROWS.parse(await readAll("Mois calculés", () => client.from("usage_trend_months").select("month", { count: "exact" }), ["month"]));
  const path = resolve(process.argv[2] ?? "tendances.html");
  writeFileSync(path, trendsPage(rows, months.map((row) => row.month), describeTarget(project)), "utf8");
  console.log(`${months.length} mois, ${rows.length} ligne(s). Page écrite : ${path}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Tendances illisibles.");
  if (error instanceof IncompleteReadError) console.error("Migration 0066 absente, ou base injoignable ? Rien n'a été écrit.");
  process.exitCode = 1;
});
