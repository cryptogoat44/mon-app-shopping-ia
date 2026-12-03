import { describe, expect, it } from "vitest";
import { INSTAGRAM_ORIGIN, hostOrigin, instagramFrameScript } from "../src/lib/player-host-page";
import { playerBaseUrl } from "../src/lib/player-link";

// Lot 4c : le script injecté dans le cadre d'Instagram, exécuté dans un faux
// `window` (aucun navigateur ici ; rien de la vraie page d'Instagram n'a pu
// être vérifié). Un cas permis et un cas refusé par règle : périmètre,
// commandes, lecture jamais lancée seule, toucher, refus de lecture, vidéo perdue.
const HOST = "https://spotto.example";
const REEL = "/reel/AbCdE12345/embed/captioned/";

interface FakeStyle {
  props: Record<string, { value: string; priority: string }>;
  setProperty: (name: string, value: string, priority: string) => void;
}
const fakeStyle = (): FakeStyle => {
  const style: FakeStyle = {
    props: {},
    setProperty: (name, value, priority) => {
      style.props[name] = { value, priority };
    },
  };
  return style;
};

interface Options {
  origin?: string;
  pathname?: string;
  top?: "self" | "other";
  ancestors?: string[] | null;
  /** La lecture est refusée (NotAllowedError), même sans le son. */
  playRefused?: boolean;
  /** La vidéo ne couvre jamais le cadre (styles sans effet). */
  neverCovers?: boolean;
  duration?: number;
  /** Retours du build 5 : la page d'Instagram ne contient aucune balise vidéo. */
  noVideo?: boolean;
  /** document.readyState (absent : la page n'a pas encore fini de charger). */
  readyState?: string;
}

