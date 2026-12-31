// Boîte à outils du parcours à l'écran (Lot F) : réutilisable pour chaque lot.
//
// - refuse de s'exécuter si le serveur ou le site ne visent pas spotto-dev
//   (même protection que migrer-dev) ;
// - crée des comptes de test dont les mots de passe sont générés ici, gardés
//   en mémoire seulement : jamais affichés, jamais écrits dans un fichier ;
// - démarre le serveur local (clé SerpApi volontairement invalide : aucun
//   crédit ne peut être consommé) et le site local compilé ;
// - pilote un Chrome invisible au format iPhone et enregistre les captures ;
// - aucune statistique ni erreur ne part chez PostHog ou Sentry : site compilé
//   et serveur local sans Sentry, et garde-fou dans le navigateur
//   (garde-statistiques.ts) qui bloque et fait échouer le parcours ;
// - supprime TOUJOURS les comptes à la fin, même en cas d'échec ou de Ctrl+C.
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { chromium, type Browser, type BrowserContext, type Page, type Request } from "playwright-core";
import { CONSENT_VERSIONS } from "@monapp/shared-types";
import { assertDevSupabaseUrl } from "../lib/dev-database.js";
import { CLE_SIMULATION, FICHIER_SIMULATION, MARQUE_SIMULATION } from "../lib/simulation-anthropic.js";
import { codeSansSentry, GardeStatistiques } from "./garde-statistiques.js";
import { PLAFOND_SERPAPI_PARCOURS } from "../lib/plafond-parcours.js";
import { supprimerCompteParLApp } from "../lib/suppression-compte-test.js";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const BACKEND_DIR = join(ROOT, "apps/backend");
const MOBILE_DIR = join(ROOT, "apps/mobile");
const API_PORT = 3000;
const SITE_PORT = 8090;
// Chrome du Mac du fondateur ; dans une session Claude Code « cloud », le
// Chromium préinstallé (lot 5 : spotto-dev y devient joignable sur demande).
const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const CLOUD_CHROMIUM = "/opt/pw-browsers/chromium";
const CHROME = existsSync(MAC_CHROME) ? MAC_CHROME : CLOUD_CHROMIUM;

// Format iPhone (écran de 390 × 844 points, captures en 2×).
const IPHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: "fr-FR",
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
};

/** Textes de l'app attendus à la connexion et à l'arrivée sur Spotter, dans chaque langue. Comparés à fr.ts et à en.ts par
 * tests/parcoursEcranTextes.test.ts ; les scénarios les prennent ici, sans les recopier. */
export const TEXTES_CONNEXION = {
  fr: {
    email: "E-mail",
    motDePasse: "Mot de passe",
    seConnecter: "Se connecter",
    accueil: "Retrouvez une pièce vue dans une vidéo ou une photo.",
    derniereEtape: "Dernière étape",
  },
  en: {
    email: "Email",
    motDePasse: "Password",
    seConnecter: "Sign in",
    accueil: "Find a piece you saw in a video or a photo.",
    derniereEtape: "One last step",
  },
} as const;

export interface TestAccount {
  id: string;
  email: string;
  username: string;
  displayName: string;
  /** Jeton de session, pour préparer des données par l'API (jamais affiché). */
  token: string;
  /** Mot de passe généré : privé à ce module, jamais exposé ni journalisé. */
  readonly signIn: (page: Page) => Promise<void>;
}

export interface ImageStats {
  count: number;
  totalKo: number;
  maxConcurrent: number;
  largest: { host: string; ko: number }[];
}

export interface ScrollStats {
  frames: number;
  slowFrames: number; // images de plus de 50 ms (saccade visible)
  longTasks: number;
  longTasksMs: number;
  worstFrameMs: number;
}

