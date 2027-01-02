// Build 9 : la SONDE EN DIRECT des deux lecteurs officiels (Instagram et TikTok), à lancer sur le Mac du fondateur,
// qui joint instagram.com et tiktok.com, avant le TestFlight. Elle dit si nos scripts marchent sur la VRAIE page
// d'intégration d'Instagram et sur le VRAI lecteur player/v1 de TikTok, et elle répond à la question E2 : sur une
// vidéo « à voir dans Instagram », quelles valeurs ont les oui/non que lit l'app ?
//
//   pnpm --filter backend sonde:lecteurs -- --instagram <lien> [--instagram <lien>…] --tiktok <lien> [--tiktok <lien>…]
//        [--sortie <dossier>] [--banc] [--agent vue-web|safari] [--visible]
//
// Elle éprouve CE QUI PART DANS L'APP : les modules de l'app sont importés par un chemin calculé, comme dans les bancs
// (tests/bancLecteurInstagram.test.ts, tests/bancLecteurTiktok.test.ts), et rien de leur logique n'est recopié ici :
// - Instagram : la pré-lecture du téléphone (precheckInstagram, lancée en Node avec l'agent d'un Safari d'iPhone comme
//   dans l'app, react-native réduit à « Platform.OS = ios »), le code d'intégration du serveur (instagramEmbed, l'appel à Meta),
//   notre page hôte (instagramHostPage) servie à l'origine de l'app, le script de l'app injecté dans tous les cadres dès
//   le début (instagramPilotScript puis canvasFrameScript, comme la vue web de l'iPhone), et la machine igStep ;
// - TikTok : notre page hôte (tiktokHostPage, réduction ×0,5) et l'iframe officielle player/v1, la machine
//   tiktokStep ; RIEN n'est lu du DOM de TikTok ni de son iframe (conditions de TikTok pour l'EEE) : seulement le
//   protocole postMessage relayé par notre page, et des captures d'écran de NOTRE page.
// La sonde JOUE L'APP : elle lit les messages du pont (parseHostMessage), fait tourner la machine et envoie ses
// commandes à la page hôte comme webRef.postMessage. Seule l'origine de notre page hôte est interceptée ; tout le reste
// part sur le vrai réseau. Délais bornés partout ; un lien qui échoue n'arrête pas les autres ; le rapport (JSON) et les
// captures sont TOUJOURS écrits, HORS du dépôt (par défaut /tmp/sonde-lecteurs-<horodatage>). La console ne montre que
// le code ou l'identifiant du lien : ni légende, ni nom de compte, ni texte de la publication.
//
// Le navigateur envoie par défaut l'agent de la VUE WEB de l'app (WKWebView sans réglage : ni « Version/ » ni
// « Safari/ ») : c'est lui qui charge le cadre d'intégration sur l'iPhone. --agent safari : comparaison facultative.
//
// --banc : la MÊME sonde contre les fausses pages et la mire des bancs (tests/bancLecteurs.ts), réseau entièrement
// coupé (Chromium sans mandataire, toute autre requête abandonnée ; fetch de Node remplacé par un faux) : cela prouve
// que la sonde elle-même marche, sans Instagram ni TikTok. Les liens passés en plus sont servis par les fausses pages.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContext, type Frame, type Page, type Route } from "playwright-core";
import { normalizeVideoLink } from "@monapp/shared-types";
import { instagramEmbed } from "../src/lib/instagramEmbed.js";
import { BLOCKQUOTE, CHEMINS_CHROME, FAUX_EMBED_JS, IG, MIRE, PHOTO, PHOTOS_ID, RVFC_IMAGES, VIDEO_ID, fauxLecteurTiktok, pageIntegration, servirMedia } from "../tests/bancLecteurs.js";

// Les fonctions passées à evaluate() tournent dans Chromium ; le serveur se vérifie sans les types du navigateur.
declare const document: any;
declare const window: any;

const ICI = dirname(fileURLToPath(import.meta.url));
const MOBILE_SRC = resolve(ICI, "../../mobile/src");
/** Les types partagés, lus à la source : la CI n'installe que le serveur (pnpm --filter backend...), donc pas le lien
 * node_modules de l'app vers ce paquet. */
const TYPES_PARTAGES = resolve(ICI, "../../../packages/shared-types");
/** « @monapp/shared-types » → sa source ; « @monapp/shared-types/marque.json » → ce fichier du paquet ; sinon null. */
function typesPartages(specifier: string): string | null {
  if (specifier === "@monapp/shared-types") return join(TYPES_PARTAGES, "src/index.ts");
  if (specifier.startsWith("@monapp/shared-types/")) return join(TYPES_PARTAGES, specifier.slice("@monapp/shared-types/".length));
  return null;
}

// ---- L'iPhone émulé ----
/** Un iPhone de 390 × 844 pt et ses encarts (47 en haut, 34 en bas) : l'écran sûr où l'app pose le cadre du lecteur. */
const ECRAN = { width: 390, height: 844 } as const;
const ENCARTS = { top: 47, bottom: 34, left: 0, right: 0 } as const;
const SUR = { width: ECRAN.width - ENCARTS.left - ENCARTS.right, height: ECRAN.height - ENCARTS.top - ENCARTS.bottom };

// ---- Délais (tous bornés) ----
const DELAIS = {
  /** Toute une publication Instagram, puis une vidéo TikTok : au-delà, le lien est abandonné et la suite continue. */
  lienInstagramMs: 210_000,
  lienTiktokMs: 150_000,
  pageMs: 20_000,
  evaluateMs: 6_000,
  captureMs: 8_000,
  metaMs: 12_000,
  precheckMs: 15_000,
  integrationMs: 15_000,
  adoptionMs: 20_000,
  pretMs: 8_000,
  elementMs: 12_000,
  carrouselMs: 90_000,
  tiktokPretMs: 15_000,
  tiktokAmorcageMs: 15_000,
  /** Le temps laissé à TikTok pour peindre une image avant une capture de notre page. */
  tiktokImageMs: 600,
} as const;

// ---- Petits outils ----
type Statut = "OK" | "ÉCHEC" | "N/A";
interface Etape {
  nom: string;
  statut: Statut;
  valeur: string | number | null;
  note: string | null;
}
interface RapportLien {
  plateforme: "instagram" | "tiktok";
  code: string;
  etapes: Etape[];
  captures: string[];
  incidents: string[];
  donnees: Record<string, unknown>;
  dureeMs: number | null;
}
interface Rapport {
  sonde: "sonde-lecteurs";
  version: 1;
  mode: "direct" | "banc";
  debut: string;
  fin: string | null;
  sortie: string;
  navigateur: { sorte: string; version: string | null } | null;
  appareil: Record<string, unknown>;
  origineHote: string | null;
  liens: RapportLien[];
  abandonnees: { nombre: number; hotes: string[] };
  totaux: { ok: number; echec: number; na: number };
  erreur: string | null;
}

const attente = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** La promesse, ou une erreur « délai dépassé » après `ms` (la sonde ne bloque jamais). */
function avecDelai<T>(promesse: Promise<T>, ms: number, quoi: string): Promise<T> {
  let minuterie: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, refuse) => {
    minuterie = setTimeout(() => refuse(new Error(`délai dépassé (${quoi}, ${ms} ms)`)), ms);
  });
  return Promise.race([promesse, limite]).finally(() => clearTimeout(minuterie));
}

/** Un message d'erreur court, sans adresse (une adresse de média ou de page n'entre jamais dans le rapport). */
function court(erreur: unknown): string {
  const texte = erreur instanceof Error ? erreur.message : String(erreur);
  return texte.split("\n")[0]!.replace(/https?:\/\/\S+/g, "<adresse>").slice(0, 160);
}

const arrondi = (valeur: number, chiffres = 2) => Math.round(valeur * 10 ** chiffres) / 10 ** chiffres;
/** Un nombre à la française (virgule), avec son unité : « 1,86 s », « 53 pt », « 127 ms ». */
const unite = (valeur: number, symbole: string, chiffres = 2) => `${String(arrondi(valeur, chiffres)).replace(".", ",")} ${symbole}`;
const ouiNon = (valeur: unknown) => (valeur === true ? "oui" : valeur === false ? "non" : valeur === null ? "null" : valeur === undefined ? "absent" : String(valeur));

/** Les étapes d'un lien : toutes prévues d'avance (« non atteinte » tant qu'elles ne sont pas notées). */
class Releve {
  private ferme = false;
  constructor(
    readonly rapport: RapportLien,
    noms: readonly string[]
  ) {
    rapport.etapes = noms.map((nom) => ({ nom, statut: "ÉCHEC", valeur: null, note: "non atteinte" }));
  }
  noter(nom: string, statut: Statut, valeur: string | number | null = null, note: string | null = null) {
    if (this.ferme) return;
    const etape = this.rapport.etapes.find((une) => une.nom === nom);
    if (etape) Object.assign(etape, { statut, valeur, note });
    else this.rapport.etapes.push({ nom, statut, valeur, note });
  }
  atteinte(nom: string): boolean {
    return this.rapport.etapes.some((une) => une.nom === nom && une.note !== "non atteinte");
  }
  /** Les étapes pas encore notées prennent ce statut (fin anticipée, ou étapes qui ne s'appliquent pas). */
  reste(statut: Statut, note: string) {
    if (this.ferme) return;
    for (const etape of this.rapport.etapes) if (etape.note === "non atteinte") Object.assign(etape, { statut, note });
  }
  /** Le lien est fini (ou abandonné pour délai) : plus rien n'est noté, même par un travail resté en route. */
  fermer() {
    this.ferme = true;
  }
  incident(texte: string) {
    if (!this.ferme && this.rapport.incidents.length < 40) this.rapport.incidents.push(texte);
  }
}

// ---- Les modules de l'app (chemin calculé, comme les bancs ; typecheck:tests ne les suit pas) ----
type Module = Record<string, any>;
interface App {
  hostPage: Module;
  frameScript: Module;
  machine: Module;
  playerState: Module;
  tiktok: Module;
  playability: Module;
  verdict: Module;
  precheck: Module;
  fetchIg: Module;
  layout: Module;
  link: Module;
  canvas: Module;
  brand: Module;
}

/** L'app lit `Platform.OS` de react-native (pré-lecture : seulement sur l'iPhone) : en Node, react-native est réduit à
 * « ios ». Fichier écrit hors du dépôt, résolu à la place de react-native pour les modules de l'app. Les types partagés
 * (@monapp/shared-types) sont résolus vers leur source, sans dépendre des node_modules de l'app. */
function reactNativeIos(): void {
  const fichier = join(mkdtempSync(join(tmpdir(), "sonde-lecteurs-rn-")), "react-native-ios.cjs");
  writeFileSync(fichier, 'module.exports = { Platform: { OS: "ios", select: function (o) { return o && "ios" in o ? o.ios : o && o.default; } } };\n');
  const url = pathToFileURL(fichier).href;
  type Suite = (specifier: string, context: unknown) => unknown;
  const hooks = nodeModule as unknown as { registerHooks?: (hooks: { resolve: (specifier: string, context: unknown, next: Suite) => unknown }) => unknown };
  if (typeof hooks.registerHooks === "function") {
    hooks.registerHooks({
      resolve: (specifier, context, next) =>
        specifier === "react-native"
          ? { url, format: "commonjs", shortCircuit: true }
          : typesPartages(specifier)
            ? next(pathToFileURL(typesPartages(specifier)!).href, context)
            : next(specifier, context),
    });
    return;
  }
  // Node sans registerHooks : les fichiers de l'app sont chargés par require (tsx) ; on détourne la résolution.
  const loader = (nodeModule as unknown as { Module: { _resolveFilename: (request: string, ...rest: unknown[]) => string } }).Module;
  const original = loader._resolveFilename;
  loader._resolveFilename = function (request: string, ...rest: unknown[]) {
    if (request === "react-native") return fileURLToPath(url);
    return original.call(this, typesPartages(request) ?? request, ...rest);
  };
}

/** La raison de la carte « À voir dans Instagram » une fois la même lecture confirmée (lib/instagram-verdict.ts) ; null :
 * le lecteur reste. */
function carteSiConfirmee(app: App, lecture: unknown): unknown {
  let lectures = app.verdict.IG_NO_READINGS;
  for (const lecteur of ["phone", "player", "phone", "player"]) lectures = app.verdict.igRead(lectures, lecture, lecteur);
  return app.verdict.igCard(lectures);
}

