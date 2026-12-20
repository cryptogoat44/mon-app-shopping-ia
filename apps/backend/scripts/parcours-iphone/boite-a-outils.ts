// Vérification de l'app iPhone sur le simulateur (lot 3bis) — boîte à outils.
// Même esprit que parcours-ecran (site) :
// - refuse de tourner si le serveur ou l'app ne visent pas spotto-dev ;
// - démarre le serveur local avec une clé SerpApi volontairement invalide
//   (aucun crédit) et Metro (code de l'app servi au simulateur) ;
// - comptes de test SANS mot de passe : la session est ouverte par le lien
//   « mot de passe oublié » (jetons générés par l'administration de
//   spotto-dev, gardés en mémoire, jamais affichés ni écrits dans un
//   fichier) — aucune saisie d'identifiant dans l'app. Ce lien est ouvert
//   par l'outil lui-même : Maestro, qui consigne ses commandes dans ses
//   journaux, ne le voit jamais ;
// - comptes et leurs fichiers toujours supprimés à la fin, même en cas d'échec
//   ou d'arrêt (Ctrl+C, un second Ctrl+C, terminal fermé : le nettoyage va
//   jusqu'au bout ; le serveur local, dans son propre groupe, reste en vie
//   jusque-là) ;
// - « preparer-complet » seulement : galerie simulée dans le serveur local
//   (galerie-simulee.ts : pages d'example.com servies sur place, galerie de
//   photos des pièces allumée pour ce serveur seulement).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { CONSENT_VERSIONS } from "@monapp/shared-types";
import { assertDevSupabaseUrl } from "../lib/dev-database.js";
import { CLE_SIMULATION, FICHIER_SIMULATION, MARQUE_SIMULATION } from "../lib/simulation-anthropic.js";
import { FICHIER_SIMULATION_SERPAPI, MARQUE_SIMULATION_SERPAPI } from "../lib/simulation-serpapi.js";
import { FICHIER_PANNE_AUTH, FICHIER_SIGNAL_PANNE, MARQUE_PANNE_AUTH } from "../lib/simulation-panne-auth.js";
import { lireReponses, type ReponseServeur } from "../lib/journal-serveur.js";
import { codeSansSentry } from "../parcours-ecran/garde-statistiques.js";
import { PLAFOND_SERPAPI_PARCOURS } from "../lib/plafond-parcours.js";
import { supprimerCompteParLApp, viderDossiersDuCompte } from "../lib/suppression-compte-test.js";
import { FICHIER_GALERIE_SIMULEE, MARQUE_GALERIE_SIMULEE } from "./galerie-simulee.js";
import { memesColonnes } from "./donnees-completes.js";

const HERE = fileURLToPath(new URL(".", import.meta.url));
export const ROOT = resolve(HERE, "../../../..");
const BACKEND_DIR = join(ROOT, "apps/backend");
const MOBILE_DIR = join(ROOT, "apps/mobile");
export const API_PORT = 3000;
export const METRO_PORT = 8081;
export const BUNDLE_ID = "com.spottoshop.app";
/** Ouvre l'app de développement sur le code servi par Metro. */
export const LIEN_DEV_CLIENT = `exp+spotto://expo-development-client/?url=${encodeURIComponent(`http://localhost:${METRO_PORT}`)}`;
const XCODE = "/Applications/Xcode.app/Contents/Developer";
const JAVA_HOME = "/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home";

/** Variables d'environnement des outils Apple et de Maestro (sans sudo ni réglage du Mac). */
export const OUTILS_ENV = {
  ...process.env,
  DEVELOPER_DIR: XCODE,
  JAVA_HOME,
  PATH: `${JAVA_HOME}/bin:${process.env.PATH ?? ""}`,
  MAESTRO_CLI_NO_ANALYTICS: "1",
  MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true",
};

export function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

