import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tryonMirrorEn } from "../src/i18n/tryon-mirror-en";
import { tryonMirrorFr } from "../src/i18n/tryon-mirror-fr";

// Les écrans du miroir et son petit module Swift : ce qui ne se voit pas dans la logique pure (tests/tryon-mirror.test.ts) et
// qu'un changement anodin casserait. Lu dans le code.

const bare = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const read = (path: string) => bare(readFileSync(join(__dirname, "../src", path), "utf8"));
const MODULE = join(__dirname, "../modules/mirror-picture");
const swift = (name: string) => bare(readFileSync(join(MODULE, "ios", name), "utf8"));

describe("l'accord avant tout", () => {
  it("la caméra ne s'allume pas avant l'accord", () => {
    const screen = read("components/tryon-mirror.tsx");
    expect(screen.match(/mirror\.turnOn\(/g)).toHaveLength(1);
    expect(screen.indexOf("cabin.askConsent(")).toBeGreaterThan(-1);
    expect(screen.indexOf("cabin.askConsent(")).toBeLessThan(screen.indexOf("mirror.turnOn("));
  });

  it("aucun autre écran ne l'allume", () => {
    for (const name of ["tryon-mirror-done", "tryon-mirror-live", "tryon-mirror-tray", "tryon-mirror-choose-sheet", "tryon-mirror-view"]) expect(read(`components/${name}.tsx`), name).not.toContain("turnOn(");
  });
});

describe("« Image modifiée par IA » partout où l'image l'est", () => {
  it("en haut du direct, avec elle ; sous les photos côte à côte ; et gravée au bas de chacune", () => {
    const live = read("components/tryon-mirror-live.tsx");
    expect(live).toContain("{shown ? text.modified : tryonLiveText.modes.miroir}");
    // Le direct ne paraît (`own` à 0) qu'avec `shown` : jamais l'image modifiée sans les mots.
    expect(live).toContain("useFilmFade(shown ? 0 : 1");
    expect(read("components/tryon-mirror-done.tsx")).toContain("{text.modified}");
    expect(read("lib/use-tryon-mirror.ts")).toContain("tryonLiveText.mirror.modified");
    expect(read("lib/use-tryon-mirror.ts")).toContain("takeMirrorPicture!(feed, mention())");
  });

  it("la bande cachée par les colonnes a la hauteur que grave le module", () => {
    const share = /BAND_SHARE = ([\d.]+)/.exec(read("components/tryon-mirror-done.tsx"))![1]!;
    expect(swift("MirrorPixels.swift")).toContain(share);
  });
});

describe("ce que l'écran dit et demande", () => {
  const screen = read("components/tryon-mirror.tsx");
  const done = read("components/tryon-mirror-done.tsx");

  it("« Accepter et allumer » ne se lit qu'une fois, sur la feuille de l'accord", () => {
    expect(screen.match(/acceptAndTurnOn/g)).toHaveLength(1);
    expect(screen).toContain("cabin.askConsent(text.acceptAndTurnOn)");
  });

  it("rien n'est posé sur les photos ; le chemin du retour se lit dessous et dit où il mène", () => {
    expect(done).not.toContain("CabinPill");
    expect(done).toContain("{text.again}");
    for (const { done: words } of [tryonMirrorFr, tryonMirrorEn]) expect(words.again).toMatch(/miroir|mirror/);
  });

  it("la question de départ ne vaut que pour une photo que le membre a prise lui-même", () => {
    expect(screen).toContain("pictures.some(({ id, auto }) => !auto && !settled.has(id))");
  });

  it("la caméra montre d'abord une image, avant que le direct soit demandé", () => {
    expect(read("components/tryon-mirror-live.tsx")).toContain("<LiveView key={local} feed={local} onPicture={mirror.cameraShown} />");
  });

  it("cabine pleine : plus de « + » ; chaque pièce se touche pour en changer", () => {
    const tray = read("components/tryon-mirror-tray.tsx");
    expect(tray).toContain("{tray.length < TRAY_MAX ? (");
    expect(tray.match(/onPress=\{onChoose\}/g)).toHaveLength(2);
  });
});

describe("les photos ne vivent qu'en mémoire", () => {
  it("un fichier le temps d'« Enregistrer » ou d'« Avis », effacé quoi qu'il arrive", () => {
    const done = read("components/tryon-mirror-done.tsx");
    expect(done.match(/keepMirrorPicture\(/g)).toHaveLength(1);
    expect(done).toMatch(/finally \{\s*eraseFile\(uri\);/);
    for (const name of ["components/tryon-mirror.tsx", "components/tryon-mirror-live.tsx", "lib/tryon-mirror.ts", "lib/use-tryon-mirror.ts", "lib/tryon-mirror-picture.ts"]) expect(read(name), name).not.toMatch(/keepMirrorPicture|saveToPhotos|shareFile/);
  });

  it("le module Swift n'écrit rien, n'envoie rien, ne journalise rien et ne touche pas au son", () => {
    for (const name of ["MirrorPixels.swift", "MirrorJPEG.swift", "FrameTaker.swift", "MirrorPictureModule.swift"]) expect(swift(name), name).not.toMatch(/FileManager|\.write\(|URLSession|UserDefaults|\bprint\(|NSLog|os_log|AVAudio|RTCAudio|AVCapture|PHPhoto/);
  });

  it("la vidéo produite ne sort de l'app qu'avec sa mention, gravée par le même module, sur l'appareil", () => {
    const code = swift("VideoMention.swift");
    expect(code).toContain("MirrorJPEG.write(mention, on: context, width: width, height: height)");
    expect(code).not.toMatch(/URLSession|UserDefaults|\bprint\(|NSLog|os_log|AVAudio|AVCapture|PHPhoto|FileManager/);
    const gestures = read("lib/use-tryon-result.ts");
    expect(gestures).toContain('kind === "video" ? mentionedClip(uri, `${tryonLiveText.video.madeByAi} · ${APP_NAME_DISPLAY}`)');
    expect(gestures).toContain('const done = file ? await saveToPhotos(file) : "failed";');
    expect(gestures).toContain("await shareFile(file, opinionMessage(piece))");
    expect(read("components/tryon-video-result.tsx")).toContain('gestures.askOpinion(film, "video", piece)');
    expect(read("components/tryon-video-result.tsx")).toContain('gestures.save(film, "video")');
  });

  it("le module est facultatif : sans lui, pas de déclencheur, et le reste marche", () => {
    expect(existsSync(join(MODULE, "expo-module.config.json"))).toBe(true);
    expect(read("lib/tryon-mirror-picture.ts")).toContain('requireOptionalNativeModule');
    expect(read("components/tryon-mirror-live.tsx")).toContain("{takeMirrorPicture ? (");
    expect(swift("MirrorPictureModule.swift")).toContain('Name("MirrorPicture")');
  });
});

describe("le miroir s'éteint, et l'écran ne reste allumé que pendant lui", () => {
  const hook = read("lib/use-tryon-mirror.ts");

  it("tout de suite en arrière-plan ; au départ de l'écran", () => {
    expect(hook).toContain('mirror.cut("away")');
    expect(hook).toContain('AppState.addEventListener("change"');
  });

  // Le même geste sert à l'envoi d'une vidéo : il vit dans lib/keep-awake.ts, et rend de quoi l'arrêter.
  it("l'écran éveillé est toujours rendu, ici comme pendant l'envoi d'une vidéo", () => {
    expect(hook).toContain('if (lit) return keepAwake("miroir");');
    const awake = read("lib/keep-awake.ts");
    expect(awake.match(/native\?\.activate/g)).toHaveLength(1);
    expect(awake).toMatch(/return \(\) => void native\?\.deactivate\(tag\)/);
    const videos = read("lib/tryon-video-store.ts");
    expect(videos).toContain('if (sending) rest ??= keepAwake("envoi-video");');
    expect(videos).toMatch(/else if \(rest\) \{\s*rest\(\);\s*rest = null;/);
  });
});

it("ce qui s'est passé se lit aussi sans son titre, au-dessus des photos, dans les deux langues", () => {
  for (const { ended } of [tryonMirrorFr, tryonMirrorEn]) for (const words of [ended.time("3 min"), ended.away, ended.lost]) expect(words).toMatch(/miroir|mirror/);
});