async function chargerApp(): Promise<App> {
  reactNativeIos();
  const charger = (chemin: string) => import(pathToFileURL(join(MOBILE_SRC, chemin)).href) as Promise<Module>;
  const [hostPage, frameScript, machine, playerState, tiktok, playability, verdict, precheck, fetchIg, layout, link, canvas, brand] = await Promise.all([
    charger("lib/player-host-page.ts"),
    charger("lib/instagram-frame-script.ts"),
    charger("lib/instagram-official.ts"),
    charger("lib/player-state.ts"),
    charger("lib/tiktok-official.ts"),
    charger("lib/instagram-playability.ts"),
    charger("lib/instagram-verdict.ts"),
    charger("lib/instagram-precheck.ts"),
    charger("lib/instagram-fetch.ts"),
    charger("lib/official-layout.ts"),
    charger("lib/player-link.ts"),
    charger("lib/player-canvas.ts"),
    charger("constants/brand.ts"),
  ]);
  return { hostPage, frameScript, machine, playerState, tiktok, playability, verdict, precheck, fetchIg, layout, link, canvas, brand };
}

// ---- Arguments ----
interface Options {
  instagram: string[];
  tiktok: string[];
  sortie: string | null;
  banc: boolean;
  /** L'agent du NAVIGATEUR (le cadre d'intégration) ; la pré-lecture en Node garde celui de Safari, comme l'app. */
  agent: "safari" | "vue-web";
  visible: boolean;
  aide: boolean;
}

function lireArguments(argv: string[]): Options {
  const options: Options = { instagram: [], tiktok: [], sortie: null, banc: false, agent: "vue-web", visible: false, aide: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const suivant = () => {
      const valeur = argv[i + 1];
      if (valeur === undefined || valeur.startsWith("--")) throw new Error(`${arg} attend une valeur`);
      i += 1;
      return valeur;
    };
    if (arg === "--") continue;
    else if (arg === "--instagram") options.instagram.push(suivant());
    else if (arg === "--tiktok") options.tiktok.push(suivant());
    else if (arg === "--sortie") options.sortie = suivant();
    else if (arg === "--banc") options.banc = true;
    else if (arg === "--visible") options.visible = true;
    else if (arg === "--agent") {
      const valeur = suivant();
      if (valeur !== "safari" && valeur !== "vue-web") throw new Error("--agent : vue-web ou safari");
      options.agent = valeur;
    } else if (arg === "--aide" || arg === "--help" || arg === "-h") options.aide = true;
    else throw new Error(`argument inconnu : ${arg}`);
  }
  return options;
}

const AIDE = `Sonde des lecteurs officiels (Instagram, TikTok)
  pnpm --filter backend sonde:lecteurs -- --instagram <lien> [--instagram <lien>…] --tiktok <lien> [--tiktok <lien>…]
       [--sortie <dossier hors du dépôt>] [--banc] [--agent vue-web|safari] [--visible]
  --banc     : la même sonde contre les fausses pages des bancs, réseau coupé (prouve la sonde elle-même)
  --agent    : agent du navigateur : vue-web (défaut, celui de la vue web de l'app, sans « Safari ») ou safari
               (comparaison) ; la pré-lecture en Node envoie toujours celui de Safari, comme l'app
  --visible  : Chrome à l'écran (sinon sans fenêtre)
  CHROME_PATH=<chemin> : un autre navigateur Chromium`;

// ---- Le navigateur ----

/** Les Chromium de Playwright en cache (macOS : ~/Library/Caches/ms-playwright ; Linux : ~/.cache/ms-playwright). */
function chromiumsEnCache(): string[] {
  const bases = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), "Library/Caches/ms-playwright"), join(homedir(), ".cache/ms-playwright")].filter(
    (base): base is string => Boolean(base) && existsSync(base!)
  );
  const relatifs = [
    "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
    "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
    "chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "chrome-linux64/chrome",
    "chrome-linux/chrome",
  ];
  const trouves: string[] = [];
  for (const base of bases) {
    let dossiers: string[] = [];
    try {
      dossiers = readdirSync(base)
        .filter((nom) => /^chromium-\d+$/.test(nom))
        .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
    } catch {
      continue;
    }
    for (const dossier of dossiers) for (const relatif of relatifs) if (existsSync(join(base, dossier, relatif))) trouves.push(join(base, dossier, relatif));
  }
  return trouves;
}

function trouverNavigateur(): { chemin: string; sorte: string } | null {
  const liste = [...CHEMINS_CHROME.filter((chemin): chemin is string => Boolean(chemin)), ...chromiumsEnCache()];
  const chemin = liste.find((un) => existsSync(un));
  if (!chemin) return null;
  const sorte = chemin === process.env.CHROME_PATH ? "CHROME_PATH" : chemin.includes("ms-playwright") ? "Chromium de Playwright" : "Google Chrome";
  return { chemin, sorte };
}

// ---- Le réseau coupé du mode banc (Node) ----

/** fetch de Node en mode banc : l'oEmbed de Meta et les pages d'intégration fabriquées ; tout le reste refusé. */
function fauxFetch(abandonnees: string[]): typeof fetch {
  return (async (entree: string | URL | Request) => {
    const adresse = new URL(typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url);
    if (adresse.hostname === "graph.facebook.com" && adresse.pathname.endsWith("/instagram_oembed")) {
      const lien = normalizeVideoLink(adresse.searchParams.get("url") ?? "");
      if (!lien || lien.videoKey.startsWith("Panne")) throw new TypeError("fetch failed (banc : réseau coupé)");
      return new Response(JSON.stringify({ html: BLOCKQUOTE(lien.videoKey) }), { status: 200, headers: { "content-type": "application/json" } });
    }
    const page = /^\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)\/embed(?:\/captioned)?\/?$/.exec(adresse.pathname);
    if (adresse.origin === IG && page && !page[1]!.startsWith("Panne")) {
      return new Response(pageIntegration(page[1]!), { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }
    abandonnees.push(adresse.hostname);
    throw new TypeError("fetch failed (banc : réseau coupé)");
  }) as typeof fetch;
}

// ---- Les liens ----
interface Lien {
  plateforme: "instagram" | "tiktok";
  /** Le code (Instagram) ou l'identifiant (TikTok) : seul identifiant écrit ; « illisible-N » sinon. */
  code: string;
  /** Gardée en mémoire seulement, jamais écrite. */
  url: string;
}

function lienDe(plateforme: "instagram" | "tiktok", url: string, rang: number): Lien {
  const lien = normalizeVideoLink(url);
  const code = lien && lien.platform === plateforme && /^[A-Za-z0-9_-]{1,64}$/.test(lien.videoKey) ? lien.videoKey : `illisible-${rang}`;
  return { plateforme, code, url };
}

// ---- Instagram : la pré-lecture (Node), la question E2 ----

/** Les clés écartées des oui/non bruts : le compte, les légendes, les commentaires, les personnes (jamais rien d'eux). */
const CLES_ECARTEES = /owner|user|caption|comment|tagged|location|sponsor|coauthor|related|viewer|edge_media|profile/i;
const CLE = /^[A-Za-z_][A-Za-z0-9_]{0,60}$/;

/** Tous les oui/non (booléens seulement) d'un objet, jusqu'à `profondeur`, par leur chemin de clés ; jamais une chaîne. */
function booleens(objet: unknown, prefixe: string, profondeur: number, sortie: Record<string, boolean>): void {
  if (typeof objet !== "object" || objet === null || Array.isArray(objet)) return;
  for (const [cle, valeur] of Object.entries(objet)) {
    if (Object.keys(sortie).length >= 200) return;
    if (!CLE.test(cle) || CLES_ECARTEES.test(cle)) continue;
    const chemin = prefixe ? `${prefixe}.${cle}` : cle;
    if (typeof valeur === "boolean") sortie[chemin] = valeur;
    else if (profondeur > 0 && typeof valeur === "object" && valeur !== null && !Array.isArray(valeur)) booleens(valeur, chemin, profondeur - 1, sortie);
  }
}

/** Valeur d'un oui/non lu par l'app : true/false/null tels quels, « absent » si la clé manque. */
const brut = (objet: Record<string, unknown> | null, cle: string): boolean | null | "absent" | "autre" => {
  if (!objet || !(cle in objet)) return "absent";
  const valeur = objet[cle];
  return valeur === true || valeur === false || valeur === null ? valeur : "autre";
};
const enObjet = (valeur: unknown): Record<string, unknown> | null => (typeof valeur === "object" && valeur !== null && !Array.isArray(valeur) ? (valeur as Record<string, unknown>) : null);
const fichierPresent = (valeur: unknown) => (valeur === undefined ? "absent" : typeof valeur === "string" && valeur !== "" ? "présent" : valeur === null ? "null" : "vide");

/** Les oui/non bruts de la page d'intégration (question E2) : ceux que lit l'app, puis tous les autres booléens de la
 * publication. Seulement des booléens, des nombres et des noms de types ; jamais une adresse ni un texte. */
function ouiNonBruts(app: App, html: string): Record<string, unknown> {
  const block = enObjet(app.playability.findBlock(html));
  if (!block) return { blocContextJSON: false };
  const contexte = enObjet(block.context);
  const media = enObjet(enObjet(block.gql_data)?.shortcode_media);
  const musique = enObjet(media?.clips_music_attribution_info);
  const typename = typeof media?.__typename === "string" && /^[A-Za-z]{1,40}$/.test(media.__typename) ? media.__typename : null;
  const edges = Array.isArray(enObjet(media?.edge_sidecar_to_children)?.edges) ? (enObjet(media?.edge_sidecar_to_children)!.edges as unknown[]) : null;
  const dims = enObjet(media?.dimensions);
  const autres: Record<string, boolean> = {};
  booleens(contexte, "context", 1, autres);
  booleens(media, "media", 2, autres);
  return {
    blocContextJSON: true,
    publication: media !== null,
    copyright_blocked: brut(contexte, "copyright_blocked"),
    __typename: typename,
    is_video: brut(media, "is_video"),
    video_url: fichierPresent(media?.video_url),
    video_duration: typeof media?.video_duration === "number" ? arrondi(media.video_duration, 1) : null,
    dimensions: dims && typeof dims.width === "number" && typeof dims.height === "number" ? { largeur: dims.width, hauteur: dims.height } : null,
    clips_music_attribution_info: musique ? "présent" : media && "clips_music_attribution_info" in media ? "null" : "absent",
    uses_original_audio: brut(musique, "uses_original_audio"),
    should_mute_audio: brut(musique, "should_mute_audio"),
    elements: edges
      ? edges.slice(0, 20).map((edge) => {
          const node = enObjet(enObjet(edge)?.node);
          return { __typename: typeof node?.__typename === "string" && /^[A-Za-z]{1,40}$/.test(node.__typename) ? node.__typename : null, is_video: brut(node, "is_video"), video_url: fichierPresent(node?.video_url) };
        })
      : null,
    nombreElements: edges ? edges.length : null,
    autresOuiNon: autres,
  };
}

/** Les oui/non que lit l'app, sur une ligne (question E2) ; pour un carrousel, chaque élément. */
function resumeOuiNon(bruts: Record<string, unknown>): string {
  if (bruts.blocContextJSON !== true) return "aucun bloc contextJSON dans la page";
  const tete = `copyright_blocked=${ouiNon(bruts.copyright_blocked)}`;
  const elements = bruts.elements as { is_video: unknown; video_url: string }[] | null;
  if (elements) return `${tete} · ${String(bruts.nombreElements)} éléments : ${elements.map((un) => (un.is_video === true ? `vidéo (video_url ${un.video_url})` : "photo")).join(", ")}`;
  return `${tete} · is_video=${ouiNon(bruts.is_video)} · video_url=${String(bruts.video_url)} · uses_original_audio=${ouiNon(bruts.uses_original_audio)} · should_mute_audio=${ouiNon(bruts.should_mute_audio)}`;
}

/** La pré-lecture du téléphone, telle quelle (precheckInstagram), contre la vraie page ; fetch est seulement doublé pour
 * relever les oui/non bruts dans la même page. */
async function preLecture(app: App, lien: Lien, releve: Releve): Promise<Record<string, unknown> | null> {
  const original = globalThis.fetch;
  let page: { statut: number; memeHote: boolean; html: string | null } | null = null;
  globalThis.fetch = (async (entree: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const reponse = await original(entree, init);
    try {
      const copie = reponse.clone();
      const html = reponse.status === 200 ? await avecDelai(copie.text(), 10_000, "page d'intégration") : null;
      page = { statut: reponse.status, memeHote: app.fetchIg.sameHost(reponse.url), html: html !== null && html.length <= 2 * 1024 * 1024 ? html : null };
    } catch {
      page = { statut: reponse.status, memeHote: app.fetchIg.sameHost(reponse.url), html: null };
    }
    return reponse;
  }) as typeof fetch;
  let verdict: Record<string, unknown> | null = null;
  try {
    const debut = Date.now();
    verdict = (await avecDelai(app.precheck.precheckInstagram(lien.url) as Promise<Record<string, unknown>>, DELAIS.precheckMs, "pré-lecture")) ?? null;
    const lue = page as { statut: number; memeHote: boolean; html: string | null } | null;
    const bruts = lue?.html ? ouiNonBruts(app, lue.html) : null;
    releve.rapport.donnees.preLecture = {
      verdict,
      verdictStatistique: app.playability.playabilityVerdict(verdict),
      sorte: app.playability.playabilityKind(verdict),
      statutHttp: lue?.statut ?? null,
      memeHote: lue?.memeHote ?? null,
      dureeMs: Date.now() - debut,
      ouiNonBruts: bruts,
      // La carte que montrerait l'app si toutes ses lectures (téléphone et lecteur) disaient la même chose que celle-ci.
      carteDecidee: carteSiConfirmee(app, verdict),
    };
    const resume = bruts ? ` · ${resumeOuiNon(bruts)}` : lue ? ` · HTTP ${lue.statut}` : "";
    if (verdict.playable === true) releve.noter("pré-lecture", "OK", `lisible : ${String(verdict.kind)}, ${String(verdict.items)} élément(s)${verdict.muted ? ", son coupé" : ""}${resume}`);
    else if (verdict.playable === false) releve.noter("pré-lecture", "OK", `non lisible : ${String(verdict.reason)}${resume}`);
    else releve.noter("pré-lecture", "ÉCHEC", `inconnu : ${String(verdict.reason)}${resume}`, "la pré-lecture ne conclut rien sur cette page ; le lecteur essaierait quand même");
  } catch (erreur) {
    releve.noter("pré-lecture", "ÉCHEC", null, court(erreur));
  } finally {
    globalThis.fetch = original;
  }
  return verdict;
}

// ---- La vue web émulée ----

/** Le pont vers l'app (cadre principal, à l'origine de notre page hôte seulement) : les messages sont gardés pour la sonde. */
const PONT = (origine: string) => `(function () {
  try {
    if (window.top === window && location.origin === ${JSON.stringify(origine)}) {
      window.__versApp = [];
      window.ReactNativeWebView = { postMessage: function (message) { window.__versApp.push(String(message)); } };
    }
  } catch (error) {}
})();`;

interface Outils {
  app: App;
  browser: Browser;
  options: Options;
  origine: string;
  sortie: string;
  abandonnees: string[];
  agent: string;
}

async function nouveauContexte(outils: Outils, taille: { width: number; height: number }): Promise<BrowserContext> {
  return outils.browser.newContext({
    viewport: taille,
    screen: ECRAN,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: outils.agent,
    locale: "fr-FR",
  });
}

/** Mode direct : SEULE l'origine de notre page hôte est servie ici ; tout le reste part sur le vrai réseau. Mode banc :
 * les fausses pages des bancs, et toute autre requête abandonnée. `page()` rend la page hôte du moment. */
async function router(outils: Outils, contexte: BrowserContext, page: () => string | null): Promise<void> {
  const servirHote = (route: Route) => {
    const url = new URL(route.request().url());
    const html = url.pathname === "/" ? page() : null;
    if (html === null) return route.fulfill({ status: 404, headers: { "content-type": "text/plain" }, body: "" });
    return route.fulfill({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: html });
  };
  if (!outils.options.banc) {
    await contexte.route((url) => url.origin === outils.origine, servirHote);
    return;
  }
  await contexte.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === outils.origine) return servirHote(route);
    if (url.origin === IG && url.pathname === "/embed.js") return route.fulfill({ status: 200, headers: { "content-type": "text/javascript" }, body: FAUX_EMBED_JS });
    const integration = /^\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)\/embed(?:\/captioned)?\/?$/.exec(url.pathname);
    if (url.origin === IG && integration && !integration[1]!.startsWith("Panne")) return route.fulfill({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: pageIntegration(integration[1]!) });
    if (url.origin === IG && url.pathname === "/banc/mire.webm") return servirMedia(route, MIRE, "video/webm");
    if (url.origin === IG && /^\/banc\/photo-\d\.svg$/.test(url.pathname)) {
      const n = Number(url.pathname.replace(/\D/g, ""));
      return route.fulfill({ status: 200, headers: { "content-type": "image/svg+xml" }, body: PHOTO(n, n === 1 ? "#8a6f5a" : "#4f6b80") });
    }
    if (url.origin === "https://www.tiktok.com" && url.pathname.startsWith("/player/v1/")) return route.fulfill({ status: 200, headers: { "content-type": "text/html" }, body: fauxLecteurTiktok({ avance: true }) });
    if (url.protocol !== "data:") outils.abandonnees.push(url.hostname);
    return route.abort();
  });
}

