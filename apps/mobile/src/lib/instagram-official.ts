// Build 9, lot « ig-pilotage » : la machine du lecteur Instagram piloté par
// nos commandes (le script de lib/instagram-frame-script.ts dans la carte
// officielle d'Instagram, l'en-tête d'Instagram gardé). Même forme que celle
// de TikTok (lot « TikTok officiel ») : igStep(état, événement) → nouvel état,
// commandes à envoyer à la page hôte, minuteries à poser ou à retirer.
// Aucune adresse, aucun appel réseau, aucun texte d'interface ici : l'écran
// (OfficialSpot, au lot de branchement) lit l'état et choisit ses textes.
// Logique pure, testée par vitest : imports relatifs.
import { igCommand, type IgFrameFlags, type IgRect } from "./instagram-frame-script";
import { PLAYER_STEP_SECONDS } from "./player-flags";
import { PLAYER_TIMINGS, type HostMessage } from "./player-state";

/** Amorçage : sans « primed » ce délai après « adopted » (ou après un changement d'élément), la carte d'Instagram
 * telle quelle (le script fait au pire : 1,5 s pour la première image, 0,8 s de garde, une relance, 0,8 s). */
export const IG_PRIME_TIMEOUT_MS = 6_000;

/** Relecture des retours du build 14. Après une pause, le script annonce l'image montrée en 0,25 s au plus. Sur un réseau
 * lent, une vidéo rejointe pendant qu'un saut bute ne l'annonçait plus jamais : passé ce délai, l'image est redemandée
 * (sinon la vidéo restait en pause sans que rien n'y soit entourable). */
export const IG_STILL_TIMEOUT_MS = 1_000;

export type IgPhase =
  /** Page hôte chargée : le script cherche la vidéo (ou lit qu'il s'agit de photos). */
  | "loading"
  /** « adopt » envoyé : le script met l'en-tête et la vidéo en page. */
  | "adopting"
  /** Amorçage muet sous le voile (lecture d'une image, pause, saut à l'instant d'ouverture). */
  | "priming"
  /** Lecture refusée à l'amorçage (mode Économie d'énergie) : « Touchez la vidéo pour la préparer » ; notre couche
   * se retire pour que le toucher arrive au bouclier du script. */
  | "needsTap"
  /** Prête : en pause ou en lecture, nos commandes. */
  | "ready"
  /** Repli : la carte d'Instagram telle quelle (script coupé, en échec, ou vidéo non lisible ici). */
  | "card";

export type IgCardReason =
  /** Interrupteur coupé ou origine illisible : aucun script. */
  | "script_off"
  /** La page d'Instagram est là, mais aucune vidéo n'y est prête 6 s après le chargement de la carte. */
  | "not_found"
  /** Notre script n'a jamais parlé (il envoie toujours ses oui/non une fois la page chargée) : page de connexion,
   * embed.js ou page sans réponse. Passager. */
  | "no_answer"
  /** Pas d'« adopted » 1,5 s après « adopt » (page d'Instagram qui résiste) ; 6 s pour une photo (le script attend
   * qu'elle soit chargée : elle vient d'un autre hôte, selon le réseau). */
  | "not_adopted"
  /** Amorçage jamais fini (saut bloqué, aucune image). */
  | "not_primed"
  /** Vidéo retirée de la page, erreur de la vidéo, élément du carrousel introuvable. */
  | "lost"
  /** Page chargée sans aucune vidéo (filet du script). */
  | "no_video"
  /** Les oui/non de la page disent que la vidéo ne se lit pas ici (filet du script). */
  | "not_playable";

export type IgTimer = "found" | "adopt" | "prime" | "still";