/** Image de démonstration fabriquée sur place : un fond de couleur et un mot. */
export async function image(texte: string, fond: string, largeur = 900, hauteur = 1200): Promise<Buffer> {
  const svg = `<svg width="${largeur}" height="${hauteur}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="${fond}"/>
    <text x="50%" y="52%" font-family="Georgia, serif" font-size="96" fill="#FAF9F7" text-anchor="middle">${texte}</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

export async function ok(reponse: Response, quoi: string): Promise<Response> {
  if (!reponse.ok) throw new Error(`${quoi} impossible (${reponse.status})`);
  return reponse;
}

export interface Compte {
  id: string;
  email: string;
  username: string;
  displayName: string;
  /** Jeton d'une session de l'administration, pour préparer les données (jamais affiché). */
  jeton: string;
}

export interface Outils {
  udid: string;
  apiUrl: string;
  admin: SupabaseClient;
  sortie: string;
  creerCompte(label: string, displayName: string): Promise<Compte>;
  /** Lien « mot de passe oublié » qui ouvre une session dans l'app (jetons frais, jamais affichés). */
  lienSession(compte: Compte): Promise<string>;
  api(compte: Compte, method: string, path: string, body?: unknown): Promise<Response>;
  xcrun(args: string[]): string;
  /** Ouvre un lien dans le simulateur (jamais transmis à Maestro ni affiché). */
  ouvrirLien(lien: string): void;
  /** Relance l'app sur le code servi par Metro, sans le menu de développement. */
  relancerApp(): void;
  /** Lignes écrites par la simulation d'Anthropic (scénarios à IA simulée). */
  simulation(): string[];
  /** Réponses du serveur local depuis son démarrage (méthode, chemin, code ; jamais de jeton). */
  reponsesServeur(): ReponseServeur[];
  /** La session de l'app est-elle encore rangée sur le simulateur ? (présence seulement, jamais lue) */
  sessionStockee(): boolean;
  /** Coupure simulée vers Supabase Auth au prochain contrôle de session (scénario relance-session-panne). */
  declencherPanneAuth(): void;
}

export function xcrun(args: string[]): string {
  const r = spawnSync("xcrun", args, { env: OUTILS_ENV, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`xcrun ${args.slice(0, 3).join(" ")} a échoué : ${(r.stderr || r.stdout).slice(-300)}`);
  return r.stdout;
}

/** Simulateur iPhone démarré, avec l'app de développement installée. */
function simulateur(): string {
  const listes = JSON.parse(xcrun(["simctl", "list", "devices", "booted", "-j"])) as { devices: Record<string, { udid: string; name: string }[]> };
  const iphone = Object.values(listes.devices).flat().find((d) => d.name.startsWith("iPhone"));
  if (!iphone) throw new Error("Aucun simulateur iPhone démarré (ouvrez Simulator).");
  xcrun(["simctl", "get_app_container", iphone.udid, BUNDLE_ID]);
  return iphone.udid;
}

async function attendre(url: string, contient: string, delaiMs: number): Promise<void> {
  const fin = Date.now() + delaiMs;
  while (Date.now() < fin) {
    const texte = await fetch(url).then((r) => r.text()).catch(() => "");
    if (texte.includes(contient)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Pas de réponse de ${url}`);
}

async function portLibre(port: number): Promise<boolean> {
  return fetch(`http://localhost:${port}`, { signal: AbortSignal.timeout(1000) }).then(() => false, () => true);
}

/** Fichiers que lit Expo pour l'app en développement (@expo/env : le plus précis l'emporte sur .env). */
const FICHIERS_ENV_APP = [".env", ".env.development", ".env.local", ".env.development.local"] as const;

/** Toutes les valeurs que l'app peut recevoir pour `cle` : celle de chaque fichier lu par Expo, et celle du terminal,
 * qui l'emporte sur tous les fichiers (@expo/env n'écrase jamais une variable déjà définie) et que Metro reçoit telle
 * quelle (OUTILS_ENV). Relecture finale du lot 8 : seul apps/mobile/.env était contrôlé ; une adresse posée dans
 * .env.local ou dans le terminal passait le garde-fou. */
function valeursApp(cle: string): { origine: string; valeur: string }[] {
  const valeurs: { origine: string; valeur: string }[] = [];
  for (const nom of FICHIERS_ENV_APP) {
    const chemin = join(MOBILE_DIR, nom);
    const valeur = existsSync(chemin) ? loadEnv({ path: chemin, processEnv: {} }).parsed?.[cle] : undefined;
    if (valeur !== undefined) valeurs.push({ origine: `apps/mobile/${nom} (${cle})`, valeur });
  }
  const terminal = (OUTILS_ENV as NodeJS.ProcessEnv)[cle];
  if (terminal !== undefined) valeurs.push({ origine: `variable ${cle} du terminal`, valeur: terminal });
  return valeurs;
}