/** Les navigations de cadres que la vue web de l'app refuserait (isAllowedNavigation) : seulement leur origine. */
function surveillerNavigations(outils: Outils, page: Page, releve: Releve): void {
  const refusees = new Set<string>();
  page.on("framenavigated", (frame) => {
    try {
      const url = frame.url();
      if (!url || url === "about:blank") return;
      const principal = frame === page.mainFrame();
      if (!outils.app.link.isAllowedNavigation({ url, isTopFrame: principal }, [`${outils.origine}/`])) {
        let origine = `${url.split(":")[0] ?? "?"}:`;
        try {
          const lue = new URL(url);
          if (lue.protocol === "https:" || lue.protocol === "http:") origine = lue.origin;
        } catch {}
        if (!refusees.has(origine)) {
          refusees.add(origine);
          releve.incident(`navigation que la vue web de l'app refuserait : ${origine}${principal ? " (cadre principal)" : ""}`);
        }
      }
    } catch {}
  });
}

async function capture(outils: Outils, page: Page, releve: Releve, nom: string, clip?: { x: number; y: number; width: number; height: number }): Promise<void> {
  const fichier = `${releve.rapport.plateforme === "instagram" ? "ig" : "tt"}-${releve.rapport.code}-${nom}.png`;
  try {
    await page.screenshot({ path: join(outils.sortie, fichier), timeout: DELAIS.captureMs, ...(clip ? { clip } : {}) });
    releve.rapport.captures.push(fichier);
  } catch (erreur) {
    releve.incident(`capture ${nom} : ${court(erreur)}`);
  }
}

// ---- Instagram : l'app jouée ----

/** L'app : messages du pont → canal du canevas ou parseHostMessage → igStep ; commandes → la page hôte (webRef.postMessage). */
class AppInstagram {
  state: any;
  types: Record<string, number> = {};
  phases: { ms: number; phase: string; raison: string | null }[] = [];
  incidents: string[] = [];
  dernierCadre: { time: number; target: number | null; exact: boolean } | null = null;
  canal: any;
  private minuteries = new Map<string, NodeJS.Timeout>();
  private ferme = false;
  private readonly debut = Date.now();

  constructor(
    private readonly page: Page,
    private readonly app: App,
    startAt = 0
  ) {
    this.state = app.machine.igInitialState({ scripted: true, startAt });
    this.notePhase();
    this.canal = app.canvas.createCanvasChannel((message: string) => void this.envoyer([message]));
  }
  private notePhase() {
    const derniere = this.phases.at(-1);
    if (!derniere || derniere.phase !== this.state.phase) this.phases.push({ ms: Date.now() - this.debut, phase: this.state.phase, raison: this.state.cardReason ?? null });
  }
  private compter(type: string) {
    this.types[type] = (this.types[type] ?? 0) + 1;
  }
  private noterIncident(texte: string) {
    if (!this.incidents.includes(texte) && this.incidents.length < 40) this.incidents.push(texte);
  }
  private async envoyer(commandes: string[]) {
    if (commandes.length === 0 || this.ferme) return;
    try {
      await avecDelai(
        this.page.evaluate((liste: string[]) => {
          for (const data of liste) window.dispatchEvent(new MessageEvent("message", { data }));
        }, commandes),
        DELAIS.evaluateMs,
        "commande"
      );
    } catch (erreur) {
      if (!this.ferme) this.noterIncident(`commande non envoyée : ${court(erreur)}`);
    }
  }
  async geste(...evenements: unknown[]) {
    const commandes: string[] = [];
    for (const evenement of evenements) {
      const out = this.app.machine.igStep(this.state, evenement);
      this.state = out.state;
      this.notePhase();
      for (const id of out.clearTimers as string[]) {
        clearTimeout(this.minuteries.get(id));
        this.minuteries.delete(id);
      }
      for (const minuterie of out.timers as { id: string; ms: number }[]) {
        clearTimeout(this.minuteries.get(minuterie.id));
        this.minuteries.set(
          minuterie.id,
          setTimeout(() => {
            this.minuteries.delete(minuterie.id);
            if (!this.ferme) void this.geste({ type: "timer", id: minuterie.id }).catch(() => {});
          }, minuterie.ms)
        );
      }
      if (out.reload) this.noterIncident(`repli de l'app : la vue web serait rechargée sans script (${String(out.state.cardReason)})`);
      commandes.push(...(out.commands as string[]));
    }
    await this.envoyer(commandes);
  }
  async lire() {
    if (this.ferme) return;
    let bruts: string[] = [];
    try {
      bruts = await avecDelai(this.page.evaluate(() => (window.__versApp ? window.__versApp.splice(0) : [])), DELAIS.evaluateMs, "pont");
    } catch (erreur) {
      if (!this.ferme) this.noterIncident(`pont illisible : ${court(erreur)}`);
      return;
    }
    for (const texte of bruts) {
      if (this.canal.receive(texte)) {
        this.compter("canevas");
        continue;
      }
      const message = this.app.playerState.parseHostMessage(texte);
      if (!message) {
        this.compter("refusé par l'app");
        continue;
      }
      this.compter(message.kind === "other" ? String(message.type) : String(message.kind));
      if (message.kind === "igFrame") this.dernierCadre = { time: message.time, target: message.target, exact: message.exact };
      if (message.kind === "igTrouble" || message.kind === "igError") this.noterIncident(`script : ${String(message.code)}`);
      await this.geste({ type: "message", message });
    }
  }
  async attendre(condition: (state: any) => boolean, ms: number): Promise<boolean> {
    const fin = Date.now() + ms;
    for (;;) {
      await this.lire();
      if (condition(this.state)) return true;
      if (this.ferme || Date.now() >= fin) return false;
      await attente(40);
    }
  }
  async pendant(ms: number) {
    const fin = Date.now() + ms;
    while (!this.ferme && Date.now() < fin) {
      await this.lire();
      await attente(40);
    }
  }
  arreter() {
    this.ferme = true;
    for (const minuterie of this.minuteries.values()) clearTimeout(minuterie);
  }
}

const IG_EMBED_PATH = /^\/(?:[A-Za-z0-9._]{1,30}\/)?(?:p|reel|reels|tv)\/[A-Za-z0-9_-]{5,64}\/embed(?:\/captioned)?\/?$/;

function cadreInstagram(page: Page): Frame | null {
  return (
    page.frames().find((frame) => {
      try {
        const url = new URL(frame.url());
        return url.origin === IG && IG_EMBED_PATH.test(url.pathname);
      } catch {
        return false;
      }
    }) ?? null
  );
}

/** Les textes des scripts de la page d'Instagram qui portent « contextJSON » (4 au plus, 2 Mo chacun) : lus en mémoire
 * pour en tirer les seuls oui/non (ouiNonBruts), jamais écrits. Permis pour Instagram, comme le script de l'app. */
