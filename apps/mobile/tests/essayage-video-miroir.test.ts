import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Vidéo et miroir de l'essayage : ce qui protège le reste de l'app.
// - Rien d'eux n'est chargé à l'ouverture de l'app, ni par le site : ni leurs écrans, ni la caméra, ni WebRTC, ni Decart.
// - Le son de l'iPhone n'est jamais touché : les lecteurs TikTok et Instagram ont été réglés dessus pendant des semaines.
// - La rangée des modes n'existe que si le serveur en propose un de plus et que ce build le connaît.

const SRC = join(__dirname, "../src");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
const all = files(SRC).map((path) => ({ name: relative(SRC, path), code: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1") }));
const code = (name: string) => all.find((file) => file.name === name)!.code;

/** Imports lus au chargement du fichier (ni `import type`, ni `import()`). */
const loadedBy = (source: string) => [...source.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^;"']*?from\s+)?["']([^"']+)["']/gm)].map((match) => match[1]!);
const HEAVY = /^(expo-camera|livekit-client|@livekit\/|@decartai\/)/;
/** Les écrans des deux modes, et ce que seuls eux ont le droit de charger. */
const MODE_FILES = /^(components\/tryon-(video|mirror|mode-screen)|lib\/(use-)?tryon-(video|mirror|live-engine))/;

describe("rien n'est chargé avant qu'un mode s'ouvre", () => {
  it("le détecteur distingue un import, un type et un import à la demande", () => {
    expect(loadedBy('import { a } from "expo-camera";\nimport type { B } from "livekit-client";\nconst c = () => import("@decartai/sdk");\nimport "@livekit/react-native";')).toEqual(["expo-camera", "@livekit/react-native"]);
  });

  it("la caméra, WebRTC et Decart : seulement dans les fichiers des deux modes ; WebRTC et Decart, seulement par lib/tryon-live-engine.ts", () => {
    const found = all.filter(({ code: source }) => loadedBy(source).some((path) => HEAVY.test(path))).map(({ name }) => name);
    expect(found.filter((name) => !MODE_FILES.test(name))).toEqual([]);
    const direct = all.filter(({ code: source }) => loadedBy(source).some((path) => /^(livekit-client|@livekit\/|@decartai\/)/.test(path))).map(({ name }) => name);
    expect(direct).toEqual([]);
    const onDemand = all.filter(({ code: source }) => /(?<!typeof )\bimport\(\s*["'](livekit-client|@livekit\/|@decartai\/)/.test(source)).map(({ name }) => name);
    expect(onDemand).toEqual(["lib/tryon-live-engine.ts"]);
  });

  it("les écrans des deux modes ne sont importés d'avance par personne d'autre qu'eux", () => {
    const resolved = (from: string, path: string) => (path.startsWith("@/") ? path.slice(2) : join(dirname(from), path));
    const importers = all.filter(({ name, code: source }) => !MODE_FILES.test(name) && loadedBy(source).some((path) => MODE_FILES.test(resolved(name, path))));
    expect(importers.map(({ name }) => name)).toEqual([]);
    expect(code("components/tryon-cabin-modes.tsx")).toContain('import("@/components/tryon-video")');
    expect(code("components/tryon-cabin-modes.tsx")).toContain('import("@/components/tryon-mirror")');
  });
});

describe("ce qu'un paquet emporte, en suivant les imports depuis les écrans", () => {
  const known = new Map(all.map((file) => [file.name, file.code]));
  /** Le fichier que Metro choisit : la version de la plateforme d'abord. */
  function pick(from: string, path: string, platforms: string[]): string | null {
    if (!path.startsWith("@/") && !path.startsWith(".")) return null;
    const base = path.startsWith("@/") ? path.slice(2) : join(dirname(from), path);
    for (const platform of [...platforms, ""]) for (const end of [`${platform}.tsx`, `${platform}.ts`, `/index${platform}.ts`, `/index${platform}.tsx`]) if (known.has(base + end)) return base + end;
    return null;
  }
  /** Tous les fichiers et paquets atteints. `later` : compter aussi ce qui se charge à la demande (`import()`). */
  function reached(platforms: string[], later: boolean): Set<string> {
    const seen = new Set<string>();
    const todo = [...known.keys()].filter((name) => name.startsWith("app/"));
    while (todo.length) {
      const name = todo.pop()!;
      if (seen.has(name)) continue;
      seen.add(name);
      const source = known.get(name);
      if (source === undefined) continue;
      const paths = [...loadedBy(source), ...(later ? [...source.matchAll(/(?<!typeof )\bimport\(\s*["']([^"']+)["']/g)].map((match) => match[1]!) : [])];
      for (const path of paths) todo.push(pick(name, path, platforms) ?? path);
    }
    return seen;
  }
  const NEW = (name: string) => HEAVY.test(name) || MODE_FILES.test(name);

  it("le site : ni la cabine, ni ses modes, ni leurs modules, même à la demande", () => {
    const site = reached([".web"], true);
    expect(site.has("components/tryon-window.web.tsx")).toBe(true);
    // Le petit mot « Image générée par IA » (CabinPill) sert aussi sous une photo d'essai reçue ou publiée (tryon-photo.tsx), visible sur
    // le site : son fichier ne dessine que des vues, sans caméra ni module natif.
    const seen = [...site].filter((name) => NEW(name) || name.startsWith("components/tryon-cabin"));
    expect(seen).toEqual(["components/tryon-cabin-frame.tsx"]);
  });

  it("l'iPhone : rien des deux modes à l'ouverture de l'app ; ils sont bien là à la demande", () => {
    const opening = reached([".ios", ".native"], false);
    expect(opening.has("components/tryon-cabin-modes.tsx")).toBe(true);
    expect([...opening].filter(NEW)).toEqual([]);
    const later = reached([".ios", ".native"], true);
    for (const name of ["components/tryon-video.tsx", "components/tryon-mirror.tsx"]) expect(later.has(name), name).toBe(true);
  });
});

describe("le son de l'iPhone reste celui des lecteurs", () => {
  it("LiveKit ne règle pas la session audio, et le moteur audio est verrouillé avant toute connexion", () => {
    const engine = code("lib/tryon-live-engine.ts");
    const order = ["registerGlobals({ autoConfigureAudioSession: false })", "setEngineAvailability(livekit.AudioEngineAvailability.none)", 'import("@decartai/sdk")'].map((step) => engine.lastIndexOf(step));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("aucun fichier de l'essayage n'ouvre le micro, ni n'appelle la session audio", () => {
    const tryon = all.filter(({ name }) => /tryon/.test(name));
    expect(tryon.length).toBeGreaterThan(20);
    const forbidden = /\bAudioSession\b|startAudioSession|configureAudio|setAppleAudioConfiguration|selectAudioOutput|setAudioModeAsync|useMicrophonePermissions|requestMicrophonePermissions|\baudio:\s*true|setMicrophoneEnabled|expo-audio|audioMixingMode/;
    expect(tryon.filter(({ code: source }) => forbidden.test(source)).map(({ name }) => name)).toEqual([]);
  });

  it("une caméra d'expo-camera y est toujours muette", () => {
    for (const { name, code: source } of all) for (const view of source.match(/<CameraView\b[\s\S]*?>/g) ?? []) expect(view, name).toMatch(/\smute(\s|>|=\{true\})/);
  });
});

describe("la cabine d'aujourd'hui ne change pas", () => {
  it("la photo est toujours là, seule sans mode de plus ; la rangée ne se pose qu'à partir de deux", () => {
    const modes = code("components/tryon-cabin-modes.tsx");
    expect(modes).toContain("offeredModes(status, modePresent)");
    expect(modes).toMatch(/const row = offered\.length > 1 \|\| chosen !== "photo" \?/);
  });

  it("accord de la vidéo et du miroir : posé par-dessus la cabine, sur le fond des feuilles de l'app", () => {
    expect(code("components/tryon-live-access-sheet.tsx")).toContain("<OnNight.Provider value={false}>");
  });

  // Avocat, 30 décembre 2026 : « Decart peut utiliser ces images pour entraîner son IA. » à chaque séance, sous le bouton.
  it("le rappel suit chaque bouton qui envoie des images à Decart", () => {
    for (const [file, buttons] of [
      ["components/tryon-mirror.tsx", ["allumer-le-miroir"]],
      ["components/tryon-video.tsx", ["filmer", "essayer-sur-cette-video", "me-filmer"]],
    ] as const)
      for (const button of buttons) expect(code(file), button).toMatch(new RegExp(`testID="${button}" />\\s*<DecartReminder />`));
    expect(code("components/tryon-video-result.tsx")).toContain("<DecartReminder />");
  });

  // Avocat, 30 décembre 2026 : case décochée, deux boutons de la même taille, refuser ouvre la photo et ne ferme rien d'autre.
  it("l'accord : case décochée à chaque ouverture, rien ne s'accepte sans elle, deux réponses du même poids, refuser mène à la photo", () => {
    const sheet = code("components/tryon-live-access-sheet.tsx");
    expect(sheet).toContain("const [agreed, setAgreed] = useState(false);");
    expect(sheet).toContain("setAgreed(false);");
    expect(sheet).toContain("if (acting.current || !agreed) return;");
    expect(sheet).toContain("disabled={!agreed}");
    expect(sheet.match(/<Button variant="secondary" plain /g)).toHaveLength(2);
    expect(sheet.match(/maxFontSizeMultiplier=\{labelCap\} fullWidth /g)).toHaveLength(2);
    expect(code("components/tryon-cabin-modes.tsx")).toContain('onPhoto={() => settle(false, () => choose("photo"))}');
  });
});
