import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";

// Build 9, lot « TikTok officiel » : le BANC WEB du lecteur officiel de TikTok piloté par l'app. Dans un vrai Chromium,
// la page hôte écrite par l'app (apps/mobile/src/lib/player-host-page.ts, tiktokHostPage) est servie à une fausse
// adresse (https://spotto.test/), et le lecteur de TikTok est remplacé par un FAUX CADRE servi à son adresse officielle
// (https://www.tiktok.com/player/v1/…) : une petite page qui parle le protocole « x-tiktok-player » et garde la trace
// des commandes reçues. Le test joue l'app : la vue web (window.ReactNativeWebView) est un enregistreur, les commandes
// arrivent comme celles de react-native-webview (MessageEvent sans source), et la machine de l'app
// (apps/mobile/src/lib/tiktok-official.ts) pilote la boucle. RIEN NE SORT : toute autre requête est abandonnée
// (context.route), Chromium ne passe par aucun mandataire (--no-proxy-server) ; aucune adresse de TikTok n'est jointe.
// Les fichiers de l'app sont importés dynamiquement (chemin calculé) : `typecheck:tests` du serveur ne les suit pas.
const CHROME = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"].find(
  (chemin): chemin is string => Boolean(chemin) && existsSync(chemin!)
);
const MOBILE_LIB = join(__dirname, "..", "..", "mobile", "src", "lib");
const HOST = "https://spotto.test/";
const VIDEO_ID = "7300000000000000001";
const PHOTOS_ID = "7300000000000000002";
const SILENT_PHOTOS_ID = "7300000000000000003";
const AUTOPLAY_REFUSED_ID = "7300000000000000004";

// ---- Les modules de l'app (types minimaux : le serveur ne suit pas leurs sources) ----
type Command = { kind: "send"; command: string } | { kind: "seek"; seconds: number } | { kind: "navigate"; index: number } | { kind: "reload"; params: string } | { kind: "timer"; name: string; ms: number } | { kind: "cancel"; name: string };
interface MachineState {
  phase: string;
  photoIndex: number;
  photoCount: number | null;
  currentTime: number;
  muted: boolean;
}
interface AppModules {
  tiktokHostPage(videoId: string, title: string, params?: string, scale?: number): string | null;
  TIKTOK_OFFICIAL_PARAMS: string;
  TIKTOK_PLAYER_PARAMS_NATIVE: string;
  TIKTOK_PLAYER_SCALE: number;
  parseHostMessage(raw: string): unknown;
  playerCommand(type: string): string;
  seekCommand(seconds: number): string;
  navigateCommand(index: number): string;
  tiktokStart(input: { kind: "video" | "photos"; startAt?: number; photoIndex?: number }): { state: MachineState; commands: Command[] };
  tiktokStep(state: MachineState, event: unknown): { state: MachineState; commands: Command[] };
}
let app: AppModules;

async function loadApp(): Promise<AppModules> {
  const load = (name: string) => import(pathToFileURL(join(MOBILE_LIB, name)).href) as Promise<Record<string, unknown>>;
  const [hostPage, link, layout, state, machine] = await Promise.all([load("player-host-page.ts"), load("player-link.ts"), load("official-layout.ts"), load("player-state.ts"), load("tiktok-official.ts")]);
  return { ...hostPage, ...link, ...layout, ...state, ...machine } as unknown as AppModules;
}

