// Build 9, lot 2 (« l'image cherchée ») : le SECOURS du redessin, décidé par
// le fondateur le 8 décembre 2026 (« redessin puis script »). Un petit script
// de l'app, donné à la vue web du lecteur (react-native-webview,
// injectedJavaScriptForMainFrameOnly à faux : il tourne dans tous les cadres,
// notre page hôte comprise), copie l'image arrêtée de la vidéo dans un canevas
// posé exactement sur elle, le temps d'un instantané (takeSnapshot voit un
// canevas, alors qu'il ne voit pas la couche vidéo : SCR/retours8/etude/
// capture.md § 5.5). Puis le canevas est retiré.
//
// Ce qu'il ne fait JAMAIS : relire un pixel (ni getImageData, ni toDataURL,
// ni toBlob), recharger ou redemander la vidéo, lancer la lecture, toucher à
// autre chose que son propre canevas, envoyer quoi que ce soit ailleurs qu'à
// notre page hôte. Un canevas « sali » par une vidéo d'un autre site (étude
// TikTok, § 4.4) s'AFFICHE normalement : seule sa relecture est interdite par
// le navigateur, et ce script ne relit rien. Si l'image n'apparaît pas dans
// l'instantané pour une autre raison, les contrôles de l'app (image noire,
// fond flou : player-snapshot.ts) la refusent et l'app passe à la suite
// (capture d'écran faite par la personne).
//
// Périmètre : dans un cadre, il ne fait rien hors des origines de TikTok et
// d'Instagram, ni si son parent direct n'est pas notre page hôte
// (location.ancestorOrigins). Dans la page hôte, il relaie seulement : les
// commandes de l'app (MessageEvent sans source, comme les relais de
// player-host-page.ts) vers ces cadres, à leur origine exacte ; leurs réponses
// vers l'app. Les relais de TikTok et d'Instagram ignorent ces commandes
// (types absents de leurs listes fermées). Développement seulement (route
// dev/capture-essai) : une vidéo posée dans la page hôte elle-même est
// copiée sur place (essai « même origine » avec une mire).
//
// Imports relatifs : fichier testé par vitest (tests/player-capture.test.ts,
// script exécuté dans un faux `window`).

/** Marque des commandes et des réponses du canevas, entre l'app, la page hôte et le cadre du lecteur. */
export const CANVAS_MARK = "x-player-canvas";
/** Marque des réponses de la page hôte vers l'app (distincte de celle du lecteur, lib/player-host-page.ts). */
export const CANVAS_SOURCE = "player-capture";
/** Origines des cadres où le script peut agir (le lecteur officiel). */
export const CANVAS_FRAME_ORIGINS = ["https://www.tiktok.com", "https://www.instagram.com"] as const;
/** Durée au-delà de laquelle le canevas se retire seul, même sans la commande « release » (ms). */
export const CANVAS_HOLD_MS = 3000;
/** Plus grand côté du canevas, en pixels (au-delà, l'image finale est de toute façon ramenée à 1 600 px). */
export const CANVAS_MAX_EDGE = 2048;

/** Raisons d'un échec, en liste fermée (le cadre ne peut rien faire passer d'autre). */
export const CANVAS_FAILURES = ["no_frame", "no_video", "not_ready", "no_size", "no_context", "draw_failed", "misplaced", "unknown"] as const;
export type CanvasFailure = (typeof CANVAS_FAILURES)[number] | "timeout" | "superseded";

