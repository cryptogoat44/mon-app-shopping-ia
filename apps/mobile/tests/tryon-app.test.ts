import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { PRODUCTION_SERVICES, contentSecurityPolicy } from "../web-headers";

// Essayage virtuel photo : dans l'app iPhone et sur le site depuis le
// 30 décembre 2026 (avant, sur le site seulement). Déclaré à Apple, éteint tant
// que le serveur ne l'ouvre pas (règle 2.5.19) :
// - les notes pour Apple portent sa ligne, dans les deux langues ;
// - « Essayer » ne paraît que si le serveur le dit ouvert et la pièce se porte ;
// - aucun fichier partagé n'importe un chemin .web écrit en entier (il
//   contournerait le choix par plateforme) ;
// - ni clé ni adresse de FASHN nulle part dans l'app ;
// - la photo et l'image ne sont ni suivies, ni journalisées ; seule la photo
//   de la personne est gardée, sur l'iPhone, dans le dossier de cache.
// La preuve sur les vrais paquets (export iPhone et site) : scripts/verifier-essayage-paquets.js.

const MOBILE = join(__dirname, "..");
const SRC = join(MOBILE, "src");
const DEPOT = join(MOBILE, "../..");

/** Mots qui trahissent l'essayage dans le code. Sensibles à la casse là où il
 * le faut : « tryOn » se cache dans des noms de bibliothèques (« RegistryOnAndroid »). */
const MARKERS: RegExp[] = [/essayage/i, /fashn/i, /\btry-on\b/i, /\btryon/i, /[a-z]Tryon/];
const hasMarker = (text: string) => MARKERS.some((marker) => marker.test(text));

/** Chaque entrée a sa version iPhone et sa version site, avec les mêmes noms (Metro choisit par plateforme). */
const PLATFORM_PAIRS = ["src/components/tryon-window.tsx", "src/components/tryon-settings.tsx", "src/components/extra-data-settings.tsx"];

function walk(dir: string, keep: (name: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (["node_modules", "dist", ".expo", "ios", "android", ".git"].includes(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path, keep);
    return keep(name) ? [path] : [];
  });
}

const codeFiles = (dir: string) => walk(dir, (name) => /\.(ts|tsx|js|jsx)$/.test(name));
const isWebFile = (path: string) => /\.web\.(ts|tsx|js|jsx)$/.test(path);
const read = (path: string) => readFileSync(path, "utf8");
const rel = (path: string) => relative(MOBILE, path);

/** Chemins importés par un fichier (import, export … from, import(), require()). */
function importedPaths(source: string): string[] {
  const patterns = [/\bfrom\s+["']([^"']+)["']/g, /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g, /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g, /^\s*import\s+["']([^"']+)["']/gm];
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1]!));
}

/** Le code sans ses commentaires (qui expliquent justement ce que le code ne fait pas). */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

/** Imports exécutés (hors `import type`). */
function runtimeImports(source: string): string[] {
  return [...source.matchAll(/^\s*import\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gm)].map((match) => match[1]!);
}

/** Ce qui part vraiment dans un paquet : le fichier une fois ses types et ses
 * commentaires effacés (la compilation de TypeScript, comme celle de Metro). */
