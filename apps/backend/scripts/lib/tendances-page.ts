// La page des tendances (scripts/tendances.ts) : un seul fichier HTML en
// français, sans script, sans image et sans aucune demande vers Internet.
// Fonctions pures, testées sans base (tests/statistiquesTendances.test.ts).
//
// Troisième barrière des 50 membres, après le calcul et la règle de la table
// (migration 0066) : une seule ligne sous le seuil, et aucune page n'est écrite.
import { z } from "zod";
import { BRAND } from "../../src/lib/brand.js";

/** Le plus petit groupe montré. Le même nombre que dans la migration 0066. */
export const TRENDS_MIN_MEMBERS = 50;
/** Lignes montrées au plus par tableau (les plus grands groupes). */
export const TRENDS_ROWS_MAX = 50;

export const TREND_ACTIONS = {
  recherche: "Recherches",
  clic_boutique: "Clics vers une boutique",
  envie_ajoutee: "Ajouts aux Envies",
  envie_retiree: "Retraits des Envies",
  essayage: "Essayages",
  achat_membre: "Achats signalés par les membres",
  achat_reseau: "Achats signalés par les boutiques",
} as const;

type TrendColumn = "brand" | "category" | "country" | "price_band" | "piece_name";
const COLUMN_TITLES: Readonly<Record<TrendColumn, string>> = { brand: "Marque", category: "Catégorie", country: "Pays", price_band: "Tranche de prix", piece_name: "Pièce" };

/** Les tableaux de chaque action, dans l'ordre de la page. « ensemble » est la phrase en tête. */
export const TREND_TABLES = {
  marque: { title: "Par marque", columns: ["brand"] },
  categorie: { title: "Par catégorie", columns: ["category"] },
  prix: { title: "Par tranche de prix", columns: ["price_band"] },
  pays: { title: "Par pays", columns: ["country"] },
  piece: { title: "Par pièce", columns: ["piece_name"] },
  marque_pays: { title: "Par marque et par pays", columns: ["brand", "country"] },
  categorie_pays: { title: "Par catégorie et par pays", columns: ["category", "country"] },
} as const satisfies Record<string, { title: string; columns: readonly TrendColumn[] }>;

const DIMENSIONS = ["ensemble", ...(Object.keys(TREND_TABLES) as (keyof typeof TREND_TABLES)[])] as const;
const ACTIONS = Object.keys(TREND_ACTIONS) as (keyof typeof TREND_ACTIONS)[];

export const TREND_COLUMNS = "month, action, dimension, brand, category, country, price_band, piece_name, members, events";
const text = z.string().nullable();
const TREND_ROWS = z.array(
  z.object({
    month: z.string().regex(/^\d{4}-\d{2}-01$/),
    action: z.enum(ACTIONS),
    dimension: z.enum(DIMENSIONS),
    brand: text,
    category: text,
    country: text,
    price_band: text,
    piece_name: text,
    members: z.number().int(),
    events: z.number().int(),
  })
);
export type TrendRow = z.infer<typeof TREND_ROWS>[number];

/** Les lignes lues dans la base, vérifiées. Une ligne de moins de 50 membres
 * (ou illisible) arrête tout : mieux vaut aucune page. */
