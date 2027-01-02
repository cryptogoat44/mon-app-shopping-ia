import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SMALL_WATER, smallWaterPlace } from "../src/lib/small-water";
import { WATER, waterPlace } from "../src/lib/welcome-water";
import { water, welcomeWater } from "../src/theme/motion";

// Le premier écran : « Le S dans l'eau » (choix du fondateur, 25 décembre 2026). Ce qui ne doit jamais arriver : des mots sur
// les vagues, un « S » coupé ou sous la barre du haut, les vagues qui recommencent quand la langue change (retour du
// build 12), la musique de la personne coupée, un écran vide parce que le film ne vient pas.

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const code = (path: string) =>
  read(path)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("la place du « S » et des vagues, sur chaque iPhone (lib/welcome-water.ts)", () => {
  /** Largeur, bas de la barre du haut, haut du nom : du petit iPhone SE au plus grand. */
  const PHONES = { se: [320, 66, 250], mini: [375, 96, 480], normal: [390, 97, 532], pro: [402, 109, 560], max: [440, 109, 640] } as const;

  it.each(Object.entries(PHONES))("%s : le « S » entier entre la barre et le nom, au milieu ; aucun vide en haut ; les vagues éteintes avant le nom", (_name, [width, barBottom, nameTop]) => {
    const place = waterPlace({ width, barBottom, nameTop })!;
    const scale = width / WATER.width;
    const letterY = place.top + WATER.letterY * scale;
    expect(letterY - WATER.letterHalf * scale).toBeGreaterThan(barBottom);
    expect(letterY + WATER.letterHalf * scale).toBeLessThan(nameTop);
    expect(Math.abs(letterY - (barBottom + nameTop) / 2)).toBeLessThanOrEqual(12);
    expect(place.top).toBeLessThanOrEqual(0);
    expect(place.top + place.height).toBeGreaterThan(nameTop);
    expect(place.left).toBe(0);
    expect(place.width).toBe(width);
    expect(place.veilFrom).toBeLessThan(place.veilTo);
    expect(place.veilTo).toBeLessThan(nameTop);
    // Le « S » lui-même n'est jamais voilé.
    expect(place.veilFrom).toBeGreaterThanOrEqual(letterY + WATER.letterHalf * scale - 0.01);
  });

  it("le croquis validé (390 points) : le « S » exactement à sa place", () => {
    const place = waterPlace({ width: 390, barBottom: 97, nameTop: 532 })!;
    expect(place.top + WATER.letterY).toBeCloseTo(317.5, 0);
  });

  it("texte très grand, plus de place pour le « S » : pas d'eau, la page nue ; rien de mesuré : rien non plus", () => {
    expect(waterPlace({ width: 390, barBottom: 110, nameTop: 230 })).toBeNull();
    expect(waterPlace({ width: 0, barBottom: 0, nameTop: 0 })).toBeNull();
  });

  it("sur le site, la largeur du contenu, au milieu", () => {
    const place = waterPlace({ width: 1200, maxWidth: 480, barBottom: 60, nameTop: 620 })!;
    expect(place.width).toBe(480);
    expect(place.left).toBe(360);
  });
});

interface FakePlayer {
  source: number;
  currentTime: number;
  calls: string[];
  released: boolean;
  ended: () => void;
  [setting: string]: unknown;
}
const video = vi.hoisted(() => ({ players: [] as FakePlayer[], thumbnail: null as null | (() => Promise<unknown[]>) }));
vi.mock("expo-video", () => ({
  createVideoPlayer: (source: number) => {
    const player: FakePlayer = { source, currentTime: 0, calls: [], released: false, ended: () => {} };
    Object.assign(player, {
      play: () => player.calls.push("play"),
      pause: () => player.calls.push("pause"),
      release: () => (player.released = true),
      addListener: (name: string, run: () => void) => {
        if (name === "playToEnd") player.ended = run;
        return { remove: () => {} };
      },
      generateThumbnailsAsync: (times: number) => video.thumbnail?.() ?? Promise.resolve([{ requestedTime: times, release: () => {} }]),
    });
    video.players.push(player);
    return player;
  },
}));

