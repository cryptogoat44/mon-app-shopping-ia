// Vérification de l'app iPhone sur le simulateur (lot 3bis), réutilisable.
//
//   pnpm --filter backend parcours-iphone natif      parcours complet (Maestro) + erreur de test Sentry
//   pnpm --filter backend parcours-iphone preparer   données de test prêtes et session ouverte dans
//                                                    l'app, puis attente (Ctrl+C : nettoyage)
//   pnpm --filter backend parcours-iphone preparer-complet
//                                                    comme « preparer », avec un jeu de données riche
//                                                    et inventé (preparer-complet.ts) : Louise, Camille
//                                                    et Inès (test), conversation de plus de 120
//                                                    messages, Fil de 22 publications (carrousel,
//                                                    commentaires), 64 recherches dont une avec
//                                                    galerie et « Le moins cher », collection d'amie,
//                                                    envies, Mes achats, invitation ; une courte vidéo
//                                                    dans la photothèque si ffmpeg est là. IA, SerpApi
//                                                    et pages de boutique simulées : aucun appel payant.
//                                                    Tout est supprimé à l'arrêt (Ctrl+C), même après
//                                                    une erreur
//   pnpm --filter backend parcours-iphone relance-session [n]
//                                                    lot 4 ter : n relances (20 par défaut), session
//                                                    contrôlée à chacune (docs/lot-4-ter-relances/)
//   pnpm --filter backend parcours-iphone relance-session-panne [n]
//                                                    idem, avec une coupure simulée de 1,5 s entre le
//                                                    serveur local et Supabase Auth avant chaque relance
//
// Prérequis : Xcode, Maestro (brew), un simulateur iPhone démarré avec l'app
// de développement installée (compilation : voir docs/journal-decisions.md,
// lot 3bis). Captures : docs/lot-3bis-captures/.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { essaiMaestro, image, lancerParcours, LIEN_DEV_CLIENT, log, maestro, ok, type Compte, type Outils } from "./boite-a-outils.js";
import { genererVideosEssai } from "../lib/videos-essai.js";
import { preparerComplet } from "./preparer-complet.js";
import { verifierSentry } from "./sentry.js";

const FLOWS = join(import.meta.dirname, "flows");
// Repère de Spotter, compte connecté : la case « Photo » des tuiles du haut (son nom lu, « Photo, Ajouter une photo »),
// avec ou sans la dernière vidéo proposée. Recette du lot 8 (point 79) : « Récemment spottées », attendu jusque-là,
// est sous le bas de l'écran de l'iPhone SE (375 × 667) ; les tuiles sont en haut de Spotter sur tous les iPhone.
// Recette du lot 9 : Maestro compare le nom lu en entier (« Photo, Ajouter une photo ») : d'où « .* » de chaque côté.
const REPERE_SPOTTER = ".*Ajouter une photo.*";
// Écrans possibles au démarrage, selon l'état laissé par la fois précédente.
const DEMARRAGE = "J.ai déjà un compte|Récemment spottées|.*Ajouter une photo.*|Nouveau mot de passe|Connexion à Spotto.*|Spotto est momentanément injoignable.*";

export interface Donnees {
  louise: Compte;
  camille: Compte;
  rechercheId: string;
  envieId: string;
  publicationId: string;
}

/** Données neutres : une pièce, une publication photo commentée par Camille,
 * une Envie avec lien marchand, un résultat du Spotter (aucun appel SerpApi). */