async function textesContextJSON(cadre: Frame | null): Promise<string[]> {
  if (!cadre) return [];
  try {
    return await avecDelai(
      cadre.evaluate(() => {
        const liste = document.getElementsByTagName("script");
        const trouves: string[] = [];
        for (let i = 0; i < liste.length && i < 300 && trouves.length < 4; i += 1) {
          const texte = String(liste[i].textContent || "");
          if (texte.length <= 2 * 1024 * 1024 && texte.indexOf("contextJSON") >= 0) trouves.push(texte);
        }
        return trouves;
      }),
      DELAIS.evaluateMs,
      "scripts de la page"
    );
  } catch {
    return [];
  }
}

interface InfoVideo {
  nombre: number;
  paused: boolean | null;
  temps: number | null;
  muted: boolean | null;
  playsinline: boolean | null;
  webkitPlaysinline: boolean | null;
  controls: boolean | null;
  preload: string | null;
  readyState: number | null;
}

/** L'élément vidéo de la page d'Instagram (le plus grand) : son état seulement (jamais son adresse). Permis pour
 * Instagram : le script de l'app lit la même chose. */
async function infoVideo(cadre: Frame | null): Promise<InfoVideo | null> {
  if (!cadre) return null;
  try {
    return await avecDelai(
      cadre.evaluate(() => {
        const liste = document.getElementsByTagName("video");
        let meilleure: any = null;
        let aire = -1;
        for (let i = 0; i < liste.length; i += 1) {
          const rect = liste[i].getBoundingClientRect();
          if (rect.width * rect.height > aire) {
            meilleure = liste[i];
            aire = rect.width * rect.height;
          }
        }
        return {
          nombre: liste.length,
          paused: meilleure ? Boolean(meilleure.paused) : null,
          temps: meilleure ? Number(meilleure.currentTime) : null,
          muted: meilleure ? Boolean(meilleure.muted) : null,
          playsinline: meilleure ? meilleure.hasAttribute("playsinline") : null,
          webkitPlaysinline: meilleure ? meilleure.hasAttribute("webkit-playsinline") : null,
          controls: meilleure ? Boolean(meilleure.controls) : null,
          preload: meilleure ? String(meilleure.preload) : null,
          readyState: meilleure ? Number(meilleure.readyState) : null,
        };
      }),
      DELAIS.evaluateMs,
      "élément vidéo"
    );
  } catch {
    return null;
  }
}

const IG_ETAPES = [
  "pré-lecture",
  "code d'intégration (Meta)",
  "page d'intégration et script",
  "adoption",
  "oui/non dans le navigateur",
  "sorte détectée",
  "en-tête caché (plein cadre)",
  "Toute l'image",
  "élément vidéo",
  "canevas",
  "lecture 2 s",
  "pause",
  "saut à 1,5 s",
  "pas de +0,1 s",
  "son coupé puis remis",
  "carrousel : éléments",
  "carrousel : › jusqu'au bout",
  "carrousel : ‹ retour",
  "carrousel : élément vidéo",
] as const;
const IG_VIDEO_ETAPES = ["élément vidéo", "canevas", "lecture 2 s", "pause", "saut à 1,5 s", "pas de +0,1 s", "son coupé puis remis"] as const;
const IG_CARROUSEL_ETAPES = ["carrousel : éléments", "carrousel : › jusqu'au bout", "carrousel : ‹ retour", "carrousel : élément vidéo"] as const;

/** Le code d'intégration de secours, à la forme de celui de Meta (blockquote « instagram-media », sans script), quand
 * Meta ne répond pas : le lecteur est quand même éprouvé. */
const codeDeSecours = (adresse: string) =>
  `<blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="${adresse}?utm_source=ig_embed&amp;utm_campaign=loading" data-instgrm-version="14" style="background:#FFF; border:0; margin: 1px; max-width:540px; min-width:326px; padding:0; width:99.375%;"><a href="${adresse}?utm_source=ig_embed&amp;utm_campaign=loading" target="_blank"> </a></blockquote>`;

/** La sorte de cadre que l'écran montrerait (le même calcul que useInstagramDriver : des photos dès qu'un élément est
 * une photo ou qu'il y a plusieurs éléments ; « mêlée » si l'un d'eux est une vidéo). */
function sorteDuCadre(flags: any, media: string | null, count: number | null): { kind: "video" | "photos"; mixed: boolean } {
  const lisible = flags && flags.playable === true ? flags : null;
  const photos = media === "photo" || (count ?? 0) > 1 || lisible?.kind === "photos" || lisible?.kind === "mixed";
  const mixed = photos && (media === "video" || (lisible !== null && lisible.items > 1 && Array.isArray(lisible.itemKinds) && lisible.itemKinds.includes("video")));
  return { kind: photos ? "photos" : "video", mixed };
}