// Écrit en String.raw (les barres obliques inversées des expressions régulières restent telles quelles), ES5,
// tout sous try/catch, aucun élément supposé exister.
const CANVAS_FRAME_SCRIPT = String.raw`(function () {
  try {
    var HOST = __HOST_ORIGIN__;
    var FRAMES = __FRAME_ORIGINS__;
    var FAILURES = __FAILURES__;
    var MARK = "${CANVAS_MARK}";
    var SOURCE = "${CANVAS_SOURCE}";
    var HOLD_MS = ${CANVAS_HOLD_MS};
    var MAX_EDGE = ${CANVAS_MAX_EDGE};
    var isTop = window.top === window;
    if (isTop) {
      if (location.origin !== HOST) return;
    } else {
      if (FRAMES.indexOf(location.origin) < 0) return;
      var ancestors = location.ancestorOrigins;
      if (!ancestors || ancestors.length !== 1 || ancestors[0] !== HOST) return;
    }
    var held = null;
    var pending = null;
    var has = function (object, key) { return Object.prototype.hasOwnProperty.call(object, key); };
    var whole = function (value) { return typeof value === "number" && isFinite(value) && value >= 0 && value <= 1000000000 && Math.floor(value) === value; };
    var reasonOf = function (value) { return FAILURES.indexOf(value) >= 0 ? value : "unknown"; };
    var afterPaint = function (fn) {
      var done = false;
      var go = function () { if (!done) { done = true; fn(); } };
      try {
        if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(function () { window.requestAnimationFrame(go); });
      } catch (error) {}
      setTimeout(go, 120);
    };
    var release = function () {
      if (!held) return;
      try { if (held.timer !== null) clearTimeout(held.timer); } catch (error) {}
      try { if (held.canvas.parentNode) held.canvas.parentNode.removeChild(held.canvas); } catch (error) {}
      held = null;
    };
    // La vidéo la plus visible dans le cadre : dans un carrousel, les vidéos voisines ont la même taille mais sont
    // posées hors du cadre (vu sur la vraie page le 9 décembre : l'image était cherchée sur une voisine pas chargée).
    var largest = function () {
      var list = document.getElementsByTagName("video");
      var best = null;
      var bestArea = 0;
      var viewWidth = window.innerWidth || 0;
      var viewHeight = window.innerHeight || 0;
      for (var i = 0; i < list.length; i += 1) {
        var rect = list[i].getBoundingClientRect();
        var width = viewWidth > 0 ? Math.min(rect.left + rect.width, viewWidth) - Math.max(rect.left, 0) : rect.width;
        var height = viewHeight > 0 ? Math.min(rect.top + rect.height, viewHeight) - Math.max(rect.top, 0) : rect.height;
        var area = width > 0 && height > 0 ? width * height : 0;
        if (area > bestArea) { best = list[i]; bestArea = area; }
      }
      return best;
    };
    var offset = function (token, free) {
      var text = String(token || "");
      var value = parseFloat(text);
      if (!isFinite(value)) return free / 2;
      if (/%$/.test(text)) return free * value / 100;
      if (/px$/.test(text)) return value;
      return free / 2;
    };
    var placement = function (video, style, width, height) {
      var vw = video.videoWidth;
      var vh = video.videoHeight;
      var fit = style && style.objectFit ? String(style.objectFit) : "contain";
      if (fit === "fill") return { x: 0, y: 0, w: width, h: height };
      var contain = Math.min(width / vw, height / vh);
      var scale = fit === "cover" ? Math.max(width / vw, height / vh) : fit === "none" ? 1 : fit === "scale-down" ? Math.min(1, contain) : contain;
      var w = vw * scale;
      var h = vh * scale;
      var position = String(style && style.objectPosition ? style.objectPosition : "50% 50%").split(/\s+/);
      return { x: offset(position[0], width - w), y: offset(position[1] || position[0], height - h), w: w, h: h };
    };
    var freeze = function () {
      release();
      var video = largest();
      if (!video) return "no_video";
      if (!(video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0)) return "not_ready";
      var width = video.offsetWidth;
      var height = video.offsetHeight;
      if (!(width > 0 && height > 0) || !video.parentNode) return "no_size";
      var style = typeof window.getComputedStyle === "function" ? window.getComputedStyle(video) : null;
      var ratio = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      var k = Math.min(ratio, MAX_EDGE / Math.max(width, height));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * k));
      canvas.height = Math.max(1, Math.round(height * k));
      var context = canvas.getContext("2d");
      if (!context) return "no_context";
      var spot = placement(video, style, width, height);
      try {
        context.setTransform(k, 0, 0, k, 0, 0);
        context.drawImage(video, spot.x, spot.y, spot.w, spot.h);
      } catch (error) {
        return "draw_failed";
      }
      var box = video.getBoundingClientRect();
      var fixed = !video.offsetParent || video.offsetParent === document.body || (style && style.position === "fixed");
      var css = {
        position: fixed ? "fixed" : "absolute",
        left: (fixed ? box.left : video.offsetLeft) + "px",
        top: (fixed ? box.top : video.offsetTop) + "px",
        width: width + "px",
        height: height + "px",
        margin: "0",
        padding: "0",
        border: "0",
        transform: "none",
        opacity: "1",
        display: "block",
        visibility: "visible",
        "pointer-events": "none",
        "z-index": style && style.zIndex && style.zIndex !== "auto" ? String(style.zIndex) : "auto",
        "border-radius": style && style.borderRadius ? String(style.borderRadius) : "0"
      };
      for (var name in css) if (has(css, name)) canvas.style.setProperty(name, css[name], "important");
      canvas.setAttribute("aria-hidden", "true");
      video.parentNode.insertBefore(canvas, video.nextSibling);
      held = { canvas: canvas, timer: null };
      var placed = canvas.getBoundingClientRect();
      var dx = box.left - placed.left;
      var dy = box.top - placed.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        canvas.style.setProperty("left", (parseFloat(canvas.style.left) + dx) + "px", "important");
        canvas.style.setProperty("top", (parseFloat(canvas.style.top) + dy) + "px", "important");
        placed = canvas.getBoundingClientRect();
      }
      if (Math.abs(placed.left - box.left) > 1 || Math.abs(placed.top - box.top) > 1 || Math.abs(placed.width - box.width) > 1 || Math.abs(placed.height - box.height) > 1) {
        release();
        return "misplaced";
      }
      held.timer = setTimeout(release, HOLD_MS);
      return null;
    };
    var safeFreeze = function () {
      try { return freeze(); } catch (error) { release(); return "unknown"; }
    };
    var toApp = function (type, id, reason) {
      try {
        if (!window.ReactNativeWebView) return;
        window.ReactNativeWebView.postMessage(JSON.stringify({ source: SOURCE, kind: "canvas", type: type, id: id, reason: type === "failed" ? reasonOf(reason) : null }));
      } catch (error) {}
    };
    var frameOrigin = function (frame) {
      try { return new URL(frame.src, location.href).origin; } catch (error) { return null; }
    };
    var players = function () {
      var list = document.getElementsByTagName("iframe");
      var found = [];
      for (var i = 0; i < list.length; i += 1) {
        var origin = frameOrigin(list[i]);
        if (origin && FRAMES.indexOf(origin) >= 0 && list[i].contentWindow) found.push({ frame: list[i], origin: origin });
      }
      return found;
    };
    var fromPlayer = function (source, origin) {
      if (FRAMES.indexOf(origin) < 0) return false;
      var list = players();
      for (var i = 0; i < list.length; i += 1) if (list[i].frame.contentWindow === source && list[i].origin === origin) return true;
      return false;
    };
    var forward = function (type, id) {
      var list = players();
      for (var i = 0; i < list.length; i += 1) {
        var message = {};
        message[MARK] = 1;
        message.type = type;
        message.id = id;
        try { list[i].frame.contentWindow.postMessage(message, list[i].origin); } catch (error) {}
      }
      return list.length;
    };
    var onTop = function (event) {
      var data = event.data;
      if (event.source === null && typeof data === "string") {
        var command;
        try { command = JSON.parse(data); } catch (error) { return; }
        if (!command || typeof command !== "object" || command[MARK] !== 1 || !whole(command.id)) return;
        if (command.type === "release") {
          pending = null;
          release();
          forward("release", command.id);
          return;
        }
        if (command.type !== "freeze") return;
        if (largest()) {
          var here = safeFreeze();
          if (here) return toApp("failed", command.id, here);
          return afterPaint(function () { toApp("frozen", command.id, null); });
        }
        var count = forward("freeze", command.id);
        if (count === 0) return toApp("failed", command.id, "no_frame");
        pending = { id: command.id, expected: count, failures: 0 };
        return;
      }
      if (!fromPlayer(event.source, event.origin)) return;
      if (!data || typeof data !== "object" || data[MARK] !== 1 || !pending || data.id !== pending.id) return;
      if (data.type === "frozen") {
        pending = null;
        return toApp("frozen", data.id, null);
      }
      if (data.type !== "failed") return;
      pending.failures += 1;
      if (pending.failures < pending.expected) return;
      pending = null;
      toApp("failed", data.id, data.reason);
    };
    var onFrame = function (event) {
      if (event.source !== window.parent || event.origin !== HOST) return;
      var data = event.data;
      if (!data || typeof data !== "object" || data[MARK] !== 1 || !whole(data.id)) return;
      var answer = function (type, reason) {
        var message = {};
        message[MARK] = 1;
        message.type = type;
        message.id = data.id;
        message.reason = type === "failed" ? reasonOf(reason) : null;
        try { window.parent.postMessage(message, HOST); } catch (error) {}
      };
      if (data.type === "release") return release();
      if (data.type !== "freeze") return;
      var reason = safeFreeze();
      if (reason) return answer("failed", reason);
      afterPaint(function () { answer("frozen", null); });
    };
    window.addEventListener("message", function (event) {
      try {
        if (isTop) onTop(event);
        else onFrame(event);
      } catch (error) {}
    });
  } catch (error) {}
})();`;