async function preparer(o: Outils): Promise<Donnees> {
  const louise = await o.creerCompte("l", "Louise (test)");
  const camille = await o.creerCompte("c", "Camille (test)");
  const piece = new FormData();
  piece.append("title", "Kelly 28");
  piece.append("category", "bags");
  piece.append("file", new Blob([new Uint8Array(await image("Kelly 28", "#6B4A3A"))], { type: "image/jpeg" }), "piece.jpg");
  const kelly = (await (await ok(await o.api(louise, "POST", "/api/vault", piece), "Ajout au Vault")).json()) as { id: string; imageUrl: string };
  const photo = new FormData();
  photo.append("type", "lifestyle");
  photo.append("privacy", "public");
  photo.append("caption", "Marais ✦");
  photo.append("file", new Blob([new Uint8Array(await image("✦", "#7A8B6F"))], { type: "image/jpeg" }), "photo.jpg");
  const publication = (await (await ok(await o.api(louise, "POST", "/api/posts", photo), "Publication")).json()) as { id: string };
  await ok(await o.api(camille, "POST", `/api/follows/${louise.id}`), "Abonnement");
  await ok(await o.api(camille, "POST", `/api/posts/${publication.id}/comments`, { body: "✦✦✦" }), "Commentaire");
  const envie = (await (
    await ok(
      await o.api(louise, "POST", "/api/wishlist", { title: "Kelly 28", imageUrl: kelly.imageUrl, priceMin: 1250, currency: "EUR", merchantName: "Example", merchantUrl: "https://example.com/kelly" }),
      "Envie"
    )
  ).json()) as { id: string };
  const { data: recherche, error } = await o.admin
    .from("product_searches")
    .insert({ user_id: louise.id, source_platform: "photo", method: "manual_screenshot", status: "completed" })
    .select("id")
    .single();
  if (error || !recherche) throw new Error(`Recherche de démonstration impossible : ${error?.message ?? "?"}`);
  const correspondance = { search_id: recherche.id, image_url: kelly.imageUrl, merchant_name: "Example" };
  const { data: matches, error: errMatches } = await o.admin
    .from("product_matches")
    .insert([
      { ...correspondance, rank: 1, product_name: "Kelly 28", price_min: 1250, price_max: 1250, currency: "EUR", merchant_url: "https://example.com/kelly" },
      { ...correspondance, rank: 2, product_name: "Tank 2024", price_min: 89.5, price_max: 89.5, currency: "USD", merchant_url: "https://example.com/tank" },
    ])
    .select("id, merchant_url");
  if (errMatches || !matches) throw new Error(`Propositions de démonstration impossibles : ${errMatches?.message ?? "?"}`);
  // Comme une vraie recherche : un lien « direct » par proposition (suivi des clics).
  const { error: errLiens } = await o.admin
    .from("affiliate_links")
    .insert(matches.map((m) => ({ product_match_id: m.id, network: "direct", affiliate_url: m.merchant_url })));
  if (errLiens) throw new Error(`Liens marchands de démonstration impossibles : ${errLiens.message}`);
  return { louise, camille, rechercheId: String(recherche.id), envieId: envie.id, publicationId: publication.id };
}

/** Deux photos dans la photothèque du simulateur (pour le choix de photo). */
async function photosSimulateur(o: Outils): Promise<void> {
  const dossier = mkdtempSync(join(tmpdir(), "parcours-iphone-"));
  for (const [nom, texte, fond] of [["veste", "Veste", "#5A4632"], ["sac", "Sac", "#2F3E4E"]] as const) {
    const fichier = join(dossier, `${nom}.jpg`);
    writeFileSync(fichier, await image(texte, fond, 1200, 1600));
    o.xcrun(["simctl", "addmedia", o.udid, fichier]);
  }
  rmSync(dossier, { recursive: true, force: true });
}

/** Vidéos d'essai ajoutées à la photothèque du simulateur. iOS les date
 * d'après la date inscrite dans le fichier : chacune est copiée avec la date
 * de l'instant (une seconde d'écart entre elles), si bien que la dernière de
 * la liste devient la plus récente de la galerie (« Votre dernière vidéo »). */
function ajouterVideos(o: Outils, fichiers: string[]): void {
  const maintenant = Date.now();
  fichiers.forEach((fichier, rang) => {
    const copie = fichier.replace(/(\.\w+)$/, `-${maintenant}-${rang}$1`);
    const date = new Date(maintenant + rang * 1000).toISOString();
    const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", fichier, "-c", "copy", "-map_metadata", "-1", "-metadata", `creation_time=${date}`, copie], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`Copie datée de la vidéo impossible : ${r.stderr.slice(-200)}`);
    o.xcrun(["simctl", "addmedia", o.udid, copie]);
  });
}

function etape(o: Outils, flow: string, variables: Record<string, string> = {}): void {
  const precision = variables.CAPTURE ?? variables.PREFIXE;
  log(`→ ${flow}${precision ? ` (${precision})` : ""}`);
  maestro(o.udid, join(FLOWS, `${flow}.yaml`), o.sortie, variables);
}

/** Connexion par le lien « mot de passe oublié » (ouvert par l'outil), puis
 * app relancée : la session doit être conservée. Connectée : le haut de
 * Spotter, visible sur tous les iPhone (REPERE_SPOTTER). */
async function connecter(o: Outils, compte: Compte, ecranConnecte = REPERE_SPOTTER): Promise<void> {
  o.relancerApp();
  etape(o, "00-lien-ouvert", { ATTENDRE: DEMARRAGE, CAPTURE: "00-demarrage" });
  o.ouvrirLien(await o.lienSession(compte));
  etape(o, "01-nouveau-mot-de-passe");
  o.relancerApp();
  etape(o, "00-lien-ouvert", { ATTENDRE: ecranConnecte, CAPTURE: "02-session-conservee-apres-relance" });
}