export interface IgState {
  phase: IgPhase;
  cardReason: IgCardReason | null;
  /** Le script est injecté dans la vue web (faux après un repli qui recharge la carte sans lui). */
  scripted: boolean;
  /** Instant d'ouverture demandé (0, ou l'instant gardé). */
  startAt: number;
  /** Ce que montre le cadre. */
  media: "video" | "photo" | null;
  duration: number | null;
  /** Taille de la vidéo, en pixels (« found »). */
  size: { width: number; height: number } | null;
  /** Hauteur de l'en-tête d'Instagram et rectangle de l'image affichée sous lui, en points de la vue web. */
  layout: { header: number; rect: IgRect } | null;
  playing: boolean;
  ended: boolean;
  muted: boolean;
  /** Le premier Lecture ouvre le son (l'amorçage l'a coupé). */
  unmuteOnPlay: boolean;
  /** Relecture des retours du build 14 : le membre a coupé le son lui-même. Chaque vidéo d'une publication se lit toute
   * seule : sans cela, la vidéo suivante repartait avec le son qu'il venait de couper. */
  silenced: boolean;
  /** L'instant de l'image MONTRÉE (jamais l'instant demandé). */
  shownTime: number | null;
  /** Le dernier saut demandé, base de ‹ › ; en pause, l'instant de l'image confirmée ; nul pendant la lecture tant
   * qu'aucun saut n'attend (‹ › partent alors de l'image montrée). */
  requested: number | null;
  /** Le dernier saut demandé dont l'image n'est pas encore arrivée, gardé même si une lecture part entre-temps : l'image
   * redemandée après une pause (« still ») est la sienne, jamais celle d'avant le saut. */
  aim: number | null;
  /** Un saut demandé n'a pas encore son image confirmée. */
  seeking: boolean;
  /** L'image montrée est confirmée et c'est celle du dernier saut demandé : on peut entourer et photographier. */
  frameReady: boolean;
  /** Saut toujours pas suivi après la relance : « Image en chargement… », on ne peut pas entourer. */
  loadingFrame: boolean;
  /** Lecture refusée : « prepare » (amorçage) ou « play » (lecture) attend un toucher dans la page. */
  needsTap: "prepare" | "play" | null;
  /** Les oui/non relus dans la page (filet). */
  flags: IgFrameFlags | null;
  author: string | null;
  /** L'élément montré d'un carrousel ; `count` connu par les oui/non. */
  item: { index: number; count: number | null };
  /** Une flèche du carrousel est en cours (« item » envoyé, pas encore de réponse) : aucune image n'est confirmée. */
  navigating: boolean;
  /** Retour du build 14 : les annonces de suite de l'élément montré depuis la dernière demande. Une photo rejointe est
   * annoncée deux fois par le script : par sa copie (aussitôt), puis une fois calée dans le carrousel ; entre les deux,
   * dans une publication mêlée, la vidéo d'avant se voit encore autour de la copie. 0 : aucune demande encore
   * (l'ouverture : le script annonce aussi la photo adoptée, une seule fois ; elle est déjà en place). */
  announced: number;
  /** La page dit que la vidéo se lit, mais ne l'a pas encore posée : on l'attend encore (IG_LATE_VIDEO_MS). */
  late: boolean;
  /** Un lien « /reel/ » ou « /tv/ » : jamais une photo seule. */
  reel: boolean;
}

export type IgEvent =
  | { type: "message"; message: HostMessage }
  | { type: "play" }
  | { type: "pause" }
  | { type: "toggle" }
  | { type: "seek"; seconds: number }
  | { type: "step"; direction: 1 | -1 }
  | { type: "mute"; muted: boolean }
  | { type: "goToItem"; index: number }
  | { type: "timer"; id: IgTimer };

