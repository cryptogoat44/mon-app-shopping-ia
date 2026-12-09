import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type BrowserContext, type Frame, type Page } from "playwright-core";
import { BLOCKQUOTE, FAUX_EMBED_JS, IG, MIRE, PHOTO, cheminChrome, pageIntegration, servirMedia } from "./bancLecteurs.js";

// Build 9, lot « ig-pilotage » : le BANC WEB du lecteur Instagram piloté. Un
// vrai Chromium charge NOTRE page hôte (instagramHostPage, telle que l'app
// l'écrit), un faux embed.js et une FAUSSE page d'intégration d'Instagram
// (squelette anonyme : en-tête, vidéo, ▶, bas de carte, bloc contextJSON ;
// aucun compte, aucune légende, aucune image réels), avec une mire vidéo
// (numéro de chaque image incrusté ; fabriquée une fois par
// `ffmpeg -f lavfi -i testsrc2=size=144x256:rate=25:duration=4 -vf drawtext=…%{frame_num}… -c:v libvpx`).
// Le script de l'app (instagramPilotScript) est injecté dans tous les cadres
// dès le début de la page, comme le fera la vue web de l'iPhone ; le test
// joue l'app : il lit les messages du pont (parseHostMessage) et fait
// tourner la machine (igStep), qui envoie les commandes comme webRef.postMessage.
// Rien ne sort : toute requête qui n'est pas une page fabriquée est
// abandonnée et notée. Ce que Chromium ne dit PAS : la règle de préchargement
// de WebKit sur iPhone (la cause du build 6), playsinline, la vraie page
// d'Instagram — c'est l'iPhone qui le dira (rapport du lot).
// Les pages fabriquées, la mire et les chemins de Chrome : tests/bancLecteurs.ts (partagés avec la sonde en direct).
const CHROME = cheminChrome();

// Les fonctions passées à evaluate() tournent dans Chromium ; le serveur se vérifie sans les types du navigateur.
declare const document: any;
declare const window: any;
declare function getComputedStyle(element: unknown): any;
declare const innerWidth: number;
declare const innerHeight: number;

const HOTE = "https://spotto.test";
const MOBILE = join(__dirname, "../../mobile/src/lib");

// Modules de l'app, importés par un chemin calculé (typecheck:tests ne les suit pas).
type Module = Record<string, any>;
let hostPage: Module;
let frameScript: Module;
let machine: Module;
let playerState: Module;
let browser: Browser;

beforeAll(async () => {
  if (!CHROME) throw new Error("Chrome introuvable (indiquez CHROME_PATH) : le banc du lecteur Instagram tourne dans un vrai navigateur.");
  hostPage = await import(join(MOBILE, "player-host-page.ts"));
  frameScript = await import(join(MOBILE, "instagram-frame-script.ts"));
  machine = await import(join(MOBILE, "instagram-official.ts"));
  playerState = await import(join(MOBILE, "player-state.ts"));
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-proxy-server", "--autoplay-policy=no-user-gesture-required"] });
});

afterAll(async () => {
  await browser?.close();
});

interface Options {
  code?: string;
  /** Mode Économie d'énergie simulé : play() refusé hors d'un toucher dans la page. */
  lectureRefusee?: boolean;
  /** WebKit sans requestVideoFrameCallback. */
  sansImageAffichee?: boolean;
  /** Sans le script de l'app : la carte telle quelle. */
  sansScript?: boolean;
  /** Les photos servies avec ce retard (sur l'iPhone, elles viennent d'un autre hôte : DNS, TLS, réseau). */
  photoDelayMs?: number;
  largeur?: number;
}

interface Banc {
  contexte: BrowserContext;
  page: Page;
  abandonnees: string[];
  cadre: () => Frame;
}

