// Lot 4 quater — plafond des recherches SerpApi (site) : plafond global (jour,
// mois de SerpApi) et part de chaque personne pour la journée.
//
//   pnpm --filter backend parcours-ecran lot-4-quater
//
// La réponse « plafond atteint » (429) est fabriquée DANS LE NAVIGATEUR, telle
// que le serveur l'envoie (le serveur lui-même est vérifié par
// tests/spotterFlow.test.ts, videoMoments.test.ts et searchCapacity.test.ts) :
// aucune requête ne part vers SerpApi ni vers l'IA. Photo : plafond du jour,
// du mois (avec la date du prochain renouvellement, décision du fondateur du
// 2026-10-11), part de la personne ; vidéo : plafond atteint avant l'analyse
// par l'IA. Français clair et anglais sombre.
// Lot limites annoncées : le compteur lu à l'accueil est fabriqué lui aussi
// (part de 8, remise à zéro au minuit de cette machine) ; les messages disent
// le chiffre de la part et « à partir de minuit ».
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright-core";
import sharp from "sharp";
import { SEARCH_CAPACITY_ERRORS, type SearchCapacityErrorBody, type SearchCapacityLimit, type SearchCapacityStatus } from "@monapp/shared-types";
import type { Parcours } from "../boite-a-outils.js";
import { genererVideosEssai } from "../../lib/videos-essai.js";
import { COMBOS, type Combo } from "./lot-3.js";
import { check, choisirFichier, ouvrirSpotter, ROUTE_ANALYSE_VIDEO, ROUTE_COMPTEUR, ROUTE_LANCEMENT, suivreRequetes, tuile, visible, type Envoi } from "./spotter-outils.js";
import { capteur, lancerPhoto, lancerVideo, nouveauCompte, TEXTES } from "./lot-4-ter-outils.js";

export const name = "Lot 4 quater — plafond des recherches (site)";
export const outputDir = "lot-4-quater-captures";
// Clé PostHog FACTICE : les envois sont interceptés, rien ne sort.
export const buildEnv = { EXPO_PUBLIC_POSTHOG_KEY: "phc_parcoursEcranFausseCle000000000", EXPO_PUBLIC_ENVIRONMENT: "development" };
// Analyse automatique active dans le serveur local (IA simulée) ; ses réponses sont de toute façon fabriquées ici.
export const simulatedAi = true;

const PLAFOND = {
  fr: {
    day: ["Le service de recherche est très sollicité aujourd'hui.", "Réessayez à partir de minuit."],
    month: ["Le service de recherche a atteint sa limite mensuelle.", "Réessayez à partir du 3 novembre."],
    user: ["Vous avez utilisé vos 8 recherches du jour.", "Réessayez à partir de minuit."],
    tropDeRecherches: "Trop de recherches d'un coup",
    retour: "Retour à Spotter",
  },
  en: {
    day: ["The search service is in very high demand today.", "Please try again after midnight."],
    month: ["The search service has reached its monthly limit.", "Please try again from November 3."],
    user: ["You've used your 8 searches for today.", "Please try again after midnight."],
    tropDeRecherches: "Too many searches at once",
    retour: "Back to Spotter",
  },
} as const;

/** Prochain renouvellement annoncé par le serveur pour le plafond du mois (date de Paris). */
const REPRISE = "2026-11-03";

/** Réponse 429 du serveur quand un plafond est atteint, fabriquée dans le navigateur. */
async function plafondAtteint(page: Page, motif: string, limit: SearchCapacityLimit): Promise<void> {
  const body: SearchCapacityErrorBody = { error: SEARCH_CAPACITY_ERRORS[limit], message: "…", ...(limit === "month" ? { resumesOn: REPRISE } : {}) };
  await page.route(motif, (route) => route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify(body) }));
}

/** Compteur lu à l'accueil (lot limites annoncées), fabriqué : service ouvert,
 * 6 recherches sur 8 (rien n'est annoncé, « Lancer » reste actif), remise à
 * zéro au minuit de cette machine — « à partir de minuit » quel que soit son
 * fuseau. Le serveur local, aux plafonds relevés, dirait « vos 1000000 recherches ». */
async function compteurOuvert(page: Page): Promise<void> {
  const minuit = new Date();
  minuit.setHours(24, 0, 0, 0);
  const body: SearchCapacityStatus = { user: { used: 2, limit: 8, remaining: 6, resetsAt: minuit.toISOString() }, service: { status: "open" }, remainingToday: 6 };
  await page.route(ROUTE_COMPTEUR, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }));
}