export interface Parcours {
  siteUrl: string;
  apiUrl: string;
  outputDir: string;
  /** Arguments supplémentaires de la ligne de commande (ex. « avant »). */
  args: string[];
  /** Client d'administration de spotto-dev, pour préparer des données. */
  admin: SupabaseClient;
  /** `incompleteProfile` : compte sans nom d'utilisateur, qui arrive sur
   * « Dernière étape » à la connexion (comme un compte tout juste créé). */
  createAccount(label: string, displayName: string, options?: { incompleteProfile?: boolean; settled?: boolean }): Promise<TestAccount>;
  /** Téléphone au format iPhone ; `desktop: true` pour un écran d'ordinateur.
   * `locale` : langue du navigateur (défaut fr-FR) ; `colorScheme` : thème
   * clair ou sombre de l'appareil (lot 3). */
  newPhone(options?: { desktop?: boolean; locale?: string; colorScheme?: "light" | "dark" }): Promise<Page>;
  /** Suit les images chargées par la page à partir de maintenant. */
  trackImages(page: Page): () => ImageStats;
  /** Fait défiler la page et mesure la fluidité (Chrome invisible : indicatif). */
  measureScroll(page: Page, distancePx: number): Promise<ScrollStats>;
  writeReport(fileName: string, content: string): void;
  capture(page: Page, name: string): Promise<void>;
  api(account: TestAccount, method: string, path: string, body?: unknown): Promise<Response>;
  step<T>(title: string, fn: () => Promise<T>): Promise<T>;
  /** Lignes écrites par la simulation d'Anthropic (scénarios à IA simulée). */
  simulation: string[];
}

/** Serveur local : jamais de vraie clé d'Anthropic ; avec l'IA simulée, une
 * clé factice et le module de simulation (aucun appel réel). Jamais de
 * Sentry : une erreur provoquée par un parcours ne part nulle part. */
function startBackend(simulatedAi: boolean): ChildProcess {
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(API_PORT), SERPAPI_KEY: "cle-invalide-parcours-ecran", ...PLAFOND_SERPAPI_PARCOURS };
  delete env.SENTRY_DSN;
  delete env.ANTHROPIC_API_KEY;
  if (simulatedAi) env.ANTHROPIC_API_KEY = CLE_SIMULATION;
  const args = simulatedAi ? ["tsx", "--import", FICHIER_SIMULATION, "src/server.ts"] : ["tsx", "src/server.ts"];
  return spawn("npx", args, { cwd: BACKEND_DIR, env, stdio: ["ignore", simulatedAi ? "pipe" : "ignore", "ignore"] });
}

/** Attend l'annonce de la simulation ; sans elle, le parcours s'arrête (une
 * clé factice partirait sinon chez Anthropic). Garde ensuite ses lignes. */
function followSimulation(backend: ChildProcess, lines: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error("La simulation d'Anthropic n'a pas démarré : parcours arrêté, aucun appel envoyé.")), timeoutMs);
    let pending = "";
    backend.stdout?.on("data", (chunk) => {
      pending += String(chunk);
      const parts = pending.split("\n");
      pending = parts.pop() ?? "";
      for (const line of parts) {
        if (line === MARQUE_SIMULATION) {
          clearTimeout(timer);
          resolvePromise();
        } else if (line.startsWith("[simulation Anthropic]")) lines.push(line);
      }
    });
  });
}

/** Attend `attente`. Sinon (écran resté vide, vu trois fois les 15 et 16
 * octobre 2026), l'erreur dit ce qui restait en attente : requêtes (méthode,
 * hôte, chemin, durée — jamais les paramètres) et erreurs de la page. */
export async function attendreAvecReleve(page: Page, quoi: string, attente: () => Promise<unknown>): Promise<void> {
  const enCours = new Map<Request, number>();
  const erreurs: string[] = [];
  const debut = (requete: Request) => enCours.set(requete, Date.now());
  const fin = (requete: Request) => enCours.delete(requete);
  const erreur = (e: Error) => erreurs.push(e.message);
  page.on("request", debut);
  page.on("requestfinished", fin);
  page.on("requestfailed", fin);
  page.on("pageerror", erreur);
  try {
    await attente();
  } catch (cause) {
    const enAttente = [...enCours].map(([requete, depuis]) => {
      const adresse = new URL(requete.url());
      return `${requete.method()} ${adresse.host}${adresse.pathname} depuis ${Math.round((Date.now() - depuis) / 1000)} s`;
    });
    throw new Error(
      `${quoi} — requêtes en attente : ${enAttente.join(" ; ") || "aucune"} — erreurs de la page : ${erreurs.join(" | ") || "aucune"} (${String(cause)})`
    );
  } finally {
    page.off("request", debut);
    page.off("requestfinished", fin);
    page.off("requestfailed", fin);
    page.off("pageerror", erreur);
  }
}

