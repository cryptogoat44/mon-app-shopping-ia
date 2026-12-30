import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// L'écran « Vidéo » de la cabine : ce qui ne se voit pas dans la logique pure (tests/tryon-video.test.ts, tryon-video-jobs.test.ts)
// et qu'un changement anodin casserait sur l'iPhone, lu dans le code d'expo-camera 57 (ios/Current).

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const camera = read("components/tryon-video-camera.tsx");
const hook = read("lib/use-tryon-video.ts");
const screen = read("components/tryon-video.tsx");

describe("la caméra", () => {
  const view = /<CameraView[\s\S]*?\/>/.exec(camera)![0];

  it("une seule, muette, et d'abord en mode photo : iOS ne demande jamais le micro", () => {
    expect(camera.match(/<CameraView/g)).toHaveLength(1);
    expect(view).toMatch(/\n\s+mute\n/);
    expect(view).toContain("mode={mode}");
    expect(hook).toContain('mode: armed === session ? "video" : "picture"');
  });

  it("refaite à neuf quand la session change, jamais déplacée d'un écran à l'autre", () => {
    expect(view).toContain("key={session}");
    expect(camera).toContain("collapsable={false}");
  });

  it("ce que le serveur attend : 720p, H.264, moins de 10 secondes et moins de 25 Mo ; jamais l'image renversée", () => {
    expect(view).toContain('videoQuality="720p"');
    expect(view).not.toContain("mirror");
    expect(hook).toMatch(/recordAsync\(\{ maxDuration: RECORD_SECONDS, maxFileSize: RECORD_MAX_BYTES, codec: "avc1" \}\)/);
    const number = (name: string) => Function(`return ${new RegExp(`${name} = ([\\d_* .]+);`).exec(hook)![1]!}`)() as number;
    expect(number("RECORD_SECONDS")).toBeLessThan(10);
    expect(number("RECORD_MAX_BYTES")).toBeLessThan(25 * 1024 * 1024);
    // À ce débit, dix secondes tiennent largement : la limite de taille n'arrête jamais une prise.
    expect((number("RECORD_BITS_PER_SECOND") * 10) / 8).toBeLessThan(number("RECORD_MAX_BYTES") / 2);
  });
});

describe("la caméra qui ne s'ouvre pas", () => {
  it("l'iPhone le dit : écouté, et « prête » qui suit à tort ne la fait pas repartir", () => {
    expect(camera).toContain("onMountError={onDead}");
    expect(hook).toContain("if (dead.current !== session) setArmed(session);");
  });

  it("dit dans la glace, à la place d'un cadre vide, et une seule fois", () => {
    expect(camera).toContain("<ModeIntro room={room} {...dark} />");
    expect(screen).toContain('state.notice && state.notice !== "camera" ? video.missed[state.notice] : null');
  });
});

describe("une vidéo payée ne disparaît pas sans un mot", () => {
  const result = read("components/tryon-video-result.tsx");

  it("enregistrée, elle n'est plus notée ; sinon « Nouvelle vidéo » demande d'abord", () => {
    expect(result).toContain('gestures.save(film, "video").then((saved) => saved && videoJobs.saved(itemId))');
    expect(result).toContain("onPress: () => askAgain(onAgain)");
    expect(result).toContain("if (job.saved) return then();");
  });

  it("un envoi perdu : ce qu'il reste ne se montre qu'une fois relu au serveur", () => {
    expect(result).toContain('useRecount(why.kind === "server" && why.lost)');
    expect(result).toContain("left={recounted}");
  });
});

describe("la vidéo filmée reste à l'iPhone le temps de l'essai", () => {
  it("elle ne va jamais dans Photos, et ne part qu'après l'accord", () => {
    for (const source of [camera, hook, screen, read("lib/tryon-video-store.ts"), read("lib/tryon-video-files.ts"), read("components/tryon-video-frame.tsx")]) expect(source).not.toMatch(/saveToPhotos|shareFile|media-library/);
    // « Enregistrer » et « Avis » ne connaissent que la vidéo produite.
    const result = read("components/tryon-video-result.tsx");
    expect(result).toContain('gestures.save(film, "video")');
    expect(result).toContain('gestures.askOpinion(film, "video", piece)');
    const send = screen.slice(screen.indexOf("const send ="), screen.indexOf("if (cameraOn(step))"));
    expect(send.indexOf("askConsent")).toBeGreaterThan(-1);
    expect(send.indexOf("askConsent")).toBeLessThan(send.indexOf("videoJobs.send"));
  });

  it("la caméra ne s'allume pas avant l'accord, et iOS pose sa question après lui", () => {
    const open = screen.slice(screen.indexOf("const openCamera ="), screen.indexOf("const send ="));
    expect(open.indexOf("askConsent")).toBeGreaterThan(-1);
    expect(open.indexOf("askConsent")).toBeLessThan(open.indexOf("cameraAllowed(true)"));
    expect(open.indexOf("cameraAllowed(true)")).toBeLessThan(open.indexOf('kind: "open"'));
    expect(screen.match(/cameraAllowed\(true\)/g)).toHaveLength(1);
  });
});

it("une vidéo en attente rouvre la cabine sur elle, seulement si le serveur propose la vidéo", () => {
  expect(read("components/tryon-cabin-modes.tsx")).toContain('offered.includes("video") && videoWaits(userId, scene.itemId)');
});