async function ouvrir(options: Options = {}): Promise<Banc> {
  const code = options.code ?? "AbCdE12345";
  const contexte = await browser.newContext({ viewport: { width: options.largeur ?? 316, height: 563 } });
  const abandonnees: string[] = [];
  await contexte.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === HOTE && url.pathname === "/") {
      const html = hostPage.instagramHostPage(BLOCKQUOTE(code), "Vidéo Instagram");
      return route.fulfill({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: html });
    }
    if (url.origin === IG && url.pathname === "/embed.js") return route.fulfill({ status: 200, headers: { "content-type": "text/javascript" }, body: FAUX_EMBED_JS });
    if (url.origin === IG && url.pathname === `/reel/${code}/embed/captioned/`) return route.fulfill({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: pageIntegration(code) });
    if (url.origin === IG && url.pathname === "/banc/mire.webm") return servirMedia(route, MIRE, "video/webm");
    if (url.origin === IG && /^\/banc\/photo-\d\.svg$/.test(url.pathname)) {
      const n = Number(url.pathname.replace(/\D/g, ""));
      const servir = () => route.fulfill({ status: 200, headers: { "content-type": "image/svg+xml" }, body: PHOTO(n, n === 1 ? "#8a6f5a" : "#4f6b80") });
      return options.photoDelayMs ? new Promise((resolve) => setTimeout(resolve, options.photoDelayMs)).then(servir).catch(() => undefined) : servir();
    }
    abandonnees.push(url.href);
    return route.abort();
  });
  // Le pont vers l'app (cadre principal seulement), et des sondes dans le cadre d'Instagram.
  await contexte.addInitScript(`(function () {
    if (window.top === window && location.origin === ${JSON.stringify(HOTE)}) {
      window.__versApp = [];
      window.ReactNativeWebView = { postMessage: function (message) { window.__versApp.push(message); } };
    }
    if (location.origin === ${JSON.stringify(IG)}) {
      window.__sauts = [];
      document.addEventListener("seeking", function (event) { window.__sauts.push(Math.round(event.target.currentTime * 100) / 100); }, true);
      ${options.lectureRefusee ? `var jouer = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (navigator.userActivation && navigator.userActivation.isActive) return jouer.call(this); return Promise.reject(new DOMException("refusée (banc)", "NotAllowedError")); };` : ""}
      ${options.sansImageAffichee ? "delete HTMLVideoElement.prototype.requestVideoFrameCallback;" : ""}
    }
  })();`);
  if (!options.sansScript) {
    const script = frameScript.instagramPilotScript(HOTE);
    expect(script).not.toBeNull();
    await contexte.addInitScript(script);
  }
  const page = await contexte.newPage();
  // BANC_DEBUG=1 : la console des pages et les messages reçus par l'app, pour le prototype sur le Mac.
  if (process.env.BANC_DEBUG) page.on("console", (message) => console.log("console", message.text()));
  // « commit » : l'app lit les messages dès qu'ils partent, comme sur l'iPhone (attendre « load » laisserait aux
  // images le temps de se charger avant que l'app ne réagisse, et cacherait les courses avec le réseau).
  await page.goto(`${HOTE}/`, { waitUntil: "commit" });
  const cadre = () => {
    const found = page.frames().find((frame) => frame.url().startsWith(`${IG}/reel/`));
    if (!found) throw new Error("cadre d'Instagram absent");
    return found;
  };
  return { contexte, page, abandonnees, cadre };
}