async function natif(o: Outils): Promise<void> {
  const d = await preparer(o);
  await photosSimulateur(o);
  await connecter(o, d.louise);
  for (const flow of ["02-photo-recadrage", "03-resultat-marchand-partage", "04-fil-profil-reglages"]) etape(o, flow);
  log("→ erreur de test Sentry (compte connecté)");
  await verifierSentry(o, d.louise);
  etape(o, "05-deconnexion");
}

/** Fin d'une exploration : identifiants (rien de secret) dans un fichier
 * temporaire privé, puis attente jusqu'à l'arrêt (Ctrl+C ou signal), qui
 * déclenche le nettoyage complet (lancerParcours). */
async function attendreArret(contexte: Record<string, string>): Promise<never> {
  const dossier = mkdtempSync(join(tmpdir(), "parcours-iphone-ctx-"));
  process.on("exit", () => rmSync(dossier, { recursive: true, force: true }));
  const fichier = join(dossier, "contexte.json");
  writeFileSync(fichier, JSON.stringify({ LIEN_DEV: LIEN_DEV_CLIENT, ...contexte }));
  chmodSync(fichier, 0o600);
  log(`Contexte des commandes d'exploration : ${fichier}`);
  log("Données prêtes, Louise (test) connectée. Arrêt (Ctrl+C ou signal) : nettoyage complet.");
  return new Promise<never>(() => {});
}

/** Exploration : données prêtes, session ouverte dans l'app, attente jusqu'à l'arrêt. */
async function attendreExploration(o: Outils): Promise<void> {
  const d = await preparer(o);
  await photosSimulateur(o);
  await connecter(o, d.louise);
  await attendreArret({ RECHERCHE: d.rechercheId, ENVIE: d.envieId, PUBLICATION: d.publicationId, LOUISE: d.louise.id });
}

/** Une vidéo courte (12 s) dans la photothèque du simulateur, pour le choix
 * d'un moment. Fabriquée sur place par ffmpeg (lib/videos-essai.ts) ; sans
 * ffmpeg sur le Mac, l'étape est sautée, sans faire échouer la préparation. */
async function videoCourte(o: Outils): Promise<void> {
  let videos: Awaited<ReturnType<typeof genererVideosEssai>>;
  try {
    videos = await genererVideosEssai();
  } catch (error) {
    log(`  ⚠ vidéo d'essai non ajoutée (${error instanceof Error ? error.message : String(error)})`);
    return;
  }
  try {
    ajouterVideos(o, [videos.courte]);
    log("  vidéo d'essai de 12 s ajoutée à la photothèque du simulateur");
  } finally {
    rmSync(videos.dossier, { recursive: true, force: true });
  }
}

/** Exploration avec le jeu de données riche (preparer-complet.ts) : Louise (test) connectée. */
async function attendreExplorationComplete(o: Outils): Promise<void> {
  const d = await preparerComplet(o);
  await photosSimulateur(o);
  await videoCourte(o);
  await connecter(o, d.louise);
  await attendreArret({
    LOUISE: d.louise.id,
    CAMILLE: d.camille.id,
    INES: d.ines.id,
    CONVERSATION: d.conversationId,
    RECHERCHE_GALERIE: d.rechercheGalerieId,
    PUBLICATION_CARROUSEL: d.publicationCarrouselId,
    COLLECTION: d.collectionId,
  });
}

// Repère de Spotter dans chaque langue de l'app (« Ajouter une photo »), avec ou sans la dernière vidéo proposée.
const LIBELLES = {
  fr: {
    ACCUEIL: REPERE_SPOTTER,
  },
  en: {
    ACCUEIL: ".*Add a photo.*",
  },
} as const;

/** Attentes avant une relance (secondes) : le serveur local reste inactif plus ou moins longtemps. */
const ATTENTES = [0, 10, 25, 45] as const;

/** Lot 4 ter, décision 5 : la session survit-elle aux relances ? `n` relances
 * contrôlées (Spotter ou accueil), avec les réponses du serveur local (codes
 * seulement) et la présence de la session rangée sur le simulateur. Toutes les
 * 5 relances, connexion fraîche par le lien juste avant, comme lors de
 * l'incident du 2026-10-07. Avec `panne` : coupure simulée de 1,5 s entre le
 * serveur local et Supabase Auth juste avant chaque relance. */