export function checkedTrends(rows: unknown): TrendRow[] {
  const parsed = TREND_ROWS.safeParse(rows);
  if (!parsed.success) throw new Error("Tendances illisibles : la base a répondu une forme inattendue. Aucune page n'est écrite.");
  if (parsed.data.some((row) => !(row.members >= TRENDS_MIN_MEMBERS))) {
    throw new Error(`Refusé : une ligne réunit moins de ${TRENDS_MIN_MEMBERS} membres. Aucune page n'est écrite. La base ne devrait jamais le permettre : vérifiez la migration 0066.`);
  }
  return parsed.data;
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const number = (value: number) => new Intl.NumberFormat("fr-FR").format(value);
const COUNTRIES = new Intl.DisplayNames(["fr"], { type: "region" });

function monthTitle(month: string): string {
  const name = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T00:00:00Z`));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function cell(row: TrendRow, column: TrendColumn): string {
  const value = row[column];
  if (value === null) return "Sans nom";
  return column === "country" && /^[A-Z]{2}$/.test(value) ? (COUNTRIES.of(value) ?? value) : value;
}

function table(id: string, rows: readonly TrendRow[], spec: { title: string; columns: readonly TrendColumn[] }): string {
  const sorted = [...rows].sort((a, b) => b.members - a.members || b.events - a.events || cell(a, spec.columns[0]!).localeCompare(cell(b, spec.columns[0]!), "fr"));
  const shown = sorted.slice(0, TRENDS_ROWS_MAX);
  const heads = spec.columns.map((column) => `<th scope="col">${COLUMN_TITLES[column]}</th>`).join("");
  const lines = shown.map((row) => {
    const [first, ...others] = spec.columns.map((column) => escape(cell(row, column)));
    return `<tr><th scope="row">${first}</th>${others.map((value) => `<td>${value}</td>`).join("")}<td class="n">${number(row.members)}</td><td class="n">${number(row.events)}</td></tr>`;
  });
  const cut = sorted.length > shown.length ? `<p class="note">Les ${TRENDS_ROWS_MAX} plus grands groupes seulement.</p>` : "";
  return `<h4 id="${id}">${spec.title}</h4><div class="scroll" role="region" aria-labelledby="${id}" tabindex="0"><table aria-labelledby="${id}"><thead><tr>${heads}<th scope="col" class="n">Membres, au moins</th><th scope="col" class="n">Nombre, au moins</th></tr></thead><tbody>${lines.join("")}</tbody></table></div>${cut}`;
}

function monthSection(month: string, rows: readonly TrendRow[]): string {
  const actions = ACTIONS.flatMap((action) => {
    const own = rows.filter((row) => row.action === action);
    if (own.length === 0) return [];
    const whole = own.find((row) => row.dimension === "ensemble");
    const tables = (Object.keys(TREND_TABLES) as (keyof typeof TREND_TABLES)[]).flatMap((dimension) => {
      const lines = own.filter((row) => row.dimension === dimension);
      return lines.length === 0 ? [] : [table(`${month}-${action}-${dimension}`, lines, TREND_TABLES[dimension])];
    });
    const lead = whole ? `<p><strong>${number(whole.events)}</strong> au moins, par <strong>${number(whole.members)}</strong> membres au moins.</p>` : "";
    return [`<section><h3>${TREND_ACTIONS[action]}</h3>${lead}${tables.join("")}</section>`];
  });
  const body = actions.length > 0 ? actions.join("") : `<p>Mois calculé : aucun groupe n'atteint ${TRENDS_MIN_MEMBERS} membres.</p>`;
  return `<section><h2>${monthTitle(month)}</h2>${body}</section>`;
}

const STYLE = `:root{color-scheme:light dark;--bg:#fbfbfa;--text:#1d1d1f;--muted:#6e6e73;--line:#e6e4e0}
@media (prefers-color-scheme:dark){:root{--bg:#141414;--text:#f4f1ea;--muted:#a8a5a0;--line:#33312e}}
body{margin:0 auto;max-width:60rem;padding:2rem 1rem 4rem;background:var(--bg);color:var(--text);font:1rem/1.5 system-ui,sans-serif}
h1{font-size:1.75rem;line-height:1.2}h2{margin-top:3rem;padding-top:1.5rem;border-top:1px solid var(--line);font-size:1.5rem}h3{margin-top:2rem;font-size:1.2rem}h4{margin:1.5rem 0 .5rem;font-size:1rem}
.note{color:var(--muted);font-size:.9rem}.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse}th,td{padding:.5rem .75rem .5rem 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}tbody th{font-weight:400}thead th{color:var(--muted);font-size:.9rem;font-weight:600}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}`;

/** La page entière. `months` : les mois déjà calculés (« AAAA-MM-01 »), même sans aucune ligne. */
export function trendsPage(rows: readonly TrendRow[], months: readonly string[], target: string): string {
  checkedTrends(rows);
  const known = [...new Set([...months, ...rows.map((row) => row.month)])].sort().reverse();
  const body =
    known.length === 0
      ? "<p>Aucun mois n'est encore calculé. Un mois l'est à partir du 4 du mois suivant, la nuit, quand les statistiques sont allumées.</p>"
      : known.map((month) => monthSection(month, rows.filter((row) => row.month === month))).join("\n");
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Tendances ${escape(BRAND)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Tendances ${escape(BRAND)}</h1>
<p>Ce que font, par mois terminé, les membres qui ont accepté les statistiques sur les pièces.</p>
<p>Les groupes de moins de ${TRENDS_MIN_MEMBERS} membres ne sont pas montrés. Les nombres sont arrondis à la cinquantaine en dessous (99 devient 50) : ils ne s'additionnent pas. Un groupe est aussi caché quand une soustraction en montrerait un plus petit que ${TRENDS_MIN_MEMBERS}.</p>
<p class="note">${escape(target)}</p>
${body}
</main>
</body>
</html>
`;
}