async function sonderInstagram(outils: Outils, lien: Lien, releve: Releve, verdict: Record<string, unknown> | null, etat: { contexte: BrowserContext | null; app: AppInstagram | null }) {
  const { app } = outils;
  const normalise = normalizeVideoLink(lien.url);
  if (!normalise || normalise.platform !== "instagram") {
    releve.reste("ÉCHEC", "lien Instagram illisible");
    return;
  }

  // Le code d'intégration du serveur (l'appel à Meta), ou celui de secours.
  let html: string | null = null;
  let meta = true;
  try {
    const reponse = await avecDelai(instagramEmbed(normalise), DELAIS.metaMs, "Meta");
    if (reponse.ok) {
      html = app.hostPage.instagramHostPage(reponse.html, "Vidéo Instagram");
      // Meta n'a pas donné son code (injoignable, limite) : le serveur écrit lui-même le code officiel et l'app montre
      // le lecteur. La sonde le dit quand même : c'est l'appel à Meta qui est en échec, pas le lecteur.
      if (html && reponse.standard) {
        meta = false;
        releve.noter("code d'intégration (Meta)", "ÉCHEC", reponse.standard, "Meta n'a pas donné son code ; le serveur écrit le code officiel, l'app montre le lecteur");
      } else releve.noter("code d'intégration (Meta)", html ? "OK" : "ÉCHEC", html ? "reçu" : "refusé par l'app", html ? null : "sanitizeInstagramEmbed refuse le code de Meta : l'app montrerait l'écran de secours");
    } else releve.noter("code d'intégration (Meta)", "ÉCHEC", reponse.issue, "le serveur montrerait l'écran de secours ; la sonde continue avec un code de secours");
  } catch (erreur) {
    releve.noter("code d'intégration (Meta)", "ÉCHEC", null, `${court(erreur)} ; la sonde continue avec un code de secours`);
  }
  if (!html) {
    html = app.hostPage.instagramHostPage(codeDeSecours(normalise.canonicalUrl), "Vidéo Instagram");
    releve.rapport.donnees.codeIntegration = "secours";
  } else releve.rapport.donnees.codeIntegration = meta ? "meta" : "secours";
  if (!html) {
    releve.reste("ÉCHEC", "page hôte refusée");
    return;
  }

  // La vue web : le cadre de l'écran (officialFrame), le script de l'app dans tous les cadres dès le début.
  const depart = sorteDuCadre(verdict && verdict.playable === true ? { playable: true, kind: verdict.kind, items: verdict.items, itemKinds: verdict.kind === "mixed" ? ["photo", "video"] : [] } : null, null, null);
  let cadre = app.layout.officialFrame(SUR.width, SUR.height, depart.kind, depart.mixed) as { width: number; height: number };
  const contexte = await nouveauContexte(outils, cadre);
  etat.contexte = contexte;
  const pageHote = html;
  await router(outils, contexte, () => pageHote);
  await contexte.addInitScript({ content: PONT(outils.origine) });
  // Banc seulement : requestVideoFrameCallback simulé (horodatage de l'image), que le Chromium sans fenêtre ne
  // déclenche jamais après un saut en pause.
  if (outils.options.banc && lien.code.startsWith("Horodatage")) await contexte.addInitScript({ content: RVFC_IMAGES() });
  const scripts = app.canvas.joinFrameScripts(app.frameScript.instagramPilotScript(outils.origine), app.canvas.canvasFrameScript(outils.origine));
  if (!scripts) {
    releve.reste("ÉCHEC", "script de l'app refusé pour cette origine");
    return;
  }
  await contexte.addInitScript({ content: scripts });
  const page = await contexte.newPage();
  surveillerNavigations(outils, page, releve);
  const ig = new AppInstagram(page, app);
  etat.app = ig;
  const debut = Date.now();
  // « commit » : l'app lit les messages dès qu'ils partent, comme sur l'iPhone.
  await page.goto(`${outils.origine}/`, { waitUntil: "commit", timeout: DELAIS.pageMs });

  // La page d'intégration d'Instagram et le script de l'app dedans (« hello »).
  const charge = await ig.attendre(() => cadreInstagram(page) !== null && (ig.types["ig:hello"] ?? 0) > 0, DELAIS.integrationMs);
  const trouve = cadreInstagram(page);
  releve.rapport.donnees.cadreInstagram = trouve !== null;
  // Pour comprendre un échec : les cadres de la page, par leur origine et le premier mot de leur chemin seulement.
  releve.rapport.donnees.cadres = page
    .frames()
    .filter((frame) => frame !== page.mainFrame())
    .slice(0, 10)
    .map((frame) => {
      try {
        const url = new URL(frame.url());
        // Un mot d'une liste fermée (jamais un nom de compte, qui peut ouvrir le chemin d'une page d'intégration).
        const mot = url.pathname.split("/")[1] ?? "";
        const debutDuChemin = ["accounts", "consent", "challenge", "p", "reel", "reels", "tv", "player", "embed"].includes(mot) ? mot : mot === "" ? "" : "autre";
        return { origine: url.protocol === "https:" || url.protocol === "http:" ? url.origin : url.protocol, debutDuChemin, integration: url.origin === IG && IG_EMBED_PATH.test(url.pathname) };
      } catch {
        return { origine: "?", debutDuChemin: "", integration: false };
      }
    });
  if (charge) releve.noter("page d'intégration et script", "OK", unite(Date.now() - debut, "ms", 0), "le script de l'app s'est annoncé dans la page d'Instagram (hello)");
  else releve.noter("page d'intégration et script", "ÉCHEC", null, trouve ? "page d'Instagram chargée, mais le script de l'app ne s'est pas annoncé" : "aucune page d'intégration d'Instagram dans le cadre");

  // L'adoption.
  await ig.attendre((s) => s.phase === "ready" || s.phase === "card" || s.phase === "needsTap", DELAIS.adoptionMs);
  if (ig.state.phase === "needsTap") {
    releve.incident("lecture refusée à l'amorçage (needsTap) : un toucher dans la vidéo, comme le membre");
    const rect = ig.state.layout?.rect;
    await page.mouse.click(rect ? rect.x + rect.width / 2 : cadre.width / 2, rect ? rect.y + rect.height / 2 : cadre.height / 2).catch(() => {});
    await ig.attendre((s) => s.phase === "ready" || s.phase === "card", DELAIS.pretMs);
  }
  // Le cadre que l'écran montrerait, selon ce que la page a dit.
  const vue = sorteDuCadre(ig.state.flags, ig.state.media, ig.state.item.count);
  const nouveau = app.layout.officialFrame(SUR.width, SUR.height, vue.kind, vue.mixed) as { width: number; height: number };
  if (nouveau.width !== cadre.width || nouveau.height !== cadre.height) {
    cadre = nouveau;
    await page.setViewportSize(cadre).catch(() => {});
    await ig.pendant(500);
  }
  releve.rapport.donnees.vueWeb = { ...cadre, sorte: vue.kind, melee: vue.mixed };
  const flags = ig.state.flags;
  releve.rapport.donnees.relectureDansLaPage = flags;
  const attendue = verdict?.playable === false;
  // Le navigateur lit ce que la pré-lecture déclarait non lisible : notre règle se tromperait dans ce sens-là (question
  // E2). Dit dans la VALEUR, pour paraître dans le résumé (qui ne montre pas les notes des étapes OK).
  if (ig.state.phase === "ready")
    releve.noter(
      "adoption",
      "OK",
      `prête (${String(ig.state.media)})${attendue ? ` ; DÉSACCORD : la pré-lecture disait « non lisible : ${String(verdict?.reason)} »` : ""}`,
      attendue ? "le navigateur lit une publication que la pré-lecture déclarait non lisible : voir « lecture 2 s »" : null
    );
  else if (ig.state.phase === "card" && attendue && ["not_playable", "no_video"].includes(ig.state.cardReason)) releve.noter("adoption", "OK", `carte attendue : ${String(ig.state.cardReason)}`, "non lisible ici, comme la pré-lecture l'a dit");
  else releve.noter("adoption", "ÉCHEC", ig.state.phase === "card" ? `carte : ${String(ig.state.cardReason)}` : String(ig.state.phase));
  await capture(outils, page, releve, "adoption");

  // Les mêmes oui/non bruts, cette fois dans la page chargée par le navigateur (question E2, si Node a reçu autre chose).
  const textes = await textesContextJSON(cadreInstagram(page));
  const brutsNavigateur = textes.map((texte) => ouiNonBruts(app, texte)).find((un) => un.blocContextJSON === true) ?? (textes.length > 0 ? { blocContextJSON: false } : null);
  releve.rapport.donnees.ouiNonBrutsNavigateur = brutsNavigateur;
  // Comparés à ceux de la pré-lecture (Node, agent Safari) : le navigateur envoie l'agent de la vue web.
  const brutsNode = enObjet(enObjet(releve.rapport.donnees.preLecture)?.ouiNonBruts);
  if (brutsNavigateur && brutsNavigateur.blocContextJSON === true) {
    const ligne = resumeOuiNon(brutsNavigateur);
    const comparaison = brutsNode?.blocContextJSON === true ? (resumeOuiNon(brutsNode) === ligne ? "" : " ; DIFFÈRE de la pré-lecture") : " ; la pré-lecture n'en a lu aucun";
    releve.noter("oui/non dans le navigateur", "OK", `${ligne}${comparaison}`);
  }
  else releve.noter("oui/non dans le navigateur", "ÉCHEC", null, cadreInstagram(page) ? "aucun bloc contextJSON lisible dans la page d'Instagram du navigateur" : "pas de page d'Instagram");

  if (flags) {
    const sorte = flags.playable === true ? String(flags.kind) : `non lisible : ${String(flags.reason)}`;
    // Un désaccord avec la pré-lecture va dans la valeur (le résumé ne montre pas les notes des étapes OK).
    let desaccord: string | null = null;
    if (verdict && (verdict.playable === true || verdict.playable === false) && flags.playable !== "unknown") {
      const avant = verdict.playable === true ? `lisible : ${String(verdict.kind)}` : `non lisible : ${String(verdict.reason)}`;
      if (verdict.playable !== flags.playable || (verdict.playable === true ? verdict.kind !== flags.kind : verdict.reason !== flags.reason)) desaccord = `la pré-lecture disait « ${avant} »`;
    }
    releve.noter("sorte détectée", flags.playable === "unknown" ? "ÉCHEC" : "OK", desaccord ? `${sorte} ; DÉSACCORD : ${desaccord}` : sorte, desaccord ? null : verdict ? "comme la pré-lecture" : null);
  } else releve.noter("sorte détectée", "ÉCHEC", null, "aucun oui/non relu par le script dans la page");

  if (ig.state.phase !== "ready") {
    releve.reste(attendue && ig.state.phase === "card" ? "N/A" : "ÉCHEC", attendue && ig.state.phase === "card" ? "non lisible ici" : "pas d'adoption");
    return;
  }

  // Build 10 (plein cadre, validé par le fondateur sur iPhone) : l'en-tête d'Instagram est caché, l'app écrit elle-même
  // le compte et le logo ; le script annonce donc un en-tête de 0 pt. « Toute l'image ».
  const entete = ig.state.layout?.header ?? null;
  releve.noter("en-tête caché (plein cadre)", entete === 0 ? "OK" : "ÉCHEC", entete !== null ? unite(entete, "pt", 1) : null, "en-tête d'Instagram caché, le compte écrit par l'app");
  const crop = app.layout.instagramWholeCrop(cadre, entete, ig.state.layout?.rect ?? null) as { x: number; y: number; width: number; height: number };
  // L'image exacte (rectangle du script) : sous l'en-tête, dans le cadre ; des bandes au-dessus et au-dessous si son
  // format n'est pas celui du cadre (une photo 4:5 dans un cadre 9:16).
  const sousEntete = entete !== null && crop.y * cadre.height >= entete - 1 && crop.y + crop.height <= 1.001;
  releve.noter(
    "Toute l'image",
    ig.state.layout && crop.width > 0.05 && crop.height > 0.05 && sousEntete ? "OK" : "ÉCHEC",
    `x ${unite(crop.x * 100, "%", 1)}, y ${unite(crop.y * 100, "%", 1)}, ${unite(crop.width * 100, "%", 1)} × ${unite(crop.height * 100, "%", 1)}`,
    "le cadre de recherche sous l'en-tête (capture recadrée)"
  );
  await capture(outils, page, releve, "toute-l-image", { x: crop.x * cadre.width, y: crop.y * cadre.height, width: Math.max(1, crop.width * cadre.width), height: Math.max(1, crop.height * cadre.height) });

  const count: number | null = ig.state.item.count;
  let videoOu: number | null = null;
  const etapesVideo = async (index: number, ou: string) => {
    videoOu = index;
    await sonderVideoInstagram(outils, page, ig, releve, ou);
  };
  if (ig.state.media === "video") await etapesVideo(ig.state.item.index, count !== null && count > 1 ? `élément ${ig.state.item.index} du carrousel` : "la vidéo");

  if (count !== null && count > 1) {
    const fin = Date.now() + DELAIS.carrouselMs;
    const sortes = flags && flags.playable === true ? (flags.itemKinds as string[]) : [];
    releve.noter("carrousel : éléments", "OK", count, sortes.length > 0 ? sortes.join(", ") : null);
    const vus: string[] = [`${ig.state.item.index}:${String(ig.state.media)}`];
    let atteint: number = ig.state.item.index;
    const aller = async (index: number) => {
      await ig.geste({ type: "goToItem", index });
      await ig.attendre((s) => !s.navigating && (s.phase === "ready" || s.phase === "card" || s.phase === "needsTap"), DELAIS.elementMs);
      return ig.state.phase !== "card" && ig.state.item.index === index;
    };
    for (let index = atteint + 1; index < count && Date.now() < fin; index += 1) {
      if (!(await aller(index))) break;
      atteint = index;
      vus.push(`${index}:${String(ig.state.media)}`);
      await capture(outils, page, releve, `element-${index}`);
      if (ig.state.media === "video" && videoOu === null && ig.state.phase === "ready") await etapesVideo(index, `élément ${index} du carrousel`);
    }
    releve.noter("carrousel : › jusqu'au bout", atteint === count - 1 ? "OK" : "ÉCHEC", `${atteint + 1} / ${count}`, `éléments vus : ${vus.join(" ")}`);
    let retour = atteint;
    for (let index = atteint - 1; index >= 0 && Date.now() < fin; index -= 1) {
      if (!(await aller(index))) break;
      retour = index;
    }
    releve.noter("carrousel : ‹ retour", retour === 0 ? "OK" : "ÉCHEC", `${retour + 1} / ${count}`, "élément atteint en revenant au premier");
    const aUneVideo = sortes.includes("video") || vus.some((vu) => vu.endsWith(":video"));
    const lecture = releve.rapport.etapes.find((etape) => etape.nom === "lecture 2 s");
    if (!aUneVideo) releve.noter("carrousel : élément vidéo", "N/A", null, "aucun élément vidéo");
    else if (videoOu === null) releve.noter("carrousel : élément vidéo", "ÉCHEC", null, "élément vidéo jamais prêt");
    else releve.noter("carrousel : élément vidéo", lecture?.statut === "OK" ? "OK" : "ÉCHEC", `élément ${videoOu}`, "amorcé puis joué (voir « lecture 2 s »)");
  } else for (const nom of IG_CARROUSEL_ETAPES) releve.noter(nom, "N/A", null, "un seul élément");
  if (videoOu === null) for (const nom of IG_VIDEO_ETAPES) releve.noter(nom, "N/A", null, "aucune vidéo (photos)");
}

/** Les étapes d'une vidéo adoptée (reel, ou l'élément vidéo d'un carrousel). */
async function sonderVideoInstagram(outils: Outils, page: Page, ig: AppInstagram, releve: Releve, ou: string) {
  const pret = (s: any) => s.phase === "ready" && s.frameReady && !s.playing;
  let cadre = cadreInstagram(page);
  const info = await infoVideo(cadre);
  releve.noter(
    "élément vidéo",
    info && info.nombre > 0 ? "OK" : "ÉCHEC",
    info ? info.nombre : null,
    info ? `${ou} ; playsinline=${ouiNon(info.playsinline)} webkit-playsinline=${ouiNon(info.webkitPlaysinline)} controls=${ouiNon(info.controls)} preload=${String(info.preload)} readyState=${String(info.readyState)}` : "page d'Instagram illisible"
  );

  // Le canevas (secours du redessin de l'image arrêtée), sur l'image amorcée en pause.
  try {
    let resultat: { ok: boolean; reason?: string } | null = null;
    void (ig.canal.freeze(3_000) as Promise<{ ok: boolean; reason?: string }>).then((un) => (resultat = un));
    await ig.attendre(() => resultat !== null, 4_000);
    const fini = resultat as { ok: boolean; reason?: string } | null;
    if (fini?.ok) {
      cadre = cadreInstagram(page);
      const lecture = cadre
        ? await avecDelai(
            cadre.evaluate(() => {
              const liste = document.getElementsByTagName("video");
              for (let i = 0; i < liste.length; i += 1) {
                const voisin = liste[i].nextSibling;
                if (voisin && voisin.tagName === "CANVAS") {
                  try {
                    voisin.getContext("2d").getImageData(0, 0, 1, 1);
                    return "lisible";
                  } catch (erreur: any) {
                    return erreur && erreur.name === "SecurityError" ? "tainted" : "erreur";
                  }
                }
              }
              return "absent";
            }),
            DELAIS.evaluateMs,
            "canevas"
          ).catch(() => "illisible")
        : "illisible";
      await capture(outils, page, releve, "canevas");
      releve.noter(
        "canevas",
        "OK",
        lecture === "tainted" ? "posé, refusé à la relecture (« tainted »)" : `posé, ${lecture}`,
        lecture === "tainted" ? "attendu : la vidéo vient d'un autre domaine ; sur l'iPhone, le redessin createPDF prend le relais" : "le script ne relit jamais un pixel ; seule la sonde essaie"
      );
    } else releve.noter("canevas", "ÉCHEC", fini ? String(fini.reason) : "sans réponse", "le script du canevas n'a pas posé l'image (l'app passerait à la capture faite par la personne)");
    ig.canal.release();
  } catch (erreur) {
    releve.noter("canevas", "ÉCHEC", null, court(erreur));
  }

  // Lecture 2 s.
  const avant = ig.state.shownTime ?? 0;
  const avantPage = (await infoVideo(cadreInstagram(page)))?.temps ?? null;
  await ig.geste({ type: "play" });
  await ig.pendant(2_000);
  const apresPage = (await infoVideo(cadreInstagram(page)))?.temps ?? null;
  const ecart = (ig.state.shownTime ?? 0) - avant;
  const ecartPage = avantPage !== null && apresPage !== null ? apresPage - avantPage : null;
  releve.noter("lecture 2 s", ecart >= 0.5 ? "OK" : "ÉCHEC", `+${unite(ecart, "s")}`, `currentTime a avancé de ${ecartPage === null ? "?" : unite(ecartPage, "s")} dans la page ; « time » reçus : ${ig.types.time ?? 0}`);

  // Pause.
  await ig.geste({ type: "pause" });
  const enPause = await ig.attendre(pret, DELAIS.pretMs);
  const pause = await infoVideo(cadreInstagram(page));
  releve.noter("pause", enPause && pause?.paused === true ? "OK" : "ÉCHEC", ig.state.shownTime !== null ? `à ${unite(ig.state.shownTime, "s")}` : null, `image de la pause confirmée : ${ouiNon(enPause)} ; vidéo en pause dans la page : ${ouiNon(pause?.paused)}`);

  // Saut à 1,5 s, confirmé (seeked + image affichée).
  await ig.geste({ type: "seek", seconds: 1.5 });
  const saute = await ig.attendre((s) => pret(s) && s.shownTime !== null && Math.abs(s.shownTime - 1.5) < 0.1, DELAIS.pretMs);
  await capture(outils, page, releve, "saut-1_5");
  releve.noter(
    "saut à 1,5 s",
    saute ? "OK" : "ÉCHEC",
    ig.state.shownTime !== null ? unite(ig.state.shownTime, "s", 3) : null,
    `image confirmée par ${ig.dernierCadre?.exact ? "requestVideoFrameCallback" : "le délai de grâce"}${ig.state.loadingFrame ? " ; seek_stuck (« Image en chargement… »)" : ""}`
  );

  // Pas de +0,1 s, depuis la MÊME base que la machine (igStep, « step ») : le dernier saut demandé, sinon l'image
  // montrée. L'image montrée peut être l'horodatage de l'image (requestVideoFrameCallback : 1,48 s après un saut à
  // 1,5 s pour 25 images/s) : le pas demande alors 1,6 s, pas 1,58 s.
  const base = ig.state.requested ?? ig.state.shownTime ?? 1.5;
  const montreAvant: number | null = ig.state.shownTime ?? null;
  const ciblePas = Math.round((base + 0.1) * 1000) / 1000;
  await ig.geste({ type: "step", direction: 1 });
  const pas = await ig.attendre((s) => pret(s) && s.requested !== null && Math.abs(s.requested - ciblePas) < 0.002, DELAIS.pretMs);
  const montre = ig.state.shownTime ?? null;
  const avance = montre !== null && (montreAvant === null || montre > montreAvant);
  releve.noter(
    "pas de +0,1 s",
    pas && montre !== null && avance && Math.abs(montre - ciblePas) <= 0.07 ? "OK" : "ÉCHEC",
    montre !== null ? unite(montre, "s", 3) : null,
    `demandé ${unite(ciblePas, "s", 3)} (depuis ${unite(base, "s", 3)}) ; image confirmée par ${ig.dernierCadre?.exact ? "requestVideoFrameCallback" : "le délai de grâce"}`
  );

  // Son coupé puis remis.
  await ig.geste({ type: "mute", muted: true });
  const coupe = await ig.attendre((s) => s.muted === true, 3_000);
  const pageCoupee = (await infoVideo(cadreInstagram(page)))?.muted ?? null;
  await ig.geste({ type: "mute", muted: false });
  const remis = await ig.attendre((s) => s.muted === false, 3_000);
  const pageRemise = (await infoVideo(cadreInstagram(page)))?.muted ?? null;
  releve.noter("son coupé puis remis", coupe && remis && pageCoupee === true && pageRemise === false ? "OK" : "ÉCHEC", `${pageCoupee ? "coupé" : "?"} → ${pageRemise === false ? "remis" : "?"}`, `« muted » reçu : ${ouiNon(coupe)} puis ${ouiNon(remis)}`);
}

