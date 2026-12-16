import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IG_PILOT_ERRORS, IG_PILOT_MESSAGES, IG_PILOT_SETTINGS, instagramPilotScript, parseIgPilotMessage } from "../src/lib/instagram-frame-script";
import { INSTAGRAM_FRAME_MESSAGES, INSTAGRAM_ORIGIN, hostOrigin } from "../src/lib/player-host-page";
import { parseHostMessage } from "../src/lib/player-state";
import { playerBaseUrl } from "../src/lib/player-link";

// Build 9, lot « ig-pilotage » : le script injecté dans la carte d'Instagram,
// exécuté dans une fausse page (aucun navigateur ici ; le banc Chromium est
// apps/backend/tests/bancLecteurInstagram.test.ts ; rien de la vraie page
// d'Instagram n'a pu être vu). Page fabriquée, anonyme : un en-tête, la
// vidéo et son ▶, le bas de la carte ; aucune adresse ni aucun compte réels.
// Un cas permis et un cas refusé par règle.
const HOST = "https://spotto.example";
const REEL = "/reel/AbCdE12345/embed/captioned/";
const MEDIA_URL = "https://fichiers.exemple.test/mire.mp4?signature=secrete";
const HANDLE = "exemple.compte";
const CAPTION = "Légende de la publication fabriquée";
const S = IG_PILOT_SETTINGS;

// ---- La fausse page ----

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}
type Listener = (event: { type: string; target: unknown; preventDefault?: () => void; stopPropagation?: () => void }) => void;

class FakeStyle {
  props: Record<string, { value: string; priority: string }> = {};
  setProperty(name: string, value: string, priority = "") {
    this.props[name] = { value, priority };
  }
  getPropertyValue(name: string) {
    return this.props[name]?.value ?? "";
  }
  getPropertyPriority(name: string) {
    return this.props[name]?.priority ?? "";
  }
  removeProperty(name: string) {
    delete this.props[name];
  }
}

interface Env {
  innerWidth: number;
  innerHeight: number;
  log: string[];
  /** Un ancêtre transformé : la position fixe ne se pose qu'une fois les ancêtres neutralisés (ou jamais). */
  fixedNeedsNeutralAncestors: boolean;
  fixedNeverLands: boolean;
}