/** Origine admise pour la page hôte écrite dans le script : « https://hôte » (ou http, en développement). Même
 * forme que pour le script d'Instagram (lib/player-host-page.ts). */
const HOST_ORIGIN_SHAPE = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/;

/** Le script du canevas, avec l'origine de notre page hôte (seule à pouvoir le commander, seule destinataire de
 * ses réponses). null : origine illisible → pas de script, et l'app passe directement à la suite. */
export function canvasFrameScript(origin: string | null): string | null {
  if (!origin || !HOST_ORIGIN_SHAPE.test(origin)) return null;
  return CANVAS_FRAME_SCRIPT.replace("__HOST_ORIGIN__", JSON.stringify(origin))
    .replace("__FRAME_ORIGINS__", JSON.stringify(CANVAS_FRAME_ORIGINS))
    .replace("__FAILURES__", JSON.stringify(CANVAS_FAILURES));
}

/** Plusieurs scripts de cadre dans une seule injection (par exemple celui d'Instagram, puis celui du canevas) :
 * chacun reste une fonction à part, qui ne voit rien des autres. undefined : aucun script. */
export function joinFrameScripts(...scripts: (string | null | undefined)[]): string | undefined {
  const present = scripts.filter((script): script is string => typeof script === "string" && script.length > 0);
  return present.length > 0 ? present.join("\n") : undefined;
}

