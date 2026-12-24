import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { SPOT_WORDS_FIELD, SPOT_WORDS_WHEN_WIDE } from "../src/lib/spot-flags";

// Décisions du fondateur du 16 décembre 2026 (au soir) — garde-fous :
// 1. « Entourer va beaucoup plus vite » : plus d'analyse automatique d'une vidéo par l'IA (l'IA d'Anthropic qui trouvait
//    le moment de la pièce). Une vidéo du téléphone passe toujours par le choix du moment, puis « Entourez la pièce » —
//    où « Plusieurs pièces dans la zone ? Précisez laquelle. » et le champ des mots restent proposés, comme pour une photo.
//    Côté serveur, l'interrupteur VIDEO_MOMENTS_ENABLED est COUPÉ par défaut (apps déjà installées).
// 2. La seconde main de luxe reste, et chaque site dit clairement qu'il est un site de revente en seconde main.

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
/** Sans les commentaires : seul le code compte. */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("plus aucune analyse automatique d'une vidéo dans l'app", () => {
  it("refusé : les modules de l'analyse (images triées sur l'appareil, envoi à l'IA, moments proposés) et la ligne de Réglages", () => {
    for (const gone of ["lib/video-auto.ts", "lib/video-stage1.ts", "components/video-ai-setting.tsx"]) expect(existsSync(join(SRC, gone)), gone).toBe(false);
  });

  it("refusé, dans tout le code de l'app : la route de l'analyse, son état, l'envoi des images, l'accord des vidéos, « Essayer un autre moment »", () => {
    const forbidden = ["/api/video-moments", "findVideoMoments", "fetchVideoAiEnabled", "recordVideoAiChoice", "analyzeVideo", "launchVideo", "checkVideoAi", "prepareMoment", "remainingMoments", "try_another", "VideoAiSetting", "videoAuto.", "zoneFromAi"];
    for (const file of sourceFiles(SRC)) {
      const text = code(file.slice(SRC.length + 1));
      for (const word of forbidden) expect(text.includes(word), `${word} dans ${file}`).toBe(false);
    }
  });

  it("toute vidéo va droit au choix du moment : importée, partagée, dernière vidéo de l'accueil, ou adresse d'avant", () => {
    expect(code("lib/use-video-import.ts")).toContain('router.push({ pathname: "/spot/video", params: {} });');
    expect(code("lib/use-video-import.ts")).not.toContain("/spot/lancer");
    const home = code("app/(app)/(tabs)/index.tsx");
    expect(home).not.toMatch(/source: "video"/);
    const latest = home.slice(home.indexOf("async function launchLatest("), home.indexOf("async function openScreenshot("));
    expect(latest).toContain('router.push({ pathname: "/spot/video", params: {} });');
    // spot/lancer.tsx ne montre plus de vidéo : une adresse d'avant (`source=video`, ou sans source) mène au choix du moment.
    expect(code("app/(app)/spot/lancer.tsx")).toContain('if (source !== "photo") return <Redirect href="/spot/video" />;');
    // Le choix du moment ouvre « Entourez la pièce », marqué « moment » (« Choisir un autre moment » y revient).
    expect(code("app/(app)/spot/video.tsx")).toContain('router.push({ pathname: "/spot/ciblage", params: { searchId: draft.searchId ?? "", moment: "1" } });');
  });

  it("préciser la pièce reste offert après un moment entouré : le bloc des mots ne dépend plus de l'origine de l'image", () => {
    expect(SPOT_WORDS_FIELD).toBe(false);
    expect(SPOT_WORDS_WHEN_WIDE).toBe(true);
    const question = code("lib/use-spot-question.ts");
    expect(question).toContain("const wordsWhenWide = !SPOT_WORDS_FIELD && SPOT_WORDS_WHEN_WIDE;");
    expect(question).not.toMatch(/media\.source|isVideo/);
    // L'écran où l'on entoure un moment prend ce bloc, avec le brouillon de l'image du moment.
    const ciblage = code("app/(app)/spot/ciblage.tsx");
    expect(ciblage).toContain("useState<SpotQuestionMedia>(() => ({ draft: getDraft() }))");
    // Version 8 : `largePhoto`, l'image en grand tant que rien n'est entouré ; le bloc des mots revient dès qu'elle l'est.
    expect(ciblage).toContain("useSpotQuestion({ media, params: NO_PARAMS, zone, imageSize, largePhoto: true })");
    expect(question).toContain('mode: circling ? "none" : wordsMode,');
    expect(question).toContain("const circling = largePhoto && (zone === null || enlarged);");
    expect(ciblage).toContain("<SpotQuestion question={question} photoShown />");
    // La question, sa phrase et le champ, mot pour mot.
    expect(fr.launch.wordsWideQuestion).toBe("Plusieurs pièces dans la zone\u00a0? Précisez laquelle.");
    expect(en.launch.wordsWideQuestion).toBe("Several pieces in the area? Say which one.");
    expect(code("components/spot-launch-views.tsx")).toContain("{p.wordsPrompt && p.wordsPrompt.mode !== \"none\" ? <PhotoWords prompt={p.wordsPrompt} ask={p} /> : null}");
  });

  it("les textes de l'analyse ont disparu (FR et EN) ; le texte de l'accord déjà donné reste, mot pour mot, comme trace", () => {
    for (const [catalog, gone] of [
      [fr, ["Activer l'analyse automatique", "Analyse automatique désactivée", "Essayer un autre moment", "Choisir l'image moi-même", "repère la pièce…", "prête à être analysée", "seules quelques images en partent"]],
      [en, ["Turn on automatic analysis", "Automatic analysis is off", "Try another moment", "Choose the frame myself", "is finding the piece…", "ready to be analyzed", "only a few frames leave it"]],
    ] as const) {
      const json = JSON.stringify(catalog, (_key, value: unknown) => (typeof value === "function" ? String(value) : value)).replace(/\u00a0/g, " ");
      for (const phrase of gone) expect(json, phrase).not.toContain(phrase);
    }
    expect(Object.keys(fr.videoAuto)).toEqual(["consentTitle", "consentBody"]);
    expect(Object.keys(en.videoAuto)).toEqual(["consentTitle", "consentBody"]);
    expect(fr.videoAuto.consentBody).toHaveLength(5);
    expect(en.videoAuto.consentBody).toHaveLength(5);
    for (const key of ["videoAiTitle", "videoAiSwitchLabel", "videoAiOn", "videoAiOff"]) {
      expect(fr.settings, key).not.toHaveProperty(key);
      expect(en.settings, key).not.toHaveProperty(key);
    }
  });

  it("serveur : VIDEO_MOMENTS_ENABLED coupé par défaut (seul « true » exact l'allume), lu seulement par lib/aiSwitches.ts, documenté", () => {
    const backend = join(__dirname, "../../backend");
    const env = readFileSync(join(backend, "src/env.ts"), "utf8");
    const at = env.indexOf("  VIDEO_MOMENTS_ENABLED: z");
    expect(at).toBeGreaterThan(0);
    expect(env.slice(at, at + 140)).toContain('.transform((value) => value === "true")');
    expect(readFileSync(join(backend, "src/lib/aiSwitches.ts"), "utf8")).toContain("return env.VIDEO_MOMENTS_ENABLED && Boolean(env.ANTHROPIC_API_KEY);");
    const route = readFileSync(join(backend, "src/routes/videoMoments.ts"), "utf8");
    expect(route).toContain("enabled: videoMomentsEnabled() && videoAiApiKey() !== null");
    expect(route).toContain("if (!apiKey || !videoMomentsEnabled()) return reply.code(503).send(DISABLED);");
    expect(readFileSync(join(backend, ".env.example"), "utf8")).toContain("# VIDEO_MOMENTS_ENABLED=false");
  });
});

describe("seconde main de luxe : chaque site dit qu'il est un site de revente", () => {
  it("la mention, FR et EN, sur la petite ligne sous chaque site et dans ce que VoiceOver lit du bouton", () => {
    expect(fr.result.luxuryResale.siteKind).toBe("Site de revente en seconde main");
    expect(en.result.luxuryResale.siteKind).toBe("Second-hand resale site");
    expect(fr.result.luxuryResale.siteLabel("Vestiaire Collective", "fr.vestiairecollective.com")).toContain("site de revente en seconde main");
    expect(en.result.luxuryResale.siteLabel("Vestiaire Collective", "fr.vestiairecollective.com")).toContain("second-hand resale site");
    const sheet = code("components/luxury-resale.tsx");
    const row = sheet.slice(sheet.indexOf("resale.sites.map("), sheet.indexOf("{texts.limits}"));
    expect(row).toContain("{texts.siteKind} · {host}</Text>");
    expect(row).toContain("accessibilityLabel={texts.siteLabel(site.name, host)}");
  });
});