class FakeElement {
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  style = new FakeStyle();
  attributes: Record<string, string> = {};
  listeners: Record<string, Listener[]> = {};
  textContent = "";
  href = "";
  disabled = false;
  clicks = 0;
  onClick: (() => void) | null = null;
  removed = false;
  constructor(
    public env: Env,
    public tagName: string,
    public layout: () => Rect
  ) {}
  get isConnected() {
    return !this.removed;
  }
  append(...children: FakeElement[]) {
    for (const child of children) {
      child.parentElement = this;
      this.children.push(child);
    }
    return this;
  }
  appendChild(child: FakeElement) {
    this.append(child);
    return child;
  }
  get parentNode() {
    return this.parentElement;
  }
  /** Les descendants d'une balise donnée (comme dans une vraie page). */
  getElementsByTagName(name: string): FakeElement[] {
    const found: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.tagName === name.toUpperCase()) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  removeChild(child: FakeElement) {
    this.children = this.children.filter((other) => other !== child);
    child.parentElement = null;
    return child;
  }
  /** Build 10 : la copie d'une photo (balise clonée hors du carrousel), avec son image déjà chargée. */
  cloneNode(_deep: boolean) {
    const copy = new FakeElement(this.env, this.tagName, this.layout) as FakeElement & { naturalWidth?: number; naturalHeight?: number; __igCopy?: boolean };
    copy.attributes = { ...this.attributes };
    const self = this as unknown as { naturalWidth?: number; naturalHeight?: number };
    if (self.naturalWidth !== undefined) {
      copy.naturalWidth = self.naturalWidth;
      copy.naturalHeight = self.naturalHeight;
    }
    return copy;
  }
  contains(other: FakeElement): boolean {
    if (other === this) return !other.removed;
    return this.children.some((child) => child.contains(other));
  }
  setAttribute(name: string, value: string) {
    this.env.log.push(`attr:${name}`);
    this.attributes[name] = value;
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  removeAttribute(name: string) {
    delete this.attributes[name];
  }
  addEventListener(type: string, fn: Listener) {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((entry) => entry !== fn);
  }
  dispatch(type: string, extra: Record<string, unknown> = {}) {
    for (const fn of [...(this.listeners[type] ?? [])]) fn({ type, target: this, ...extra });
  }
  click() {
    this.clicks += 1;
    this.env.log.push(`click:${this.attributes["data-name"] ?? this.tagName}`);
    this.onClick?.();
  }
  private ancestorsNeutral() {
    for (let node = this.parentElement; node; node = node.parentElement) {
      if (node.attributes["data-transformed"] === "1" && node.style.props.transform?.value !== "none") return false;
    }
    return true;
  }
  getBoundingClientRect() {
    let rect = this.layout();
    if (this.style.props.position?.value === "fixed") {
      const lands = !this.env.fixedNeverLands && (!this.env.fixedNeedsNeutralAncestors || this.ancestorsNeutral());
      if (lands) {
        const top = Number.parseFloat(this.style.props.top!.value);
        const calc = /calc\(100% - (\d+(?:\.\d+)?)px\)/.exec(this.style.props.height?.value ?? "");
        const height = calc ? this.env.innerHeight - Number(calc[1]) : this.env.innerHeight - top;
        rect = { top, left: 0, width: this.env.innerWidth, height };
      }
    }
    return { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top };
  }
}

interface VideoOptions {
  duration?: number;
  /** Lecture refusée (NotAllowedError), même son coupé — sauf dans un toucher du bouclier si `allowInTap`. */
  playRefused?: boolean;
  allowInTap?: boolean;
  /** WebKit sans données : un saut ne s'achève jamais avant une première lecture (étude, § 2.2). */
  seekNeedsPlay?: boolean;
  /** Aucun saut ne s'achève jamais. */
  seekNeverEnds?: boolean;
  /** Pas de requestVideoFrameCallback (WebKit ancien) ; ou présent mais jamais appelé après un saut en pause. */
  noFrameCallback?: boolean;
  frameCallbackSilentWhenPaused?: boolean;
  /** readyState reste < 2 après la lecture, jusqu'à « loadeddata » envoyé par le test. */
  holdData?: boolean;
}

class FakeVideo extends FakeElement {
  duration: number;
  videoWidth = 720;
  videoHeight = 1280;
  readyState = 0;
  private _preload = "none";
  private _time = 0;
  private _muted = false;
  private _playsInline = false;
  private _controls = true;
  loop = true;
  paused = true;
  played = false;
  playCalls = 0;
  pauseCalls = 0;
  seeksApplied: number[] = [];
  frameCallbacks = new Map<number, (now: number, meta: { mediaTime: number }) => void>();
  nextFrameId = 1;
  inTap = false;
  requestVideoFrameCallback?: (fn: (now: number, meta: { mediaTime: number }) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
  constructor(
    env: Env,
    layout: () => Rect,
    public opts: VideoOptions = {}
  ) {
    super(env, "VIDEO", layout);
    this.duration = opts.duration ?? 14;
    if (!opts.noFrameCallback) {
      this.requestVideoFrameCallback = (fn) => {
        const id = this.nextFrameId++;
        this.frameCallbacks.set(id, fn);
        return id;
      };
      this.cancelVideoFrameCallback = (id) => {
        this.frameCallbacks.delete(id);
      };
    }
  }
  get preload() {
    return this._preload;
  }
  set preload(value: string) {
    this.env.log.push(`preload:${value}`);
    this._preload = value;
  }
  get playsInline() {
    return this._playsInline;
  }
  set playsInline(value: boolean) {
    this.env.log.push(`prop:playsInline=${value}`);
    this._playsInline = value;
  }
  get controls() {
    return this._controls;
  }
  set controls(value: boolean) {
    this.env.log.push(`prop:controls=${value}`);
    this._controls = value;
  }
  get muted() {
    return this._muted;
  }
  set muted(value: boolean) {
    const changed = value !== this._muted;
    this._muted = value;
    if (changed) setTimeout(() => this.dispatch("volumechange"), 0);
  }
  get currentTime() {
    return this._time;
  }
  set currentTime(value: number) {
    this.env.log.push(`seek:${value}`);
    const stuck = this.opts.seekNeverEnds || (this.opts.seekNeedsPlay && !this.played);
    if (stuck) return;
    setTimeout(() => {
      this._time = value;
      this.seeksApplied.push(value);
      this.dispatch("seeked");
      if (!(this.opts.frameCallbackSilentWhenPaused && this.paused)) setTimeout(() => this.presentFrame(value), 16);
    }, 30);
  }
  /** Une nouvelle image affichée : requestVideoFrameCallback reçoit son instant. */
  presentFrame(mediaTime: number) {
    const callbacks = [...this.frameCallbacks.values()];
    this.frameCallbacks.clear();
    for (const fn of callbacks) fn(performance.now(), { mediaTime });
  }
  play() {
    this.env.log.push("play");
    this.playCalls += 1;
    if (this.opts.playRefused && !(this.opts.allowInTap && this.inTap)) {
      const error = new Error("refused");
      error.name = "NotAllowedError";
      return Promise.reject(error);
    }
    this.paused = false;
    this.played = true;
    if (!this.opts.holdData) this.readyState = 4;
    setTimeout(() => this.dispatch("play"), 0);
    setTimeout(() => {
      if (this.paused) return;
      this._time += 0.04;
      this.dispatch("playing");
      this.presentFrame(this._time);
      this.dispatch("timeupdate");
    }, 20);
    return Promise.resolve();
  }
  pause() {
    this.env.log.push("pause");
    this.pauseCalls += 1;
    if (this.paused) return;
    this.paused = true;
    setTimeout(() => this.dispatch("pause"), 0);
  }
}

interface PageOptions extends VideoOptions {
  origin?: string;
  pathname?: string;
  top?: "self" | "other";
  ancestors?: string[] | null;
  readyState?: "loading" | "interactive" | "complete";
  /** Hauteur de l'en-tête (la vidéo commence dessous). */
  headerHeight?: number;
  noVideo?: boolean;
  /** La vidéo hors du cadre visible (élément d'un carrousel qui n'est pas montré). */
  videoOffscreen?: boolean;
  block?: Record<string, unknown> | null;
  /** Carrousel : photo, vidéo, photo, avec les flèches d'Instagram. */
  carousel?: boolean;
  /** Build 10 : un carrousel de N photos seulement (sans vidéo). */
  carouselPhotos?: number;
  /** Build 10 : chaque photo dans sa case, comme la vraie carte : LI > DIV > [DIV > IMG, DIV (calque)]. */
  wrapped?: boolean;
  /** Carrousel dont la flèche ne fait rien. */
  arrowsDead?: boolean;
  /** Carrousel dont la première photo n'est pas encore chargée (naturalWidth à 0, comme sur un réseau lent). */
  photoPending?: boolean;
  /** Une seule photo (vraie page, 9 décembre) : ni vidéo ni carrousel, la photo montrée sous l'en-tête. */
  singlePhoto?: boolean;
  fixedNeedsNeutralAncestors?: boolean;
  fixedNeverLands?: boolean;
}

function contextScript(block: Record<string, unknown>) {
  return `requireLazy(["Embed"], function (e) { e.handle({"contextJSON":${JSON.stringify(JSON.stringify(block))}}); });`;
}

const reelBlock = (overrides: Record<string, unknown> = {}, context: Record<string, unknown> = {}) => ({
  context: { copyright_blocked: false, ...context },
  gql_data: {
    shortcode_media: {
      __typename: "GraphVideo",
      is_video: true,
      video_url: MEDIA_URL,
      video_duration: 14.2,
      dimensions: { width: 720, height: 1280 },
      owner: { username: HANDLE },
      edge_media_to_caption: { edges: [{ node: { text: CAPTION } }] },
      clips_music_attribution_info: { uses_original_audio: true, should_mute_audio: false, artist_name: "Artiste", song_name: "Titre" },
      ...overrides,
    },
  },
});

function carouselBlock(nodes: { video: boolean; file?: boolean }[]) {
  return {
    context: { copyright_blocked: false },
    gql_data: {
      shortcode_media: {
        __typename: "GraphSidecar",
        dimensions: { width: 1080, height: 1350 },
        edge_sidecar_to_children: {
          edges: nodes.map((node) => ({
            node: node.video
              ? { __typename: "GraphVideo", is_video: true, video_url: node.file === false ? null : MEDIA_URL, dimensions: { width: 720, height: 1280 } }
              : { __typename: "GraphImage", is_video: false, display_url: MEDIA_URL, dimensions: { width: 1080, height: 1350 } },
          })),
        },
      },
    },
  };
}

function page(options: PageOptions = {}) {
  const env: Env = { innerWidth: 316, innerHeight: 563, log: [], fixedNeedsNeutralAncestors: options.fixedNeedsNeutralAncestors ?? false, fixedNeverLands: options.fixedNeverLands ?? false };
  const head = options.headerHeight ?? 52;
  const at = (rect: Rect) => () => rect;
  const root = new FakeElement(env, "HTML", at({ top: 0, left: 0, width: 316, height: 900 }));
  const body = new FakeElement(env, "BODY", at({ top: 0, left: 0, width: 316, height: 900 }));
  const card = new FakeElement(env, "DIV", at({ top: 0, left: 0, width: 316, height: 900 }));
  const header = new FakeElement(env, "DIV", at({ top: 1, left: 1, width: 314, height: head - 1 }));
  const avatar = new FakeElement(env, "IMG", at({ top: 10, left: 12, width: 32, height: 32 }));
  const authorLink = new FakeElement(env, "A", at({ top: 12, left: 52, width: 120, height: 16 }));
  authorLink.href = `https://www.instagram.com/${HANDLE}/?utm_source=ig_embed`;
  authorLink.textContent = ` ${HANDLE} `;
  const profile = new FakeElement(env, "A", at({ top: 30, left: 52, width: 90, height: 14 }));
  profile.href = "https://www.instagram.com/p/AbCdE12345/";
  profile.textContent = "Voir le profil";
  header.append(avatar, authorLink, profile);
  const media = new FakeElement(env, "DIV", at({ top: head, left: 1, width: 314, height: 400 }));
  media.attributes["data-transformed"] = options.fixedNeedsNeutralAncestors ? "1" : "0";
  const footer = new FakeElement(env, "DIV", at({ top: head + 400, left: 1, width: 314, height: 120 }));
  footer.textContent = CAPTION;
  card.append(header, media, footer);
  body.append(card);
  root.append(body);
  const scripts: FakeElement[] = [];
  const slideCount = options.carouselPhotos ?? 3;
  const block =
    options.block === undefined
      ? options.carousel
        ? carouselBlock(options.carouselPhotos ? Array.from({ length: options.carouselPhotos }, () => ({ video: false })) : [{ video: false }, { video: true }, { video: false }])
        : reelBlock()
      : options.block;
  if (block) {
    const script = new FakeElement(env, "SCRIPT", at({ top: 0, left: 0, width: 0, height: 0 }));
    script.textContent = contextScript(block);
    scripts.push(script);
  }
  let video: FakeVideo | null = null;
  const images: FakeElement[] = [avatar];
  const buttons: FakeElement[] = [];
  let shownSlide = 0;
  const slideRect = (index: number) => () => ({ top: head, left: 1 + (index - shownSlide) * 314, width: 314, height: 400 });
  if (options.carousel) {
    const track = new FakeElement(env, "UL", at({ top: head, left: 1, width: 314 * slideCount, height: 400 }));
    const slides = Array.from({ length: slideCount }, (_, index) => index).map((index) => {
      if (index === 1 && !options.carouselPhotos) {
        const element = new FakeVideo(env, slideRect(1), options);
        video = element;
        return element;
      }
      const element = new FakeElement(env, "IMG", slideRect(index)) as FakeElement & { naturalWidth: number; naturalHeight: number };
      element.naturalWidth = options.photoPending && index === 0 ? 0 : 1080;
      element.naturalHeight = options.photoPending && index === 0 ? 0 : 1350;
      images.push(element);
      if (!options.wrapped) return element;
      // La vraie carte : la photo dans un emballage qui a DEUX enfants (elle et un calque), le tout dans une case.
      const holder = new FakeElement(env, "DIV", slideRect(index));
      holder.append(element);
      const veil = new FakeElement(env, "DIV", slideRect(index));
      const inner = new FakeElement(env, "DIV", slideRect(index));
      inner.append(holder, veil);
      const cell = new FakeElement(env, "LI", slideRect(index));
      cell.append(inner);
      return cell;
    });
    track.append(...slides);
    const more = new FakeElement(env, "BUTTON", at({ top: 14, left: 270, width: 28, height: 28 }));
    more.attributes["data-name"] = "en-tete";
    const previous = new FakeElement(env, "BUTTON", at({ top: head + 186, left: 9, width: 28, height: 28 }));
    previous.attributes["data-name"] = "precedent";
    const next = new FakeElement(env, "BUTTON", at({ top: head + 186, left: 279, width: 28, height: 28 }));
    next.attributes["data-name"] = "suivant";
    previous.onClick = () => {
      if (!options.arrowsDead && shownSlide > 0) shownSlide -= 1;
    };
    next.onClick = () => {
      if (!options.arrowsDead && shownSlide < slideCount - 1) shownSlide += 1;
    };
    header.append(more);
    media.append(track, previous, next);
    buttons.push(more, previous, next);
  } else if (options.singlePhoto) {
    const photo = new FakeElement(env, "IMG", at({ top: head, left: 1, width: 314, height: 392 })) as FakeElement & { naturalWidth: number; naturalHeight: number };
    photo.naturalWidth = 1080;
    photo.naturalHeight = 1350;
    images.push(photo);
    media.append(photo);
  } else if (!options.noVideo) {
    video = new FakeVideo(env, at(options.videoOffscreen ? { top: head, left: 400, width: 314, height: 400 } : { top: head, left: 1, width: 314, height: 400 }), options);
    const pictogram = new FakeElement(env, "DIV", at({ top: head + 170, left: 128, width: 60, height: 60 }));
    media.append(video, pictogram);
  }
  const toHost: { message: Record<string, unknown>; target: string }[] = [];
  const hostWindow = { postMessage: (message: Record<string, unknown>, target: string) => toHost.push({ message: JSON.parse(JSON.stringify(message)), target }) };
  const windowListeners: Record<string, ((event: unknown) => void)[]> = {};
  const documentListeners: Record<string, ((event?: unknown) => void)[]> = {};
  const fakeDocument = {
    readyState: options.readyState ?? "complete",
    documentElement: root,
    body,
    getElementsByTagName: (name: string) => {
      if (name === "video") return video ? [video] : [];
      if (name === "img") return images;
      if (name === "a") return [profile, authorLink];
      if (name === "script") return scripts;
      return [];
    },
    querySelectorAll: () => buttons,
    createElement: (tag: string) => new FakeElement(env, tag.toUpperCase(), () => ({ top: 0, left: 0, width: 0, height: 0 })),
    addEventListener: (type: string, fn: (event?: unknown) => void) => {
      (documentListeners[type] ??= []).push(fn);
    },
  };
  const fakeWindow: Record<string, unknown> = {
    parent: hostWindow,
    get innerWidth() {
      return env.innerWidth;
    },
    get innerHeight() {
      return env.innerHeight;
    },
    scrollTo: () => {},
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      (windowListeners[type] ??= []).push(fn);
    },
  };
  fakeWindow.top = options.top === "self" ? fakeWindow : {};
  const location = {
    origin: options.origin ?? INSTAGRAM_ORIGIN,
    pathname: options.pathname ?? REEL,
    ancestorOrigins: options.ancestors === null ? undefined : (options.ancestors ?? [HOST]),
  };
  const script = instagramPilotScript(HOST);
  expect(script).not.toBeNull();
  new Function("window", "document", "location", script!)(fakeWindow, fakeDocument, location);
  const fromHost = (data: unknown, source: unknown = hostWindow, origin = HOST) => {
    for (const fn of windowListeners.message ?? []) fn({ source, origin, data });
  };
  const command = (type: string, value?: unknown) => fromHost({ "x-ig-frame": 1, type, ...(value === undefined ? {} : { value }) });
  const sent = () => toHost.map((entry) => entry.message);
  const types = () => sent().map((message) => message.type as string);
  const last = (type: string) => sent().filter((message) => message.type === type).at(-1)?.value;
  const all = (type: string) => sent().filter((message) => message.type === type).map((message) => message.value);
  const shield = () => body.children.find((child) => child.tagName === "DIV" && child.style.props["z-index"]?.value === "2147483647") ?? null;
  const tap = () => {
    const element = shield();
    if (!element) throw new Error("pas de bouclier");
    if (video) video.inTap = true;
    let prevented = false;
    element.dispatch("click", { preventDefault: () => (prevented = true), stopPropagation: () => {} });
    if (video) video.inTap = false;
    return prevented;
  };
  const fireWindow = (type: string) => {
    for (const fn of windowListeners[type] ?? []) fn({ type });
  };
  const fireDocument = (type: string, event?: unknown) => {
    for (const fn of documentListeners[type] ?? []) fn(event);
  };
  return {
    env,
    root,
    body,
    header,
    avatar,
    authorLink,
    media,
    footer,
    get video() {
      return video as FakeVideo | null;
    },
    images,
    buttons,
    get shownSlide() {
      return shownSlide;
    },
    toHost,
    sent,
    types,
    last,
    all,
    shield,
    tap,
    fromHost,
    command,
    fireWindow,
    fireDocument,
    windowListeners,
    fakeWindow,
  };
}

/** Adoptée et amorcée à `at` : l'image de cet instant est affichée. */
async function primedPage(options: PageOptions = {}, at = 0) {
  const frame = page(options);
  frame.command("adopt", at);
  await vi.advanceTimersByTimeAsync(400);
  return frame;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("script du lot « ig-pilotage » : périmètre (il ne fait rien ailleurs)", () => {
  it("permis : page d'intégration d'un reel, dans un cadre de notre page hôte → hello (v2), oui/non, found, author, à notre seule origine", () => {
    const frame = page();
    expect(frame.types()).toEqual(["hello", "found", "author", "flags"]);
    expect(frame.sent()[0]).toEqual({ "x-ig-frame": 1, type: "hello", value: { v: 2 } });
    expect(frame.last("found")).toEqual({ duration: 14, width: 720, height: 1280 });
    expect(frame.last("author")).toBe(HANDLE);
    for (const entry of frame.toHost) expect(entry.target).toBe(HOST);
    // Rien n'est touché avant « adopt » : ni style, ni lecture.
    expect(frame.root.style.props).toEqual({});
    expect(frame.video!.style.props).toEqual({});
    expect(frame.video!.playCalls).toBe(0);
  });

  it("refusé : TikTok, une autre page d'Instagram, notre page hôte elle-même, un parent d'une autre origine, sans ancestorOrigins → rien", () => {
    for (const options of [
      { origin: "https://www.tiktok.com", pathname: "/player/v1/6718335390845095173" },
      { origin: "https://instagram.com" },
      { origin: "https://www.instagram.com.evil.example" },
      { pathname: "/reel/AbCdE12345/" },
      { pathname: "/accounts/login/" },
      { top: "self" as const },
      { ancestors: ["https://evil.example"] },
      { ancestors: [] },
      { ancestors: null },
    ]) {
      const frame = page(options);
      expect(frame.toHost, JSON.stringify(options)).toEqual([]);
      expect(frame.windowListeners.message ?? [], JSON.stringify(options)).toEqual([]);
      expect(frame.env.log.filter((entry) => entry.startsWith("attr:")), JSON.stringify(options)).toEqual([]);
    }
  });

  it("un seul passage par page ; origine de la page hôte — permis : https://hôte, http en développement ; refusé : autre forme → pas de script", () => {
    expect(page().fakeWindow.__igPilot).toBe(true);
    expect(instagramPilotScript(hostOrigin(playerBaseUrl("https://spotto.example/chemin")))).toContain('var HOST = "https://spotto.example";');
    expect(instagramPilotScript("http://localhost:8081")).not.toBeNull();
    for (const bad of [null, "", "*", "spotto.example", 'https://a.example";alert(1);"', "https://a.example/chemin", "javascript:alert(1)"]) expect(instagramPilotScript(bad), String(bad)).toBeNull();
  });

  it("commandes — refusé : autre origine, autre fenêtre, sans la marque, en texte → aucune adoption", () => {
    const frame = page();
    frame.fromHost({ "x-ig-frame": 1, type: "adopt" }, frame.fakeWindow.parent, "https://evil.example");
    frame.fromHost({ "x-ig-frame": 1, type: "adopt" }, { postMessage: () => {} });
    frame.fromHost({ type: "adopt" });
    frame.fromHost({ "x-ig-frame": true, type: "adopt" });
    frame.fromHost(JSON.stringify({ "x-ig-frame": 1, type: "adopt" }));
    expect(frame.types()).not.toContain("adopted");
    expect(frame.root.style.props).toEqual({});
  });
});

describe("la vidéo en ligne AVANT toute lecture ; jamais preload = « auto »", () => {
  it("permis : playsInline, playsinline, webkit-playsinline et controls à faux sont posés avant le premier play()", async () => {
    const frame = await primedPage();
    const log = frame.env.log;
    const firstPlay = log.indexOf("play");
    expect(firstPlay).toBeGreaterThan(0);
    for (const entry of ["prop:playsInline=true", "attr:playsinline", "attr:webkit-playsinline", "prop:controls=false"]) {
      expect(log.indexOf(entry), entry).toBeGreaterThanOrEqual(0);
      expect(log.indexOf(entry), entry).toBeLessThan(firstPlay);
    }
    expect(frame.video!.attributes.playsinline).toBe("");
    expect(frame.video!.attributes["webkit-playsinline"]).toBe("");
    expect(frame.video!.playsInline).toBe(true);
    expect(frame.video!.controls).toBe(false);
  });

  it("refusé : preload = « auto », jamais ; permis : « metadata » quand la page n'en demande aucune", async () => {
    const frame = await primedPage();
    frame.command("seek", 5);
    await vi.advanceTimersByTimeAsync(400);
    expect(frame.env.log).not.toContain("preload:auto");
    expect(frame.env.log).toContain("preload:metadata");
  });

  it("refusé : une vidéo hors du cadre visible (élément d'un carrousel pas encore montré) n'est pas « trouvée »", () => {
    const frame = page({ videoOffscreen: true });
    expect(frame.types()).not.toContain("found");
  });
});

// Build 10 (retours du fondateur : « marges blanches », « on ne voit pas que c'est Instagram ») : l'élément montré
// prend TOUT le cadre, bandes sombres ; l'en-tête d'Instagram reste caché avec la page (l'app écrit elle-même le compte
// et « Instagram » sur le cadre).
describe("l'adoption : la vidéo dans tout le cadre, le reste de la carte caché sous nos couches", () => {
  it("permis : page cachée sur fond sombre, en-tête caché avec elle, vidéo fixe dans tout le cadre (image entière), bouclier sur tout le cadre", async () => {
    const frame = await primedPage();
    const important = (value: string) => ({ value, priority: "important" });
    expect(frame.root.style.props.visibility).toEqual(important("hidden"));
    expect(IG_PILOT_SETTINGS.fullFrame).toBe(true);
    expect(frame.root.style.props.background).toEqual(important(IG_PILOT_SETTINGS.background));
    expect(frame.body.style.props.background).toEqual(important(IG_PILOT_SETTINGS.background));
    expect(IG_PILOT_SETTINGS.background).not.toMatch(/^#f/i);
    expect(frame.body.style.props.overflow).toEqual(important("hidden"));
    // L'en-tête n'est plus rendu visible : il reste caché avec la page, comme le bas de la carte.
    expect(frame.header.style.props).toEqual({});
    expect(frame.avatar.style.props).toEqual({});
    expect(frame.authorLink.style.props).toEqual({});
    // Le bas de la carte et le ▶ d'Instagram restent cachés (hérités de la page).
    expect(frame.footer.style.props).toEqual({});
    expect(frame.media.children[1]!.style.props).toEqual({});
    const props = frame.video!.style.props;
    for (const [name, value] of Object.entries({ visibility: "visible", position: "fixed", top: "0px", left: "0", width: "100%", height: "calc(100% - 0px)", "object-fit": "contain" })) {
      expect(props[name], name).toEqual(important(value));
    }
    const shield = frame.shield()!;
    expect(shield.style.props.top).toEqual(important("0px"));
    expect(shield.style.props.bottom).toEqual(important("0"));
    // Demande du fondateur du 13 décembre 2026 : la vidéo tourne en boucle (la boucle de la balise elle-même).
    expect(frame.video!.loop).toBe(true);
  });

  it("messages : adopted, item (vidéo), muted, rect = l'image entière dans tout le cadre (format conservé), en-tête à 0", async () => {
    const frame = await primedPage();
    const order = frame.types();
    expect(order.slice(order.indexOf("adopted"), order.indexOf("adopted") + 3)).toEqual(["adopted", "item", "muted"]);
    expect(frame.last("adopted")).toEqual({ paused: true, currentTime: 0 });
    expect(frame.last("item")).toEqual({ index: 0, media: "video" });
    // 720 × 1280 dans 316 × 563 (tout le cadre) : toute la largeur, 561,78 de haut, centrée (plus de marges sur les côtés).
    const scale = Math.min(316 / 720, 563 / 1280);
    expect(frame.last("rect")).toEqual({
      header: 0,
      x: 0,
      y: Math.round(((563 - 1280 * scale) / 2) * 100) / 100,
      width: 316,
      height: Math.round(1280 * scale * 100) / 100,
      viewWidth: 316,
      viewHeight: 563,
    });
  });

  it("refusé : en-tête trop court ou trop haut (page d'Instagram inattendue) → pas d'« adopted », rien de caché", async () => {
    for (const headerHeight of [10, 200]) {
      const frame = page({ headerHeight });
      frame.command("adopt", 0);
      await vi.advanceTimersByTimeAsync(400);
      expect(frame.types(), String(headerHeight)).not.toContain("adopted");
      expect(frame.root.style.props, String(headerHeight)).toEqual({});
      expect(frame.video!.playCalls).toBe(0);
    }
  });

  it("un ancêtre transformé : neutralisé, puis adopté (permis) ; s'il résiste, tout est défait et pas d'« adopted » (refusé)", async () => {
    const ok = await primedPage({ fixedNeedsNeutralAncestors: true });
    expect(ok.types()).toContain("adopted");
    expect(ok.media.style.props.transform).toEqual({ value: "none", priority: "important" });
    const resists = page({ fixedNeverLands: true });
    resists.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(400);
    expect(resists.types()).not.toContain("adopted");
    expect(resists.root.style.props).toEqual({});
    expect(resists.header.style.props).toEqual({});
    expect(resists.video!.style.props).toEqual({});
    expect(resists.shield()).toBeNull();
  });

  it("le cadre étiré par la page hôte : le rectangle est renvoyé à la nouvelle taille", async () => {
    const frame = await primedPage();
    frame.env.innerHeight = 700;
    frame.fireWindow("resize");
    // 720 × 1280 dans 316 × 700 : toute la largeur, 561,78 de haut, centrée dans tout le cadre.
    expect(frame.last("rect")).toEqual({ header: 0, x: 0, y: 69.11, width: 316, height: 561.78, viewWidth: 316, viewHeight: 700 });
  });

  it("build 10 : l'élément montré est recalé quand Instagram récrit le décalage de son carrousel, et sa copie reste à l'écran pendant un changement d'élément", () => {
    const script = instagramPilotScript("https://hote.example") ?? "";
    // Le « grand blanc » des photos : recalage à chaque style récrit, au cadre étiré, et au pire à la demi-seconde.
    expect(script).toContain("if (landed()) return;");
    expect(script).toMatch(/keeper\.observe\(doc, \{ attributes: true, attributeFilter: \["style", "class"\], subtree: true \}\);/);
    expect(script).toMatch(/var checkLost = function \(\) \{[\s\S]{0,1400}keepPlaced\(\);/);
    expect(script).toMatch(/if \(!landed\(\)\) placeChecked\(\);\s*sendRect\(\);/);
    // Un style déjà noté n'est pas noté deux fois : la valeur rendue au carrousel est la dernière écrite par Instagram.
    expect(script).toContain("else if (!(value === styles[name] && priority === \"important\")) { known.value = value; known.priority = priority; }");
    // Plus de blanc entre deux photos : la copie (un canevas, jamais une image ni une vidéo) avant de rendre sa place à
    // l'élément, retirée une fois le suivant calé.
    expect(script).toMatch(/raiseGhost\(\);\s*undo\("media"\);/);
    expect(script).toContain('var copy = doc.createElement("canvas");');
    expect(script).toContain("setTimeout(dropCopies, S.ghostMs);");
    expect(script.match(/dropCopies\(\);\s*return send\("error", "item_lost"\);/g)).toHaveLength(2);
  });
});

describe("amorçage muet sous le voile : lecture d'une image, pause, saut à l'instant demandé", () => {
  it("permis : son coupé, play(), pause à la première image affichée, saut à 3,2 → frame (exact) puis primed", async () => {
    const frame = page();
    frame.command("adopt", 3.2);
    await vi.advanceTimersByTimeAsync(400);
    const video = frame.video!;
    expect(video.muted).toBe(true);
    expect(video.playCalls).toBe(1);
    expect(video.pauseCalls).toBe(1);
    const log = frame.env.log;
    expect(log.indexOf("pause")).toBeGreaterThan(log.indexOf("play"));
    expect(log.indexOf("seek:3.2")).toBeGreaterThan(log.indexOf("pause"));
    expect(frame.all("frame")).toEqual([{ time: 3.2, target: 3.2, exact: true, queued: false }]);
    expect(frame.last("primed")).toEqual({ time: 3.2 });
    expect(frame.types().indexOf("primed")).toBeGreaterThan(frame.types().indexOf("frame"));
    // Après l'amorçage : jamais « playing » annoncé (lecture non demandée par l'app).
    expect(frame.all("state")).not.toContain("playing");
  });

  it("sans requestVideoFrameCallback : la première image par « timeupdate », la confirmation après un court délai (exact: faux)", async () => {
    const frame = page({ noFrameCallback: true });
    frame.command("adopt", 2);
    await vi.advanceTimersByTimeAsync(600);
    expect(frame.all("frame")).toEqual([{ time: 2, target: 2, exact: false, queued: false }]);
    expect(frame.last("primed")).toEqual({ time: 2 });
  });

  it("lecture refusée (mode Économie d'énergie) → prime_rejected, plus aucun play() ; le toucher du bouclier fait l'amorçage dans ce toucher", async () => {
    const frame = page({ playRefused: true, allowInTap: true });
    frame.command("adopt", 1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(frame.all("error")).toEqual(["prime_rejected"]);
    expect(frame.video!.playCalls).toBe(1);
    expect(frame.types()).not.toContain("primed");
    expect(frame.tap()).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(frame.video!.playCalls).toBe(2);
    expect(frame.last("primed")).toEqual({ time: 1 });
    expect(frame.types()).not.toContain("tap");
  });

  it("refusé : play, pause et saut avant la fin de l'amorçage ne lancent rien (le saut devient l'instant d'amorçage)", async () => {
    const frame = page({ playRefused: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    frame.command("play");
    frame.command("seek", 4);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(frame.video!.playCalls).toBe(1);
    expect(frame.env.log.filter((entry) => entry.startsWith("seek:"))).toEqual([]);
  });
});

describe("les sauts : jamais sans données, un seul à la fois, le dernier gagne, confirmés par l'image", () => {
  it("refusé : aucun saut tant que readyState < 2 ; permis : il part à « loadeddata »", async () => {
    const frame = page({ holdData: true });
    frame.command("adopt", 2.5);
    await vi.advanceTimersByTimeAsync(400);
    expect(frame.env.log.filter((entry) => entry.startsWith("seek:"))).toEqual([]);
    frame.video!.readyState = 2;
    frame.video!.dispatch("loadeddata");
    await vi.advanceTimersByTimeAsync(400);
    expect(frame.env.log.filter((entry) => entry.startsWith("seek:"))).toEqual(["seek:2.5"]);
    expect(frame.last("primed")).toEqual({ time: 2.5 });
  });

  it("le dernier gagne : 1, 2, 3 demandés pendant le premier saut → 1 puis 3 seulement ; 2 n'est jamais appliqué", async () => {
    const frame = await primedPage();
    frame.command("seek", 1);
    frame.command("seek", 2);
    frame.command("seek", 3);
    await vi.advanceTimersByTimeAsync(400);
    expect(frame.video!.seeksApplied.slice(1)).toEqual([1, 3]);
    expect(frame.all("frame").slice(1)).toEqual([
      { time: 1, target: 1, exact: true, queued: true },
      { time: 3, target: 3, exact: true, queued: false },
    ]);
  });

  it("borné à [0, durée] ; refusé : une chaîne, NaN, l'infini", async () => {
    const frame = await primedPage();
    for (const bad of ["3", Number.NaN, Number.POSITIVE_INFINITY, null]) frame.command("seek", bad);
    frame.command("seek", 99);
    await vi.advanceTimersByTimeAsync(200);
    frame.command("seek", -3);
    await vi.advanceTimersByTimeAsync(200);
    expect(frame.video!.seeksApplied.slice(1)).toEqual([14, 0]);
  });

  it("garde de 800 ms : saut sans « seeked » (WebKit sans données) → une relance muette d'une image, puis le même saut, confirmé", async () => {
    const frame = page({ seekNeedsPlay: true, playRefused: false });
    // Amorçage sans lecture réelle : la première image n'arrive jamais (lecture « vide »), le saut reste bloqué.
    frame.video!.played = false;
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(400);
    expect(frame.last("primed")).toEqual({ time: 0 });
    // Le saut suivant est bloqué tant qu'aucune lecture n'a eu lieu depuis : on simule le cas.
    frame.video!.played = false;
    frame.video!.muted = false;
    await vi.advanceTimersByTimeAsync(10);
    frame.command("seek", 6);
    await vi.advanceTimersByTimeAsync(S.seekGuardMs - 50);
    expect(frame.video!.seeksApplied.slice(1)).toEqual([]);
    const playsBefore = frame.video!.playCalls;
    await vi.advanceTimersByTimeAsync(600);
    // La relance : une lecture son coupé, la pause, le son rendu, puis le même saut.
    expect(frame.video!.playCalls).toBe(playsBefore + 1);
    expect(frame.video!.muted).toBe(false);
    expect(frame.video!.seeksApplied.slice(1)).toEqual([6]);
    expect(frame.all("frame").at(-1)).toEqual({ time: 6, target: 6, exact: true, queued: false });
    expect(frame.all("error")).toEqual([]);
  });

  it("deuxième échec → seek_stuck (l'app dit « Image en chargement… ») ; une image arrivée plus tard est encore confirmée", async () => {
    const frame = await primedPage();
    frame.video!.opts.seekNeverEnds = true;
    frame.command("seek", 5);
    await vi.advanceTimersByTimeAsync(S.seekGuardMs * 2 + 2_000);
    expect(frame.all("error")).toEqual(["seek_stuck"]);
    frame.video!.opts.seekNeverEnds = false;
    frame.video!.currentTime = 5;
    await vi.advanceTimersByTimeAsync(400);
    expect(frame.all("frame").at(-1)).toEqual({ time: 5, target: 5, exact: true, queued: false });
  });

  it("requestVideoFrameCallback muet après un saut en pause : confirmé quand même après le court délai (exact: faux), jamais bloqué", async () => {
    const frame = await primedPage({ frameCallbackSilentWhenPaused: true });
    frame.command("seek", 4);
    await vi.advanceTimersByTimeAsync(S.frameGraceMs + 100);
    expect(frame.all("frame").at(-1)).toEqual({ time: 4, target: 4, exact: false, queued: false });
  });
});

describe("lecture, pause, son : seulement sur nos commandes", () => {
  it("permis : play → playing ; pause → paused puis l'image de la pause (target nul) ; son coupé et rendu", async () => {
    const frame = await primedPage();
    frame.command("unmute");
    frame.command("play");
    await vi.advanceTimersByTimeAsync(100);
    expect(frame.all("state").at(-1)).toBe("playing");
    expect(frame.video!.muted).toBe(false);
    frame.command("pause");
    await vi.advanceTimersByTimeAsync(400);
    expect(frame.all("state").at(-1)).toBe("paused");
    expect(frame.all("frame").at(-1)).toMatchObject({ target: null, queued: false });
    frame.command("mute");
    expect(frame.video!.muted).toBe(true);
  });

  it("carrousel : Instagram qui recoupe le son rendu (vraie page, 9 décembre) → le son demandé reste ; « mute » coupe encore", async () => {
    const frame = await primedPage();
    const video = frame.video!;
    // Le lecteur d'Instagram des carrousels : toute vidéo rendue sonore est aussitôt recoupée.
    video.addEventListener("volumechange", () => {
      if (!video.muted) video.muted = true;
    });
    frame.command("unmute");
    await vi.advanceTimersByTimeAsync(50);
    expect(video.muted).toBe(false);
    expect(frame.all("muted").at(-1)).toBe(false);
    frame.command("mute");
    await vi.advanceTimersByTimeAsync(50);
    expect(video.muted).toBe(true);
    expect(frame.all("muted").at(-1)).toBe(true);
  });

  it("son non demandé : les coupures d'Instagram passent (rien n'est retenu hors du son demandé)", async () => {
    const frame = await primedPage();
    const video = frame.video!;
    frame.command("mute");
    await vi.advanceTimersByTimeAsync(50);
    video.muted = false;
    video.muted = true;
    expect(video.muted).toBe(true);
  });

  it("refusé : Instagram qui relance la vidéo de lui-même après l'adoption → remise en pause", async () => {
    const frame = await primedPage();
    const pauses = frame.video!.pauseCalls;
    frame.video!.dispatch("play");
    expect(frame.video!.pauseCalls).toBe(pauses + 1);
  });

  it("lecture refusée avec le son → son coupé puis second essai ; refusée encore → play_rejected ; le toucher la lance", async () => {
    const frame = await primedPage();
    frame.video!.opts.playRefused = true;
    frame.video!.opts.allowInTap = true;
    frame.command("unmute");
    frame.command("play");
    await vi.advanceTimersByTimeAsync(100);
    expect(frame.all("error")).toEqual(["play_rejected"]);
    expect(frame.video!.muted).toBe(true);
    const plays = frame.video!.playCalls;
    frame.tap();
    await vi.advanceTimersByTimeAsync(100);
    expect(frame.video!.playCalls).toBe(plays + 1);
    expect(frame.all("state").at(-1)).toBe("playing");
  });

  it("toucher le bouclier sans refus en cours → « tap » (l'app décide), aucune lecture lancée par le script", async () => {
    const frame = await primedPage();
    const plays = frame.video!.playCalls;
    expect(frame.tap()).toBe(true);
    expect(frame.last("tap")).toBeNull();
    expect(frame.video!.playCalls).toBe(plays);
  });

  it("vidéo retirée de la page après l'adoption → video_lost ; tant qu'elle est là, rien", async () => {
    const frame = await primedPage();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(frame.all("error")).toEqual([]);
    frame.video!.removed = true;
    await vi.advanceTimersByTimeAsync(600);
    expect(frame.all("error")).toEqual(["video_lost"]);
  });
});

describe("les oui/non relus dans la page (filet) : jamais une adresse, jamais un texte de la page", () => {
  const flagsOf = (block: Record<string, unknown> | null, extra: PageOptions = {}) => {
    const frame = page({ block, ...extra });
    return frame.last("flags");
  };

  it("vidéo avec fichier → lisible (sorte, 1 élément, format, durée, son) ; son coupé par Instagram → muted", () => {
    expect(flagsOf(reelBlock())).toEqual({ playable: true, kind: "video", items: 1, itemKinds: ["video"], aspect: 0.5625, durationSeconds: 14.2, lockedItems: [], muted: false });
    expect(flagsOf(reelBlock({ clips_music_attribution_info: { uses_original_audio: false, should_mute_audio: true } }))).toMatchObject({ playable: true, muted: true });
  });

  it("sans fichier : musique du catalogue → music_locked ; autre cas → no_video_url ; droits → copyright_blocked", () => {
    expect(flagsOf(reelBlock({ video_url: null, clips_music_attribution_info: { uses_original_audio: false } }))).toEqual({ playable: false, reason: "music_locked" });
    expect(flagsOf(reelBlock({ video_url: "" }))).toEqual({ playable: false, reason: "no_video_url" });
    expect(flagsOf(reelBlock({}, { copyright_blocked: true }))).toEqual({ playable: false, reason: "copyright_blocked" });
  });

  it("carrousel : une vidéo verrouillée → lisible « mixed », lockedItems ; tout verrouillé → no_video_url ; photos seules → « photos »", () => {
    expect(flagsOf(carouselBlock([{ video: false }, { video: true, file: false }, { video: false }]), { carousel: true })).toEqual({
      playable: true,
      kind: "mixed",
      items: 3,
      itemKinds: ["photo", "video", "photo"],
      aspect: 0.8,
      durationSeconds: null,
      lockedItems: [1],
      muted: false,
    });
    expect(flagsOf(carouselBlock([{ video: true, file: false }, { video: true, file: false }]))).toEqual({ playable: false, reason: "no_video_url" });
    expect(flagsOf(carouselBlock([{ video: false }, { video: false }]))).toMatchObject({ playable: true, kind: "photos", items: 2 });
  });

  it("aucun bloc lisible → page_changed, seulement au chargement complet (pas pendant la lecture de la page)", () => {
    const loading = page({ block: null, readyState: "loading" });
    expect(loading.types()).not.toContain("flags");
    loading.fireDocument("DOMContentLoaded");
    expect(loading.types()).not.toContain("flags");
    loading.fireWindow("load");
    expect(loading.last("flags")).toEqual({ playable: "unknown", reason: "page_changed" });
  });

  it("refusé : aucune adresse, ni le compte, ni la légende, ni la musique dans ce que le script envoie (hors l'en-tête vérifié)", async () => {
    const frame = await primedPage();
    frame.command("seek", 3);
    await vi.advanceTimersByTimeAsync(400);
    const everything = JSON.stringify(frame.sent().filter((message) => message.type !== "author"));
    for (const forbidden of ["http", "fichiers.exemple", "signature", HANDLE, CAPTION, "Artiste", "Titre"]) expect(everything, forbidden).not.toContain(forbidden);
  });
});

describe("vidéo absente de la page (filet du build 6, raccourci à 1 s)", () => {
  it("permis : page chargée, aucune balise vidéo 1 s plus tard → no_video, une fois", async () => {
    const frame = page({ noVideo: true, block: reelBlock({ video_url: null }) });
    await vi.advanceTimersByTimeAsync(S.noVideoMs - 10);
    expect(frame.all("error")).toEqual([]);
    await vi.advanceTimersByTimeAsync(20);
    expect(frame.all("error")).toEqual(["no_video"]);
  });

  it("une seule photo, page sans bloc de la publication (vraies pages, 9 décembre) → oui/non « photos, 1 élément », adoptée ; sans photo → no_video", async () => {
    const frame = page({ singlePhoto: true, block: null });
    expect(frame.all("flags")).toEqual([{ playable: "unknown", reason: "page_changed" }]);
    await vi.advanceTimersByTimeAsync(S.noVideoMs + 10);
    expect(frame.all("error")).toEqual([]);
    expect(frame.last("flags")).toEqual({ playable: true, kind: "photos", items: 1, itemKinds: ["photo"], aspect: 0.8, durationSeconds: null, lockedItems: [], muted: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
    expect(frame.images[1]!.style.props.position?.value).toBe("fixed");
    const blank = page({ noVideo: true, block: null });
    await vi.advanceTimersByTimeAsync(S.noVideoMs + 10);
    expect(blank.all("error")).toEqual(["no_video"]);
  });

  it("refusé : une publication de photos (aucune vidéo attendue), ou une vidéo présente → jamais no_video", async () => {
    const photos = page({ noVideo: true, block: carouselBlock([{ video: false }, { video: false }]) });
    const withVideo = page();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(photos.all("error")).toEqual([]);
    expect(withVideo.all("error")).toEqual([]);
  });
});

describe("carrousel : les flèches d'Instagram, trouvées par leur position, pressées par le script (toucher simulé)", () => {
  it("publication qui commence par une photo : adoptée sans lecture ; item 1 → la flèche « suivant » pressée, la vidéo amorcée", async () => {
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
    expect(frame.images[1]!.style.props.position?.value).toBe("fixed");
    expect(frame.video!.playCalls).toBe(0);
    frame.command("item", 1);
    await vi.advanceTimersByTimeAsync(S.settleMs + 500);
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual(["click:suivant"]);
    expect(frame.shownSlide).toBe(1);
    expect(frame.last("item")).toEqual({ index: 1, media: "video" });
    // La photo d'avant rendue au carrousel ; la vidéo posée sous l'en-tête et amorcée à 0.
    expect(frame.images[1]!.style.props.position).toBeUndefined();
    expect(frame.video!.style.props.position?.value).toBe("fixed");
    expect(frame.last("primed")).toEqual({ time: 0 });
  });

  it("photo pas encore chargée (réseau lent) : l'adoption attend son image, puis se fait seule — au chargement de l'image, ou à la recherche suivante", async () => {
    const loaded = (frame: ReturnType<typeof page>) => {
      const photo = frame.images[1] as FakeElement & { naturalWidth: number; naturalHeight: number };
      photo.naturalWidth = 1080;
      photo.naturalHeight = 1350;
      return photo;
    };
    const frame = page({ carousel: true, photoPending: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(1_000);
    // Refusé : rien n'est adopté ni caché tant que la photo n'a pas d'image.
    expect(frame.types()).not.toContain("adopted");
    expect(frame.root.style.props).toEqual({});
    frame.fireDocument("load", { target: loaded(frame) });
    await vi.advanceTimersByTimeAsync(60);
    expect(frame.types().filter((type) => type === "adopted")).toHaveLength(1);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
    expect(frame.images[1]!.style.props.position?.value).toBe("fixed");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(frame.types().filter((type) => type === "adopted")).toHaveLength(1);
    // Sans événement de chargement : la recherche suivante (toutes les 300 ms) adopte la photo.
    const other = page({ carousel: true, photoPending: true });
    other.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(400);
    expect(other.types()).not.toContain("adopted");
    loaded(other);
    await vi.advanceTimersByTimeAsync(S.lookEveryMs);
    expect(other.types()).toContain("adopted");
    expect(other.last("item")).toEqual({ index: 0, media: "photo" });
  });

  it("retour en arrière : la flèche « précédent » ; jamais le bouton de l'en-tête (hors de la photo)", async () => {
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    frame.command("item", 2);
    await vi.advanceTimersByTimeAsync((S.settleMs + 100) * 2);
    expect(frame.last("item")).toEqual({ index: 2, media: "photo" });
    frame.command("item", 0);
    await vi.advanceTimersByTimeAsync((S.settleMs + 100) * 2);
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual(["click:suivant", "click:suivant", "click:precedent", "click:precedent"]);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
  });

  it("build 10, vrai réseau (« des blancs entre chaque photo ») : la photo d'arrivée pas encore chargée 0,45 s après la flèche est ATTENDUE, jamais « perdue » ; elle est annoncée dès qu'elle est là", async () => {
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    const arrival = frame.images[2] as FakeElement & { naturalWidth: number; naturalHeight: number };
    arrival.naturalWidth = 0;
    arrival.naturalHeight = 0;
    frame.command("item", 2);
    await vi.advanceTimersByTimeAsync((S.settleMs + 100) * 2 + 3_000);
    // Les deux flèches ont été pressées (la vidéo traversée en chemin n'est pas attendue) ; la photo d'arrivée n'a pas
    // encore son image : ni erreur, ni annonce. Avant : « item_lost », et l'app retombait sur la carte d'Instagram.
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual(["click:suivant", "click:suivant"]);
    expect(frame.shownSlide).toBe(2);
    expect(frame.all("error")).toEqual([]);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
    arrival.naturalWidth = 1080;
    arrival.naturalHeight = 1350;
    await vi.advanceTimersByTimeAsync(S.itemPollMs + 10);
    expect(frame.last("item")).toEqual({ index: 2, media: "photo" });
    expect(arrival.style.props.position?.value).toBe("fixed");
    expect(frame.all("error")).toEqual([]);
  });

  it("build 10 : une photo qui n'arrive jamais (10 s) → « item_lost », le dernier recours (la carte d'Instagram telle quelle)", async () => {
    expect(S.itemWaitMs).toBe(10_000);
    expect(S.itemPollMs).toBe(30);
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    const arrival = frame.images[2] as FakeElement & { naturalWidth: number; naturalHeight: number };
    arrival.naturalWidth = 0;
    arrival.naturalHeight = 0;
    frame.command("item", 2);
    await vi.advanceTimersByTimeAsync(S.itemWaitMs - 500);
    expect(frame.all("error")).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(frame.all("error")).toEqual(["item_lost"]);
  });

  it("build 10 : Instagram remplace la balise de la photo montrée → la nouvelle est retrouvée et calée à sa place, sans erreur ; pas encore chargée, elle est attendue", async () => {
    expect(S.lostChecks).toBe(20);
    const frame = page({ singlePhoto: true, block: null });
    await vi.advanceTimersByTimeAsync(S.noVideoMs + 10);
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    const first = frame.images[1] as FakeElement & { naturalWidth: number; naturalHeight: number };
    expect(first.style.props.position?.value).toBe("fixed");
    // La balise est remplacée par une autre, au même endroit, dont l'image n'est pas encore arrivée.
    const fresh = new FakeElement(frame.env, "IMG", first.layout) as FakeElement & { naturalWidth: number; naturalHeight: number };
    fresh.naturalWidth = 0;
    fresh.naturalHeight = 0;
    first.parentElement!.append(fresh);
    first.removed = true;
    frame.images[1] = fresh;
    await vi.advanceTimersByTimeAsync(2_100);
    expect(frame.all("error")).toEqual([]);
    expect(fresh.style.props.position).toBeUndefined();
    fresh.naturalWidth = 1080;
    fresh.naturalHeight = 1350;
    await vi.advanceTimersByTimeAsync(600);
    expect(frame.all("error")).toEqual([]);
    expect(fresh.style.props.position?.value).toBe("fixed");
    // Une photo retirée pour de bon (rien ne la remplace) : « video_lost » après l'attente, pas avant.
    const gone = page({ singlePhoto: true, block: null });
    await vi.advanceTimersByTimeAsync(S.noVideoMs + 10);
    gone.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    (gone.images[1] as FakeElement).removed = true;
    gone.images.splice(1, 1);
    await vi.advanceTimersByTimeAsync(S.lostChecks * 500 - 600);
    expect(gone.all("error")).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_200);
    expect(gone.all("error")).toEqual(["video_lost"]);
  });

  it("retour du fondateur (« presque une seconde quand je tape un des points ») : la photo d'arrivée est annoncée dès la fin du glissement d'Instagram, plus après 0,45 s fixes", async () => {
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    frame.command("item", 2);
    // Deux flèches (la vidéo traversée, puis la photo) : bien moins que 2 × 0,45 s dans la fausse page, où rien ne glisse.
    await vi.advanceTimersByTimeAsync(4 * S.itemPollMs + 20);
    expect(frame.last("item")).toEqual({ index: 2, media: "photo" });
    expect(S.settleMs).toBe(450);
  });

  it("build 10, « je veux que ce soit instantané » : la photo demandée, déjà chargée, est montrée DÈS L'ORDRE par sa copie (annoncée tout de suite), pendant que le carrousel d'Instagram suit ; la photo elle-même la remplace à l'arrivée", async () => {
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    const before = frame.all("item").length;
    frame.command("item", 2);
    // Aucune minuterie écoulée : la copie est déjà posée sur tout le cadre, et l'app le sait.
    const copies = () => frame.body.children.filter((child) => (child as FakeElement & { __igCopy?: boolean }).__igCopy === true);
    const preview = copies().find((child) => child.style.props["z-index"]?.value === "2147483645");
    expect(preview).toBeDefined();
    expect(preview!.style.props.position?.value).toBe("fixed");
    expect(preview!.style.props["object-fit"]?.value).toBe("contain");
    expect(frame.all("item").slice(before)).toEqual([{ index: 2, media: "photo" }]);
    // Les deux flèches pressées d'un coup (le carrousel d'Instagram les suit).
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual(["click:suivant", "click:suivant"]);
    // Arrivée : la photo elle-même calée, les copies retirées un instant plus tard ; « item » n'est pas oublié.
    await vi.advanceTimersByTimeAsync(4 * S.itemPollMs + 20);
    expect(frame.images[2]!.style.props.position?.value).toBe("fixed");
    await vi.advanceTimersByTimeAsync(S.ghostMs + 10);
    expect(copies()).toEqual([]);
    expect(frame.last("item")).toEqual({ index: 2, media: "photo" });
    expect(frame.all("error")).toEqual([]);
  });

  it("build 10 : une photo demandée pendant un changement attend son tour (la dernière demandée gagne) au lieu d'être oubliée", async () => {
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    frame.command("item", 2);
    frame.command("item", 1);
    frame.command("item", 0);
    await vi.advanceTimersByTimeAsync(30 * S.itemPollMs);
    expect(frame.shownSlide).toBe(0);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual(["click:suivant", "click:suivant", "click:precedent", "click:precedent"]);
    expect(frame.all("error")).toEqual([]);
  });

  it("build 10, « charger ces photos-là directement » : une publication de photos est parcourue une fois en coulisse juste après l'ouverture (Instagram charge chaque photo), puis le carrousel revient à la première ; la copie de la première reste à l'écran", async () => {
    expect(S.warmUp).toBe(true);
    expect(S.warmAfterMs).toBe(700);
    expect(S.warmBackMs).toBe(2_500);
    expect(S.warmStepMs).toBe(70);
    const frame = page({ carousel: true, carouselPhotos: 4 });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(S.warmAfterMs + 10);
    // Le parcours a commencé : la copie de la première photo est à l'écran, la photo elle-même rendue au carrousel.
    const copies = () => frame.body.children.filter((child) => (child as FakeElement & { __igCopy?: boolean }).__igCopy === true);
    expect(copies()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3 * S.warmStepMs + 20 * S.itemPollMs);
    const clicks = frame.env.log.filter((entry) => entry.startsWith("click:"));
    expect(clicks).toEqual(["click:suivant", "click:suivant", "click:suivant", "click:precedent", "click:precedent", "click:precedent"]);
    expect(frame.shownSlide).toBe(0);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
    expect(frame.images[1]!.style.props.position?.value).toBe("fixed");
    await vi.advanceTimersByTimeAsync(S.ghostMs + 10);
    expect(copies()).toEqual([]);
    expect(frame.all("error")).toEqual([]);
    // Une seule fois.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toHaveLength(6);
  });

  it("build 10 : un point touché pendant le parcours l'interrompt ; la photo demandée part tout de suite, depuis la case où en est le carrousel", async () => {
    const frame = page({ carousel: true, carouselPhotos: 5 });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(S.warmAfterMs + S.warmStepMs + 10);
    frame.command("item", 3);
    await vi.advanceTimersByTimeAsync(30 * S.itemPollMs);
    expect(frame.shownSlide).toBe(3);
    expect(frame.last("item")).toEqual({ index: 3, media: "photo" });
    // Deux pas en coulisse, puis la photo 4 d'un coup (une flèche de plus) : jamais de retour à la première.
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual(["click:suivant", "click:suivant", "click:suivant"]);
    expect(frame.all("error")).toEqual([]);
  });

  it("build 10, « quand je défile vite, je ne vois pas les images qui défilent » : chaque photo demandée pendant un changement est montrée aussitôt (et annoncée) ; le carrousel ne rejoint que la dernière", async () => {
    const frame = page({ carousel: true, carouselPhotos: 6 });
    frame.command("adopt", 0);
    // Le parcours en coulisse fini (toutes les photos chargées).
    await vi.advanceTimersByTimeAsync(S.warmAfterMs + 5 * S.warmStepMs + 30 * S.itemPollMs + S.ghostMs);
    const before = frame.all("item").length;
    const shownCopy = () => frame.body.children.filter((child) => (child as FakeElement & { __igCopy?: boolean }).__igCopy === true && child.style.props["z-index"]?.value === "2147483645");
    frame.command("item", 1);
    expect(shownCopy()).toHaveLength(1);
    frame.command("item", 2);
    frame.command("item", 3);
    frame.command("item", 4);
    // Une seule copie à l'écran, celle de la dernière photo demandée ; chaque photo annoncée au passage.
    expect(shownCopy()).toHaveLength(1);
    expect(frame.all("item").slice(before)).toEqual([1, 2, 3, 4].map((index) => ({ index, media: "photo" })));
    await vi.advanceTimersByTimeAsync(30 * S.itemPollMs);
    expect(frame.shownSlide).toBe(4);
    expect(frame.last("item")).toEqual({ index: 4, media: "photo" });
    expect(frame.images[5]!.style.props.position?.value).toBe("fixed");
    // La photo 2 n'a jamais été calée devant la copie des suivantes.
    expect(frame.images[2]!.style.props.position).toBeUndefined();
    expect(frame.all("error")).toEqual([]);
  });

  it("build 10, enregistrement d'écran du fondateur (publication de DEUX photos : la deuxième ne s'affichait pas) : la liste du carrousel est celle aux cases côte à côte, pas un emballage intérieur qui a lui aussi deux enfants", async () => {
    const frame = page({ carousel: true, carouselPhotos: 2, wrapped: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
    frame.command("item", 1);
    // La copie de la deuxième photo aussitôt, puis la photo elle-même calée à l'arrivée.
    expect(frame.last("item")).toEqual({ index: 1, media: "photo" });
    await vi.advanceTimersByTimeAsync(20 * S.itemPollMs + S.ghostMs);
    expect(frame.shownSlide).toBe(1);
    expect(frame.images[2]!.style.props.position?.value).toBe("fixed");
    expect(frame.images[1]!.style.props.position).toBeUndefined();
    expect(frame.all("error")).toEqual([]);
  });

  it("build 10 : jamais de parcours en coulisse pour un carrousel qui contient une vidéo", async () => {
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual([]);
  });

  it("refusé : une flèche qui ne fait rien → l'élément ne change pas (item renvoie le même numéro) ; numéro hors liste → rien", async () => {
    const frame = page({ carousel: true, arrowsDead: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    frame.command("item", 1);
    await vi.advanceTimersByTimeAsync(S.settleMs + 200);
    expect(frame.last("item")).toEqual({ index: 0, media: "photo" });
    const clicks = frame.env.log.filter((entry) => entry.startsWith("click:")).length;
    for (const bad of [3, -1, 1.5, "1", 50]) frame.command("item", bad);
    await vi.advanceTimersByTimeAsync(S.settleMs + 200);
    expect(frame.env.log.filter((entry) => entry.startsWith("click:")).length).toBe(clicks);
  });
});

describe("build 11, croquis 20 (« Instagram mêlé en plein cadre », validé le 15 décembre 2026)", () => {
  const copies = (frame: ReturnType<typeof page>) => frame.body.children.filter((child) => (child as FakeElement & { __igCopy?: boolean }).__igCopy === true);
  /** Le cadre calé par l'app sur le format de la publication (4:5 : 358 × 447, lib/official-layout.ts). */
  const fitted = (frame: ReturnType<typeof page>) => {
    frame.env.innerWidth = 358;
    frame.env.innerHeight = 447;
    return frame;
  };

  it("permis : publication mêlée dans un cadre à son format → la photo, la vidéo et leurs copies remplissent le cadre (cover) ; le rectangle est tout le cadre", async () => {
    expect(S.fillTolerance).toBe(0.03);
    const frame = fitted(page({ carousel: true }));
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    expect(frame.images[1]!.style.props["object-fit"]).toEqual({ value: "cover", priority: "important" });
    expect(frame.last("rect")).toEqual({ header: 0, x: 0, y: 0, width: 358, height: 447, viewWidth: 358, viewHeight: 447 });
    frame.command("item", 1);
    // La copie de la photo d'avant (pendant le changement) remplit le cadre elle aussi.
    expect(copies(frame).every((copy) => copy.style.props["object-fit"]?.value === "cover")).toBe(true);
    await vi.advanceTimersByTimeAsync(S.settleMs + 500);
    expect(frame.last("item")).toEqual({ index: 1, media: "video" });
    expect(frame.video!.style.props["object-fit"]?.value).toBe("cover");
    expect(frame.all("error")).toEqual([]);
  });

  it("refusé : le cadre 9:16 (format inconnu de l'app), des photos seules, une vidéo seule → l'image entière (contain), comme avant", async () => {
    const tall = page({ carousel: true });
    tall.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    expect(tall.images[1]!.style.props["object-fit"]?.value).toBe("contain");
    const photos = fitted(page({ carousel: true, carouselPhotos: 3 }));
    photos.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    expect(photos.images[1]!.style.props["object-fit"]?.value).toBe("contain");
    const reel = await primedPage();
    expect(reel.video!.style.props["object-fit"]?.value).toBe("contain");
  });

  it("le cadre étiré par la page hôte juste après l'adoption (au format de la publication) : la photo passe à « cover », le rectangle suit", async () => {
    const frame = page({ carousel: true });
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(20);
    expect(frame.images[1]!.style.props["object-fit"]?.value).toBe("contain");
    fitted(frame).fireWindow("resize");
    expect(frame.images[1]!.style.props["object-fit"]?.value).toBe("cover");
    expect(frame.last("rect")).toEqual({ header: 0, x: 0, y: 0, width: 358, height: 447, viewWidth: 358, viewHeight: 447 });
  });

  it("la photo adoptée est toujours redessinée : sa copie posée, la photo rendue à sa place un instant puis recalée ; rien d'annoncé, aucune erreur", async () => {
    expect(S.repaintAfterMs).toBe(150);
    const frame = fitted(page({ carousel: true }));
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    const items = frame.all("item").length;
    const photo = frame.images[1]!;
    expect(photo.style.props.position?.value).toBe("fixed");
    await vi.advanceTimersByTimeAsync(S.repaintAfterMs - 100 + 10);
    // L'aller-retour d'un changement d'élément, sans toucher au carrousel : la copie à l'écran, la photo rendue.
    expect(copies(frame)).toHaveLength(1);
    expect(photo.style.props.position).toBeUndefined();
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(photo.style.props.position?.value).toBe("fixed");
    expect(photo.style.props["object-fit"]?.value).toBe("cover");
    await vi.advanceTimersByTimeAsync(S.ghostMs + 10);
    expect(copies(frame)).toEqual([]);
    expect(frame.all("item")).toHaveLength(items);
    expect(frame.all("error")).toEqual([]);
    // Une seule fois par adoption (pas de boucle) ; jamais de parcours en coulisse pour une publication mêlée.
    await vi.advanceTimersByTimeAsync(3_000);
    expect(copies(frame)).toEqual([]);
    expect(photo.style.props.position?.value).toBe("fixed");
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual([]);
  });

  it("un élément demandé pendant le redessin part juste après (la vidéo amorcée) ; une photo étirée plus tard est redessinée à nouveau", async () => {
    const frame = fitted(page({ carousel: true }));
    frame.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(S.repaintAfterMs + 10);
    expect(copies(frame)).toHaveLength(1);
    frame.command("item", 1);
    await vi.advanceTimersByTimeAsync(100 + S.settleMs + 500);
    expect(frame.env.log.filter((entry) => entry.startsWith("click:"))).toEqual(["click:suivant"]);
    expect(frame.last("item")).toEqual({ index: 1, media: "video" });
    expect(frame.last("primed")).toEqual({ time: 0 });
    expect(frame.all("error")).toEqual([]);
    // Retour à la photo, puis le cadre étiré : un nouveau redessin, ce délai après le dernier étirement.
    frame.command("item", 0);
    await vi.advanceTimersByTimeAsync(S.settleMs + 500 + S.repaintAfterMs + 100 + S.ghostMs);
    expect(copies(frame)).toEqual([]);
    frame.fireWindow("resize");
    await vi.advanceTimersByTimeAsync(S.repaintAfterMs + 10);
    expect(copies(frame)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(100 + S.ghostMs + 10);
    expect(copies(frame)).toEqual([]);
    expect(frame.images[1]!.style.props.position?.value).toBe("fixed");
    expect(frame.all("error")).toEqual([]);
  });

  it("refusé : une vidéo adoptée n'est pas redessinée (elle se peint à chaque image) ; une photo retirée de la page non plus (le recalage de la demi-seconde s'en charge)", async () => {
    const reel = await primedPage();
    await vi.advanceTimersByTimeAsync(S.repaintAfterMs + 200);
    expect(copies(reel)).toEqual([]);
    const single = page({ singlePhoto: true, block: null });
    await vi.advanceTimersByTimeAsync(S.noVideoMs + 10);
    single.command("adopt", 0);
    await vi.advanceTimersByTimeAsync(100);
    (single.images[1] as FakeElement).removed = true;
    await vi.advanceTimersByTimeAsync(S.repaintAfterMs);
    expect(copies(single)).toEqual([]);
  });
});

describe("protocole : messages relayés et lus par l'app (liste fermée)", () => {
  it("chaque message du script est dans la liste du relais ; chaque erreur est lue", () => {
    for (const type of IG_PILOT_MESSAGES) expect(INSTAGRAM_FRAME_MESSAGES as readonly string[]).toContain(type);
    for (const code of IG_PILOT_ERRORS) expect(parseIgPilotMessage("error", code)).toEqual({ kind: "igTrouble", code });
  });

  it("lus par parseHostMessage (permis) ; refusé : nombres absurdes, chaînes, champs en trop ignorés, sortes inconnues", () => {
    const wrap = (type: string, value: unknown) => JSON.stringify({ source: "spotto-player", kind: "ig", type, value });
    expect(parseHostMessage(wrap("primed", { time: 3.2 }))).toEqual({ kind: "igPrimed", time: 3.2 });
    expect(parseHostMessage(wrap("frame", { time: 1, target: null, exact: false, queued: false }))).toEqual({ kind: "igFrame", time: 1, target: null, exact: false, queued: false });
    expect(parseHostMessage(wrap("item", { index: 2, media: "video" }))).toEqual({ kind: "igItem", index: 2, media: "video" });
    expect(parseHostMessage(wrap("rect", { header: 52, x: 14.28, y: 52, width: 287.44, height: 511, viewWidth: 316, viewHeight: 563 }))).toEqual({
      kind: "igRect",
      header: 52,
      rect: { x: 14.28, y: 52, width: 287.44, height: 511 },
      view: { width: 316, height: 563 },
    });
    expect(parseHostMessage(wrap("error", "seek_stuck"))).toEqual({ kind: "igTrouble", code: "seek_stuck" });
    expect(parseHostMessage(wrap("error", "play_rejected"))).toEqual({ kind: "igError", code: "play_rejected" });
    for (const [type, value] of [
      ["primed", { time: -1 }],
      ["primed", { time: "3" }],
      ["frame", { time: 1, target: 1, exact: "oui", queued: false }],
      ["item", { index: 1.5, media: "video" }],
      ["item", { index: 1, media: "son" }],
      ["item", { index: 25, media: "photo" }],
      ["rect", { header: 52, x: 0, y: 0, width: 0, height: 10, viewWidth: 1, viewHeight: 1 }],
      ["error", "eval"],
      ["flags", { playable: true, kind: "video", items: 1, itemKinds: ["video"], aspect: null, durationSeconds: null, lockedItems: [], muted: "non" }],
      ["flags", { playable: true, kind: "video", items: 2, itemKinds: ["video"], aspect: null, durationSeconds: null, lockedItems: [], muted: false }],
      ["flags", { playable: false, reason: "login_wall" }],
      ["flags", { playable: true, kind: "film", items: 1, itemKinds: ["video"], aspect: null, durationSeconds: null, lockedItems: [], muted: false }],
      ["inconnu", {}],
    ] as const) {
      expect(parseHostMessage(wrap(type, value)), `${type} ${JSON.stringify(value)}`).toBeNull();
    }
  });

  it("les oui/non lus par l'app ne gardent que nos champs (jamais une chaîne de la page)", () => {
    const parsed = parseIgPilotMessage("flags", {
      playable: true,
      kind: "video",
      items: 1,
      itemKinds: ["video"],
      aspect: 0.5625,
      durationSeconds: 14,
      lockedItems: [],
      muted: false,
      video_url: MEDIA_URL,
      username: HANDLE,
    });
    expect(parsed).toEqual({ kind: "igFlags", flags: { playable: true, kind: "video", items: 1, itemKinds: ["video"], aspect: 0.5625, durationSeconds: 14, lockedItems: [], muted: false } });
  });
});

describe("le source du script", () => {
  const source = readFileSync(join(__dirname, "../src/lib/instagram-frame-script.ts"), "utf8");
  const script = instagramPilotScript(HOST)!;

  it("refusé : lire l'adresse de la vidéo, preload = « auto », un appel réseau, un hôte de fichiers, eval", () => {
    for (const forbidden of ["currentSrc", ".src", 'preload = "auto"', "preload='auto'", "fetch(", "XMLHttpRequest", "sendBeacon", "eval(", "innerHTML", "cdninstagram", "fbcdn", '"*"']) {
      expect(script, forbidden).not.toContain(forbidden);
    }
    // Les adresses écrites dans le script : seulement l'origine d'Instagram et notre page hôte.
    expect([...script.matchAll(/https?:\/\/[^"\s]+/g)].map((match) => match[0]).sort()).toEqual(["https://spotto.example", "https://www.instagram.com"]);
  });

  it("permis : syntaxe valide ; réglages et origine remplacés ; « video_url » lu seulement pour savoir s'il existe", () => {
    expect(() => new Function(script)).not.toThrow();
    expect(script).not.toContain("__HOST_ORIGIN__");
    expect(script).not.toContain("__SETTINGS__");
    expect(script).toContain(`var S = ${JSON.stringify(IG_PILOT_SETTINGS)};`);
    expect(script.match(/\bnode\.video_url\b/g)).toHaveLength(2);
    expect(script.match(/\bvideo_url\b/g)).toHaveLength(2);
    expect(script).toContain('return typeof node.video_url === "string" && node.video_url !== "";');
  });

  it("le toucher simulé est un clic programmé, dit en clair dans le code", () => {
    expect(script.match(/\.click\(\)/g)).toHaveLength(1);
    expect(source).toContain("c'est un toucher simulé");
  });
});