describe("le film, gardé quand l'écran est remonté (lib/welcome-film.ts)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    video.players = [];
    video.thumbnail = null;
  });
  afterEach(() => vi.useRealTimers());
  const load = () => import("../src/lib/welcome-film");

  it("muet, sans couper la musique de la personne, sans tenir l'écran allumé", async () => {
    const { takeFilm } = await load();
    const { player } = takeFilm(1, true);
    expect(player).toMatchObject({ muted: true, audioMixingMode: "mixWithOthers", keepScreenOnWhilePlaying: false, allowsExternalPlayback: false, currentTime: 0 });
  });

  it("sans ouverture : déjà posé, dans la boucle ; arrivé au bout, il revient au début de la boucle, jamais à l'ouverture", async () => {
    const { takeFilm } = await load();
    takeFilm(1, false);
    const [player] = video.players;
    expect(player!.currentTime).toBe(5.5);
    player!.currentTime = 3600;
    player!.ended();
    expect(player!.currentTime).toBe(5.5);
    expect(player!.calls).toEqual(["play"]);
  });

  it("l'ouverture d'un membre a son lecteur à elle : finie, elle ne retire jamais son film à l'accueil paru dessous", async () => {
    const { openingFilm, takeFilm, leaveFilm } = await load();
    const opening = openingFilm(1);
    expect(video.players[0]!.currentTime).toBe(0);
    const welcome = takeFilm(1, false);
    expect(welcome.player).not.toBe(opening.player);
    leaveFilm(opening);
    vi.advanceTimersByTime(5000);
    expect(video.players.map((player) => player.released)).toEqual([true, false]);
    expect(takeFilm(1, false).player).toBe(welcome.player);
  });

  it("langue changée : il s'arrête, garde l'image qu'on voit, et l'écran remonté reprend le même film au même endroit", async () => {
    const { takeFilm, leaveFilm, holdFilm, filmResumed, freeFrame } = await load();
    const film = takeFilm(1, false);
    video.players[0]!.currentTime = 42;
    await holdFilm();
    expect(video.players[0]!.calls).toEqual(["pause"]);
    expect(film.frame).toMatchObject({ requestedTime: 42 });
    leaveFilm(film);
    const again = takeFilm(1, false);
    expect(again).toBe(film);
    vi.advanceTimersByTime(5000);
    expect(video.players).toHaveLength(1);
    expect(video.players[0]!.released).toBe(false);
    // L'image ne s'efface qu'une fois le film reparti.
    expect(filmResumed(film, 42)).toBe(false);
    expect(filmResumed(film, 42.1)).toBe(true);
    freeFrame(film);
    expect(film.frame).toBeNull();
    expect(filmResumed(film, 5.6)).toBe(true);
  });

  it("l'image arrêtée ne vient pas : la langue change quand même, en moins d'un tiers de seconde", async () => {
    const { takeFilm, holdFilm } = await load();
    const film = takeFilm(1, false);
    video.thumbnail = () => new Promise(() => {});
    const done = vi.fn();
    void holdFilm().then(done);
    await vi.advanceTimersByTimeAsync(300);
    expect(done).toHaveBeenCalled();
    expect(film.frame).toBeNull();
    video.thumbnail = () => Promise.reject(new Error("refusé"));
    await expect(holdFilm()).resolves.toBeUndefined();
  });

  it("écran quitté pour de bon, ou autre thème : l'ancien lecteur est rendu, une seule fois, jamais le nouveau", async () => {
    const { takeFilm, leaveFilm } = await load();
    const day = takeFilm(1, false);
    const night = takeFilm(2, false);
    leaveFilm(day);
    vi.advanceTimersByTime(1000);
    expect(video.players.map((player) => player.released)).toEqual([true, false]);
    leaveFilm(night);
    vi.advanceTimersByTime(1000);
    expect(video.players[1]!.released).toBe(true);
    takeFilm(2, false);
    expect(video.players).toHaveLength(3);
  });

  // Rapport du Mac sur le build 17 (31 décembre 2026, 6 fois sur 6) : accueil, autre langue, une seconde, « J'ai déjà un
  // compte » : l'app se fermait. L'écran remonté arrive AVANT que l'ancien parte.
  it("langue changée, le nouvel écran arrive avant que l'ancien parte : le film n'est pas rendu sous lui", async () => {
    const { takeFilm, joinFilm, leaveFilm, filmAlive } = await load();
    const film = takeFilm(1, false);
    joinFilm(film);
    expect(takeFilm(1, false)).toBe(film);
    joinFilm(film);
    leaveFilm(film);
    vi.advanceTimersByTime(10_000);
    expect(video.players[0]!.released).toBe(false);
    expect(filmAlive(film)).toBe(true);
    // Le même film quitté puis remontré sans avoir été repris (effets rejoués) : il reste aussi.
    leaveFilm(film);
    joinFilm(film);
    vi.advanceTimersByTime(10_000);
    expect(filmAlive(film)).toBe(true);
    // Quitté pour de bon : rendu une seule fois, et plus rien ne lui est demandé.
    leaveFilm(film);
    vi.advanceTimersByTime(10_000);
    expect(video.players[0]!.released).toBe(true);
    expect(filmAlive(film)).toBe(false);
    leaveFilm(film);
    vi.advanceTimersByTime(10_000);
    expect(takeFilm(1, false).player).not.toBe(film.player);
    expect(video.players).toHaveLength(2);
  });

  it("autre thème pendant que l'ancien écran montre encore son film : il n'est rendu qu'après cet écran", async () => {
    const { takeFilm, joinFilm, leaveFilm, filmAlive } = await load();
    const day = takeFilm(1, false);
    joinFilm(day);
    const night = takeFilm(2, false);
    joinFilm(night);
    vi.advanceTimersByTime(10_000);
    expect([filmAlive(day), filmAlive(night)]).toEqual([true, true]);
    leaveFilm(day);
    vi.advanceTimersByTime(10_000);
    expect([filmAlive(day), filmAlive(night)]).toEqual([false, true]);
  });
});