// ---- TikTok : l'app jouée, par le seul protocole ----

class AppTiktok {
  state: any;
  types: Record<string, number> = {};
  phases: { ms: number; phase: string }[] = [];
  temps: { ms: number; t: number }[] = [];
  etats: { ms: number; etat: string }[] = [];
  muets: { ms: number; muted: boolean }[] = [];
  images: { ms: number; index: number }[] = [];
  erreurs: number[] = [];
  recharges: string[] = [];
  pretA: number | null = null;
  private file: unknown[] = [];
  private minuteries = new Map<string, NodeJS.Timeout>();
  private ferme = false;
  readonly debut = Date.now();

  constructor(
    private readonly page: Page,
    private readonly app: App,
    depart: { state: any }
  ) {
    this.state = depart.state;
    this.notePhase();
  }
  maintenant() {
    return Date.now() - this.debut;
  }
  private notePhase() {
    const derniere = this.phases.at(-1);
    if (!derniere || derniere.phase !== this.state.phase) this.phases.push({ ms: this.maintenant(), phase: String(this.state.phase) });
  }
  private async envoyer(texte: string) {
    if (this.ferme) return;
    try {
      await avecDelai(this.page.evaluate((data: string) => window.dispatchEvent(new MessageEvent("message", { data })), texte), DELAIS.evaluateMs, "commande");
    } catch {}
  }
  async executer(commandes: any[]) {
    for (const commande of commandes) {
      if (commande.kind === "send") await this.envoyer(this.app.playerState.playerCommand(commande.command));
      else if (commande.kind === "seek") await this.envoyer(this.app.playerState.seekCommand(commande.seconds));
      else if (commande.kind === "navigate") await this.envoyer(this.app.playerState.navigateCommand(commande.index));
      else if (commande.kind === "reload") this.recharges.push(commande.params);
      else if (commande.kind === "timer") {
        clearTimeout(this.minuteries.get(commande.name));
        this.minuteries.set(
          commande.name,
          setTimeout(() => this.file.push({ type: "timer", name: commande.name, now: Date.now() }), commande.ms)
        );
      } else if (commande.kind === "cancel") {
        clearTimeout(this.minuteries.get(commande.name));
        this.minuteries.delete(commande.name);
      }
    }
  }
  async evenement(evenement: unknown) {
    const pas = this.app.tiktok.tiktokStep(this.state, evenement);
    this.state = pas.state;
    this.notePhase();
    await this.executer(pas.commands);
  }
  async lire() {
    if (this.ferme) return;
    let bruts: string[] = [];
    try {
      bruts = await avecDelai(this.page.evaluate(() => (window.__versApp ? window.__versApp.splice(0) : [])), DELAIS.evaluateMs, "pont");
    } catch {
      bruts = [];
    }
    for (const texte of bruts) {
      const message = this.app.playerState.parseHostMessage(texte);
      if (!message) continue;
      const type = message.kind === "other" ? String(message.type) : String(message.kind);
      this.types[type] = (this.types[type] ?? 0) + 1;
      const ms = this.maintenant();
      if (message.kind === "ready" && this.pretA === null) this.pretA = ms;
      if (message.kind === "time") this.temps.push({ ms, t: message.currentTime });
      if (message.kind === "state") this.etats.push({ ms, etat: message.state });
      if (message.kind === "muted") this.muets.push({ ms, muted: message.muted });
      if (message.kind === "image") this.images.push({ ms, index: message.index });
      if (message.kind === "error") this.erreurs.push(message.code);
      this.file.push({ type: "message", message, now: Date.now() });
    }
    while (this.file.length > 0 && !this.ferme) await this.evenement(this.file.shift());
  }
  async attendre(condition: (state: any) => boolean, ms: number): Promise<boolean> {
    const fin = Date.now() + ms;
    for (;;) {
      await this.lire();
      if (condition(this.state)) return true;
      if (this.ferme || Date.now() >= fin) return false;
      await attente(30);
    }
  }
  async pendant(ms: number) {
    const fin = Date.now() + ms;
    while (!this.ferme && Date.now() < fin) {
      await this.lire();
      await attente(30);
    }
  }
  arreter() {
    this.ferme = true;
    for (const minuterie of this.minuteries.values()) clearTimeout(minuterie);
  }
}

const TT_ETAPES = [
  "page hôte",
  "onPlayerReady",
  "amorçage",
  "play (onCurrentTime avance)",
  "pause",
  "seekTo (saut de 1,5 s)",
  "mute",
  "unMute",
  "photos : nombre (protocole)",
  "photos : navigation",
  "colonne réduite ×0,5",
] as const;

