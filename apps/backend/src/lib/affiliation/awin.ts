// Affiliation, réseau Awin : les programmes qui ont accepté Spotto, relus
// toutes les 6 heures par l'API d'Awin (gratuite). Le fondateur n'a rien à
// recopier : une boutique qui l'accepte compte dans les 6 heures, une boutique
// qui part ne compte plus.
//
// Sources (30 décembre 2026) : help.awin.com/apidocs/get-program-information
// et …/get-program-information-details-for-publisher. ⚠️ Lues par extraits,
// jamais essayées avec un vrai compte : chaque champ est vérifié ici, et ce
// qui n'est pas clair laisse le lien direct. Avant d'allumer, lancer
// scripts/verifier-affiliation.ts, qui montre ce qu'Awin répond.
//
// Un programme ne compte que si :
// - il est rejoint (la demande « relationship=joined ») et son détail ne dit
//   pas le contraire ;
// - il est actif (`status`, absent ou « active ») et pas « offline » ;
// - la boutique permet les liens vers une page précise (`deeplinkEnabled`
//   vrai) : sinon, le membre arriverait sur l'accueil ;
// - il donne au moins un site accepté (`validDomains`, ou `displayUrl`).
// 20 appels par minute au plus chez Awin : un toutes les 3,5 secondes ici
// (awinApi.ts, la même file que la lecture des achats, awinSales.ts).
import type { FastifyInstance } from "fastify";
import { env } from "../../env.js";
import { AwinError, askAwin, awinAccount, resetAwinQueue, type AwinAccount, type AwinTools } from "./awinApi.js";
import { AWIN_SALES_MS, refreshAwinSales, resetAwinSales } from "./awinSales.js";
import { programmeDomain, setReadProgrammes, type Programme } from "./programmes.js";

export const AWIN_REFRESH_MS = 6 * 60 * 60_000;
/** Le détail d'un programme (liens profonds permis, sites) est gardé un jour. */
export const AWIN_DETAILS_MS = 24 * 60 * 60_000;
const PROGRAMMES_MAX = 2_000;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const word = (value: unknown): string => (typeof value === "string" ? value.trim().toLowerCase() : "");

/** Ce qu'on a compris d'un programme ; `why` : pourquoi il ne sert pas. */
export interface AwinProgramme {
  id: number;
  name: string;
  domains: string[];
  french: boolean;
  why: "inactive" | "not_joined" | "no_deep_link" | "deep_link_unknown" | "no_domain" | null;
}

/** Les sites acceptés, écrits en liste d'objets, en liste de textes ou en objet. */
export function awinDomains(value: unknown): string[] {
  const entries = Array.isArray(value) ? value : isRow(value) ? Object.values(value).flat() : [];
  return [...new Set(entries.flatMap((entry) => programmeDomain(isRow(entry) ? entry.domain : entry) ?? []))];
}