function runtimeOf(source: string): string {
  return ts.transpileModule(source, { compilerOptions: { removeComments: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
}

describe("détecteurs de ce garde-fou", () => {
  it("les mots repérés : oui pour l'essayage, non pour les noms de bibliothèques", () => {
    for (const text of ["essayage", "Essayage virtuel", "FASHN", "/api/tryon/status", "useTryonStatus", "TryonStatus", "tryonText", "Virtual try-on"]) expect(hasMarker(text), text).toBe(true);
    for (const text of ["useOptimizedViewRegistryOnAndroid", "RNSentryOnDrawReporter", "LinkEntry onHelp", "Essayer un autre moment", "entryOnly"]) expect(hasMarker(text), text).toBe(false);
  });

  it("les imports : chemins écrits en entier, imports de types écartés", () => {
    const source = 'import { a } from "./x.web";\nimport type { B } from "./y";\nexport { c } from "@/z";\nconst d = await import("./lazy.web");\nimport "./side-effect";';
    expect(importedPaths(source).sort()).toEqual(["./lazy.web", "./side-effect", "./x.web", "./y", "@/z"]);
    expect(runtimeImports(source)).toEqual(["./x.web"]);
  });
});

describe("essayage : un seul code pour l'app et le site", () => {
  const files = codeFiles(SRC);

  it("les étapes, les appels, les lectures et les textes sont partagés ; seuls les écrans changent", () => {
    for (const shared of ["src/lib/tryon-api.ts", "src/lib/tryon-flow.ts", "src/lib/tryon-read.ts", "src/lib/tryon-status.ts", "src/i18n/tryon-fr.ts", "src/i18n/tryon-en.ts", "src/legal-extra/confidentialite-extra.ts"]) {
      expect(existsSync(join(MOBILE, shared)), shared).toBe(true);
      expect(existsSync(join(MOBILE, shared.replace(/\.ts$/, ".web.ts"))), shared).toBe(false);
    }
  });

  it("aucun fichier partagé n'importe un chemin .web écrit en entier ; aucun écran propre à une plateforme sous src/app/", () => {
    const leaks = files.filter((file) => !isWebFile(file)).flatMap((file) => importedPaths(read(file)).filter((path) => /\.web$|\.web\.[jt]sx?$/.test(path)).map((path) => `${rel(file)} → ${path}`));
    expect(leaks).toEqual([]);
    expect(codeFiles(join(SRC, "app")).filter((file) => /\.(web|ios|android|native)\.[jt]sx?$/.test(file)).map(rel)).toEqual([]);
  });

  it("chaque écran de l'iPhone a sa version du site, avec les mêmes composants", () => {
    const exported = (source: string) => [...source.matchAll(/^export function (\w+)/gm)].map((match) => match[1]).sort();
    for (const entry of PLATFORM_PAIRS) {
      const web = entry.replace(/\.tsx$/, ".web.tsx");
      expect(existsSync(join(MOBILE, web)), web).toBe(true);
      expect(exported(read(join(MOBILE, web))), web).toEqual(exported(read(join(MOBILE, entry))));
    }
  });

  it("« Essayer » : une seule règle (serveur ouvert, pièce qui se porte), sur les trois fiches", () => {
    expect(read(join(SRC, "lib/use-tryon-entry.ts"))).toContain("itemFor: (piece) => entryItemId(status, piece)");
    for (const screen of ["src/app/(app)/spot/result.tsx", "src/app/(app)/envie.tsx", "src/app/(app)/vault-item/[id].tsx"]) {
      const source = read(join(MOBILE, screen));
      expect(source, screen).toContain("useTryonEntry()");
      expect(source, screen).toMatch(/\{tryonItem \? \(?\s*<TryonCell/);
      expect(source, screen).toContain("<TryonWindow");
      expect(source, screen).toContain("...(tryonItem ? [tryonText.entry.button] : [])");
    }
  });

  it("déclaré à Apple : les notes (deux langues), le contrôle du build, la fiche de confidentialité, la politique", () => {
    const notes = read(join(MOBILE, "app-store/NOTES-VALIDATION.md"));
    // Fermé aux États-Unis par le serveur (30 décembre 2026) : le testeur d'Apple, souvent là-bas, ne le verra pas.
    expect(notes).toContain("- Essayage virtuel (TRYON_ENABLED) : [ON/OFF], jamais aux États-Unis.");
    expect(notes).toContain("- Virtual try-on (TRYON_ENABLED): [ON/OFF], never in the US.");
    // Vidéo et miroir (30 décembre 2026) : déclarés aussi, avec leurs propres interrupteurs et leur prestataire.
    expect(notes).toContain("- Essayage en vidéo et miroir (TRYON_VIDEO_ENABLED, TRYON_LIVE_ENABLED) : [ON/OFF].");
    expect(notes).toContain("- Video/live try-on (TRYON_VIDEO_ENABLED, TRYON_LIVE_ENABLED): [ON/OFF]. Adults in France, own consent; camera to Decart (US), which may keep it to train AI.");
    expect(read(join(MOBILE, "app-store/CONTROLE-BUILD.md"))).toContain("NSMicrophoneUsageDescription");
    expect(read(join(MOBILE, "app-store/CONFIDENTIALITE-APPLE.md"))).toContain("| **Decart** (essayage en vidéo et miroir, États-Unis");
    const english = [...notes.matchAll(/```text\n([\s\S]*?)```/g)][1]![1]!.trimEnd();
    expect(Buffer.byteLength(english, "utf8")).toBeLessThanOrEqual(4000);
    expect(read(join(MOBILE, "app-store/CONTROLE-BUILD.md"))).toContain("**L'essayage virtuel est dans l'app, et déclaré**");
    expect(read(join(MOBILE, "app-store/CONFIDENTIALITE-APPLE.md"))).toContain("l'**essayage virtuel** (`TRYON_ENABLED`");
  });

  it("contrat partagé : seulement des types pour l'essayage ; types effacés, plus aucune trace, même dans un objet existant", () => {
    const contract = read(join(DEPOT, "packages/shared-types/src/index.ts"));
    expect(contract).toMatch(/export type TryonStatus\b/);
    // Le contrat tel qu'il part dans l'app iPhone : aucune valeur de l'essayage, où qu'elle soit.
    const runtime = runtimeOf(contract);
    expect(runtime.length).toBeGreaterThan(1000);
    expect(hasMarker(runtime)).toBe(false);
  });

  it("le détecteur du contrat voit une valeur de l'essayage glissée dans un objet existant (CONSENT_VERSIONS…)", () => {
    const contract = read(join(DEPOT, "packages/shared-types/src/index.ts"));
    expect(hasMarker(runtimeOf(contract))).toBe(false);
    const tampered = contract
      .replace(/export type VersionedConsentType = [^;]*/, (declaration) => `${declaration} | "tryon"`)
      .replace(/export const CONSENT_VERSIONS: [^=]*= \{/, (start) => `${start}\n  tryon: "2026-12-v2",`)
      .replace(/export const ACCEPTED_CONSENT_VERSIONS: [^=]*= \{/, (start) => `${start}\n  tryon: [CONSENT_VERSIONS.tryon],`);
    expect(tampered).not.toBe(contract);
    expect(hasMarker(runtimeOf(tampered))).toBe(true);
    // Les types et les commentaires seuls ne comptent pas : ils ne partent jamais dans un paquet.
    expect(hasMarker(runtimeOf("// Essayage virtuel\nexport type TryonX = { tryon: true };\nexport interface TryonY { a: string }\nexport const autre = 1;"))).toBe(false);
  });
});

describe("photo et image : jamais suivies, journalisées ni envoyées ailleurs qu'au serveur ; rangées à un seul endroit", () => {
  /** Les fichiers de l'essayage, d'après leur nom (les fiches qui l'ouvrent ont leurs propres règles). */
  const tryonFiles = codeFiles(SRC).filter((file) => /(^|[/-])tryon/.test(rel(file)));
  /** Les seuls qui touchent à un fichier de l'iPhone : la photo gardée, et l'image le temps d'un partage. Vidéo et miroir
   * (30 décembre 2026) : le clip filmé, la vidéo produite et une photo du miroir, le temps de l'essai, dans un seul fichier.
   * Vidéo, le même jour : tryon-video-files.ts efface les prises annulées dans le dossier de la caméra et lit la place libre ;
   * tryon-waiting-store.ts note le numéro d'une vidéo qui se prépare et sa pièce, jamais une image (tests/tryon-waiting.test.ts).
   * Miroir : tryon-open-mirror-store.ts note le numéro d'un direct resté ouvert, pour en redire la fin, et rien d'autre
   * (tests/tryon-open-mirror.test.ts). */
  const ON_DEVICE = ["src/lib/tryon-own-photo.ts", "src/lib/tryon-share.ts", "src/lib/tryon-clip.ts", "src/lib/tryon-video-files.ts", "src/lib/tryon-waiting-store.ts", "src/lib/tryon-open-mirror-store.ts"];
  const SHARING = ["src/lib/tryon-share.ts", "src/lib/tryon-clip.ts"];
  const forbidden: [string, RegExp][] = [
    ["stockage du navigateur ou de l'appareil", /AsyncStorage|localStorage|sessionStorage|indexedDB|\bcaches\.|expo-file-system|expo-secure-store|expo-media-library/],
    ["suivi d'usage", /lib\/analytics|analytics-events|posthog|\btrack\(/i],
    ["journal de la console", /\bconsole\./],
    ["suivi des erreurs", /sentry|reportUnexpectedError|captureException/i],
    ["partage", /\bShare\b|expo-sharing|navigator\.share|share-wish|send-to-friend|\/api\/posts/],
    ["appel réseau direct (tout passe par authorizedFetch, vers le serveur)", /(?<![\w.])fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/],
  ];

  it("le détecteur lit le code, pas les commentaires", () => {
    const code = withoutComments('// jamais localStorage\n/* ni fetch() */\nconst url = "https://exemple.test";\nlocalStorage.setItem("a", url);');
    expect(code).toContain("https://exemple.test");
    expect(forbidden[0]![1].test(code)).toBe(true);
    expect(forbidden[5]![1].test(code)).toBe(false);
  });

  it("aucun fichier de l'essayage n'y touche", () => {
    expect(tryonFiles.length).toBeGreaterThan(10);
    const found = tryonFiles.flatMap((file) => forbidden.filter(([, pattern]) => pattern.test(withoutComments(read(file)))).map(([what]) => `${rel(file)} : ${what}`));
    expect(found.sort()).toEqual([...ON_DEVICE.map((file) => `${file} : stockage du navigateur ou de l'appareil`), ...SHARING.map((file) => `${file} : partage`)].sort());
  });

  it("sur l'iPhone, la photo vit dans le dossier de cache (hors sauvegarde), effacée à la déconnexion et au changement de compte", () => {
    const own = read(join(SRC, "lib/tryon-own-photo.ts"));
    expect(own).toContain('new Directory(Paths.cache, "essayage")');
    expect(own).not.toMatch(/Paths\.document|Paths\.appleSharedContainers/);
    expect(read(join(SRC, "lib/tryon-share.ts"))).toContain("Paths.cache");
    // Le clip filmé et la vidéo produite vivent sous le même dossier : keepOwnPhotoOf en efface les restes à l'ouverture de l'app.
    const clip = read(join(SRC, "lib/tryon-clip.ts"));
    expect(clip).toContain('new Directory(Paths.cache, "essayage", "essais")');
    expect(clip).not.toMatch(/Paths\.document|Paths\.appleSharedContainers/);
    // Dans Photos, seulement par « Enregistrer », et seulement le droit d'ajouter (`true` : écriture seule).
    expect(clip.match(/Asset\.create\(/g)).toHaveLength(1);
    expect(clip).toContain("requestPermissionsAsync(true)");
    const auth = read(join(SRC, "lib/auth-context.tsx"));
    expect(auth).toContain("keepOwnPhotoOf(null);");
    expect(auth).toContain("keepOwnPhotoOf(current);");
    // La vidéo filmée : le dossier de la caméra est vidé avec elle ; les vidéos en route ne passent jamais à un autre compte.
    expect(own).toContain('new Directory(Paths.cache, "Camera")');
    expect(auth).toContain("waitingVideos.keepOnly(current)");
    expect(auth).toContain("waitingVideos.clear()");
  });

  it("le site peut afficher l'image produite (data: et blob: permis pour les images) et n'appelle aucun service d'essayage", () => {
    const csp = contentSecurityPolicy(PRODUCTION_SERVICES);
    const directive = (name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";
    expect(directive("img-src").split(" ")).toEqual(expect.arrayContaining(["data:", "blob:"]));
    expect(csp).not.toMatch(/fashn/i);
  });
});

describe("ni clé ni adresse de FASHN dans l'app ou le site", () => {
  it("aucun fichier de l'app (code, configuration, pages publiques, réglages d'exemple, tests)", () => {
    // Seules exceptions : ce fichier (il écrit les motifs cherchés) et le test du
    // contrôle des paquets, dont un faux paquet contient exprès l'adresse pour
    // vérifier que le contrôle la voit.
    const allowed = [join(MOBILE, "tests", "tryon-app.test.ts"), join(MOBILE, "tests", "tryon-bundle-check.test.ts")];
    const files = walk(MOBILE, (name) => /\.(ts|tsx|js|jsx|mjs|cjs|json|md|html|txt|ya?ml)$/.test(name) || name.startsWith(".env")).filter((file) => !allowed.includes(file));
    expect(files.length).toBeGreaterThan(150);
    const secrets: RegExp[] = [/fashn\.ai/i, /FASHN_API_KEY/, /EXPO_PUBLIC_\w*(FASHN|TRYON)/i, /process\.env\.\w*FASHN/i];
    const found = files.flatMap((file) => secrets.filter((pattern) => pattern.test(read(file))).map((pattern) => `${rel(file)} : ${pattern}`));
    expect(found).toEqual([]);
  });
});