function verifierEnvironnement(): { mobileEnv: Record<string, string> } {
  loadEnv({ path: join(BACKEND_DIR, ".env") });
  const mobileEnv = loadEnv({ path: join(MOBILE_DIR, ".env"), processEnv: {} }).parsed ?? {};
  assertDevSupabaseUrl(process.env.SUPABASE_URL, "apps/backend/.env (SUPABASE_URL)");
  // Chaque valeur possible, pas seulement celle de apps/mobile/.env : aucune ne peut viser autre chose que spotto-dev-2
  // ou le serveur local.
  const supabaseApp = valeursApp("EXPO_PUBLIC_SUPABASE_URL");
  if (supabaseApp.length === 0) assertDevSupabaseUrl(undefined, "apps/mobile/.env (EXPO_PUBLIC_SUPABASE_URL)");
  for (const { origine, valeur } of supabaseApp) assertDevSupabaseUrl(valeur, origine);
  const apiApp = valeursApp("EXPO_PUBLIC_API_URL");
  const autreServeur = apiApp.find(({ valeur }) => valeur !== `http://localhost:${API_PORT}`);
  if (apiApp.length === 0 || autreServeur) {
    throw new Error(`${autreServeur?.origine ?? "apps/mobile/.env (EXPO_PUBLIC_API_URL)"} doit viser le serveur local (http://localhost:${API_PORT}).`);
  }
  if (!existsSync(XCODE)) throw new Error("Xcode est introuvable dans /Applications.");
  if (spawnSync("maestro", ["--version"], { env: OUTILS_ENV }).status !== 0) throw new Error("Maestro est introuvable (brew install mobile-dev-inc/tap/maestro).");
  return { mobileEnv };
}

/** Serveur local et Metro ; leurs journaux vont dans un dossier temporaire
 * (hors du dépôt), utile pour comprendre un échec. */
