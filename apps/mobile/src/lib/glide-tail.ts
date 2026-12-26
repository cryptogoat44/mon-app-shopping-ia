// La toute fin de l'élan (rapport du simulateur du fondateur sur 0edf068, 26 décembre 2026, point 4) : après un geste vif,
// la page glisse encore plus de 2 secondes et, vers la fin, si lentement qu'elle paraît arrêtée. Un toucher à ce moment-là
// l'arrête sans rien ouvrir (React Native donne à la page tout toucher reçu pendant l'élan : ScrollView, `_isAnimating`),
// et il fallait toucher une seconde fois. Ici : dès que l'élan est imperceptible, la page est posée là où elle est ; le
// toucher suivant ouvre la proposition. Le reste de l'élan est celui de l'iPhone, inchangé ; toucher la page pendant
// qu'elle défile vraiment l'arrête, comme partout sur l'iPhone.
//
// Seulement l'élan d'un doigt relâché : le geste dit où l'élan s'arrêtera (`targetContentOffset`, iPhone seulement). Un
// défilement demandé par l'app (retour en haut), un rebond au bord ou une page qui bouge d'elle-même ne ressemble pas à
// un élan qui s'éteint vers ce point : le suivi s'arrête aussitôt, et rien n'est touché.
// Logique pure, testée : l'heure est passée en paramètre.

/** En dessous de cette vitesse (points par seconde), la page paraît arrêtée : moins d'un point par image. */
export const GLIDE_STILL_SPEED = 40;
/** Et il ne lui reste presque rien à parcourir (points) : le vrai bout d'un élan, pas un passage lent. */
export const GLIDE_STILL_REST = 24;
/** Mesures lentes de suite avant de poser la page. */
const STILL_SAMPLES = 2;
/** Mesure arrivée avec plus de retard que les autres (ms) : la page est déjà plus loin, on attend la suivante. */
const LATE_MS = 24;
/** Une vitesse qui remonte (rapport, puis points par seconde) : ce n'est plus l'élan du doigt. L'arrondi de la position au
 * pixel (un tiers de point toutes les 33 ms, soit 10 points par seconde) passe. */
const FASTER = 1.25;
const FASTER_BY = 15;

/** Une position de la page : `y`, l'heure de l'iPhone à cet instant (`timestamp` de l'événement, ms), l'heure de l'app à sa réception. */
export interface GlideSample {
  y: number;
  at: number | undefined;
  now: number;
}

export interface GlideTail {
  /** Le doigt se lève en `y` ; l'élan s'arrêtera en `target` (absent hors de l'iPhone : rien n'est suivi). */
  release(y: number, target: number | undefined): void;
  /** Un doigt se pose, l'élan est fini, ou l'app défile : plus rien à suivre. */
  stop(): void;
  /** Une position pendant l'élan ; rend la place où poser la page quand l'élan est imperceptible, sinon null. */
  sample(position: GlideSample): number | null;
}

export function createGlideTail(): GlideTail {
  let target: number | null = null;
  let last: { y: number; at: number; speed: number | null } | null = null;
  let delay = Infinity;
  let still = 0;

  const stop = () => {
    target = null;
    last = null;
    delay = Infinity;
    still = 0;
  };

  return {
    release(y, next) {
      stop();
      if (next !== undefined && Math.abs(next - y) >= 1) target = next;
    },
    stop,
    sample({ y, at, now }) {
      if (target === null || at === undefined) return null;
      const late = now - at;
      delay = Math.min(delay, late);
      const before = last;
      if (before === null) {
        last = { y, at, speed: null };
        return null;
      }
      const elapsed = at - before.at;
      if (elapsed <= 0) return null;
      const speed = ((y - before.y) / elapsed) * 1000;
      const rest = target - y;
      // Dépasse le bout de l'élan, s'en éloigne, ou repart plus vite : plus l'élan du doigt.
      const slowing = before.speed === null || Math.abs(speed) <= Math.abs(before.speed) * FASTER + FASTER_BY;
      if (rest * speed < 0 || !slowing) {
        stop();
        return null;
      }
      last = { y, at, speed };
      still = Math.abs(speed) < GLIDE_STILL_SPEED && Math.abs(rest) < GLIDE_STILL_REST ? still + 1 : 0;
      if (still < STILL_SAMPLES || late - delay > LATE_MS) return null;
      stop();
      // Là où la page est maintenant : une image plus loin que la dernière mesure, jamais au-delà du bout de l'élan.
      const step = (speed * 16) / 1000;
      return y + (Math.abs(step) < Math.abs(rest) ? step : rest);
    },
  };
}