/** Commande de l'app vers la page hôte (webRef.current.postMessage). */
export function canvasCommand(type: "freeze" | "release", id: number): string {
  return JSON.stringify({ [CANVAS_MARK]: 1, type, id });
}

export type CanvasReply = { type: "frozen"; id: number } | { type: "failed"; id: number; reason: CanvasFailure };

/** Réponse de la page hôte, lue dans un message de la vue web ; null : autre message (celui du lecteur, par exemple). */
export function parseCanvasReply(raw: string): CanvasReply | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  if (record.source !== CANVAS_SOURCE || record.kind !== "canvas") return null;
  const id = record.id;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 0) return null;
  if (record.type === "frozen") return { type: "frozen", id };
  if (record.type !== "failed") return null;
  const reason = (CANVAS_FAILURES as readonly string[]).includes(String(record.reason)) ? (record.reason as CanvasFailure) : "unknown";
  return { type: "failed", id, reason };
}

/** Le canal entre l'app et le script, côté app : une seule demande à la fois (la plus récente gagne). */
export interface CanvasChannel {
  /** Demande le canevas ; rend quand il est posé (et peint), ou la raison de l'échec (délai compris). */
  freeze(timeoutMs: number): Promise<{ ok: true } | { ok: false; reason: CanvasFailure }>;
  /** Retire le canevas (toujours appelé après l'instantané ; le script le retire seul après CANVAS_HOLD_MS). */
  release(): void;
  /** À appeler avec chaque message de la vue web (EmbeddedPlayer, captureChannel) : true s'il était pour le canal. */
  receive(raw: string): boolean;
}

interface Timers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

const DEFAULT_TIMERS: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Canal du canevas. `post` envoie une commande à la page hôte (webRef.current?.postMessage). */
export function createCanvasChannel(post: (message: string) => void, timers: Timers = DEFAULT_TIMERS): CanvasChannel {
  let nextId = 1;
  let lastId: number | null = null;
  let waiting: { id: number; done: (result: { ok: true } | { ok: false; reason: CanvasFailure }) => void; timer: unknown } | null = null;

  const settle = (result: { ok: true } | { ok: false; reason: CanvasFailure }) => {
    const current = waiting;
    if (!current) return;
    waiting = null;
    timers.clearTimeout(current.timer);
    current.done(result);
  };

  return {
    freeze(timeoutMs) {
      settle({ ok: false, reason: "superseded" });
      const id = nextId;
      nextId += 1;
      lastId = id;
      return new Promise((resolve) => {
        const timer = timers.setTimeout(() => {
          if (waiting?.id !== id) return;
          settle({ ok: false, reason: "timeout" });
          // Posé trop tard : retiré quand même.
          post(canvasCommand("release", id));
        }, timeoutMs);
        waiting = { id, done: resolve, timer };
        post(canvasCommand("freeze", id));
      });
    },
    release() {
      if (lastId === null) return;
      settle({ ok: false, reason: "superseded" });
      post(canvasCommand("release", lastId));
    },
    receive(raw) {
      const reply = parseCanvasReply(raw);
      if (!reply) return false;
      if (waiting && reply.id === waiting.id) settle(reply.type === "frozen" ? { ok: true } : { ok: false, reason: reply.reason });
      return true;
    },
  };
}