function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

function waitForUrl(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolvePromise, reject) => {
    const attempt = () => {
      fetch(url)
        .then((r) => (r.ok ? resolvePromise() : retry()))
        .catch(retry);
    };
    const retry = () => (Date.now() > deadline ? reject(new Error(`Pas de réponse de ${url}`)) : setTimeout(attempt, 500));
    attempt();
  });
}

async function portFree(port: number): Promise<boolean> {
  try {
    await fetch(`http://localhost:${port}`, { signal: AbortSignal.timeout(1000) });
    return false;
  } catch {
    return true;
  }
}

// Site compilé servi localement : « /x » → x.html, « /a/<id> » → a/[id].html.
function serveStatic(dir: string, port: number): Promise<Server> {
  const types: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".json": "application/json",
    ".ttf": "font/ttf",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ico": "image/x-icon",
  };
  const resolveFile = (pathname: string): string | null => {
    const clean = decodeURIComponent(pathname).replace(/\/+$/, "") || "/index";
    const candidates = [join(dir, clean), join(dir, `${clean}.html`), join(dir, clean, "index.html")];
    const segments = clean.split("/");
    candidates.push(join(dir, `${segments.slice(0, -1).join("/")}/[id].html`));
    for (const file of candidates) {
      if (file.startsWith(dir) && existsSync(file) && statSync(file).isFile()) return file;
    }
    return null;
  };
  const server = createServer((req, res) => {
    const file = resolveFile(new URL(req.url ?? "/", "http://localhost").pathname);
    if (!file) {
      res.writeHead(404).end("introuvable");
      return;
    }
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
  return new Promise((resolvePromise) => server.listen(port, "127.0.0.1", () => resolvePromise(server)));
}

/** Le site compilé pour les parcours ne contient pas l'adresse Sentry du projet. */
function verifierSiteSansSentry(dir: string, dsn: string | undefined): void {
  for (const fichier of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (fichier.endsWith(".js") && !codeSansSentry(readFileSync(join(dir, fichier), "utf8"), dsn)) {
      throw new Error(`Le site compilé contient encore une adresse Sentry (${fichier}) : parcours arrêté, rien n'a été envoyé.`);
    }
  }
}

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
    child.on("exit", (code) => (code === 0 ? resolvePromise() : reject(new Error(`${command} ${args.join(" ")} a échoué : ${stderr.slice(-400)}`))));
  });
}

/** Lance un parcours. `scenario` reçoit la boîte à outils ; tout ce qui a
 * été créé est nettoyé ensuite, quoi qu'il arrive. */