function demarrerServeurs(iaSimulee: boolean, serpapiSimule: boolean, panneAuth: boolean, sentry: boolean, galerieSimulee: boolean): { serveur: ChildProcess; metro: ChildProcess; journaux: string } {
  const journaux = mkdtempSync(join(tmpdir(), "parcours-iphone-journaux-"));
  // Relecture finale du lot 8 : le serveur relit apps/backend/.env au démarrage (src/env.ts, « dotenv/config »), et
  // dotenv remet toute variable ABSENTE : les « delete » ci-dessous n'avaient aucun effet (la vraie clé d'Anthropic et
  // l'adresse Sentry revenaient). Le serveur lit donc un fichier vide (DOTENV_CONFIG_PATH, option de dotenv/config) :
  // il a déjà tout ce qu'il faut, l'outil a chargé ce même .env (verifierEnvironnement).
  const envVide = join(journaux, "vide.env");
  writeFileSync(envVide, "");
  // Jamais de vraie clé d'Anthropic ; avec l'IA simulée, une clé factice et
  // le module de simulation (aucun appel réel).
  const env: NodeJS.ProcessEnv = { ...process.env, DOTENV_CONFIG_PATH: envVide, PORT: String(API_PORT), SERPAPI_KEY: "cle-invalide-parcours-iphone", ...PLAFOND_SERPAPI_PARCOURS };
  // Jamais de Sentry : une erreur provoquée par un parcours ne part nulle part.
  delete env.SENTRY_DSN;
  delete env.ANTHROPIC_API_KEY;
  if (iaSimulee) env.ANTHROPIC_API_KEY = CLE_SIMULATION;
  // Jamais d'essayage virtuel payant (FASHN, IA facturée à l'essai) : éteint pour ce serveur, quoi que dise le .env.
  delete env.TRYON_ENABLED;
  delete env.FASHN_API_KEY;
  // Galerie simulée (preparer-complet) : la galerie des pièces est allumée
  // pour CE serveur seulement, et ses pages sont servies par la simulation.
  if (galerieSimulee) env.MERCHANT_GALLERY_ENABLED = "true";
  // SerpApi simulée (lot 4 ter) : propositions fabriquées sur le Mac, pour montrer l'écran des résultats.
  // Coupure simulée vers Supabase Auth (lot 4 ter, relances) : seulement sur signal de l'outil.
  const imports = [
    ...(iaSimulee ? ["--import", FICHIER_SIMULATION] : []),
    ...(serpapiSimule ? ["--import", FICHIER_SIMULATION_SERPAPI] : []),
    ...(panneAuth ? ["--import", FICHIER_PANNE_AUTH] : []),
    ...(galerieSimulee ? ["--import", FICHIER_GALERIE_SIMULEE] : []),
  ];
  const args = ["tsx", ...imports, "src/server.ts"];
  // Chaque processus écrit DIRECTEMENT dans son journal : pendant un parcours
  // Maestro (lancé en mode bloquant), l'outil ne lit plus rien ; un tuyau non
  // vidé finirait par bloquer le serveur, et les dernières lignes manqueraient
  // au contrôle final (constaté au lot 4, temps 1 bis).
  // Relecture finale du lot 8 : le serveur dans son propre groupe de processus (detached). Ctrl+C dans le terminal
  // atteint tout le groupe au premier plan : le serveur s'arrêtait AVANT le nettoyage, qui ne pouvait plus supprimer les
  // comptes par l'app (DELETE /api/me) et passait par l'administration, qui laisse les fichiers (photos, avatars) dans le
  // stockage. Il est arrêté par arreterServeur, à la fin du nettoyage, ou à la sortie de l'outil quoi qu'il arrive.
  const journalServeur = openSync(join(journaux, "serveur.log"), "a");
  const serveur = spawn("npx", args, { cwd: BACKEND_DIR, env, stdio: ["ignore", journalServeur, journalServeur], detached: true });
  closeSync(journalServeur);
  process.on("exit", () => arreterServeur(serveur));
  // Metro sans « CI » : sinon il ne recharge pas le code modifié. App sans
  // Sentry (une variable définie ici l'emporte sur apps/mobile/.env), sauf le
  // scénario « natif », qui lui envoie volontairement une erreur de test ;
  // cache vidé, sinon l'ancienne adresse pourrait rester dans le code servi.
  const sansCi: NodeJS.ProcessEnv = sentry ? { ...OUTILS_ENV } : { ...OUTILS_ENV, EXPO_PUBLIC_SENTRY_DSN: "" };
  delete sansCi.CI;
  // Mode développement : Expo lit alors exactement les fichiers contrôlés par verifierEnvironnement (FICHIERS_ENV_APP).
  delete sansCi.NODE_ENV;
  delete sansCi.BABEL_ENV;
  const journalMetro = openSync(join(journaux, "metro.log"), "a");
  const metro = spawn("npx", ["expo", "start", "--dev-client", "--clear", "--port", String(METRO_PORT)], { cwd: MOBILE_DIR, env: sansCi, stdio: ["ignore", journalMetro, journalMetro] });
  closeSync(journalMetro);
  return { serveur, metro, journaux };
}

/** Arrête le serveur local et tout son groupe (npx, tsx, node) ; sans effet s'il est déjà arrêté. Synchrone : appelé
 * aussi à la sortie de l'outil (« exit »). */
function arreterServeur(serveur: ChildProcess): void {
  if (serveur.pid === undefined || serveur.exitCode !== null || serveur.signalCode !== null) return;
  try {
    process.kill(-serveur.pid, "SIGTERM");
  } catch {
    // Groupe déjà parti.
  }
}

async function ouvrirSession(admin: SupabaseClient, anon: SupabaseClient, email: string): Promise<Session> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  const hash = data?.properties?.hashed_token;
  if (error || !hash) throw new Error(`Lien de récupération impossible : ${error?.message ?? "?"}`);
  const verif = await anon.auth.verifyOtp({ type: "recovery", token_hash: hash });
  if (verif.error || !verif.data.session) throw new Error(`Session de test impossible : ${verif.error?.message ?? "?"}`);
  return verif.data.session;
}