/** Un programme de la liste et son détail (null : pas de réponse lisible). null : ligne illisible. */
export function readAwinProgramme(row: unknown, details: unknown): AwinProgramme | null {
  if (!isRow(row)) return null;
  const id = Number(row.id ?? row.advertiserId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const top = isRow(details) ? details : {};
  const info = isRow(top.programmeInfo) ? { ...top, ...top.programmeInfo } : top;
  const name = typeof row.name === "string" && row.name.trim() ? row.name.trim().slice(0, 80) : `programme ${id}`;
  const listed = awinDomains(row.validDomains);
  const detailed = listed.length > 0 ? listed : awinDomains(info.validDomains);
  const shown = programmeDomain(row.displayUrl);
  const domains = detailed.length > 0 ? detailed : shown ? [shown] : [];
  const status = word(row.status);
  const membership = word(info.membershipStatus);
  const why =
    (status !== "" && status !== "active") || word(info.linkStatus) === "offline"
      ? "inactive"
      : membership !== "" && membership !== "joined"
        ? "not_joined"
        : info.deeplinkEnabled === false
          ? "no_deep_link"
          : info.deeplinkEnabled !== true
            ? "deep_link_unknown"
            : domains.length === 0
              ? "no_domain"
              : null;
  const region = isRow(row.primaryRegion) ? row.primaryRegion : {};
  return { id, name, domains, french: word(region.countryCode) === "fr", why };
}

/** Le lien d'Awin vers une page. `cons=1` : seul un membre qui a accepté le
 * suivi des achats reçoit un lien affilié (consent.ts) ; Awin demande de
 * toujours le dire. */
export function awinLink(advertiserId: number, publisherId: string, page: string, ref: string, piece: string | null = null): string {
  return `https://www.awin1.com/cread.php?awinmid=${advertiserId}&awinaffid=${publisherId}&clickref=${ref}${piece === null ? "" : `&clickref2=${piece}`}&cons=1&ued=${encodeURIComponent(page)}`;
}

const details = new Map<number, { at: number; value: unknown }>();

/** Tous les programmes rejoints, avec ce qu'on en a compris (lève AwinError si la liste ne vient pas). */
export async function readAwinProgrammes(account: AwinAccount, tools: AwinTools = {}): Promise<AwinProgramme[]> {
  const now = tools.now ?? Date.now;
  const rows = await askAwin(account, "programmes?relationship=joined", tools);
  if (!Array.isArray(rows)) throw new Error("Réponse d'Awin illisible");
  const programmes: AwinProgramme[] = [];
  for (const row of rows.slice(0, PROGRAMMES_MAX)) {
    const first = readAwinProgramme(row, null);
    if (!first) continue;
    let known = details.get(first.id);
    if (!known || now() - known.at >= AWIN_DETAILS_MS) {
      try {
        known = { at: now(), value: await askAwin(account, `programmedetails?advertiserId=${first.id}`, tools) };
        details.set(first.id, known);
      } catch (error) {
        // Clé refusée ou trop d'appels : inutile d'insister pour les suivants.
        if (error instanceof AwinError && [401, 403, 429].includes(error.status)) throw error;
      }
    }
    programmes.push(readAwinProgramme(row, known?.value ?? null)!);
  }
  return programmes;
}

/** Les programmes prêts à servir ; à site égal, celui de la France d'abord. */
export function usableAwinProgrammes(programmes: readonly AwinProgramme[], publisherId: string): Programme[] {
  return programmes
    .filter((programme) => programme.why === null)
    .sort((a, b) => Number(b.french) - Number(a.french) || a.id - b.id)
    .map((programme) => ({
      network: "awin",
      name: programme.name,
      domains: programme.domains,
      link: (page, ref, piece) => awinLink(programme.id, publisherId, page, ref, piece),
    }));
}

let timers: NodeJS.Timeout[] = [];
let running: Promise<void> | null = null;

/** Une relecture. En panne : les programmes connus servent encore (26 heures au plus). */
export function refreshAwin(fastify: Pick<FastifyInstance, "log">, account: AwinAccount, tools: AwinTools = {}): Promise<void> {
  running ??= readAwinProgrammes(account, tools)
    .then((programmes) => {
      const usable = usableAwinProgrammes(programmes, account.publisherId);
      setReadProgrammes(usable, (tools.now ?? Date.now)());
      fastify.log.info({ joined: programmes.length, usable: usable.length }, "Affiliation : programmes Awin relus");
    })
    .catch((error: unknown) => {
      fastify.log.warn({ status: error instanceof AwinError ? error.status : null, name: error instanceof Error ? error.name : null }, "Affiliation : programmes Awin illisibles, les derniers connus servent encore");
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** Démarre les relectures (server.ts) : les programmes toutes les 6 heures, les achats toutes les 10 minutes
 * (rien sans la migration 0063). Interrupteur éteint ou compte absent : rien. */
export function startAwin(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, tools: AwinTools = {}): boolean {
  const account = env.AFFILIATE_ENABLED ? awinAccount() : null;
  if (!account || timers.length > 0) return false;
  const programmes = () => void refreshAwin(fastify, account, tools);
  const sales = () => void refreshAwinSales(fastify, account, tools);
  programmes();
  sales();
  timers = [setInterval(programmes, AWIN_REFRESH_MS), setInterval(sales, AWIN_SALES_MS)];
  for (const timer of timers) timer.unref?.();
  return true;
}

/** Tests seulement. */
export async function resetAwin(): Promise<void> {
  for (const timer of timers) clearInterval(timer);
  timers = [];
  while (running) await running;
  await resetAwinSales();
  await resetAwinQueue();
  details.clear();
}