function run(options: Options = {}) {
  const toHost: { message: Record<string, unknown>; target: string }[] = [];
  const hostWindow = { postMessage: (message: Record<string, unknown>, target: string) => toHost.push({ message, target }) };
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  const intervals: (() => void)[] = [];
  const timeouts: { fn: () => void; ms: number }[] = [];
  const videoListeners: Record<string, ((event: unknown) => void)[]> = {};
  const counts = { play: 0, pause: 0 };
  const attributes: Record<string, string> = {};
  const removed: string[] = [];
  const video = {
    duration: options.duration ?? 14,
    videoWidth: 720,
    videoHeight: 1280,
    readyState: 4,
    preload: "metadata",
    currentTime: 0,
    muted: false,
    controls: true,
    loop: true,
    playsInline: false,
    isConnected: true,
    parentElement: null,
    style: fakeStyle(),
    getBoundingClientRect: () =>
      !options.neverCovers && video.style.props.position?.value === "fixed" ? { width: 360, height: 640 } : { width: 358, height: 448 },
    play: () => {
      counts.play += 1;
      if (options.playRefused) {
        const error = new Error("refused");
        error.name = "NotAllowedError";
        return Promise.reject(error);
      }
      return Promise.resolve();
    },
    pause: () => {
      counts.pause += 1;
    },
    setAttribute: (name: string, value: string) => {
      attributes[name] = value;
    },
    removeAttribute: (name: string) => {
      removed.push(name);
    },
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      (videoListeners[type] ??= []).push(fn);
    },
  };
  const shields: { style: FakeStyle; click?: (event: unknown) => void }[] = [];
  const root = { style: fakeStyle(), contains: () => video.isConnected };
  const body = {
    style: fakeStyle(),
    appendChild: (child: { style: FakeStyle; click?: (event: unknown) => void }) => {
      shields.push(child);
    },
  };
  const author = { href: "https://www.instagram.com/exemple.compte/?utm_source=ig_embed", textContent: " exemple.compte " };
  const videos: unknown[] = options.noVideo ? [] : [video];
  const document = {
    readyState: options.readyState,
    documentElement: root,
    body,
    getElementsByTagName: (name: string) => (name === "video" ? videos : name === "a" ? [{ href: "https://www.instagram.com/p/AbCdE12345/", textContent: "Voir plus sur Instagram" }, author] : []),
    createElement: () => {
      const element: { style: FakeStyle; click?: (event: unknown) => void; addEventListener: (type: string, fn: (event: unknown) => void) => void } = {
        style: fakeStyle(),
        addEventListener: (type, fn) => {
          if (type === "click") element.click = fn;
        },
      };
      return element;
    },
  };
  const fakeWindow: Record<string, unknown> = {
    parent: hostWindow,
    innerWidth: 360,
    innerHeight: 640,
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      (listeners[type] ??= []).push(fn);
    },
  };
  fakeWindow.top = options.top === "self" ? fakeWindow : {};
  const location = {
    origin: options.origin ?? INSTAGRAM_ORIGIN,
    pathname: options.pathname ?? REEL,
    ancestorOrigins: options.ancestors === null ? undefined : (options.ancestors ?? [HOST]),
  };
  const script = instagramFrameScript(HOST);
  expect(script).not.toBeNull();
  new Function("window", "document", "location", "setInterval", "clearInterval", "setTimeout", script!)(
    fakeWindow,
    document,
    location,
    (fn: () => void) => intervals.push(fn),
    () => {},
    (fn: () => void, ms: number) => timeouts.push({ fn, ms })
  );
  const fromHost = (data: unknown, source: unknown = hostWindow, origin = HOST) => {
    for (const fn of listeners.message ?? []) fn({ source, origin, data });
  };
  const command = (type: string, value?: unknown) => fromHost({ "x-ig-frame": 1, type, ...(value === undefined ? {} : { value }) });
  const fire = (type: string) => {
    for (const fn of videoListeners[type] ?? []) fn({ type });
  };
  const sent = () => toHost.map((entry) => entry.message);
  const types = () => sent().map((message) => message.type);
  const runTimeouts = () => {
    for (const entry of timeouts.splice(0)) entry.fn();
  };
  const load = () => {
    for (const fn of listeners.load ?? []) fn({ type: "load" });
  };
  return { toHost, sent, types, video, videos, counts, attributes, removed, shields, root, body, listeners, intervals, timeouts, runTimeouts, load, fromHost, command, fire, fakeWindow };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("script du cadre d'Instagram : périmètre (il ne fait rien ailleurs)", () => {
  it("permis : page d'intégration d'un reel, dans un cadre dont le parent est notre page hôte → hello, found, author, à notre seule origine", () => {
    const frame = run();
    expect(frame.types()).toEqual(["hello", "found", "author"]);
    expect(frame.sent()[0]).toEqual({ "x-ig-frame": 1, type: "hello", value: { v: 1 } });
    expect(frame.sent()[1]).toEqual({ "x-ig-frame": 1, type: "found", value: { duration: 14, width: 720, height: 1280 } });
    expect(frame.sent()[2]).toEqual({ "x-ig-frame": 1, type: "author", value: "exemple.compte" });
    for (const entry of frame.toHost) expect(entry.target).toBe(HOST);
    // Rien n'est touché avant « adopt » : ni style, ni lecture, ni pause.
    expect(frame.video.style.props).toEqual({});
    expect(frame.root.style.props).toEqual({});
    expect(frame.counts).toEqual({ play: 0, pause: 0 });
  });

  it("permis aussi : /p/…/embed/, /reels/…/embed, /tv/…, et une adresse précédée du nom du compte", () => {
    for (const pathname of ["/p/AbCdE12345/embed/", "/reels/AbCdE12345/embed", "/tv/AbCdE_-123/embed/captioned", "/exemple.compte/reel/AbCdE12345/embed/"]) {
      expect(run({ pathname }).types()[0], pathname).toBe("hello");
    }
  });

  it("refusé : TikTok, une autre page d'Instagram, notre page hôte (top === window), un parent d'une autre origine, sans ancestorOrigins → rien modifié, rien envoyé", () => {
    for (const options of [
      { origin: "https://www.tiktok.com", pathname: "/player/v1/6718335390845095173" },
      { origin: "https://instagram.com" },
      { origin: "https://www.instagram.com.evil.example" },
      { pathname: "/reel/AbCdE12345/" },
      { pathname: "/accounts/login/" },
      { pathname: "/reel/AbCdE12345/embed/captioned/../../x" },
      { top: "self" as const },
      { ancestors: ["https://evil.example"] },
      { ancestors: [] },
      { ancestors: null },
    ]) {
      const frame = run(options);
      expect(frame.toHost, JSON.stringify(options)).toEqual([]);
      expect(frame.video.style.props).toEqual({});
      expect(frame.listeners.message ?? []).toEqual([]);
      expect(frame.intervals).toEqual([]);
    }
  });

  it("un seul passage : relancé dans la même page, il ne fait rien de plus", () => {
    const frame = run();
    expect(frame.fakeWindow.__igFrameAdopter).toBe(true);
  });

  it("origine de la page hôte — permis : https://hôte (et http en développement) ; refusé : illisible ou autre forme → pas de script", () => {
    expect(hostOrigin(playerBaseUrl("https://spotto.example/chemin"))).toBe("https://spotto.example");
    expect(instagramFrameScript("https://spotto.example")).toContain('var HOST = "https://spotto.example";');
    expect(instagramFrameScript("http://localhost:8081")).not.toBeNull();
    for (const bad of [null, "", "*", "spotto.example", 'https://a.example";alert(1);"', "https://a.example/chemin", "javascript:alert(1)"]) expect(instagramFrameScript(bad), String(bad)).toBeNull();
    expect(hostOrigin("pas une adresse")).toBeNull();
  });
});