export async function runParcours(
  name: string,
  outputDirName: string,
  scenario: (p: Parcours) => Promise<void>,
  extraArgs: string[] = [],
  buildEnv: Record<string, string> = {},
  options: { simulatedAi?: boolean; statistiquesAutorisees?: readonly string[] } = {}
): Promise<void> {
  // Variables de construction propres au scénario : liste fermée (jamais
  // l'adresse du serveur ni celle de Supabase, protégées plus bas).
  for (const key of Object.keys(buildEnv)) {
    if (!["EXPO_PUBLIC_POSTHOG_KEY", "EXPO_PUBLIC_ENVIRONMENT"].includes(key)) throw new Error(`Variable de construction refusée : ${key}.`);
  }
  loadEnv({ path: join(BACKEND_DIR, ".env") });
  const mobileEnv = loadEnv({ path: join(MOBILE_DIR, ".env"), processEnv: {} }).parsed ?? {};

  // 1. Protection : serveur ET site doivent viser spotto-dev.
  assertDevSupabaseUrl(process.env.SUPABASE_URL, "apps/backend/.env (SUPABASE_URL)");
  assertDevSupabaseUrl(mobileEnv.EXPO_PUBLIC_SUPABASE_URL, "apps/mobile/.env (EXPO_PUBLIC_SUPABASE_URL)");
  if (mobileEnv.EXPO_PUBLIC_API_URL !== `http://localhost:${API_PORT}`) {
    throw new Error(`apps/mobile/.env doit viser le serveur local (http://localhost:${API_PORT}).`);
  }
  if (!existsSync(CHROME)) throw new Error(`Navigateur introuvable (${MAC_CHROME} ou ${CLOUD_CHROMIUM}).`);
  for (const port of [API_PORT, SITE_PORT]) {
    if (!(await portFree(port))) throw new Error(`Le port ${port} est déjà utilisé : arrêtez ce qui tourne dessus, puis relancez.`);
  }

  const admin: SupabaseClient = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const anon: SupabaseClient = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });

  const accounts: TestAccount[] = [];
  let backend: ChildProcess | null = null;
  let site: Server | null = null;
  let browser: Browser | null = null;
  const contexts: BrowserContext[] = [];
  const simulation: string[] = [];
  const garde = new GardeStatistiques(options.statistiquesAutorisees ?? []);
  const avecSentry = (options.statistiquesAutorisees ?? []).some((domaine) => domaine.endsWith("sentry.io"));
  const buildDir = mkdtempSync(join(tmpdir(), "parcours-ecran-"));
  const outputDir = resolve(ROOT, "docs", outputDirName);
  mkdirSync(outputDir, { recursive: true });
  const apiUrl = `http://localhost:${API_PORT}`;
  const siteUrl = `http://localhost:${SITE_PORT}`;
  let cleaned = false;

  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    log("Nettoyage…");
    for (const context of contexts) await context.close().catch(() => {});
    await browser?.close().catch(() => {});
    // Suppression des comptes par l'app elle-même (« Supprimer mon compte ») :
    // fichiers, publications, commentaires… ; à défaut, par l'administration.
    for (const account of accounts) {
      const deleted = backend ? await supprimerCompteParLApp(apiUrl, admin, { id: account.id, jeton: account.token }) : false;
      if (!deleted) await admin.auth.admin.deleteUser(account.id).catch(() => {});
      const { data } = await admin.auth.admin.getUserById(account.id);
      log(data?.user ? `  ⚠ compte ${account.username} NON supprimé — à supprimer à la main` : `  compte ${account.username} supprimé`);
    }
    site?.close();
    backend?.kill("SIGTERM");
    rmSync(buildDir, { recursive: true, force: true });
  };
  const onSignal = () => {
    cleanup().finally(() => process.exit(1));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    log(`Parcours « ${name} » — spotto-dev-2 uniquement, aucun crédit SerpApi.`);
    log("Compilation du site local (≈ 2 min)…");
    // Site SANS Sentry (sauf scénario qui l'envoie volontairement) : une
    // variable définie ici l'emporte sur apps/mobile/.env. Construction
    // toujours SANS cache, sinon Expo peut réutiliser un fichier construit avec
    // d'anciennes valeurs (constaté au lot 2 : clé PostHog restée vide).
    const siteEnv = { ...process.env, ...buildEnv, ...(avecSentry ? {} : { EXPO_PUBLIC_SENTRY_DSN: "" }) };
    await run("npx", ["expo", "export", "--platform", "web", "--clear", "--output-dir", buildDir], MOBILE_DIR, siteEnv);
    if (!avecSentry) verifierSiteSansSentry(buildDir, mobileEnv.EXPO_PUBLIC_SENTRY_DSN);
    site = await serveStatic(buildDir, SITE_PORT);

    log(options.simulatedAi ? "Démarrage du serveur local (IA d'Anthropic simulée, aucun appel réel)…" : "Démarrage du serveur local…");
    backend = startBackend(options.simulatedAi === true);
    if (options.simulatedAi) await followSimulation(backend, simulation, 60_000);
    await waitForUrl(`${apiUrl}/health`, 60_000);

    browser = await chromium.launch({ executablePath: CHROME, headless: true });

    const toolkit: Parcours = {
      siteUrl,
      apiUrl,
      outputDir,
      args: extraArgs,
      admin,
      simulation,
      async createAccount(label, displayName, options) {
        const suffix = randomBytes(3).toString("hex");
        const email = `ecran-${label}-${suffix}@example.com`;
        const username = `ecran_${label}_${suffix}`.slice(0, 20);
        const password = `${randomBytes(18).toString("base64url")}A1!`; // jamais affiché ni écrit
        const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
        if (error || !data.user) throw new Error(`Création du compte de test impossible : ${error?.message ?? "inconnue"}`);
        const id = data.user.id;
        if (!options?.incompleteProfile) {
          await admin.from("profiles").update({ username, display_name: displayName }).eq("id", id);
        }
        // `settled` : documents en vigueur acceptés et choix « statistiques »
        // (refus) enregistré — aucun message en bas d'écran (depuis le lot 2).
        if (options?.settled) {
          const now = new Date().toISOString();
          const { error: consentError } = await admin.from("consents").insert([
            { user_id: id, type: "terms", granted_at: now, document_version: CONSENT_VERSIONS.terms },
            { user_id: id, type: "age_declaration", granted_at: now, document_version: CONSENT_VERSIONS.age_declaration },
            { user_id: id, type: "privacy_policy", granted_at: now, document_version: CONSENT_VERSIONS.privacy_policy },
            { user_id: id, type: "analytics", revoked_at: now, document_version: CONSENT_VERSIONS.analytics },
          ]);
          if (consentError) throw new Error(`Acceptations du compte de test impossibles : ${consentError.message}`);
        }
        const session = await anon.auth.signInWithPassword({ email, password });
        if (session.error || !session.data.session) throw new Error("Connexion du compte de test impossible.");
        const account: TestAccount = {
          id,
          email,
          username,
          displayName,
          token: session.data.session.access_token,
          signIn: async (page: Page) => {
            await page.goto(`${siteUrl}/sign-in`);
            // « E-mail » en français, « Email » en anglais.
            await page.getByLabel(/^E-?mail$/).waitFor();
            // Écran en français ou en anglais selon la langue du site (lot 3).
            const textes = TEXTES_CONNEXION[(await page.evaluate("document.documentElement.lang")) === "en" ? "en" : "fr"];
            await page.getByLabel(textes.email, { exact: true }).fill(email);
            await page.getByLabel(textes.motDePasse, { exact: true }).fill(password);
            await page.getByRole("button", { name: textes.seConnecter, exact: true }).click();
            const landing = options?.incompleteProfile ? textes.derniereEtape : textes.accueil;
            await attendreAvecReleve(page, "accueil non affiché après la connexion", () => page.getByText(landing).waitFor({ timeout: 30_000 }));
          },
        };
        accounts.push(account);
        log(`  compte de test créé : ${username} (${displayName})`);
        return account;
      },
      async newPhone(options) {
        const base = options?.desktop ? { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: "fr-FR" } : IPHONE;
        const context = await browser!.newContext({
          ...base,
          ...(options?.locale ? { locale: options.locale } : {}),
          colorScheme: options?.colorScheme ?? "light",
        });
        await garde.proteger(context);
        await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: siteUrl });
        contexts.push(context);
        return context.newPage();
      },
      trackImages(page) {
        const done: { host: string; bytes: number }[] = [];
        let inFlight = 0;
        let maxConcurrent = 0;
        page.on("request", (request) => {
          if (request.resourceType() !== "image") return;
          inFlight += 1;
          maxConcurrent = Math.max(maxConcurrent, inFlight);
        });
        const finish = async (request: import("playwright-core").Request) => {
          if (request.resourceType() !== "image") return;
          inFlight = Math.max(0, inFlight - 1);
          const response = await request.response().catch(() => null);
          const body = response ? await response.body().catch(() => null) : null;
          let host = "?";
          try {
            host = new URL(request.url()).hostname;
          } catch {
            // data: ou blob:
          }
          done.push({ host, bytes: body?.length ?? 0 });
        };
        page.on("requestfinished", (r) => void finish(r));
        page.on("requestfailed", (r) => void finish(r));
        return () => ({
          count: done.length,
          totalKo: Math.round(done.reduce((sum, d) => sum + d.bytes, 0) / 1024),
          maxConcurrent,
          largest: [...done]
            .sort((x, y) => y.bytes - x.bytes)
            .slice(0, 5)
            .map((d) => ({ host: d.host, ko: Math.round(d.bytes / 1024) })),
        });
      },
      async measureScroll(page, distancePx) {
        // Code envoyé au navigateur sous forme de texte (voir lot-f.ts).
        await page.evaluate(`(() => {
          window.__mesure = { frames: [], longTasks: [] };
          let last = performance.now();
          const tick = (now) => { window.__mesure.frames.push(now - last); last = now; if (window.__mesure.running) requestAnimationFrame(tick); };
          window.__mesure.running = true;
          requestAnimationFrame(tick);
          try {
            new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__mesure.longTasks.push(e.duration); }).observe({ type: "longtask", buffered: false });
          } catch (e) {}
        })()`);
        const steps = Math.ceil(distancePx / 200);
        for (let i = 0; i < steps; i += 1) {
          await page.mouse.wheel(0, 200);
          await page.waitForTimeout(60);
        }
        await page.waitForTimeout(800);
        const raw = (await page.evaluate(`(() => { window.__mesure.running = false; return window.__mesure; })()`)) as {
          frames: number[];
          longTasks: number[];
        };
        const frames = raw.frames.slice(1);
        return {
          frames: frames.length,
          slowFrames: frames.filter((f) => f > 50).length,
          longTasks: raw.longTasks.length,
          longTasksMs: Math.round(raw.longTasks.reduce((s, d) => s + d, 0)),
          worstFrameMs: Math.round(Math.max(0, ...frames)),
        };
      },
      writeReport(fileName, content) {
        writeFileSync(join(outputDir, fileName), content);
        log(`  📝 ${fileName}`);
      },
      async capture(page, captureName) {
        await page.waitForTimeout(600); // animations et images
        await page.screenshot({ path: join(outputDir, `${captureName}.png`) });
        log(`  📸 ${captureName}.png`);
      },
      async api(account, method, path, body) {
        const isForm = typeof FormData !== "undefined" && body instanceof FormData;
        return fetch(`${apiUrl}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${account.token}`,
            ...(body !== undefined && !isForm ? { "content-type": "application/json" } : {}),
          },
          body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
        });
      },
      async step(title, fn) {
        garde.verifier();
        log(`→ ${title}`);
        const result = await fn();
        garde.verifier();
        return result;
      },
    };

    await scenario(toolkit);
    garde.verifier();
    log(`Parcours terminé. Captures : docs/${outputDirName}/`);
  } catch (error) {
    // Échec pour une autre raison : le garde-fou dit quand même ce qu'il a vu.
    if (garde.fuites.length > 0 && !(error instanceof Error && error.message.startsWith("Garde-fou statistiques"))) {
      try {
        garde.verifier();
      } catch (fuite) {
        log(`  ⚠ ${fuite instanceof Error ? fuite.message : String(fuite)}`);
      }
    }
    // Capture de l'écran au moment de l'échec, pour comprendre.
    for (const [index, context] of contexts.entries()) {
      const page = context.pages()[0];
      if (page) await page.screenshot({ path: join(outputDir, `ECHEC-telephone-${index + 1}.png`) }).catch(() => {});
    }
    throw error;
  } finally {
    await cleanup();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}