async function relancesSession(o: Outils, panne: boolean): Promise<void> {
  const n = Math.max(1, Number(process.argv[3] ?? 20) || 20);
  const compte = await o.creerCompte("r", "Relance (test)");
  await connecter(o, compte, LIBELLES.fr.ACCUEIL);
  const lignes: string[] = [];
  let perdues = 0;
  for (let i = 1; i <= n; i += 1) {
    const frais = i % 5 === 0;
    if (frais) {
      o.ouvrirLien(await o.lienSession(compte));
      etape(o, "01-nouveau-mot-de-passe");
    }
    const attente = frais ? 0 : ATTENTES[i % ATTENTES.length]!;
    await new Promise((resolve) => setTimeout(resolve, attente * 1000));
    const avant = o.reponsesServeur().length;
    if (panne) o.declencherPanneAuth();
    log(`→ relance ${i}/${n}${frais ? " (juste après une connexion par le lien)" : ` (après ${attente} s)`}`);
    o.relancerApp();
    const essai = essaiMaestro(o.udid, join(FLOWS, "18-relance-controle.yaml"), o.sortie, { ACCUEIL: LIBELLES.fr.ACCUEIL, CAPTURE: `relance-${String(i).padStart(2, "0")}` });
    const reponses = o.reponsesServeur().slice(avant).filter((r) => r.chemin === "/api/me" || r.chemin === "/api/consents");
    const stockee = o.sessionStockee();
    const codes = reponses.map((r) => `${r.chemin} ${r.code} (${r.dureeMs} ms)`).join(" ; ") || "—";
    lignes.push(`| ${i} | ${frais ? "lien, puis relance" : `${attente} s`} | ${essai.ok ? "Spotter" : "**accueil**"} | ${stockee ? "oui" : "**non**"} | ${codes} |`);
    if (!essai.ok) {
      perdues += 1;
      log(`  ⚠ session perdue (session rangée sur le simulateur : ${stockee ? "oui" : "non"}) — reconnexion pour continuer`);
      await connecter(o, compte, LIBELLES.fr.ACCUEIL);
    }
  }
  const titre = panne ? "avec coupure simulée de 1,5 s vers Supabase Auth avant chaque relance" : "conditions réelles";
  const rapport = [
    `# Relances de l'app iPhone — ${titre}`,
    "",
    `${n} relances, ${perdues} session(s) perdue(s). Serveur local et spotto-dev ; captures relance-NN.png.`,
    "",
    "| Relance | Avant | Écran | Session rangée | Réponses du serveur (/api/me, /api/consents) |",
    "|---|---|---|---|---|",
    ...lignes,
    "",
  ].join("\n");
  writeFileSync(join(o.sortie, "relances.md"), rapport);
  log(`  ${perdues} session(s) perdue(s) sur ${n} relances — rapport : relances.md`);
}

const SCENARIOS: Record<
  string,
  { run: (o: Outils) => Promise<void>; sortie: string; iaSimulee?: boolean; serpapiSimule?: boolean; panneAuth?: boolean; sentry?: boolean; galerieSimulee?: boolean }
> = {
  // « natif » envoie volontairement une erreur de test à Sentry (région UE) : seul scénario avec Sentry.
  natif: { run: natif, sortie: "lot-3bis-captures", sentry: true },
  preparer: { run: attendreExploration, sortie: "lot-3bis-captures" },
  // Jeu de données riche : IA et SerpApi simulées (une recherche lancée dans l'app ne coûte rien),
  // pages de boutique simulées (galerie des pièces, retour 64).
  "preparer-complet": { run: attendreExplorationComplete, sortie: "lot-3bis-captures", iaSimulee: true, serpapiSimule: true, galerieSimulee: true },
  "relance-session": { run: (o) => relancesSession(o, false), sortie: "lot-4-ter-relances" },
  "relance-session-panne": { run: (o) => relancesSession(o, true), sortie: "lot-4-ter-relances-panne", panneAuth: true },
};

const nom = process.argv[2] ?? "";
const scenario = SCENARIOS[nom];
if (!scenario) {
  console.error(`Indiquez un scénario : ${Object.keys(SCENARIOS).join(", ")}.`);
  process.exit(1);
}
lancerParcours(scenario.sortie, scenario.run, {
  iaSimulee: scenario.iaSimulee === true,
  serpapiSimule: scenario.serpapiSimule === true,
  panneAuth: scenario.panneAuth === true,
  sentry: scenario.sentry === true,
  galerieSimulee: scenario.galerieSimulee === true,
}).catch((error: unknown) => {
  console.error(`Erreur : ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
