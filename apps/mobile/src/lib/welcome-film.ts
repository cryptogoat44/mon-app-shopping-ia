import { createVideoPlayer, type VideoPlayer, type VideoThumbnail } from "expo-video";
import { welcomeWater } from "../theme/motion";

// Le lecteur du film de l'accueil (components/welcome-film.tsx), gardé hors de l'écran : changer de langue remonte toute
// l'app (lib/preferences-context.tsx), et les vagues ne doivent ni recommencer ni clignoter (retour du fondateur sur le
// build 12 : « dès que je change de langue, ça se remet à 0 »).
// Le film : le « S » sort de l'eau et prend sa place, puis les vagues tournent en rond (`welcomeWater.loop`). La boucle est
// écrite DANS le fichier (sa liste de lecture la répète une heure) : l'iPhone l'enchaîne sans aucun à-coup, là où revenir
// en arrière à la fin se verrait. Au bout d'une heure, on y revient quand même.

const LOOP_S = welcomeWater.loop / 1000;
/** Le temps laissé à l'image arrêtée (`holdFilm`) : au-delà, la langue change quand même. */
const HOLD_MS = 300;
/** L'écran quitté pour de bon : le lecteur est rendu. Remonté (langue, thème, taille du texte), il est repris bien avant. */
const KEEP_MS = 1000;

export interface HeldFilm {
  source: number;
  player: VideoPlayer;
  /** L'image exacte où le film s'est arrêté, le temps que l'écran soit remonté. */
  frame: VideoThumbnail | null;
  /** Le départ prévu : annulé si l'écran remonté le reprend. */
  leaving: ReturnType<typeof setTimeout> | null;
  /** Combien d'écrans montrent ce lecteur : pendant un changement de langue, l'ancien et le nouveau à la fois. */
  screens: number;
  /** Rendu à l'iPhone : plus rien ne lui est demandé, un ordre fermerait l'app. */
  released: boolean;
}

/** Un film de décor (l'accueil, le petit « S » de la connexion) : muet, la musique de la personne continue, l'écran s'éteint
 * comme d'habitude, rien ne part vers une télévision. */
export function quietFilm(player: VideoPlayer): void {
  player.muted = true;
  player.audioMixingMode = "mixWithOthers";
  player.keepScreenOnWhilePlaying = false;
  player.allowsExternalPlayback = false;
}

let held: HeldFilm | null = null;

/** Le film en cours, ou un nouveau : du début (l'ouverture) ou déjà posé. */
export function takeFilm(source: number, fromStart: boolean): HeldFilm {
  if (held?.source === source) {
    if (held.leaving) clearTimeout(held.leaving);
    held.leaving = null;
    return held;
  }
  // L'autre thème : l'ancien film se retire après l'écran qui le montre encore, jamais sous lui.
  if (held) leaveSoon(held);
  held = newFilm(source, fromStart);
  return held;
}

/** L'ouverture d'un membre connecté a son lecteur à elle : s'il est déconnecté pendant qu'elle joue (compte supprimé, session
 * finie), l'accueil paraît dessous avec le sien, et l'ouverture en partant ne lui retire rien. */
export function openingFilm(source: number): HeldFilm {
  return newFilm(source, true);
}

function newFilm(source: number, fromStart: boolean): HeldFilm {
  const player = createVideoPlayer(source);
  quietFilm(player);
  player.currentTime = fromStart ? 0 : LOOP_S;
  player.addListener("playToEnd", () => {
    player.currentTime = LOOP_S;
    player.play();
  });
  return { source, player, frame: null, leaving: null, screens: 0, released: false };
}

/** L'écran montre ce film : son lecteur ne sera pas rendu tant qu'il est là. */
export function joinFilm(film: HeldFilm): void {
  film.screens += 1;
  if (film.leaving) clearTimeout(film.leaving);
  film.leaving = null;
}

/** L'écran s'en va : le lecteur est rendu, sauf si un autre écran le montre ou le reprend aussitôt.
 * Rapport du Mac sur le build 17 (31 décembre 2026, 6 fois sur 6) : après un changement de langue, l'écran remonté reprenait
 * le film AVANT que l'ancien s'en aille ; l'ancien le rendait donc une seconde plus tard, sous l'écran qui le montrait, et la
 * première pause suivante (« J'ai déjà un compte ») fermait l'app. */
export function leaveFilm(film: HeldFilm): void {
  film.screens = Math.max(0, film.screens - 1);
  leaveSoon(film);
}

function leaveSoon(film: HeldFilm): void {
  if (film.screens > 0 || film.leaving || film.released) return;
  film.leaving = setTimeout(() => {
    film.leaving = null;
    if (held === film) held = null;
    freeFrame(film);
    film.released = true;
    film.player.release();
  }, KEEP_MS);
}

/** Le lecteur répond-il encore ? Rendu, il ne sait même plus recevoir une pause : l'écran le demande avant chaque ordre. */
export function filmAlive(film: HeldFilm): boolean {
  return !film.released;
}

/** Avant de changer de langue : le film s'arrête et garde l'image qu'on voit, montrée telle quelle par l'écran remonté. */
export async function holdFilm(): Promise<void> {
  const film = held;
  if (!film) return;
  freeFrame(film);
  film.player.pause();
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), HOLD_MS));
  const image = (async () => (await film.player.generateThumbnailsAsync(film.player.currentTime))[0] ?? null)();
  film.frame = await Promise.race([image, late]).catch(() => null);
}

/** Les vagues ont repris : l'image arrêtée n'a plus d'usage. */
export function freeFrame(film: HeldFilm): void {
  film.frame?.release();
  film.frame = null;
}

/** Le film a-t-il dépassé l'image qui le couvre (celle où il s'est arrêté, ou l'image fixe, prise au début de la boucle) ? */
export function filmResumed(film: HeldFilm, seconds: number): boolean {
  return seconds > (film.frame?.requestedTime ?? LOOP_S);
}