describe("l'ouverture et l'accueil, un seul mouvement (app/bienvenue.tsx, app/_layout.tsx)", () => {
  const welcome = code("src/app/bienvenue.tsx");
  const layout = code("src/app/_layout.tsx");
  const film = code("src/components/welcome-film.tsx");
  const page = code("src/components/welcome-water.tsx");

  it("l'accueil ouvre lui-même : l'autre ouverture ne joue pas par-dessus, ni plus tard après la connexion", () => {
    expect(layout).toContain('if (opening && route === "welcome") setOpening(false);');
    // Même sans jouer, elle compte comme jouée (retour d'une déconnexion) ; déclarée avant les effets du nom.
    expect(welcome).toMatch(/useLayoutEffect\(\(\) => \{\s+openingStarted\(\(\) => showWordsRef\.current\(false\)\);\s+if \(!waiting\.current\) openingEnded\(\);\s+return openingEnded;/);
  });

  it("de l'écran de démarrage au film, une seule couleur", () => {
    expect(welcome).toContain("screen: { flex: 1, backgroundColor: color.eau },");
    expect(layout).toContain('water={route === "welcome"}');
    expect(layout).toContain("water: { backgroundColor: color.eau },");
  });

  it("rien ne retient les mots : film absent, « Réduire les animations », VoiceOver, un partage, une notification, un toucher", () => {
    expect(welcome).toContain("started ? welcomeWater.words : GIVE_UP_MS");
    expect(welcome).toContain("const GIVE_UP_MS = 2000;");
    expect(welcome).toContain("[useReduceMotion(), useScreenReader(), measured && !place].includes(true)");
    expect(welcome).toContain("onFailed={() => showWordsRef.current(false)}");
    expect(welcome).toContain("const awaited = () => isShareReading() || peekSharedItem() !== null || sessionEndedNoticePending();");
    expect(welcome).toContain("const stops = [subscribeShareReading(check), subscribeSharedItem(check)];");
    expect(welcome).toMatch(/\{opening \? <Pressable style=\{StyleSheet\.absoluteFill\} onPress=\{\(\) => showWords\(false\)\}/);
    // VoiceOver n'est jamais enfermé derrière ce calque.
    expect(welcome).toContain('accessible={false} testID="ouverture-accueil"');
  });

  it("le film part quand on le voit, s'arrête écran recouvert, reprend au retour dans l'app", () => {
    expect(film).toContain("if (!ready || !focused) return;");
    expect(film).toContain("onFirstFrameRender={() => setReady(true)}");
    // Build 17 (31 décembre 2026) : un lecteur déjà rendu à l'iPhone ne reçoit plus aucun ordre, il fermerait l'app.
    expect(film).toContain('AppState.addEventListener("change", (state) => state === "active" && filmAlive(film) && player.play())');
    expect(film).toMatch(/foreground\.remove\(\);\s+if \(filmAlive\(film\)\) player\.pause\(\);/);
    expect(film).toContain("requestAnimationFrame(() => void (filmAlive(film) && player.play()))");
    expect(film).toContain("if (filmAlive(film)) player.timeUpdateEventInterval = 0;");
    expect(film).toMatch(/useEffect\(\(\) => \{\s+joinFilm\(film\);\s+return \(\) => leaveFilm\(film\);\s+\}, \[film\]\);/);
  });

  it("aucune commande de lecteur, décoratif : le doigt passe au travers, VoiceOver le saute", () => {
    for (const setting of ["nativeControls={false}", "allowsPictureInPicture={false}", "allowsVideoFrameAnalysis={false}", "fullscreenOptions={{ enable: false }}"]) expect(film).toContain(setting);
    expect(page).toContain('pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden');
  });

  it("« Réduire les animations » : l'image fixe ; le site : elle aussi, sans charger de lecteur", () => {
    expect(page).toMatch(/\{reduceMotion \? \(\s+<Image source=\{still\}/);
    expect(code("src/components/welcome-film.web.tsx")).not.toContain("expo-video");
    expect(code("src/lib/welcome-film.web.ts")).not.toContain("expo-video");
  });

  it("changer de langue passe par l'arrêt du film ; toucher la langue déjà choisie n'arrête rien", () => {
    expect(welcome).toContain('value === locale ? null : holdFilm().then(() => chooseLocale(value, "welcome"))');
    for (const measure of ["viewport", "contentHeight", "barBottom", "textTop"]) expect(welcome, measure).toContain(`useState(() => lastMeasures.${measure})`);
    expect(welcome).toContain("lastMeasures = { viewport, contentHeight, barBottom, textTop };");
  });

  it("dans l'ordre du film : la phrase, la barre du haut, les deux boutons, le pied ; les boutons en moins de trois secondes", () => {
    const { sentence, top, cta, login, foot, words, arrive } = welcomeWater;
    expect([sentence, top, cta, login, foot]).toEqual([sentence, top, cta, login, foot].sort((a, b) => a - b));
    expect(words + login + arrive).toBeLessThan(3000);
    // Le nom a presque fini de monter quand la phrase arrive.
    expect(sentence).toBeLessThan(water.letter);
  });
});

describe("le petit « S » de la connexion et de l'inscription (lib/small-water.ts, components/small-water.tsx)", () => {
  /** Largeur, hauteur, zone sûre du haut. */
  const PHONES = { se: [375, 667, 20], plus: [414, 736, 20], mini: [375, 812, 50], normal: [390, 844, 47], pro: [402, 874, 62], max: [440, 956, 62] } as const;
  const auth = code("src/components/auth-form.tsx");
  const small = code("src/components/small-water.tsx");
  const film = code("src/components/small-water-film.tsx");

  it.each(Object.entries(PHONES))("%s : le « S » entier, au milieu, au-dessus du titre", (_name, [width, height, top]) => {
    const place = smallWaterPlace({ width, height, top, fontScale: 1 })!;
    const middle = place.top + place.height / 2;
    const half = (SMALL_WATER.letterHalf * place.width) / SMALL_WATER.width;
    expect(place.left + place.width / 2).toBeCloseTo(width / 2, 5);
    expect(middle - half).toBeGreaterThanOrEqual(10);
    // La barre du retour fait 44 ; les vagues (jusqu'à deux fois la demi-hauteur du « S ») s'arrêtent avant les lettres du titre.
    expect(middle + 2 * half).toBeLessThanOrEqual(top + 44 + place.titleGap + 12);
    expect(place.width / place.height).toBeCloseTo(SMALL_WATER.width / SMALL_WATER.height, 5);
  });

  it("petit iPhone : la page n'est pas plus basse qu'avant (« Se connecter » au-dessus du clavier) ; le croquis validé à 844 points", () => {
    expect(smallWaterPlace({ width: 375, height: 667, top: 20, fontScale: 1 })!.titleGap).toBe(16);
    expect(smallWaterPlace({ width: 390, height: 844, top: 47, fontScale: 1 })).toMatchObject({ width: 220, titleGap: 64 });
  });

  it("texte très grand : pas d'eau, la place est pour les mots ; site, sans zone sûre : le « S » n'est pas coupé", () => {
    expect(smallWaterPlace({ width: 390, height: 844, top: 47, fontScale: 1.786 })).toBeNull();
    const site = smallWaterPlace({ width: 1280, height: 900, top: 0, fontScale: 1 })!;
    expect(site.top + site.height / 2 - SMALL_WATER.letterHalf).toBe(10);
  });

  it("seulement sur ces deux pages ; les champs, la barre et les boutons le savent d'eux-mêmes ; page descendue, il s'efface", () => {
    for (const screen of ["src/app/sign-in.tsx", "src/app/sign-up.tsx"]) expect(code(screen).match(/<AuthScreen\s+water\s/g), screen).toHaveLength(1);
    for (const screen of ["src/app/mot-de-passe-oublie.tsx", "src/app/nouveau-mot-de-passe.tsx"]) expect(code(screen), screen).not.toMatch(/<AuthScreen\s+water/);
    expect(auth).toContain("<OnWater.Provider value={water}>");
    expect(auth).toContain("screenWater: { backgroundColor: color.eau },");
    // Derrière la barre et la page, jamais devant.
    expect(auth.indexOf("<SmallWater ")).toBeLessThan(auth.indexOf("<PushedHeader "));
    expect(small).toContain("opacity: scrolled.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })");
    for (const part of ['pointerEvents="none"', "accessibilityElementsHidden", 'importantForAccessibility="no-hide-descendants"']) expect(small).toContain(part);
  });

  it("le film se montre à sa première image, s'arrête écran recouvert, reprend au retour ; rien n'est demandé à un lecteur déjà rendu", () => {
    expect(film).toContain("quietFilm(film);");
    expect(film).toContain("{ opacity: ready ? 1 : 0 }");
    expect(film).toMatch(/if \(!focused\) \{\s+player\.pause\(\);\s+return;\s+\}/);
    // Refusé : `pause()` au démontage (useVideoPlayer a déjà rendu le lecteur : l'écran tomberait en erreur).
    expect(film.slice(film.indexOf("return () => {"), film.indexOf("}, [player, ready, focused]);"))).not.toContain("player.");
    expect(film).toContain('AppState.addEventListener("change", (state) => state === "active" && player.play())');
    for (const setting of ["nativeControls={false}", "allowsPictureInPicture={false}", "allowsVideoFrameAnalysis={false}"]) expect(film).toContain(setting);
    // « Réduire les animations » et le site : l'image fixe.
    expect(small).toContain("{reduceMotion ? null : <SmallWaterFilm />}");
    expect(code("src/components/small-water-film.web.tsx")).not.toContain("expo-video");
  });
});

describe("les films (assets/marque/eau)", () => {
  const files = ["accueil-jour.mp4", "accueil-nuit.mp4"] as const;
  const small = ["petit-jour.mp4", "petit-nuit.mp4"] as const;
  const open = (file: string) => readFileSync(join(root, "assets/marque/eau", file));
  /** Le contenu d'une boîte MP4, cherchée par son chemin. */
  function box(data: Buffer, path: string[]): Buffer | null {
    let inside = data;
    for (const name of path) {
      let found: Buffer | null = null;
      for (let at = 0; at + 8 <= inside.length && !found; ) {
        const size = inside.readUInt32BE(at);
        if (inside.toString("latin1", at + 4, at + 8) === name) found = inside.subarray(at + 8, at + size);
        at += Math.max(8, size);
      }
      if (!found) return null;
      inside = found;
    }
    return inside;
  }

  it.each([...files, ...small])("%s : léger, sans son, lu dès les premiers octets", (file) => {
    const data = open(file);
    expect(statSync(join(root, "assets/marque/eau", file)).size).toBeLessThan(9_000_000);
    expect(data.indexOf("moov")).toBeLessThan(data.indexOf("mdat"));
    expect(data.includes("hvc1")).toBe(true);
    expect(data.includes("mp4a")).toBe(false);
  });

  it.each(files)("%s : l'ouverture une fois, puis la boucle répétée une heure dans le fichier, sans aucun trou", (file) => {
    const moov = box(open(file), ["moov"])!;
    const timescale = box(moov, ["trak", "mdia", "mdhd"])!.readUInt32BE(12);
    const list = box(moov, ["trak", "edts", "elst"])!;
    const movie = box(moov, ["mvhd"])!.readUInt32BE(12);
    const count = list.readUInt32BE(4);
    const entries = Array.from({ length: count }, (_, index) => ({ lasts: list.readUInt32BE(8 + index * 12), from: list.readInt32BE(12 + index * 12) }));
    const [first, ...loops] = entries;
    const seconds = (value: number, scale: number) => value / scale;
    expect(seconds(first!.lasts, movie)).toBeCloseTo(12.7, 3);
    expect(loops.length).toBeGreaterThan(400);
    for (const loop of loops) {
      expect(seconds(loop.from - first!.from, timescale)).toBeCloseTo(welcomeWater.loop / 1000, 3);
      expect(seconds(loop.lasts, movie)).toBeCloseTo(7.2, 3);
    }
    expect(seconds(entries.reduce((sum, entry) => sum + entry.lasts, 0), movie)).toBeGreaterThan(3500);
  });

  it.each(small)("%s : la boucle seule, répétée une heure", (file) => {
    const moov = box(open(file), ["moov"])!;
    const list = box(moov, ["trak", "edts", "elst"])!;
    const movie = box(moov, ["mvhd"])!.readUInt32BE(12);
    const count = list.readUInt32BE(4);
    expect(count).toBeGreaterThan(400);
    for (let index = 0; index < count; index++) {
      expect(list.readUInt32BE(8 + index * 12) / movie).toBeCloseTo(7.2, 3);
      expect(list.readInt32BE(12 + index * 12)).toBe(list.readInt32BE(12));
    }
  });
});