describe("script du cadre d'Instagram : commandes de notre page hôte seulement", () => {
  it("permis : adopt → styles posés (important), page cachée sauf la vidéo, bouclier, vidéo en pause où elle est, puis adopted et muted", () => {
    const frame = run();
    frame.video.currentTime = 2.5;
    frame.command("adopt");
    const props = frame.video.style.props;
    for (const [name, value] of Object.entries({ position: "fixed", top: "0", left: "0", width: "100%", height: "100%", "object-fit": "contain", visibility: "visible" })) {
      expect(props[name], name).toEqual({ value, priority: "important" });
    }
    expect(frame.root.style.props.visibility).toEqual({ value: "hidden", priority: "important" });
    expect(frame.root.style.props.overflow).toEqual({ value: "hidden", priority: "important" });
    expect(frame.body.style.props.background).toEqual({ value: "#000", priority: "important" });
    expect(frame.shields).toHaveLength(1);
    expect(frame.shields[0]!.style.props["z-index"]?.value).toBe("2147483647");
    expect(frame.attributes.playsinline).toBe("");
    expect(frame.video.playsInline).toBe(true);
    expect(frame.video.controls).toBe(false);
    expect(frame.video.loop).toBe(false);
    expect(frame.removed).toEqual(expect.arrayContaining(["controls", "loop"]));
    expect(frame.counts).toEqual({ play: 0, pause: 1 });
    expect(frame.video.currentTime).toBe(2.5);
    expect(frame.sent().slice(-2)).toEqual([
      { "x-ig-frame": 1, type: "adopted", value: { paused: true, currentTime: 2.5 } },
      { "x-ig-frame": 1, type: "muted", value: false },
    ]);
  });

  it("refusé : adopt d'une autre origine, d'une autre fenêtre, sans la marque, ou en texte → ignoré", () => {
    const frame = run();
    frame.fromHost({ "x-ig-frame": 1, type: "adopt" }, frame.fakeWindow.parent, "https://evil.example");
    frame.fromHost({ "x-ig-frame": 1, type: "adopt" }, { postMessage: () => {} });
    frame.fromHost({ "x-ig-frame": 1, type: "adopt" }, null);
    frame.fromHost({ type: "adopt" });
    frame.fromHost({ "x-ig-frame": true, type: "adopt" });
    frame.fromHost(JSON.stringify({ "x-ig-frame": 1, type: "adopt" }));
    expect(frame.types()).not.toContain("adopted");
    expect(frame.video.style.props).toEqual({});
    expect(frame.counts.pause).toBe(0);
  });

  it("refusé : la vidéo qui ne couvre pas le cadre (page d'Instagram qui résiste) → pas d'« adopted » (l'app revient à la carte)", () => {
    const frame = run({ neverCovers: true });
    frame.command("adopt");
    expect(frame.types()).not.toContain("adopted");
    expect(frame.shields).toHaveLength(0);
  });

  it("refusé : avant « adopt », play, pause, seek et le son ne font rien", () => {
    const frame = run();
    for (const type of ["play", "pause", "mute", "unmute"]) frame.command(type);
    frame.command("seek", 5);
    expect(frame.counts).toEqual({ play: 0, pause: 0 });
    expect(frame.video.currentTime).toBe(0);
    expect(frame.video.muted).toBe(false);
  });

  it("seek — permis : un nombre, borné à [0, durée] ; refusé : une chaîne, NaN, l'infini", () => {
    const frame = run();
    frame.command("adopt");
    frame.command("seek", 7.4);
    expect(frame.video.currentTime).toBe(7.4);
    frame.command("seek", 99);
    expect(frame.video.currentTime).toBe(14);
    frame.command("seek", -3);
    expect(frame.video.currentTime).toBe(0);
    frame.command("seek", 5);
    for (const bad of ["3", Number.NaN, Number.POSITIVE_INFINITY, null]) frame.command("seek", bad);
    expect(frame.video.currentTime).toBe(5);
  });

  it("la lecture — refusé : jamais sans la commande « play » (ni à l'adoption, ni si Instagram relance la vidéo) ; permis : sur « play »", () => {
    const frame = run();
    frame.command("adopt");
    expect(frame.counts.play).toBe(0);
    // Instagram relance de lui-même : la vidéo est remise en pause, rien n'est annoncé comme « lecture ».
    const pausesBefore = frame.counts.pause;
    frame.fire("play");
    expect(frame.counts.pause).toBe(pausesBefore + 1);
    expect(frame.types()).not.toContain("state");
    frame.command("play");
    expect(frame.counts.play).toBe(1);
    frame.fire("playing");
    expect(frame.sent().at(-1)).toEqual({ "x-ig-frame": 1, type: "state", value: "playing" });
    frame.command("pause");
    frame.fire("pause");
    expect(frame.sent().at(-1)).toEqual({ "x-ig-frame": 1, type: "state", value: "paused" });
  });

  it("le son et le temps : mute/unmute, muted relayé ; time au plus toutes les 100 ms, et toujours après un saut", () => {
    const frame = run();
    frame.command("adopt");
    frame.command("unmute");
    expect(frame.video.muted).toBe(false);
    frame.command("mute");
    expect(frame.video.muted).toBe(true);
    frame.fire("volumechange");
    expect(frame.sent().at(-1)).toEqual({ "x-ig-frame": 1, type: "muted", value: true });
    frame.video.currentTime = 3.2;
    frame.fire("timeupdate");
    frame.fire("timeupdate");
    expect(frame.sent().filter((message) => message.type === "time")).toHaveLength(1);
    frame.fire("seeked");
    expect(frame.sent().filter((message) => message.type === "time")).toHaveLength(2);
    expect(frame.sent().at(-1)).toEqual({ "x-ig-frame": 1, type: "time", value: { currentTime: 3.2, duration: 14 } });
  });
});