export interface IgOutput {
  state: IgState;
  /** Commandes pour la page hôte, dans l'ordre (webRef.postMessage). */
  commands: string[];
  timers: { id: IgTimer; ms: number }[];
  clearTimers: IgTimer[];
  /** Repli après que le script a touché la page : recharger la vue web SANS script. */
  reload: boolean;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** « no_video » (une seconde après le chargement) alors que la page dit elle-même que la vidéo se lit : son lecteur est
 * parfois demandé à part, et arrive plus tard (vraies pages, 1er janvier 2027 : 3 ouvertures sur 19). Le script continue
 * de la chercher : on lui laisse ce délai de plus avant de rouvrir la page. */
export const IG_LATE_VIDEO_MS = 4_000;

export function igInitialState(input: { startAt?: number; scripted: boolean; reel?: boolean; silenced?: boolean }): IgState {
  return {
    phase: input.scripted ? "loading" : "card",
    cardReason: input.scripted ? null : "script_off",
    scripted: input.scripted,
    startAt: finite(input.startAt) && input.startAt > 0 ? input.startAt : 0,
    media: null,
    duration: null,
    size: null,
    layout: null,
    playing: false,
    ended: false,
    muted: true,
    // Le son coupé par le membre le reste dans un lecteur rouvert.
    unmuteOnPlay: input.silenced !== true,
    silenced: input.silenced === true,
    shownTime: null,
    requested: null,
    aim: null,
    seeking: false,
    frameReady: false,
    loadingFrame: false,
    needsTap: null,
    flags: null,
    author: null,
    item: { index: 0, count: null },
    navigating: false,
    announced: 0,
    late: false,
    reel: input.reel === true,
  };
}

/** Une photo d'une publication MÊLÉE vient d'être annoncée par sa seule copie : le carrousel n'est pas encore calé sur
 * elle, l'image de l'écran contient encore la vidéo d'avant (retour du fondateur sur le build 14 : « lorsque je reviens
 * à la première photo […] ce n'est pas la première photo »). Aucune image n'en est prise tant que cela dure. */
export function igArriving(state: Pick<IgState, "phase" | "media" | "announced">, mixed: boolean): boolean {
  return mixed && state.phase === "ready" && state.media === "photo" && state.announced === 1;
}

/** L'image montrée peut-elle être entourée (et photographiée) ? Seulement prête, en pause, image confirmée. */
export function igCanTrace(state: IgState): boolean {
  return state.phase === "ready" && !state.playing && state.frameReady && !state.loadingFrame;
}

/** Relecture finale du build 9 : le voile de l'écran est levé (la publication est prête, ou le doigt doit toucher la
 * page : refus de lecture, carte telle quelle). Pendant le chargement, l'adoption et l'amorçage, il reste posé. */
export function igRevealed(state: Pick<IgState, "phase">): boolean {
  return state.phase === "ready" || state.phase === "card" || state.phase === "needsTap";
}

/** Relecture finale du build 9 : nos couches couvrent la carte (doigt et VoiceOver tenus loin de la page), y compris
 * pendant le chargement, l'adoption et l'amorçage (sous le voile, avec la copie du moment spotté entourable tout de
 * suite). Faux SEULEMENT quand le doigt doit atteindre la page : refus de lecture (« needsTap ») et carte telle quelle. */
export function igLayersShown(state: Pick<IgState, "phase" | "needsTap">): boolean {
  return state.phase !== "card" && state.phase !== "needsTap" && state.needsTap === null;
}

/** Relecture finale du build 9 : la réponse du script à une flèche du carrousel (« item » reçu) libère « ‹ › » quel que
 * soit l'élément montré. Si le script est resté AVANT l'élément demandé alors que le nombre d'éléments est inconnu (la
 * flèche « suivant » d'Instagram manque : dernier élément, ou flèche introuvable), « › » s'éteint au-delà de lui. */
export function igForwardEndAfter(input: { requested: number; shown: number; count: number | null; forwardEnd: number | null }): number | null {
  if (input.count !== null || input.shown >= input.requested) return input.forwardEnd;
  return input.forwardEnd === null ? input.shown : Math.min(input.forwardEnd, input.shown);
}

/** « › » allumé : avant le dernier élément quand le nombre est connu ; sinon tant que la borne n'est pas atteinte. */
export function igCanGoForward(item: { index: number; count: number | null }, forwardEnd: number | null): boolean {
  if (item.count !== null) return item.index < item.count - 1;
  return forwardEnd === null || item.index < forwardEnd;
}

/** Après « adopted » ou un changement d'élément : TOUTES les phases dont le repli recharge la vue web. */
const TOUCHED: readonly IgPhase[] = ["adopting", "priming", "needsTap", "ready"];

export function igStep(state: IgState, event: IgEvent): IgOutput {
  const out: IgOutput = { state, commands: [], timers: [], clearTimers: [], reload: false };
  const set = (patch: Partial<IgState>) => {
    out.state = { ...out.state, ...patch };
  };
  const toCard = (reason: IgCardReason) => {
    if (out.state.phase === "card") return;
    out.reload = TOUCHED.includes(out.state.phase);
    out.clearTimers.push("found", "adopt", "prime");
    set({ phase: "card", cardReason: reason, scripted: out.reload ? false : out.state.scripted, playing: false, frameReady: false, loadingFrame: false, needsTap: null });
  };
  const adopt = (media: "video" | "photo", at: number) => {
    out.commands.push(igCommand("adopt", at));
    out.clearTimers.push("found");
    // Une photo est adoptée dès les oui/non (DOMContentLoaded), souvent avant d'être chargée : le script attend son
    // image, d'où le délai de la recherche de la vidéo (6 s) et non celui de l'adoption (1,5 s).
    out.timers.push({ id: "adopt", ms: media === "photo" ? PLAYER_TIMINGS.igFoundMs : PLAYER_TIMINGS.igAdoptMs });
    set({ phase: "adopting", media });
  };
  const s = out.state;
  const videoReady = s.phase === "ready" && s.media === "video";

  switch (event.type) {
    case "timer":
      if (event.id === "found" && s.phase === "loading") toCard(s.late ? "no_video" : s.flags === null ? "no_answer" : "not_found");
      else if (event.id === "adopt" && s.phase === "adopting") toCard("not_adopted");
      else if (event.id === "prime" && s.phase === "priming") toCard("not_primed");
      // L'image de la pause n'a pas été annoncée : elle est redemandée à l'instant montré, ou à celui du saut encore en
      // route (un saut l'annonce toujours).
      else if (event.id === "still" && videoReady && !s.playing && !s.seeking && !s.frameReady && !s.loadingFrame && !s.navigating && s.shownTime !== null)
        return igStep(state, { type: "seek", seconds: s.aim ?? s.shownTime });
      return out;

    case "play":
      if (!videoReady) return out;
      if (s.unmuteOnPlay) out.commands.push(igCommand("unMute"));
      out.commands.push(igCommand("play"));
      // `requested` remis à zéro : pendant la lecture, ‹ › partent de l'image montrée (« time »), pas du dernier saut.
      set({ playing: true, ended: false, requested: null, seeking: false, frameReady: false, loadingFrame: false, unmuteOnPlay: false, muted: s.unmuteOnPlay ? false : s.muted });
      return out;

    case "pause":
      if (!videoReady) return out;
      out.commands.push(igCommand("pause"));
      // Déjà en pause (app en retrait) : l'image montrée ne change pas, et le script n'en annoncera pas d'autre.
      set({ playing: false, frameReady: s.playing ? false : s.frameReady });
      if (s.playing) out.timers.push({ id: "still", ms: IG_STILL_TIMEOUT_MS });
      return out;

    case "toggle":
      return igStep(state, { type: s.playing ? "pause" : "play" });

    case "seek": {
      if (!videoReady || !finite(event.seconds)) return out;
      const max = s.duration ?? Number.POSITIVE_INFINITY;
      const seconds = Math.round(Math.min(Math.max(0, event.seconds), max) * 1000) / 1000;
      out.commands.push(igCommand("seekTo", seconds));
      set({ requested: seconds, aim: seconds, seeking: true, frameReady: false, loadingFrame: false, ended: false });
      return out;
    }

    case "step": {
      if (!videoReady) return out;
      const base = s.requested ?? s.shownTime ?? 0;
      return igStep(state, { type: "seek", seconds: base + event.direction * PLAYER_STEP_SECONDS });
    }

    case "mute":
      if (s.phase !== "ready" || s.media !== "video") return out;
      out.commands.push(igCommand(event.muted ? "mute" : "unMute"));
      set({ muted: event.muted, unmuteOnPlay: false, silenced: event.muted });
      return out;

    case "goToItem": {
      if ((s.phase !== "ready" && s.phase !== "needsTap") || !finite(event.index) || !Number.isInteger(event.index) || event.index < 0) return out;
      if (s.item.count !== null && event.index >= s.item.count) return out;
      if (event.index === s.item.index) return out;
      out.commands.push(igCommand("item", event.index));
      set({ playing: false, seeking: false, frameReady: false, loadingFrame: false, needsTap: null, navigating: true, announced: 0 });
      return out;
    }

    case "message":
      return onMessage(out, event.message, set, toCard, adopt);
  }
}

function onMessage(
  out: IgOutput,
  message: HostMessage,
  set: (patch: Partial<IgState>) => void,
  toCard: (reason: IgCardReason) => void,
  adopt: (media: "video" | "photo", at: number) => void
): IgOutput {
  const s = out.state;
  if (s.phase === "card") return out;
  switch (message.kind) {
    case "embedReady":
      // Le cadre d'Instagram a chargé : le script a 6 s pour trouver la vidéo (ou lire qu'il s'agit de photos).
      if (s.phase === "loading") out.timers.push({ id: "found", ms: PLAYER_TIMINGS.igFoundMs });
      return out;

    case "igFound":
      set({ duration: message.duration, size: { width: message.width, height: message.height } });
      if (s.phase === "loading") adopt("video", s.startAt);
      return out;

    case "igFlags": {
      const flags = message.flags;
      // « Une photo seule » à l'adresse d'une vidéo : la page est arrivée sans ses données, seule la couverture s'y voit.
      // Jamais montrée à la place de la vidéo (décision du fondateur, 1er janvier 2027) : une page vide, à rouvrir.
      if (s.reel && flags.playable === true && flags.kind === "photos" && flags.items === 1) {
        if (s.phase === "loading") toCard("no_video");
        return out;
      }
      set({ flags, item: { index: s.item.index, count: flags.playable === true ? flags.items : s.item.count } });
      if (s.phase !== "loading") return out;
      if (flags.playable === false) toCard("not_playable");
      // Une publication qui commence par une photo : aucune vidéo à chercher, on adopte la photo montrée.
      // Une vidéo qu'Instagram garde pour lui en tête d'une publication mêlée : sa couverture, et les photos suivantes.
      else if (flags.playable === true && (flags.itemKinds[0] === "photo" || flags.lockedItems.includes(0))) adopt("photo", 0);
      return out;
    }

    case "author":
      set({ author: message.handle });
      return out;

    case "igAdopted":
      if (s.phase !== "adopting") return out;
      out.clearTimers.push("adopt");
      if (s.media === "video") {
        out.timers.push({ id: "prime", ms: IG_PRIME_TIMEOUT_MS });
        set({ phase: "priming", shownTime: message.currentTime });
      } else set({ phase: "ready", frameReady: true });
      return out;

    case "igRect":
      set({ layout: { header: message.header, rect: message.rect } });
      return out;

    case "igItem": {
      if (s.phase === "loading" || s.phase === "adopting") {
        set({ item: { index: message.index, count: s.item.count } });
        return out;
      }
      const item = { index: message.index, count: s.item.count };
      const joined = s.navigating || message.index !== s.item.index;
      set({ navigating: false, announced: joined ? 1 : s.announced === 0 ? 0 : s.announced + 1 });
      if (message.media === "video") {
        out.timers.push({ id: "prime", ms: IG_PRIME_TIMEOUT_MS });
        // À l'ouverture, le script annonce aussi l'élément qu'il vient d'adopter : sa durée, déjà connue, est gardée.
        set({ item, media: "video", phase: "priming", duration: joined ? null : s.duration, playing: false, ended: false, seeking: false, frameReady: false, loadingFrame: false, shownTime: null, requested: null, aim: null, needsTap: null, unmuteOnPlay: !s.silenced, muted: true });
      } else {
        out.clearTimers.push("prime");
        set({ item, media: "photo", phase: "ready", playing: false, seeking: false, frameReady: true, loadingFrame: false, needsTap: null, duration: null, size: null });
      }
      return out;
    }

    case "igPrimed":
      // Après un refus, le toucher du membre dans la page a fait l'amorçage : « primed » arrive alors en « needsTap ».
      if (s.phase !== "priming" && s.phase !== "needsTap") return out;
      out.clearTimers.push("prime");
      set({ phase: "ready", needsTap: null, shownTime: message.time, requested: message.time, seeking: false, frameReady: true, loadingFrame: false, playing: false, muted: true, unmuteOnPlay: !s.silenced });
      return out;

    case "igFrame": {
      if (s.phase !== "ready" || s.media !== "video") return out;
      if (s.navigating) return out;
      if (!message.queued && message.target !== null && s.aim !== null && Math.abs(message.target - s.aim) < 0.001) set({ aim: null });
      if (s.playing) {
        // Saut fait pendant la lecture (‹ › ou la barre), confirmé : plus de saut en attente (l'image de la pause sera
        // acceptée), et le pas suivant repart de l'image montrée. Rien à entourer : la vidéo joue.
        const done = s.seeking && !message.queued && message.target !== null && s.requested !== null && Math.abs(message.target - s.requested) < 0.001;
        if (done) set({ shownTime: message.time, requested: null, seeking: false, loadingFrame: false });
        return out;
      }
      // Image d'une pause (`target` nul) : seulement si aucun saut n'attend ; image d'un saut : seulement celle du dernier.
      // Une lecture lancée puis arrêtée avant que le saut arrive (réseau lent) a oublié la demande : son image est bien
      // celle que l'on voit, et aucune autre ne viendra ; sans elle, rien n'était entourable jusqu'à la lecture suivante.
      const matches = message.target === null || s.requested === null ? !s.seeking : Math.abs(message.target - s.requested) < 0.001;
      if (message.queued || !matches) {
        set({ shownTime: message.time });
        return out;
      }
      set({ shownTime: message.time, requested: message.target === null || s.requested === null ? message.time : s.requested, seeking: false, frameReady: true, loadingFrame: false });
      return out;
    }

    case "igTrouble":
      if (message.code === "prime_rejected") {
        if (s.phase !== "priming") return out;
        out.clearTimers.push("prime");
        set({ phase: "needsTap", needsTap: "prepare" });
      } else if (message.code === "seek_stuck") {
        // En « needsTap », c'est l'amorçage relancé par le toucher du membre qui bute : sans repli, plus rien ne
        // bougerait (aucune minuterie, et les touchers suivants ne sont plus que des « tap »).
        if (s.phase === "priming" || s.phase === "needsTap") toCard("not_primed");
        else if (s.phase === "ready") set({ loadingFrame: true, frameReady: false });
      } else if (s.phase !== "loading") toCard(message.code === "video_error" && s.phase !== "ready" ? "not_primed" : "lost");
      return out;

    case "igError":
      if (message.code === "no_video") {
        if (s.phase !== "loading") return out;
        if (s.flags?.playable === true && !s.late) {
          set({ late: true });
          out.timers.push({ id: "found", ms: IG_LATE_VIDEO_MS });
        } else toCard("no_video");
      } else if (message.code === "video_lost") {
        if (s.phase !== "loading") toCard("lost");
      } else if (s.phase === "ready" && s.media === "video") set({ needsTap: "play", playing: false });
      return out;

    case "state":
      if (s.media !== "video" || (s.phase !== "ready" && s.phase !== "needsTap")) return out;
      // Une annonce de la vidéo quittée, arrivée après la demande d'un autre élément : elle ne vaut plus.
      if (s.navigating) return out;
      // Lecture lancée par le toucher du membre (après un refus) : comme « play », ‹ › repartent de l'image montrée,
      // sauf si un saut attend encore son image.
      if (message.state === "playing") set({ phase: "ready", playing: true, ended: false, frameReady: false, needsTap: null, requested: s.seeking ? s.requested : null });
      else if (message.state === "paused") set({ playing: false });
      else if (message.state === "ended") set({ playing: false, ended: true });
      return out;

    case "time":
      if (s.media !== "video" || s.navigating) return out;
      // La durée d'une vidéo rejointe avant d'être chargée n'arrive que par là : jamais celle de la vidéo d'avant (un
      // moment gardé plus loin que sa fin y était ramené).
      if (s.duration === null) set({ duration: message.duration });
      if (s.phase !== "ready" || !s.playing) return out;
      set({ shownTime: message.currentTime, aim: null, duration: message.duration });
      return out;

    case "muted":
      set({ muted: message.muted });
      return out;

    case "igTap":
      // Le bouclier du script n'a le doigt que si notre couche s'est retirée : lecture ou pause.
      if (s.phase !== "ready" || s.media !== "video" || s.needsTap !== null) return out;
      return igStep(s, { type: "toggle" });

    default:
      return out;
  }
}