/** Le message du plafond, seul : ni « trop de recherches d'un coup », ni année ou code technique, ni correction à tenter, et le retour à Spotter. */
async function controlerMessage(page: Page, combo: Combo, limit: SearchCapacityLimit, ecran: string): Promise<void> {
  const T = TEXTES[combo.locale];
  const P = PLAFOND[combo.locale];
  const [titre, conseil] = P[limit];
  await page.getByRole("heading", { name: titre, exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  check((await visible(page, conseil).count()) === 1, `${ecran} : conseil « ${conseil} »`);
  check((await visible(page, P.tropDeRecherches).count()) === 0, `${ecran} : jamais « ${P.tropDeRecherches} »`);
  check((await page.getByText(/\d{4}/).filter({ visible: true }).count()) === 0, `${ecran} : ni année ni code technique affichés`);
  for (const correction of [T.reessayer, T.recadrer, T.sansTexte, T.moiMeme]) {
    check((await visible(page, correction).count()) === 0, `${ecran} : « ${correction} » n'est pas proposé`);
  }
  check((await page.getByRole("button", { name: P.retour, exact: true }).filter({ visible: true }).count()) === 1, `${ecran} : « ${P.retour} »`);
}

/** Photo, « Lancer » : le lancement reçoit « plafond atteint » ; aucun réessai automatique. */
async function photoPlafond(p: Parcours, page: Page, combo: Combo, fichier: string, limit: SearchCapacityLimit, ecran: string, problemes: string[]): Promise<void> {
  const suivi = suivreRequetes(page);
  await plafondAtteint(page, ROUTE_LANCEMENT, limit);
  await lancerPhoto(p, page, TEXTES[combo.locale], fichier);
  await controlerMessage(page, combo, limit, ecran);
  await page.waitForTimeout(2000);
  check(suivi.lancements.length === 1, `${ecran} : un seul lancement, aucun réessai automatique (${suivi.lancements.length})`);
  await capteur(p, page, combo, problemes)(ecran);
  await page.unroute(ROUTE_LANCEMENT);
}

/** Vidéo, mots, « Lancer », accord (premier usage) : l'analyse reçoit « plafond atteint » ; aucune identification. */
async function videoPlafond(p: Parcours, page: Page, combo: Combo, video: string, problemes: string[]): Promise<void> {
  const T = TEXTES[combo.locale];
  const ecran = "04-video-plafond-jour";
  const suivi = suivreRequetes(page);
  await plafondAtteint(page, ROUTE_ANALYSE_VIDEO, "day");
  await page.goto(`${p.siteUrl}/`);
  await tuile(page, T.ajouterVideo).waitFor({ timeout: 30_000 });
  await lancerVideo(page, T, T.description, video, choisirFichier);
  await visible(page, T.accord).waitFor({ timeout: 15_000 });
  await page.getByRole("button", { name: T.accepter, exact: true }).filter({ visible: true }).click();
  await controlerMessage(page, combo, "day", ecran);
  check((await visible(page, T.interrompue).count()) === 0, `${ecran} : pas « ${T.interrompue} »`);
  check(suivi.analyses === 1 && suivi.recherches === 0, `${ecran} : une analyse demandée, aucune identification (${suivi.analyses} / ${suivi.recherches})`);
  await capteur(p, page, combo, problemes)(ecran);
  await page.unroute(ROUTE_ANALYSE_VIDEO);
}

export async function run(p: Parcours): Promise<void> {
  const videos = await genererVideosEssai();
  const photoEssai = join(videos.dossier, "photo.jpg");
  writeFileSync(photoEssai, await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#26262A" } }).jpeg().toBuffer());
  const envois: Envoi[] = [];
  const problemes: string[] = [];
  try {
    for (const combo of [COMBOS[0]!, COMBOS[3]!]) {
      await p.step(`${combo.id} : photo (plafond du jour, du mois, part de la personne), vidéo (plafond atteint avant l'IA)`, async () => {
        const compte = await nouveauCompte(p, `q${combo.id.replace("-", "")}`);
        const page = await ouvrirSpotter(p, compte, combo, envois, TEXTES[combo.locale].ajouterVideo);
        // Le compteur déjà lu venait du serveur local : la page rechargée lit le compteur fabriqué.
        await compteurOuvert(page);
        await page.goto(`${p.siteUrl}/`);
        await tuile(page, TEXTES[combo.locale].ajouterVideo).waitFor({ timeout: 30_000 });
        await photoPlafond(p, page, combo, photoEssai, "day", "01-photo-plafond-jour", problemes);
        await photoPlafond(p, page, combo, photoEssai, "month", "02-photo-plafond-mois", problemes);
        await photoPlafond(p, page, combo, photoEssai, "user", "03-photo-part-personnelle", problemes);
        await videoPlafond(p, page, combo, videos.courte, problemes);
        await page.context().close();
      });
    }
    check(problemes.length === 0, `affichage :\n${problemes.join("\n")}`);
  } finally {
    rmSync(videos.dossier, { recursive: true, force: true });
  }
}