describe("script du cadre d'Instagram : toucher, lecture refusée, vidéo perdue", () => {
  it("toucher le bouclier → « tap » (l'app décide lecture ou pause) ; le script ne lance rien lui-même", () => {
    const frame = run();
    frame.command("adopt");
    let prevented = false;
    frame.shields[0]!.click?.({ preventDefault: () => (prevented = true), stopPropagation: () => {} });
    expect(prevented).toBe(true);
    expect(frame.sent().at(-1)).toEqual({ "x-ig-frame": 1, type: "tap", value: null });
    expect(frame.counts.play).toBe(0);
  });

  it("lecture refusée : son coupé puis second essai ; refusée encore → play_rejected ; alors le toucher du membre relance (permis), jamais seul (refusé)", async () => {
    const frame = run({ playRefused: true });
    frame.command("adopt");
    frame.command("play");
    await flush();
    await flush();
    expect(frame.counts.play).toBe(2);
    expect(frame.video.muted).toBe(true);
    expect(frame.sent().at(-1)).toEqual({ "x-ig-frame": 1, type: "error", value: "play_rejected" });
    expect(frame.types().filter((type) => type === "error")).toHaveLength(1);
    // Aucune relance sans toucher.
    await flush();
    expect(frame.counts.play).toBe(2);
    frame.shields[0]!.click?.({ preventDefault: () => {}, stopPropagation: () => {} });
    expect(frame.counts.play).toBe(3);
    expect(frame.types()).not.toContain("tap");
  });

  it("une pause pendant l'essai (AbortError) n'est pas un refus", async () => {
    const frame = run();
    frame.command("adopt");
    frame.video.play = () => {
      frame.counts.play += 1;
      const error = new Error("aborted");
      error.name = "AbortError";
      return Promise.reject(error);
    };
    frame.command("play");
    await flush();
    expect(frame.types()).not.toContain("error");
    expect(frame.counts.play).toBe(1);
  });

  it("vidéo retirée de la page après l'adoption → video_lost (une fois) ; tant qu'elle est là, rien", () => {
    const frame = run();
    frame.command("adopt");
    const lost = frame.intervals.at(-1)!;
    lost();
    expect(frame.types()).not.toContain("error");
    frame.video.isConnected = false;
    lost();
    expect(frame.sent().at(-1)).toEqual({ "x-ig-frame": 1, type: "error", value: "video_lost" });
  });

  it("durée encore inconnue : rien n'est annoncé (il attend loadedmetadata) ; la recherche s'arrête d'elle-même", () => {
    const frame = run({ duration: Number.NaN });
    expect(frame.types()).toEqual(["hello"]);
    // La minuterie de recherche (300 ms) s'arrête après 60 passages.
    expect(frame.intervals).toHaveLength(1);
  });
});

