// Lecture des lignes « Chrono recherche » (build 9, lot « vitesse de la
// recherche », src/lib/searchChrono.ts) collées depuis le journal de Render :
// la médiane et le 90ᵉ centile de chaque étape, au total puis selon l'endroit
// où les boutiques ont été cherchées (dans le lancement, à la demande de
// l'app, ou lancées tôt par le serveur). Sans réseau, sans écriture : un texte
// entre, un tableau sort. Seuls des nombres et des issues sont lus.
import { CHRONO_LOG_MESSAGE, CHRONO_STEPS, type ChronoStep } from "../../src/lib/searchChrono.js";

export type ChronoEntry = Record<string, unknown> & { msg: string };

/** Les lignes du chronomètre trouvées dans un texte collé : chaque ligne qui
 * contient un objet JSON dont « msg » est « Chrono recherche » (préfixe de
 * Render — date, nom du service — toléré ; le reste est ignoré). Une même
 * recherche copiée deux fois n'est comptée qu'une fois. */
export function chronoEntries(text: string): ChronoEntry[] {
  const seen = new Set<string>();
  const entries: ChronoEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.includes(CHRONO_LOG_MESSAGE)) continue;
    const start = line.indexOf("{");
    const end = line.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line.slice(start, end + 1));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object" || (parsed as { msg?: unknown }).msg !== CHRONO_LOG_MESSAGE) continue;
    const entry = parsed as ChronoEntry;
    const key = `${String(entry.id ?? "")}|${String(entry.launchMs ?? "")}|${String(entry.time ?? "")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }
  return entries;
}

/** Médiane (moyenne des deux du milieu pour un nombre pair). */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Centile au rang le plus proche : la plus petite valeur dont au moins
 * `percent` % des valeurs sont inférieures ou égales. */
export function percentile(values: readonly number[], percent: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((percent / 100) * sorted.length)));
  return sorted[rank - 1]!;
}

export interface StepSummary {
  step: ChronoStep;
  /** Recherches où l'étape a eu lieu. */
  count: number;
  median: number | null;
  p90: number | null;
}

/** Pour chaque étape : le nombre de recherches où elle a eu lieu, sa médiane
 * et son 90ᵉ centile (ms). Une étape absente (null) n'est pas comptée. */
export function summarizeSteps(entries: readonly ChronoEntry[]): StepSummary[] {
  return CHRONO_STEPS.map((step) => {
    const values = entries.map((entry) => entry[step]).filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
    return { step, count: values.length, median: median(values), p90: percentile(values, 90) };
  });
}

/** Combien de recherches pour chaque valeur d'une issue (« shopsMode », « lens »…). */
export function countBy(entries: readonly ChronoEntry[], field: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) {
    const value = entry[field];
    const key = value === null || value === undefined ? "—" : String(value);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function seconds(ms: number | null): string {
  return ms === null ? "—" : `${(ms / 1000).toFixed(2)} s`;
}

/** Les étapes des boutiques : celles qui changent selon l'endroit où elles sont cherchées. */
const SHOP_STEPS: readonly ChronoStep[] = ["appRequestMs", "shopsStartMs", "joinWaitMs", "aiMs", "shoppingMs", "shopsSaveMs", "shopsMs", "shopsReadyMs"];

function table(summaries: readonly StepSummary[]): string[] {
  const rows = summaries.filter((summary) => summary.count > 0);
  if (rows.length === 0) return ["  (aucune étape mesurée)"];
  const width = Math.max(...rows.map((row) => row.step.length));
  return [
    `  ${"étape".padEnd(width)}  ${"n".padStart(5)}  ${"médiane".padStart(9)}  ${"90e centile".padStart(11)}`,
    ...rows.map((row) => `  ${row.step.padEnd(width)}  ${String(row.count).padStart(5)}  ${seconds(row.median).padStart(9)}  ${seconds(row.p90).padStart(11)}`),
  ];
}

/** Un lancement abouti (réponse envoyée sans erreur) : seuls ceux-là entrent
 * dans les durées ; les autres (refusés, en panne, annulés) sont comptés à part. */
function completed(entry: ChronoEntry): boolean {
  return entry.launch === undefined || entry.launch === "ok";
}

/** Le rapport, en texte : les durées des lancements aboutis, les issues de
 * toutes les lignes, puis les étapes des boutiques selon l'endroit où elles
 * ont été cherchées. */
export function chronoReport(entries: readonly ChronoEntry[]): string {
  if (entries.length === 0) return `Aucune ligne « ${CHRONO_LOG_MESSAGE} » trouvée.`;
  const done = entries.filter(completed);
  const lines = [`${entries.length} recherche(s), dont ${done.length} aboutie(s).`, "", "Durées des recherches abouties :", ...table(summarizeSteps(done))];
  lines.push("", "Issues (toutes les lignes) :");
  for (const field of ["launch", "lensFrom", "lens", "shopsMode", "shops"]) {
    const counts = Object.entries(countBy(entries, field))
      .sort((a, b) => b[1] - a[1])
      .map(([value, count]) => `${value} ${count}`)
      .join(", ");
    lines.push(`  ${field} : ${counts}`);
  }
  for (const mode of ["app", "early", "launch"]) {
    const group = done.filter((entry) => entry.shopsMode === mode);
    if (group.length === 0) continue;
    lines.push("", `Boutiques « ${mode} » (${group.length}) :`, ...table(summarizeSteps(group).filter((summary) => SHOP_STEPS.includes(summary.step))));
  }
  return lines.join("\n");
}