// ---- Le faux cadre de TikTok : le protocole officiel, selon l'identifiant demandé ----
const FAKE_PLAYER = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#111"><script>
(function () {
  var id = location.pathname.split("/").pop();
  var params = new URLSearchParams(location.search);
  window.__received = [];
  var state = { time: 0, duration: 10, playing: false, muted: false, image: 0 };
  function send(type, value) {
    var message = { "x-tiktok-player": true, type: type };
    if (value !== undefined) message.value = value;
    parent.postMessage(message, "*");
  }
  function playing() { state.playing = true; send("onStateChange", 1); send("onCurrentTime", { currentTime: state.time, duration: state.duration }); }
  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || data["x-tiktok-player"] !== true) return;
    window.__received.push({ type: data.type, value: data.value === undefined ? null : data.value, origin: event.origin });
    if (data.type === "pause") { state.playing = false; send("onStateChange", 2); }
    if (data.type === "play") playing();
    if (data.type === "mute") { state.muted = true; send("onMute", true); }
    if (data.type === "unMute") { state.muted = false; send("onMute", false); }
    if (data.type === "seekTo") { state.time = data.value; if (state.playing) send("onCurrentTime", { currentTime: state.time, duration: state.duration }); }
    if (data.type === "navigateTo" && id === "${PHOTOS_ID}") { state.image = Math.min(data.value, 5); send("onImageChange", state.image); }
  });
  setTimeout(function () {
    if (id === "${AUTOPLAY_REFUSED_ID}" && params.get("controls") === "0") return send("onPlayerError", { errorCode: 3002, errorType: "AUTOPLAY_ERROR" });
    send("onPlayerReady");
    // La lecture automatique : la vidéo (ou la musique d'un diaporama) part seule.
    if (params.get("autoplay") === "1" && id !== "${AUTOPLAY_REFUSED_ID}") setTimeout(playing, 30);
  }, 30);
})();
</script></body></html>`;

let browser: Browser;

beforeAll(async () => {
  if (!CHROME) throw new Error("Chromium introuvable (indiquez CHROME_PATH) : le banc du lecteur TikTok tourne dans un vrai navigateur.");
  app = await loadApp();
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-proxy-server"] });
});

afterAll(async () => {
  await browser?.close();
});

interface Bench {
  context: BrowserContext;
  page: Page;
  /** Requêtes abandonnées (aucune ne doit sortir). */
  blocked: string[];
  /** Messages reçus par l'app (texte brut, comme react-native-webview). */
  toApp: string[];
  /** Les commandes reçues par le faux cadre. */
  received(): Promise<{ type: string; value: unknown; origin: string }[]>;
  /** Une commande de l'app, comme react-native-webview (MessageEvent sans source). */
  command(text: string): Promise<void>;
}

/** Ouvre la page hôte de l'app pour `videoId`, avec le faux cadre de TikTok. */
async function open(videoId: string, params: string, scale?: number): Promise<Bench> {
  const html = app.tiktokHostPage(videoId, "Vidéo TikTok", params, scale);
  if (!html) throw new Error("page hôte refusée");
  const context = await browser.newContext();
  const blocked: string[] = [];
  const toApp: string[] = [];
  // Ordre de Playwright : la dernière route déclarée passe d'abord. Tout le reste est abandonné.
  await context.route("**/*", (route) => {
    blocked.push(route.request().url());
    return route.abort();
  });
  await context.route("https://www.tiktok.com/player/v1/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: FAKE_PLAYER }));
  await context.route(HOST, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  await context.exposeBinding("__spottoToApp", (source, text: string) => {
    if (source.frame === source.page.mainFrame()) toApp.push(text);
  });
  // Scripts du navigateur écrits en texte (le serveur n'a pas les types du DOM), comme tests/gardeStatistiques.test.ts.
  await context.addInitScript({ content: "if (window === window.top) window.ReactNativeWebView = { postMessage: function (text) { window.__spottoToApp(text); } };" });
  const page = await context.newPage();
  await page.goto(HOST);
  const frame = async () => {
    for (let essai = 0; essai < 50; essai += 1) {
      const found = page.frames().find((one) => one.url().startsWith("https://www.tiktok.com/player/v1/"));
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("faux cadre absent");
  };
  return {
    context,
    page,
    blocked,
    toApp,
    received: async () => (await (await frame()).evaluate("window.__received")) as { type: string; value: unknown; origin: string }[],
    command: async (text: string) => {
      await page.evaluate(`window.dispatchEvent(new MessageEvent("message", { data: ${JSON.stringify(text)} }))`);
    },
  };
}

/** L'app : la machine reçoit les messages de la page, ses commandes partent par la page, ses minuteries tournent. */
async function drive(bench: Bench, start: { state: MachineState; commands: Command[] }, until: (state: MachineState) => boolean, timeoutMs = 4_000) {
  let state = start.state;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const queue: unknown[] = [];
  const reloads: string[] = [];
  const run = async (commands: Command[]) => {
    for (const command of commands) {
      if (command.kind === "send") await bench.command(app.playerCommand(command.command));
      else if (command.kind === "seek") await bench.command(app.seekCommand(command.seconds));
      else if (command.kind === "navigate") await bench.command(app.navigateCommand(command.index));
      else if (command.kind === "reload") reloads.push(command.params);
      else if (command.kind === "timer") {
        clearTimeout(timers.get(command.name));
        timers.set(command.name, setTimeout(() => queue.push({ type: "timer", name: command.name, now: Date.now() }), command.ms));
      } else clearTimeout(timers.get(command.name));
    }
  };
  await run(start.commands);
  let read = 0;
  const deadline = Date.now() + timeoutMs;
  while (!until(state) && Date.now() < deadline) {
    while (read < bench.toApp.length) {
      const message = app.parseHostMessage(bench.toApp[read++]!);
      if (message) queue.push({ type: "message", message, now: Date.now() });
    }
    const event = queue.shift();
    if (!event) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      continue;
    }
    const step = app.tiktokStep(state, event);
    state = step.state;
    await run(step.commands);
  }
  for (const handle of timers.values()) clearTimeout(handle);
  return { state, reloads };
}

/** Aucune requête n'a quitté le banc (les adresses de l'app et du faux cadre sont servies sur place). */
function nothingLeft(bench: Bench) {
  expect(bench.blocked.filter((url) => !url.startsWith("data:"))).toEqual([]);
}

describe("banc web : la page hôte de l'app et un faux lecteur de TikTok, dans Chromium", () => {
  it("amorçage vers 3,2 : le faux lecteur finit en pause, son coupé, à 3,2 ; la page est celle de la réduction ×0,5", async () => {
    const bench = await open(VIDEO_ID, app.TIKTOK_OFFICIAL_PARAMS, app.TIKTOK_PLAYER_SCALE);
    try {
      const { state } = await drive(bench, app.tiktokStart({ kind: "video", startAt: 3.2 }), (one) => one.phase === "ready");
      expect(state.phase).toBe("ready");
      expect(state.currentTime).toBe(3.2);
      const received = await bench.received();
      const types = received.map((one) => one.type);
      expect(types.slice(0, 3)).toEqual(["mute", "pause", "seekTo"]);
      expect(received.find((one) => one.type === "seekTo")?.value).toBe(3.2);
      expect(types).not.toContain("play");
      // Les commandes arrivent depuis notre page hôte seulement (origine de l'app).
      expect(new Set(received.map((one) => one.origin))).toEqual(new Set(["https://spotto.test"]));
      // Le lecteur est rendu deux fois plus grand puis réduit (CSS de la page hôte).
      const size = (await bench.page.evaluate(
        `(() => { const frame = document.getElementById("player"); return { css: frame.offsetWidth / window.innerWidth, shown: frame.getBoundingClientRect().width / window.innerWidth }; })()`
      )) as { css: number; shown: number };
      expect(size.css).toBeCloseTo(2, 1);
      expect(size.shown).toBeCloseTo(1, 1);
      nothingLeft(bench);
    } finally {
      await bench.context.close();
    }
  });

  it("photos : le nombre (6) demandé au lecteur lui-même, puis la photo 2 montrée ; la musique arrêtée", async () => {
    const bench = await open(PHOTOS_ID, app.TIKTOK_OFFICIAL_PARAMS, app.TIKTOK_PLAYER_SCALE);
    try {
      const { state } = await drive(bench, app.tiktokStart({ kind: "photos", photoIndex: 2 }), (one) => one.phase === "ready" && one.photoIndex === 2 && one.photoCount !== null);
      expect(state.photoCount).toBe(6);
      expect(state.photoIndex).toBe(2);
      const received = await bench.received();
      expect(received.slice(0, 3).map((one) => one.type)).toEqual(["mute", "pause", "navigateTo"]);
      expect(received.filter((one) => one.type === "navigateTo").map((one) => one.value)).toEqual([99, 2]);
      expect(received.map((one) => one.type)).not.toContain("play");
      nothingLeft(bench);
    } finally {
      await bench.context.close();
    }
  });

  it("photos d'un lecteur qui ne répond pas à navigateTo : nombre inconnu (null), aucune impasse", async () => {
    const bench = await open(SILENT_PHOTOS_ID, app.TIKTOK_OFFICIAL_PARAMS, app.TIKTOK_PLAYER_SCALE);
    try {
      const { state } = await drive(bench, app.tiktokStart({ kind: "photos" }), (one) => one.phase === "ready");
      expect(state.phase).toBe("ready");
      expect(state.photoCount).toBeNull();
      nothingLeft(bench);
    } finally {
      await bench.context.close();
    }
  });

  it("3002 (lecture automatique refusée) : rechargement demandé avec les paramètres de TikTok (ses commandes)", async () => {
    const bench = await open(AUTOPLAY_REFUSED_ID, app.TIKTOK_OFFICIAL_PARAMS, app.TIKTOK_PLAYER_SCALE);
    try {
      const { state, reloads } = await drive(bench, app.tiktokStart({ kind: "video" }), (one) => one.phase === "tapPlay");
      expect(state.phase).toBe("tapPlay");
      expect(reloads).toEqual(["native"]);
      // La page rechargée par l'app : le lecteur avec ses propres commandes, à taille réelle.
      expect(app.tiktokHostPage(AUTOPLAY_REFUSED_ID, "t", app.TIKTOK_PLAYER_PARAMS_NATIVE)).toContain(`player/v1/${AUTOPLAY_REFUSED_ID}?autoplay=1"`);
      nothingLeft(bench);
    } finally {
      await bench.context.close();
    }
  });

  it("refusé : un message du cadre annoncé d'une autre origine n'atteint jamais l'app ; navigateTo avec −1 ou 1,5 n'atteint jamais le cadre", async () => {
    const bench = await open(PHOTOS_ID, app.TIKTOK_OFFICIAL_PARAMS, app.TIKTOK_PLAYER_SCALE);
    try {
      await drive(bench, app.tiktokStart({ kind: "photos" }), (one) => one.phase === "ready");
      const before = bench.toApp.length;
      await bench.page.evaluate(`(() => {
        const source = document.getElementById("player").contentWindow;
        for (const origin of ["https://evil.test", "https://tiktok.com", "https://www.tiktok.com.evil.test"]) {
          window.dispatchEvent(new MessageEvent("message", { data: { "x-tiktok-player": true, type: "onImageChange", value: 4 }, origin, source }));
        }
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      // (Le faux lecteur peut encore répondre aux commandes de l'amorçage : seul le message forgé compte.)
      const forged = bench.toApp.slice(before).map((text) => JSON.parse(text) as { type: string; value: unknown }).filter((one) => one.type === "onImageChange" && one.value === 4);
      expect(forged).toEqual([]);
      const sent = (await bench.received()).length;
      for (const value of [-1, 1.5, 100, "2"]) await bench.command(JSON.stringify({ type: "navigateTo", value }));
      await bench.command(JSON.stringify({ type: "eval", value: 1 }));
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect((await bench.received()).length).toBe(sent);
      // Permis : un entier de la liste.
      await bench.command(app.navigateCommand(1));
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect((await bench.received()).at(-1)).toMatchObject({ type: "navigateTo", value: 1 });
      nothingLeft(bench);
    } finally {
      await bench.context.close();
    }
  });
});