describe("script du cadre d'Instagram : vidéo absente de la page (retours du build 5)", () => {
  it("permis : page chargée, aucune balise vidéo 2 s plus tard → error / no_video, une seule fois", () => {
    const frame = run({ noVideo: true });
    expect(frame.timeouts).toEqual([]);
    frame.load();
    expect(frame.timeouts.map((entry) => entry.ms)).toEqual([2000]);
    frame.runTimeouts();
    expect(frame.sent().filter((message) => message.type === "error")).toEqual([{ "x-ig-frame": 1, type: "error", value: "no_video" }]);
    // Une seule fois : un second chargement ne renvoie rien.
    frame.load();
    frame.runTimeouts();
    expect(frame.types().filter((type) => type === "error")).toHaveLength(1);
  });

  it("permis aussi : page déjà chargée quand le script arrive → la minuterie part tout de suite", () => {
    const frame = run({ noVideo: true, readyState: "complete" });
    expect(frame.timeouts.map((entry) => entry.ms)).toEqual([2000]);
    frame.runTimeouts();
    expect(frame.types()).toContain("error");
  });

  it("refusé : une vidéo trouvée, ou une balise vidéo présente sans durée encore → jamais no_video", () => {
    const found = run({ readyState: "complete" });
    found.runTimeouts();
    expect(found.types()).not.toContain("error");
    const loading = run({ readyState: "complete", duration: Number.NaN });
    expect(loading.types()).not.toContain("found");
    loading.runTimeouts();
    expect(loading.types()).not.toContain("error");
  });

  it("refusé : la vidéo apparaît avant la fin des 2 s → pas de no_video", () => {
    const frame = run({ noVideo: true, readyState: "complete" });
    frame.videos.push(frame.video);
    frame.runTimeouts();
    expect(frame.types()).not.toContain("error");
  });

  it("refusé : hors de notre page hôte → aucune minuterie, rien envoyé", () => {
    const frame = run({ noVideo: true, readyState: "complete", ancestors: ["https://evil.example"] });
    expect(frame.timeouts).toEqual([]);
    expect(frame.toHost).toEqual([]);
  });
});