async function sonderTiktok(outils: Outils, lien: Lien, releve: Releve, etat: { contexte: BrowserContext | null; app: AppTiktok | null }) {
  const { app } = outils;
  const cible = app.tiktok.officialTikTokTarget(lien.url) as { videoId: string; kind: "video" | "photos" } | null;
  if (!cible) {
    releve.noter("page hôte", "ÉCHEC", null, "lien TikTok illisible (lien court ou adresse inconnue)");
    releve.reste("ÉCHEC", "lien illisible");
    return;
  }
  const titre = "Vidéo TikTok";
  let html: string | null = app.hostPage.tiktokHostPage(cible.videoId, titre, app.link.TIKTOK_OFFICIAL_PARAMS, app.layout.TIKTOK_PLAYER_SCALE);
  if (!html) {
    releve.noter("page hôte", "ÉCHEC", null, "tiktokHostPage refuse l'identifiant");
    releve.reste("ÉCHEC", "page hôte refusée");
    return;
  }
  releve.noter("page hôte", "OK", cible.kind === "photos" ? "photos" : "vidéo", "lecteur player/v1, paramètres de l'app, réduction ×0,5");
  let cadre = app.layout.officialFrame(SUR.width, SUR.height, cible.kind) as { width: number; height: number };
  const contexte = await nouveauContexte(outils, cadre);
  etat.contexte = contexte;
  await router(outils, contexte, () => html);
  // Le pont seulement, dans NOTRE page (garde d'origine : rien ne tourne dans le cadre de TikTok).
  await contexte.addInitScript({ content: PONT(outils.origine) });
  const page = await contexte.newPage();
  surveillerNavigations(outils, page, releve);
  const depart = app.tiktok.tiktokStart({ kind: cible.kind });
  const tt = new AppTiktok(page, app, depart);
  etat.app = tt;
  await tt.executer(depart.commands);
  await page.goto(`${outils.origine}/`, { waitUntil: "commit", timeout: DELAIS.pageMs });

  // Après un 3002, l'app recharge le lecteur avec les commandes de TikTok, à sa taille (pas de réduction ×0,5).
  let lecteurNatif = false;
  const recharger = async () => {
    while (tt.recharges.length > 0) {
      const params = tt.recharges.shift()!;
      const natif = params === "native";
      if (natif) lecteurNatif = true;
      html = app.hostPage.tiktokHostPage(cible.videoId, titre, natif ? app.link.TIKTOK_PLAYER_PARAMS_NATIVE : app.link.TIKTOK_OFFICIAL_PARAMS, natif ? undefined : app.layout.TIKTOK_PLAYER_SCALE);
      releve.incident(natif ? "3002 : lecture automatique refusée → page rechargée avec les commandes de TikTok" : "page rechargée (3001 ou arrêt)");
      await page.goto(`${outils.origine}/`, { waitUntil: "commit", timeout: DELAIS.pageMs }).catch(() => {});
      if (natif) {
        // Le toucher du membre sur le bouton Lecture de TikTok (un clic au centre de NOTRE page ; rien n'est lu du cadre).
        await tt.pendant(2_500);
        await page.mouse.click(cadre.width / 2, cadre.height / 2).catch(() => {});
      }
    }
  };

  const pret = await tt.attendre((s) => tt.pretA !== null || ["gone", "busy", "fallback"].includes(s.phase), DELAIS.tiktokPretMs);
  releve.noter("onPlayerReady", pret && tt.pretA !== null ? "OK" : "ÉCHEC", tt.pretA !== null ? unite(tt.pretA, "ms", 0) : null, tt.erreurs.length > 0 ? `onPlayerError : ${tt.erreurs.join(", ")}` : "après le chargement de notre page");
  const fini = (s: any) => ["ready", "gone", "busy", "fallback"].includes(s.phase);
  const finAmorcage = Date.now() + DELAIS.tiktokAmorcageMs;
  while (Date.now() < finAmorcage && !fini(tt.state)) {
    await tt.attendre((s) => fini(s) || tt.recharges.length > 0, finAmorcage - Date.now());
    await recharger();
  }
  const kind: "video" | "photos" = tt.state.kind;
  if (kind !== cible.kind) {
    releve.incident(`le lecteur a dit « ${kind === "photos" ? "photos" : "vidéo"} » (onImageChange) pour un lien « ${cible.kind === "photos" ? "photos" : "vidéo"} »`);
    cadre = app.layout.officialFrame(SUR.width, SUR.height, kind) as { width: number; height: number };
    await page.setViewportSize(cadre).catch(() => {});
  }
  releve.rapport.donnees.vueWeb = { ...cadre, sorte: kind };
  if (tt.state.phase !== "ready") {
    releve.noter("amorçage", "ÉCHEC", String(tt.state.phase), tt.erreurs.length > 0 ? `onPlayerError : ${tt.erreurs.join(", ")}` : null);
    await capture(outils, page, releve, "echec");
    releve.reste("ÉCHEC", "lecteur pas prêt");
    return;
  }
  releve.noter("amorçage", "OK", kind === "photos" ? `photo ${tt.state.photoIndex}` : `en pause à ${unite(tt.state.currentTime, "s")}`, `son coupé : ${ouiNon(tt.state.muted)}`);
  await tt.pendant(DELAIS.tiktokImageMs);
  await capture(outils, page, releve, "pret");

  if (kind === "video") {
    // Lecture : onCurrentTime doit avancer.
    const depuis = tt.temps.length;
    const debutLecture = tt.maintenant();
    await tt.evenement({ type: "play", now: Date.now() });
    await tt.pendant(2_500);
    const recus = tt.temps.slice(depuis).filter((un) => un.ms >= debutLecture);
    const avance = recus.length >= 2 ? Math.max(...recus.map((un) => un.t)) - recus[0]!.t : 0;
    releve.noter("play (onCurrentTime avance)", avance >= 0.5 ? "OK" : "ÉCHEC", `+${unite(avance, "s")}`, `${recus.length} onCurrentTime en 2,5 s`);
    await capture(outils, page, releve, "lecture");

    // Pause : l'état « en pause », puis le temps immobile.
    const depuisEtats = tt.etats.length;
    const momentPause = tt.maintenant();
    await tt.evenement({ type: "pause", now: Date.now() });
    await tt.pendant(1_500);
    const enPause = tt.etats.slice(depuisEtats).some((un) => un.etat === "paused");
    const apres = tt.temps.filter((un) => un.ms >= momentPause + 600);
    const immobile = apres.length < 2 || Math.max(...apres.map((un) => un.t)) - Math.min(...apres.map((un) => un.t)) < 0.3;
    releve.noter("pause", enPause && immobile ? "OK" : "ÉCHEC", tt.temps.at(-1)?.t !== undefined ? `à ${unite(tt.temps.at(-1)!.t, "s")}` : null, `onStateChange « en pause » : ${ouiNon(enPause)} ; temps immobile : ${ouiNon(immobile)}`);

    // seekTo : un saut LOIN de la position de la pause (1,5 s en arrière, en avant si la pause est avant 1,5 s), pour
    // qu'un saut sans effet ne puisse pas passer pour réussi. OK seulement pour un temps à ±0,35 s de la cible ET à
    // plus de 0,5 s de la position d'avant le saut : reçu en pause, sinon dans les 600 ms qui suivent le premier temps
    // d'une courte lecture (un temps resté d'avant le saut peut arriver en tête ; en 600 ms, la lecture d'une vidéo
    // dont le saut n'a rien fait reste à plus de 0,9 s de la cible).
    const SAUT = "seekTo (saut de 1,5 s)";
    const avantSaut: number = tt.temps.at(-1)?.t ?? tt.state.currentTime ?? 0;
    const cible = arrondi(avantSaut >= 1.5 ? avantSaut - 1.5 : avantSaut + 1.5, 2);
    const juste = (t: number) => Math.abs(t - cible) <= 0.35 && Math.abs(t - avantSaut) > 0.5;
    const demande = `demandé ${unite(cible, "s")}, pause à ${unite(avantSaut, "s")}`;
    const momentSaut = tt.maintenant();
    await tt.evenement({ type: "seek", seconds: cible, now: Date.now() });
    await tt.evenement({ type: "settle", seconds: cible, now: Date.now() });
    await tt.pendant(1_500);
    // Saut en avant (pause avant 1,5 s) : seulement la première seconde, où une vidéo qui n'aurait pas obéi à la pause
    // ne peut pas avoir rejoint la cible en jouant (au plus +1,1 s, soit à plus de 0,35 s d'une cible à +1,5 s).
    const fenetre = cible > avantSaut ? 1_000 : 1_500;
    const proche = tt.temps.find((un) => un.ms >= momentSaut && un.ms <= momentSaut + fenetre && juste(un.t));
    if (proche) releve.noter(SAUT, "OK", `${unite(proche.t, "s")} (${demande})`, "temps reçu en pause");
    else {
      const momentLecture = tt.maintenant();
      await tt.evenement({ type: "play", now: Date.now() });
      await tt.attendre(() => tt.temps.some((un) => un.ms >= momentLecture), 2_500);
      const premier = tt.temps.find((un) => un.ms >= momentLecture);
      if (premier) await tt.pendant(Math.max(0, premier.ms + 600 - tt.maintenant()));
      const vus = premier ? tt.temps.filter((un) => un.ms >= premier.ms && un.ms <= premier.ms + 600) : [];
      await tt.evenement({ type: "pause", now: Date.now() });
      await tt.pendant(800);
      const bon = vus.find((un) => juste(un.t));
      const valeur = bon ? unite(bon.t, "s") : premier ? unite(premier.t, "s") : null;
      releve.noter(
        SAUT,
        bon ? "OK" : "ÉCHEC",
        valeur !== null ? `${valeur} (${demande})` : demande,
        bon
          ? `aucun temps reçu en pause ; vu au début d'une courte lecture${premier && premier !== bon ? ` (premier temps reçu : ${unite(premier.t, "s")})` : ""}`
          : premier
            ? `le lecteur n'est pas allé à la cible : au début d'une courte lecture, temps reçus ${vus.map((un) => unite(un.t, "s")).join(", ")}`
            : "aucun temps reçu, ni en pause ni à la courte lecture"
      );
    }
    await capture(outils, page, releve, "saut");
  } else for (const nom of ["play (onCurrentTime avance)", "pause", "seekTo (saut de 1,5 s)"]) releve.noter(nom, "N/A", null, "photos");

  // mute puis unMute (ou l'inverse selon l'état), par onMute.
  const sonUne = async (attendu: boolean) => {
    const depuis = tt.muets.length;
    if (tt.state.muted === attendu) return null;
    await tt.evenement({ type: "sound" });
    await tt.attendre(() => tt.muets.slice(depuis).some((un) => un.muted === attendu), 2_000);
    return tt.muets.slice(depuis).some((un) => un.muted === attendu);
  };
  const premier = tt.state.muted ? false : true;
  const r1 = await sonUne(premier);
  const r2 = await sonUne(!premier);
  const resultats = premier ? { mute: r1, unMute: r2 } : { mute: r2, unMute: r1 };
  const sansReponse = "TikTok n'a pas confirmé par onMute : à vérifier à l'oreille sur l'iPhone";
  releve.noter("mute", resultats.mute ? "OK" : "ÉCHEC", resultats.mute ? "onMute(true)" : null, resultats.mute ? null : `aucun onMute(true) reçu ; ${sansReponse}`);
  releve.noter("unMute", resultats.unMute ? "OK" : "ÉCHEC", resultats.unMute ? "onMute(false)" : null, resultats.unMute ? null : `aucun onMute(false) reçu ; ${sansReponse}`);

  if (kind === "photos") {
    const nombre: number | null = tt.state.photoCount;
    // TikTok permet 35 photos au plus : au-delà, le lecteur a sans doute renvoyé l'index demandé (99) sans le borner,
    // et le nombre que l'app afficherait est faux.
    const PLAFOND_PHOTOS = 35;
    releve.noter(
      "photos : nombre (protocole)",
      nombre !== null && nombre >= 1 && nombre <= PLAFOND_PHOTOS ? "OK" : "ÉCHEC",
      nombre,
      nombre === null
        ? "navigateTo(99) sans réponse : nombre inconnu"
        : nombre > PLAFOND_PHOTOS
          ? `nombre douteux : TikTok permet ${PLAFOND_PHOTOS} photos au plus (index demandé renvoyé sans être borné ?)`
          : "navigateTo(99) puis onImageChange ; à comparer aux photos vues (capture de la dernière)"
    );
    const dernier = nombre !== null ? nombre - 1 : 1;
    if (nombre === 1) releve.noter("photos : navigation", "N/A", null, "une seule photo");
    else {
      const allerA = async (index: number) => {
        const depuis = tt.images.length;
        await tt.evenement({ type: "photo", index, now: Date.now() });
        await tt.attendre((s) => s.pendingPhoto === null && tt.images.slice(depuis).some((un) => un.index === index), 2_500);
        return tt.state.photoIndex === index && tt.images.slice(depuis).some((un) => un.index === index);
      };
      const versUn = await allerA(1);
      await tt.pendant(DELAIS.tiktokImageMs);
      await capture(outils, page, releve, "photo-1");
      let versFin = versUn;
      if (nombre !== null && dernier > 1) {
        versFin = await allerA(dernier);
        await tt.pendant(DELAIS.tiktokImageMs);
        await capture(outils, page, releve, "photo-derniere");
      }
      const retour = await allerA(0);
      releve.noter("photos : navigation", versUn && versFin && retour ? "OK" : "ÉCHEC", `› 1 : ${ouiNon(versUn)} · › ${dernier} : ${ouiNon(versFin)} · ‹ 0 : ${ouiNon(retour)}`, "onImageChange reçu pour chaque photo demandée");
    }
  } else for (const nom of ["photos : nombre (protocole)", "photos : navigation"]) releve.noter(nom, "N/A", null, "vidéo");

  // La colonne réduite : NOTRE page (le cadre est rendu 200 % puis réduit de moitié).
  try {
    const taille = await avecDelai(
      page.mainFrame().evaluate(() => {
        const cadreTiktok = document.getElementById("player");
        if (!cadreTiktok) return null;
        return { css: cadreTiktok.offsetWidth / window.innerWidth, montre: cadreTiktok.getBoundingClientRect().width / window.innerWidth };
      }),
      DELAIS.evaluateMs,
      "colonne"
    );
    const valeur = taille ? `cadre rendu à ${unite(taille.css * 100, "%", 0)}, montré à ${unite(taille.montre * 100, "%", 0)}` : null;
    if (lecteurNatif) releve.noter("colonne réduite ×0,5", "N/A", valeur, "lecteur rechargé avec les commandes de TikTok après un 3002 : l'app le montre à sa taille, voulu");
    else {
      const ok = taille !== null && Math.abs(taille.css - 2) < 0.1 && Math.abs(taille.montre - 1) < 0.05;
      releve.noter("colonne réduite ×0,5", ok ? "OK" : "ÉCHEC", valeur, "lu dans notre page hôte ; voir la capture");
    }
    await capture(outils, page, releve, "colonne");
  } catch (erreur) {
    releve.noter("colonne réduite ×0,5", "ÉCHEC", null, court(erreur));
  }
}

// ---- Le rapport, toujours écrit ----

let rapportCourant: Rapport | null = null;

function totaux(rapport: Rapport) {
  const t = { ok: 0, echec: 0, na: 0 };
  for (const lien of rapport.liens)
    for (const etape of lien.etapes) {
      if (etape.statut === "OK") t.ok += 1;
      else if (etape.statut === "ÉCHEC") t.echec += 1;
      else t.na += 1;
    }
  return t;
}

/** rapport.json ET resume.txt, réécrits à chaque étape du déroulé (après chaque lien) et à l'interruption : une
 * commande coupée (délai de l'outil, Ctrl-C) laisse toujours un résumé des liens déjà faits. */
function ecrireRapport(): void {
  const rapport = rapportCourant;
  if (!rapport) return;
  try {
    rapport.totaux = totaux(rapport);
    mkdirSync(rapport.sortie, { recursive: true });
    writeFileSync(join(rapport.sortie, "rapport.json"), `${JSON.stringify(rapport, null, 2)}\n`);
    writeFileSync(join(rapport.sortie, "resume.txt"), `${resume(rapport)}\n`);
  } catch (erreur) {
    console.error(`Rapport non écrit : ${court(erreur)}`);
  }
}