/** Comptes « à jour » : documents acceptés, choix « statistiques » (refus) enregistré. */
async function accepterDocuments(admin: SupabaseClient, id: string): Promise<void> {
  const now = new Date().toISOString();
  // Point 78 (recette du lot 8) : chaque ligne d'un lot porte les mêmes colonnes (donnees-completes.ts, memesColonnes) ;
  // la date qui n'a pas lieu d'être est écrite null, comme supabase-js l'écrivait déjà pour une colonne absente.
  const lignes = [
    { user_id: id, type: "terms", granted_at: now, revoked_at: null, document_version: CONSENT_VERSIONS.terms },
    { user_id: id, type: "age_declaration", granted_at: now, revoked_at: null, document_version: CONSENT_VERSIONS.age_declaration },
    { user_id: id, type: "privacy_policy", granted_at: now, revoked_at: null, document_version: CONSENT_VERSIONS.privacy_policy },
    { user_id: id, type: "analytics", granted_at: null, revoked_at: now, document_version: CONSENT_VERSIONS.analytics },
  ];
  memesColonnes(lignes, "Acceptations du compte de test");
  const { error } = await admin.from("consents").insert(lignes);
  if (error) throw new Error(`Acceptations du compte de test impossibles : ${error.message}`);
}

/** Lance un parcours sur le simulateur ; tout ce qui a été créé est nettoyé ensuite, quoi qu'il arrive. */
/** Lignes de la simulation dans le journal du serveur local. */
function lignesSimulation(journaux: string): string[] {
  const fichier = join(journaux, "serveur.log");
  if (!existsSync(fichier)) return [];
  return readFileSync(fichier, "utf8").split("\n").filter((ligne) => ligne.startsWith("[simulation Anthropic]"));
}

/** Sans l'annonce d'une simulation, le parcours s'arrête : une clé factice
 * partirait sinon chez Anthropic (ou chez SerpApi). */