/** L'app : messages du pont → parseHostMessage → igStep ; commandes → la page hôte (comme webRef.postMessage). */
class FausseApp {
  state: any;
  messages: string[] = [];
  private timers: NodeJS.Timeout[] = [];
  constructor(
    private banc: Banc,
    startAt = 0
  ) {
    this.state = machine.igInitialState({ scripted: true, startAt });
  }
  private async envoyer(commands: string[]) {
    if (commands.length === 0) return;
    await this.banc.page.evaluate((list) => {
      for (const data of list) window.dispatchEvent(new MessageEvent("message", { data }));
    }, commands);
  }
  /** Plusieurs gestes d'un coup (un glissé) : les commandes partent ensemble, comme un glissé rapide. */
  async geste(...events: unknown[]) {
    const commands: string[] = [];
    for (const event of events) {
      const out = machine.igStep(this.state, event);
      this.state = out.state;
      commands.push(...out.commands);
      for (const timer of out.timers) this.timers.push(setTimeout(() => void this.geste({ type: "timer", id: timer.id }), timer.ms));
    }
    await this.envoyer(commands);
  }
  async lire() {
    const raw: string[] = await this.banc.page.evaluate(() => window.__versApp.splice(0));
    for (const text of raw) {
      this.messages.push(text);
      const message = playerState.parseHostMessage(text);
      if (message) await this.geste({ type: "message", message });
    }
  }
  async attendre(condition: (state: any) => boolean, ms = 8_000) {
    const fin = Date.now() + ms;
    while (Date.now() < fin) {
      await this.lire();
      if (condition(this.state)) return;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    if (process.env.BANC_DEBUG) console.log(this.messages.join("\n"));
    throw new Error(`attente dépassée : ${JSON.stringify({ phase: this.state.phase, cardReason: this.state.cardReason, shownTime: this.state.shownTime, frameReady: this.state.frameReady })}`);
  }
  arreter() {
    for (const timer of this.timers) clearTimeout(timer);
  }
}

async function fermer(banc: Banc, app?: FausseApp) {
  app?.arreter();
  await banc.contexte.close();
}

const pret = (state: any) => state.phase === "ready" && state.frameReady;

describe("banc Chromium : reel lisible, l'en-tête d'Instagram gardé, nos commandes", () => {
  it("ouverture à 1,2 s : amorçage muet, en pause à l'image de 1,2 s, en ligne, sans commandes, jamais preload « auto »", async () => {
    const banc = await ouvrir();
    const app = new FausseApp(banc, 1.2);
    try {
      await app.attendre(pret);
      expect(app.state.shownTime).toBeCloseTo(1.2, 1);
      expect(app.state.muted).toBe(true);
      const video = await banc.cadre().evaluate(() => {
        const v = document.querySelector("video")!;
        return { paused: v.paused, time: v.currentTime, muted: v.muted, playsinline: v.getAttribute("playsinline"), webkit: v.getAttribute("webkit-playsinline"), controls: v.controls, preload: v.preload, position: getComputedStyle(v).position };
      });
      expect(video).toMatchObject({ paused: true, muted: true, playsinline: "", webkit: "", controls: false, position: "fixed" });
      expect(video.preload).not.toBe("auto");
      expect(video.time).toBeCloseTo(1.2, 1);
      expect(banc.abandonnees).toEqual([]);
    } finally {
      await fermer(banc, app);
    }
  });

  it("variante A : l'en-tête reste visible et touchable à sa place ; le bas de la carte et le ▶ sont cachés ; rectangle de la vidéo envoyé", async () => {
    const banc = await ouvrir();
    const app = new FausseApp(banc);
    try {
      const avant = await (async () => {
        await app.attendre((state) => state.phase !== "loading");
        return banc.cadre().evaluate(() => document.querySelector(".Header")!.getBoundingClientRect().toJSON());
      })();
      await app.attendre(pret);
      const apres = await banc.cadre().evaluate(() => {
        const header = document.querySelector(".Header")!;
        const rect = header.getBoundingClientRect();
        const pointed = document.elementFromPoint(rect.left + rect.width - 30, rect.top + rect.height / 2);
        const v = document.querySelector("video")!;
        const box = v.getBoundingClientRect();
        return {
          rect: rect.toJSON(),
          header: getComputedStyle(header).visibility,
          logo: getComputedStyle(document.querySelector(".Logo")!).visibility,
          enTeteTouchable: header.contains(pointed),
          bas: getComputedStyle(document.querySelector(".Footer")!).visibility,
          picto: getComputedStyle(document.querySelector(".Play")!).visibility,
          video: { top: box.top, height: box.height, width: box.width },
          vue: { width: innerWidth, height: innerHeight },
        };
      });
      expect(apres.header).toBe("visible");
      expect(apres.logo).toBe("visible");
      expect(apres.enTeteTouchable).toBe(true);
      expect(apres.rect.top).toBeCloseTo(avant.top, 0);
      expect(apres.rect.height).toBeCloseTo(avant.height, 0);
      expect(apres.bas).toBe("hidden");
      expect(apres.picto).toBe("hidden");
      // Le cadre d'Instagram étiré sur toute la vue (316 × 563) ; la vidéo sous l'en-tête jusqu'en bas.
      expect(apres.vue).toEqual({ width: 316, height: 563 });
      expect(apres.video.top).toBeCloseTo(apres.rect.bottom, 0);
      expect(apres.video.top + apres.video.height).toBeCloseTo(563, 0);
      // Le rectangle de l'image (format 9:16, centrée), lu par l'app.
      const { header, rect } = app.state.layout;
      expect(header).toBeCloseTo(apres.video.top, 0);
      expect(rect.y).toBeCloseTo(apres.video.top, 0);
      expect(rect.height).toBeCloseTo(563 - apres.video.top, 0);
      expect(rect.width / rect.height).toBeCloseTo(144 / 256, 2);
      expect(rect.x).toBeCloseTo((316 - rect.width) / 2, 1);
      expect(app.state.size).toEqual({ width: 144, height: 256 });
      expect(app.state.author).toBe("exemple.compte");
    } finally {
      await fermer(banc, app);
    }
  });

  it("le dernier gagne : 2,0 puis 2,4 puis 2,8 d'un coup → 2,4 n'est jamais appliqué ; l'image suit (pixels différents) ; ‹ › au dixième", async () => {
    const banc = await ouvrir();
    const app = new FausseApp(banc);
    try {
      await app.attendre(pret);
      const zone = { x: 20, y: 120, width: 270, height: 300 };
      const avant = await banc.page.screenshot({ clip: zone });
      await app.geste({ type: "seek", seconds: 2 }, { type: "seek", seconds: 2.4 }, { type: "seek", seconds: 2.8 });
      await app.attendre(pret);
      expect(app.state.shownTime).toBeCloseTo(2.8, 1);
      const sauts: number[] = await banc.cadre().evaluate(() => window.__sauts);
      expect(sauts).not.toContain(2.4);
      expect(sauts.slice(-2)).toEqual([2, 2.8]);
      const apres = await banc.page.screenshot({ clip: zone });
      expect(apres.equals(avant)).toBe(false);
      await app.geste({ type: "step", direction: 1 });
      await app.attendre(pret);
      expect(app.state.requested).toBeCloseTo(2.9, 3);
      expect(await banc.cadre().evaluate(() => document.querySelector("video")!.currentTime)).toBeCloseTo(2.9, 1);
    } finally {
      await fermer(banc, app);
    }
  });

  it("lecture puis pause : la vidéo joue sur notre commande seulement, puis l'image de la pause est confirmée", async () => {
    const banc = await ouvrir();
    const app = new FausseApp(banc);
    try {
      await app.attendre(pret);
      await app.geste({ type: "play" });
      await app.attendre((state) => state.playing && state.shownTime > 0.3);
      expect(await banc.cadre().evaluate(() => document.querySelector("video")!.paused)).toBe(false);
      await app.geste({ type: "pause" });
      await app.attendre(pret);
      const time: number = await banc.cadre().evaluate(() => document.querySelector("video")!.currentTime);
      expect(app.state.shownTime).toBeCloseTo(time, 1);
      expect(await banc.cadre().evaluate(() => document.querySelector("video")!.paused)).toBe(true);
    } finally {
      await fermer(banc, app);
    }
  });

  it("sans requestVideoFrameCallback : l'amorçage et les sauts se confirment quand même", async () => {
    const banc = await ouvrir({ sansImageAffichee: true });
    const app = new FausseApp(banc, 0.8);
    try {
      await app.attendre(pret);
      expect(app.state.shownTime).toBeCloseTo(0.8, 1);
      await app.geste({ type: "seek", seconds: 3 });
      await app.attendre(pret);
      expect(app.state.shownTime).toBeCloseTo(3, 1);
    } finally {
      await fermer(banc, app);
    }
  });

  it("mode Économie d'énergie : lecture refusée → « Touchez la vidéo pour la préparer » ; un vrai toucher dans la vidéo l'amorce", async () => {
    const banc = await ouvrir({ lectureRefusee: true });
    const app = new FausseApp(banc, 1);
    try {
      await app.attendre((state) => state.phase === "needsTap");
      expect(app.state.needsTap).toBe("prepare");
      // Le toucher arrive au bouclier du script, sur la vidéo (sous l'en-tête).
      await banc.page.mouse.click(158, 330);
      await app.attendre(pret);
      expect(app.state.shownTime).toBeCloseTo(1, 1);
    } finally {
      await fermer(banc, app);
    }
  });
});

describe("banc Chromium : prévisibilité et carrousel", () => {
  it("reel verrouillé (musique du catalogue) : les oui/non relus disent music_locked, la carte de repli est demandée, aucune adresse ne sort", async () => {
    const banc = await ouvrir({ code: "Verrouille1" });
    const app = new FausseApp(banc);
    try {
      await app.attendre((state) => state.phase === "card");
      expect(app.state.cardReason).toBe("not_playable");
      expect(app.state.flags).toEqual({ playable: false, reason: "music_locked" });
      expect(app.messages.join("\n")).not.toMatch(/banc|webm|svg|https?:/);
    } finally {
      await fermer(banc, app);
    }
  });

  it("carrousel photo, vidéo, photo : la photo adoptée ; « item 1 » → la flèche suivante pressée par le script, la vidéo amorcée", async () => {
    const banc = await ouvrir({ code: "Carrousel1" });
    const app = new FausseApp(banc);
    try {
      await app.attendre((state) => pret(state) && state.media === "photo");
      expect(app.state.item).toEqual({ index: 0, count: 3 });
      expect(app.state.flags).toMatchObject({ playable: true, kind: "mixed", itemKinds: ["photo", "video", "photo"] });
      // La photo entière sous l'en-tête (4:5).
      expect(app.state.layout.rect.width / app.state.layout.rect.height).toBeCloseTo(1080 / 1350, 2);
      await app.geste({ type: "goToItem", index: 1 });
      await app.attendre((state) => pret(state) && state.media === "video");
      expect(app.state.item.index).toBe(1);
      expect(await banc.cadre().evaluate(() => window.__fleches)).toEqual(["suivant"]);
      expect(app.state.layout.rect.width / app.state.layout.rect.height).toBeCloseTo(144 / 256, 2);
      await app.geste({ type: "goToItem", index: 0 });
      await app.attendre((state) => pret(state) && state.media === "photo");
      expect(await banc.cadre().evaluate(() => window.__fleches)).toEqual(["suivant", "précédent"]);
      expect(app.messages.join("\n")).not.toMatch(/banc|webm|svg|https?:/);
      expect(banc.abandonnees).toEqual([]);
    } finally {
      await fermer(banc, app);
    }
  });

  it("carrousel dont la photo arrive 300 ms après la page : l'adoption attend son image, jamais la carte de repli", async () => {
    const banc = await ouvrir({ code: "Carrousel1", photoDelayMs: 300 });
    const app = new FausseApp(banc);
    try {
      await app.attendre((state) => (pret(state) && state.media === "photo") || state.phase === "card");
      expect(app.state).toMatchObject({ phase: "ready", media: "photo", cardReason: null, scripted: true });
      expect(app.state.item).toEqual({ index: 0, count: 3 });
      expect(app.state.layout.rect.width / app.state.layout.rect.height).toBeCloseTo(1080 / 1350, 2);
      expect(banc.abandonnees).toEqual([]);
    } finally {
      await fermer(banc, app);
    }
  });

  it("carte telle quelle (sans script) dans 288 pt : le cadre d'Instagram n'est jamais plus large que la page (min-width:0)", async () => {
    const banc = await ouvrir({ sansScript: true, largeur: 288 });
    try {
      await banc.page.waitForFunction(() => document.querySelector("#post iframe") !== null);
      const largeur = await banc.page.evaluate(() => document.querySelector("#post iframe").getBoundingClientRect().right);
      expect(largeur).toBeLessThanOrEqual(288);
      expect(banc.abandonnees).toEqual([]);
    } finally {
      await fermer(banc);
    }
  });
});