function resume(rapport: Rapport): string {
  const lignes: string[] = [];
  lignes.push(`Sonde des lecteurs officiels — mode ${rapport.mode} — ${rapport.debut.slice(0, 16).replace("T", " ")}`);
  lignes.push(
    `Navigateur : ${rapport.navigateur ? `${rapport.navigateur.sorte} ${rapport.navigateur.version ?? ""}`.trim() : "aucun"} · iPhone ${ECRAN.width}×${ECRAN.height} émulé · agent ${rapport.appareil.agent === "safari" ? "Safari (comparaison)" : "de la vue web de l'app"} (pré-lecture : agent Safari, comme l'app)`
  );
  if (rapport.erreur) lignes.push(`ERREUR : ${rapport.erreur}`);
  const largeurNom = Math.max(...rapport.liens.flatMap((lien) => lien.etapes.map((etape) => etape.nom.length)), 10);
  if (rapport.fin === null && !rapport.erreur) lignes.push(`EN COURS : ${rapport.liens.filter((lien) => lien.dureeMs !== null).length} lien(s) fini(s) sur ${rapport.liens.length}`);
  for (const lien of rapport.liens) {
    const tete = `${lien.plateforme === "instagram" ? "IG" : "TT"} ${lien.code}`;
    for (const etape of lien.etapes) {
      const valeur = etape.valeur === null ? "" : String(etape.valeur);
      const note = etape.statut !== "OK" && etape.note ? ` (${etape.note})` : "";
      lignes.push(`${tete}  ${etape.nom.padEnd(largeurNom)}  ${etape.statut.padEnd(5)}  ${[valeur, note.trim()].filter(Boolean).join(" ")}`.trimEnd());
    }
    for (const incident of lien.incidents.slice(0, 6)) lignes.push(`${tete}  · ${incident}`);
  }
  const t = totaux(rapport);
  lignes.push(`Totaux : ${t.ok} OK · ${t.echec} ÉCHEC · ${t.na} non applicable (N/A)`);
  if (rapport.mode === "banc") lignes.push(`Requêtes abandonnées (réseau coupé) : ${rapport.abandonnees.nombre}`);
  lignes.push(`Rapport : ${join(rapport.sortie, "rapport.json")}`);
  return lignes.join("\n");
}

/** Le dossier de sortie : jamais dans un dépôt git (aucun contenu tiers n'entre dans le dépôt) ; vérifié AVANT d'être
 * créé. */
function dossierDeSortie(demande: string | null): string {
  const horodatage = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const base = existsSync("/tmp") ? "/tmp" : tmpdir();
  const sortie = resolve(demande ?? join(base, `sonde-lecteurs-${horodatage}`));
  let dossier = sortie;
  while (!existsSync(dossier) && dirname(dossier) !== dossier) dossier = dirname(dossier);
  dossier = realpathSync(dossier);
  for (;;) {
    if (existsSync(join(dossier, ".git"))) throw new Error("le dossier de sortie est dans un dépôt git : choisissez un dossier hors du dépôt (par exemple /tmp/sonde-lecteurs)");
    const parent = dirname(dossier);
    if (parent === dossier) break;
    dossier = parent;
  }
  mkdirSync(sortie, { recursive: true });
  return sortie;
}

// ---- Le déroulé ----

async function sonder(options: Options): Promise<number> {
  const sortie = dossierDeSortie(options.sortie);
  const rapport: Rapport = {
    sonde: "sonde-lecteurs",
    version: 1,
    mode: options.banc ? "banc" : "direct",
    debut: new Date().toISOString(),
    fin: null,
    sortie,
    navigateur: null,
    appareil: { ecran: ECRAN, encarts: ENCARTS, isMobile: true, hasTouch: true, deviceScaleFactor: 3, agent: options.agent },
    origineHote: null,
    liens: [],
    abandonnees: { nombre: 0, hotes: [] },
    totaux: { ok: 0, echec: 0, na: 0 },
    erreur: null,
  };
  rapportCourant = rapport;
  ecrireRapport();

  const abandonnees: string[] = [];
  const liens: Lien[] = [];
  if (options.banc) {
    // Horodatage1 : le reel lisible, avec un requestVideoFrameCallback simulé qui rend l'horodatage de l'image.
    for (const code of ["AbCdE12345", "Horodatage1", "Verrouille1", "Carrousel1"]) liens.push(lienDe("instagram", `${IG}/reel/${code}/`, liens.length));
  }
  options.instagram.forEach((url) => liens.push(lienDe("instagram", url, liens.length)));
  if (options.banc) {
    liens.push(lienDe("tiktok", `https://www.tiktok.com/@exemple/video/${VIDEO_ID}`, liens.length));
    liens.push(lienDe("tiktok", `https://www.tiktok.com/@exemple/photo/${PHOTOS_ID}`, liens.length));
  }
  options.tiktok.forEach((url) => liens.push(lienDe("tiktok", url, liens.length)));
  if (liens.length === 0) {
    rapport.erreur = "aucun lien : --instagram <lien> et/ou --tiktok <lien> (ou --banc)";
    console.error(`${rapport.erreur}\n\n${AIDE}`);
    return 2;
  }

  const fetchOriginal = globalThis.fetch;
  if (options.banc) globalThis.fetch = fauxFetch(abandonnees);
  let browser: Browser | null = null;
  try {
    const app = await chargerApp();
    const origine: string | null = app.hostPage.hostOrigin(app.link.playerBaseUrl(app.brand.PUBLIC_WEB_URL));
    if (!origine) throw new Error("origine de la page hôte illisible");
    rapport.origineHote = origine;
    // La pré-lecture (fetch de l'app) envoie l'agent de Safari ; le cadre d'intégration, lui, est chargé par la vue web
    // de l'app (WKWebView sans réglage d'agent) : le même sans « Version/ » ni « Safari/ ». C'est le défaut du navigateur.
    const agentSafari: string = app.fetchIg.INSTAGRAM_EMBED_USER_AGENT;
    const agentVueWeb = agentSafari.replace(/ Version\/[\d.]+/, "").replace(/ Safari\/[\d.]+$/, "");
    const agent = options.agent === "safari" ? agentSafari : agentVueWeb;
    if (options.agent === "vue-web" && (agent === agentSafari || /Safari\/|Version\//.test(agent))) throw new Error("agent de la vue web illisible");
    rapport.appareil.userAgent = agent;
    rapport.appareil.userAgentPreLecture = agentSafari;

    // 1. La pré-lecture de chaque publication Instagram, en Node (question E2) : elle tourne même sans navigateur.
    const releves = new Map<Lien, { releve: Releve; verdict: Record<string, unknown> | null }>();
    for (const lien of liens) {
      const rl: RapportLien = { plateforme: lien.plateforme, code: lien.code, etapes: [], captures: [], incidents: [], donnees: {}, dureeMs: null };
      rapport.liens.push(rl);
      const releve = new Releve(rl, lien.plateforme === "instagram" ? IG_ETAPES : TT_ETAPES);
      let verdict: Record<string, unknown> | null = null;
      if (lien.plateforme === "instagram") {
        console.log(`… IG ${lien.code} : pré-lecture`);
        verdict = await preLecture(app, lien, releve);
        ecrireRapport();
      }
      releves.set(lien, { releve, verdict });
    }

    // 2. Le navigateur.
    const navigateur = trouverNavigateur();
    if (!navigateur) {
      rapport.erreur = "aucun navigateur trouvé (ni Google Chrome, ni CHROME_PATH, ni Chromium de Playwright en cache)";
      for (const { releve } of releves.values()) releve.reste("ÉCHEC", "aucun navigateur");
      console.error(`\n${rapport.erreur}.\nInstallez Google Chrome (https://www.google.com/chrome/) ou indiquez un Chromium : CHROME_PATH=<chemin> pnpm --filter backend sonde:lecteurs -- …`);
      console.error(`Chemins essayés : ${[...CHEMINS_CHROME.filter(Boolean), "~/Library/Caches/ms-playwright/chromium-*/…", "~/.cache/ms-playwright/chromium-*/…"].join(" ; ")}`);
      return 2;
    }
    browser = await chromium.launch({
      executablePath: navigateur.chemin,
      headless: !options.visible,
      timeout: 60_000,
      args: ["--autoplay-policy=no-user-gesture-required", ...(options.banc ? ["--no-proxy-server"] : [])],
    });
    rapport.navigateur = { sorte: navigateur.sorte, version: browser.version() };
    const outils: Outils = { app, browser, options, origine, sortie, abandonnees, agent };

    // 3. Chaque lien, l'un après l'autre ; un lien qui échoue n'arrête pas les autres.
    for (const lien of liens) {
      const { releve, verdict } = releves.get(lien)!;
      const debut = Date.now();
      const etat: { contexte: BrowserContext | null; app: AppInstagram | AppTiktok | null } = { contexte: null, app: null };
      console.log(`… ${lien.plateforme === "instagram" ? "IG" : "TT"} ${lien.code}`);
      try {
        const travail =
          lien.plateforme === "instagram"
            ? sonderInstagram(outils, lien, releve, verdict, etat as { contexte: BrowserContext | null; app: AppInstagram | null })
            : sonderTiktok(outils, lien, releve, etat as { contexte: BrowserContext | null; app: AppTiktok | null });
        await avecDelai(travail, lien.plateforme === "instagram" ? DELAIS.lienInstagramMs : DELAIS.lienTiktokMs, "lien entier");
        releve.reste("ÉCHEC", "non atteinte");
      } catch (erreur) {
        releve.incident(`arrêt : ${court(erreur)}`);
        releve.reste("ÉCHEC", `non atteinte (${court(erreur)})`);
      } finally {
        const joue = etat.app;
        if (joue) {
          joue.arreter();
          releve.rapport.donnees.messages = joue.types;
          releve.rapport.donnees.phases = joue.phases;
          if (joue instanceof AppInstagram) {
            for (const incident of joue.incidents.slice(0, 20)) releve.incident(incident);
            releve.rapport.donnees.auteurLu = joue.state.author !== null;
          } else {
            releve.rapport.donnees.onPlayerError = joue.erreurs;
            releve.rapport.donnees.onCurrentTime = joue.temps.length;
          }
        }
        if (etat.contexte) await avecDelai(etat.contexte.close(), 15_000, "fermeture").catch(() => {});
        releve.rapport.dureeMs = Date.now() - debut;
        releve.fermer();
        rapport.abandonnees = { nombre: abandonnees.length, hotes: [...new Set(abandonnees)].slice(0, 30) };
        ecrireRapport();
      }
    }
  } catch (erreur) {
    rapport.erreur = court(erreur);
    for (const lien of rapport.liens) for (const etape of lien.etapes) if (etape.note === "non atteinte") Object.assign(etape, { note: `non atteinte (${rapport.erreur})` });
  } finally {
    globalThis.fetch = fetchOriginal;
    if (browser) await avecDelai(browser.close(), 20_000, "fermeture du navigateur").catch(() => {});
    rapport.fin = new Date().toISOString();
    rapport.abandonnees = { nombre: abandonnees.length, hotes: [...new Set(abandonnees)].slice(0, 30) };
    ecrireRapport();
    console.log(`\n${resume(rapport)}`);
  }
  if (rapport.erreur) return 1;
  return totaux(rapport).echec > 0 ? 1 : 0;
}

async function main(): Promise<number> {
  let options: Options;
  try {
    options = lireArguments(process.argv.slice(2));
  } catch (erreur) {
    console.error(`${court(erreur)}\n\n${AIDE}`);
    return 2;
  }
  if (options.aide) {
    console.log(AIDE);
    return 0;
  }
  try {
    return await sonder(options);
  } catch (erreur) {
    // Seulement avant que le rapport existe (dossier de sortie refusé, par exemple).
    console.error(`La sonde s'arrête : ${court(erreur)}`);
    if (rapportCourant) {
      rapportCourant.erreur = court(erreur);
      ecrireRapport();
    }
    return 2;
  }
}

// Le rapport ET le résumé sont écrits même si le processus est interrompu (Ctrl-C : 130 ; arrêt demandé, par exemple
// le délai de l'outil qui lance la commande : 143).
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (rapportCourant) {
      const finis = rapportCourant.liens.filter((lien) => lien.dureeMs !== null).length;
      rapportCourant.erreur = `${signal === "SIGINT" ? "interrompue (Ctrl-C)" : "interrompue (arrêt demandé)"} après ${finis} lien(s) fini(s) sur ${rapportCourant.liens.length}`;
      rapportCourant.fin = new Date().toISOString();
      ecrireRapport();
    }
    process.exit(signal === "SIGINT" ? 130 : 143);
  });
}
process.on("unhandledRejection", () => {
  // Une promesse abandonnée après la fermeture d'une page (lien arrêté pour délai) : sans effet sur la suite.
});

main().then(
  (code) => {
    process.exitCode = code;
  },
  (erreur) => {
    console.error(court(erreur));
    process.exitCode = 1;
  }
);