async function attendreSimulation(journaux: string, marque: string, delaiMs: number): Promise<void> {
  const fichier = join(journaux, "serveur.log");
  const fin = Date.now() + delaiMs;
  while (Date.now() < fin) {
    if (existsSync(fichier) && readFileSync(fichier, "utf8").split("\n").includes(marque)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Simulation absente (« ${marque} ») : parcours arrêté, aucun appel envoyé.`);
}

export async function lancerParcours(
  sortieNom: string,
  scenario: (o: Outils) => Promise<void>,
  options: { iaSimulee?: boolean; serpapiSimule?: boolean; panneAuth?: boolean; sentry?: boolean; galerieSimulee?: boolean } = {}
): Promise<void> {
  verifierEnvironnement();
  for (const port of [API_PORT, METRO_PORT]) {
    if (!(await portLibre(port))) throw new Error(`Le port ${port} est déjà utilisé : arrêtez ce qui tourne dessus, puis relancez.`);
  }
  const udid = simulateur();
  // Lot 4 ter : plus aucun accès aux photos accordé d'avance — l'app ne le
  // demande qu'après « Oui, me la proposer » (parcours 13 et 19).
  // Relecture finale du lot 8 : à l'arrêt (Ctrl+C, signal, erreur), plus aucune requête de préparation ne part, et le
  // nettoyage attend la fin de celles déjà parties (un compte en cours de création échappait à la liste ; une photo
  // déposée après le vidage du dossier du compte restait dans le stockage). `admin` (donné au scénario) et `api` passent
  // par fetchSuivi ; le nettoyage a son propre client, jamais bloqué.
  let arretDemande = false;
  const enCours = new Set<Promise<unknown>>();
  const suivre = <T>(travail: Promise<T>): Promise<T> => {
    const fin = travail.then(
      () => undefined,
      () => undefined
    );
    enCours.add(fin);
    void fin.then(() => enCours.delete(fin));
    return travail;
  };
  const fetchSuivi: typeof fetch = (entree, init) =>
    arretDemande ? Promise.reject(new Error("Arrêt demandé : préparation interrompue, plus rien n'est envoyé.")) : suivre(fetch(entree, init));
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, global: { fetch: fetchSuivi } });
  const adminNettoyage = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const apiUrl = `http://localhost:${API_PORT}`;
  const sortie = join(ROOT, "docs", sortieNom);
  mkdirSync(sortie, { recursive: true });
  const comptes: Compte[] = [];
  rmSync(FICHIER_SIGNAL_PANNE, { force: true });
  const { serveur, metro, journaux } = demarrerServeurs(
    options.iaSimulee === true,
    options.serpapiSimule === true,
    options.panneAuth === true,
    options.sentry === true,
    options.galerieSimulee === true
  );
  let nettoyage: Promise<void> | null = null;

  const supprimerComptes = async () => {
    arretDemande = true;
    log("Nettoyage…");
    // Les requêtes déjà parties finissent d'abord (30 s au plus).
    let delai: NodeJS.Timeout | undefined;
    await Promise.race([Promise.allSettled([...enCours]), new Promise<void>((fini) => (delai = setTimeout(fini, 30_000)))]);
    clearTimeout(delai);
    for (const compte of comptes) {
      // Jeton frais : celui de la création expire au bout d'une heure, et « preparer » / « preparer-complet » attendent
      // souvent bien plus longtemps avant Ctrl+C (DELETE /api/me était alors refusé).
      try {
        compte.jeton = (await ouvrirSession(adminNettoyage, anon, compte.email)).access_token;
      } catch {
        // Le jeton de la création, faute de mieux.
      }
      let restes = 0;
      if (!(await supprimerCompteParLApp(apiUrl, adminNettoyage, compte))) {
        // Serveur local injoignable : l'administration supprime le compte mais laisse ses fichiers, effacés ici.
        restes = await viderDossiersDuCompte(adminNettoyage, compte.id).catch(() => 1);
        await adminNettoyage.auth.admin.deleteUser(compte.id).catch(() => {});
      }
      const { data } = await adminNettoyage.auth.admin.getUserById(compte.id);
      if (data?.user) log(`  ⚠ compte ${compte.username} NON supprimé — à supprimer à la main`);
      else if (restes > 0) log(`  ⚠ compte ${compte.username} supprimé, mais des fichiers restent dans le stockage (dossier ${compte.id}) — à supprimer à la main`);
      else log(`  compte ${compte.username} supprimé`);
    }
    spawnSync("xcrun", ["simctl", "terminate", udid, BUNDLE_ID], { env: OUTILS_ENV });
    arreterServeur(serveur);
    metro.kill("SIGTERM");
  };
  /** Un seul nettoyage, quel que soit le chemin (fin, erreur, signal) : les appels suivants attendent le même. */
  const nettoyer = () => (nettoyage ??= supprimerComptes());
  let signalRecu = false;
  const surSignal = (signal: NodeJS.Signals) => {
    // Terminal fermé : plus aucune sortie possible, le nettoyage continue sans rien afficher.
    if (signal === "SIGHUP") for (const flux of [process.stdout, process.stderr]) flux.on("error", () => {});
    if (signalRecu) {
      log("Nettoyage en cours : patientez, les comptes de test et leurs fichiers sont en train d'être supprimés.");
      return;
    }
    signalRecu = true;
    void nettoyer().finally(() => process.exit(1));
  };
  // Pas « once » : un second Ctrl+C ne doit pas couper le nettoyage en cours.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, surSignal);

  const outils: Outils = {
    udid,
    apiUrl,
    admin,
    sortie,
    creerCompte(label, displayName) {
      // Suivie en entier : le nettoyage attend qu'un compte en cours de création soit dans la liste.
      return suivre(
        (async () => {
          if (arretDemande) throw new Error("Arrêt demandé : aucun compte créé.");
          const suffixe = randomBytes(3).toString("hex");
          const email = `iphone-${label}-${suffixe}@example.com`;
          const username = `iphone_${label}_${suffixe}`.slice(0, 20);
          const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
          if (error || !data.user) throw new Error(`Création du compte de test impossible : ${error?.message ?? "?"}`);
          const compte: Compte = { id: data.user.id, email, username, displayName, jeton: "" };
          comptes.push(compte);
          await admin.from("profiles").update({ username, display_name: displayName }).eq("id", compte.id);
          await accepterDocuments(admin, compte.id);
          compte.jeton = (await ouvrirSession(admin, anon, email)).access_token;
          log(`  compte de test créé : ${username} (${displayName}), sans mot de passe`);
          return compte;
        })()
      );
    },
    async lienSession(compte) {
      const session = await ouvrirSession(admin, anon, compte.email);
      const params = new URLSearchParams({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_in: String(session.expires_in),
        token_type: "bearer",
        type: "recovery",
      });
      return `spotto://nouveau-mot-de-passe#${params.toString()}`;
    },
    async api(compte, method, path, body) {
      const isForm = body instanceof FormData;
      return fetchSuivi(`${apiUrl}${path}`, {
        method,
        headers: { authorization: `Bearer ${compte.jeton}`, ...(body !== undefined && !isForm ? { "content-type": "application/json" } : {}) },
        body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      });
    },
    xcrun,
    ouvrirLien(lien) {
      // Pas de xcrun() : son message d'erreur pourrait reprendre le lien.
      const r = spawnSync("xcrun", ["simctl", "openurl", udid, lien], { env: OUTILS_ENV, stdio: "ignore" });
      if (r.status !== 0) throw new Error("Ouverture du lien dans le simulateur impossible.");
    },
    relancerApp() {
      spawnSync("xcrun", ["simctl", "terminate", udid, BUNDLE_ID], { env: OUTILS_ENV });
      // Menu de développement : ni bouton flottant, ni présentation (captures propres).
      for (const [cle, valeur] of [["EXDevMenuShowFloatingActionButton", "NO"], ["EXDevMenuIsOnboardingFinished", "YES"]] as const) {
        xcrun(["simctl", "spawn", udid, "defaults", "write", BUNDLE_ID, cle, "-bool", valeur]);
      }
      xcrun(["simctl", "openurl", udid, LIEN_DEV_CLIENT]);
    },
    simulation: () => lignesSimulation(journaux).filter((ligne) => ligne !== MARQUE_SIMULATION),
    reponsesServeur: () => lireReponses(existsSync(join(journaux, "serveur.log")) ? readFileSync(join(journaux, "serveur.log"), "utf8") : ""),
    sessionStockee: () => sessionStockee(udid),
    declencherPanneAuth() {
      if (!options.panneAuth) throw new Error("Coupure simulée non chargée dans le serveur local.");
      writeFileSync(FICHIER_SIGNAL_PANNE, "");
    },
  };

  try {
    log(`Parcours iPhone — simulateur ${udid}, spotto-dev-2 uniquement, aucun crédit SerpApi.`);
    log(`  journaux du serveur local et de Metro : ${journaux}`);
    if (options.iaSimulee) {
      log("  IA d'Anthropic simulée dans le serveur local (aucun appel réel)");
      await attendreSimulation(journaux, MARQUE_SIMULATION, 60_000);
    }
    if (options.serpapiSimule) {
      log("  SerpApi simulée dans le serveur local (aucun appel réel, aucun crédit)");
      await attendreSimulation(journaux, MARQUE_SIMULATION_SERPAPI, 60_000);
    }
    if (options.panneAuth) {
      log("  coupures simulées vers Supabase Auth dans le serveur local (sur signal seulement)");
      await attendreSimulation(journaux, MARQUE_PANNE_AUTH, 60_000);
    }
    if (options.galerieSimulee) {
      log("  galerie simulée dans le serveur local (pages d'example.com servies sur place, aucune page réelle lue)");
      await attendreSimulation(journaux, MARQUE_GALERIE_SIMULEE, 60_000);
    }
    await attendre(`${apiUrl}/health`, "ok", 60_000);
    await attendre(`http://localhost:${METRO_PORT}/status`, "packager-status:running", 90_000);
    await preparerCodeApp(options.sentry === true);
    await scenario(outils);
    log(`Parcours terminé. Captures : docs/${sortieNom}/`);
  } finally {
    rmSync(FICHIER_SIGNAL_PANNE, { force: true });
    await nettoyer();
  }
}

/** Cache de Metro vidé (app servie sans Sentry) : le code de l'app est
 * préparé une première fois avant toute ouverture, et contrôlé — l'adresse
 * Sentry du projet ne doit pas s'y trouver (sauf `sentry`, scénario « natif »). */
async function preparerCodeApp(sentry: boolean): Promise<void> {
  log("  préparation du code de l'app par Metro (cache vidé, 1 à 2 min)…");
  const reponse = await fetch(`http://localhost:${METRO_PORT}/.expo/.virtual-metro-entry.bundle?platform=ios&dev=true&minify=false`, { signal: AbortSignal.timeout(300_000) });
  if (!reponse.ok) throw new Error(`Metro n'a pas pu préparer le code de l'app (${reponse.status}).`);
  const dsn = loadEnv({ path: join(MOBILE_DIR, ".env"), processEnv: {} }).parsed?.EXPO_PUBLIC_SENTRY_DSN;
  const code = await reponse.text();
  if (!sentry && !codeSansSentry(code, dsn)) throw new Error("Le code servi à l'app contient encore l'adresse Sentry du projet : parcours arrêté, rien n'a été envoyé.");
}

/** Session Supabase rangée par l'app (AsyncStorage du simulateur) : la clé
 * « sb-…-auth-token » et sa valeur (dans le manifeste, ou dans un fichier à
 * part nommé d'après la clé). Seule la présence est regardée. */
function sessionStockee(udid: string): boolean {
  const conteneur = xcrun(["simctl", "get_app_container", udid, BUNDLE_ID, "data"]).trim();
  const dossier = join(conteneur, "Library/Application Support", BUNDLE_ID, "RCTAsyncLocalStorage_V1");
  const manifeste = join(dossier, "manifest.json");
  if (!existsSync(manifeste)) return false;
  const brut: unknown = JSON.parse(readFileSync(manifeste, "utf8"));
  if (typeof brut !== "object" || brut === null) return false;
  return Object.entries(brut).some(
    ([cle, valeur]) => /^sb-[a-z0-9]+-auth-token$/.test(cle) && (valeur !== null || existsSync(join(dossier, createHash("md5").update(cle).digest("hex"))))
  );
}

/** Lance un fichier de parcours Maestro et dit s'il a abouti, sans s'arrêter.
 * Ses captures sont copiées dans `sortie` (celle d'un échec : ECHEC-<capture
 * ou parcours>.png) ; ses journaux restent dans un dossier temporaire,
 * supprimé aussitôt. */
export function essaiMaestro(udid: string, fichier: string, sortie: string, variables: Record<string, string> = {}): { ok: boolean; nom: string; erreurs: string } {
  const travail = mkdtempSync(join(tmpdir(), "parcours-iphone-maestro-"));
  const nom = variables.CAPTURE ?? (variables.PREFIXE ? `${variables.PREFIXE}-${basename(fichier, ".yaml")}` : basename(fichier, ".yaml"));
  try {
    const args = ["--device", udid, "test", fichier, "--test-output-dir", travail];
    for (const [cle, valeur] of Object.entries(variables)) args.push("-e", `${cle}=${valeur}`);
    const r = spawnSync("maestro", args, { cwd: travail, env: OUTILS_ENV, encoding: "utf8" });
    // Maestro range les captures demandées dans « takeScreenshot » ; les autres
    // accompagnent une étape non aboutie (y compris une attente facultative) :
    // gardées seulement si le parcours échoue (la dernière, par ordre d'étape).
    for (const capture of readdirSync(travail, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".png")).sort()) {
      if (capture.includes("/takeScreenshot/")) copyFileSync(join(travail, capture), join(sortie, basename(capture)));
      else if (r.status !== 0) copyFileSync(join(travail, capture), join(sortie, `ECHEC-${nom}.png`));
    }
    const resume = (r.stdout ?? "").split("\n").filter((l) => /COMPLETED|FAILED|WARNED/.test(l)).map((l) => `    ${l.trim()}`);
    log(resume.join("\n"));
    const erreurs = (r.stdout ?? "").split("\n").filter((l) => /FAILED|Element not found|Assertion|Invalid|Error/.test(l)).slice(0, 5).join("\n");
    return { ok: r.status === 0, nom, erreurs };
  } finally {
    rmSync(travail, { recursive: true, force: true });
  }
}

/** Lance un fichier de parcours Maestro ; s'arrête s'il échoue. */
export function maestro(udid: string, fichier: string, sortie: string, variables: Record<string, string> = {}): void {
  const essai = essaiMaestro(udid, fichier, sortie, variables);
  if (!essai.ok) throw new Error(`Parcours Maestro « ${essai.nom} » en échec :\n${essai.erreurs}`);
}
