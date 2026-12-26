// La toute fin de l'élan (rapports du simulateur du fondateur sur 0edf068 et 05c4335, 26 décembre 2026) : après un geste vif,
// la page glisse encore plus de 2 secondes et, vers la fin, si lentement qu'elle paraît arrêtée. Un toucher à ce moment-là
// l'arrête sans rien ouvrir (React Native donne à la page tout toucher reçu pendant l'élan : ScrollView, `_isAnimating`),
// et il fallait toucher une seconde fois. Ici : dès que l'élan est imperceptible, la page est posée là où elle est ; le
// toucher suivant ouvre la pièce. Le reste de l'élan est celui de l'iPhone, inchangé ; toucher la page pendant qu'elle
// défile vraiment l'arrête, comme partout sur l'iPhone.
//
// La règle est une DISTANCE, pas une vitesse mesurée. Doigt levé, l'iPhone dit où l'élan s'arrêtera (`targetContentOffset`),
// et son élan suit toujours la même loi (GLIDE_LAW) : ce qui reste à parcourir dit donc à quelle vitesse la page va. Une
// vitesse calculée d'une image à l'autre trompe : la position est arrondie au pixel (un demi-point sur l'iPhone SE), et 0,5
// puis 1 point d'avance font croire à une page qui accélère. La première version s'y fiait et n'agissait jamais sur le SE.
// La cadence ne compte pas non plus : une rangée collée en haut (`stickyHeaderIndices`) fait envoyer la position à chaque
// image (60 ou 120 par seconde), quel que soit `scrollEventThrottle`.
//
// Un élan qui finit en haut ou en bas de la page est laissé à l'iPhone (rapport sur ff6c1b1) : posée un peu avant l'arrivée,
// la page restait 6 à 14 points trop tôt et le titre « Spotter » était rogné ; posée d'un coup sur le bord, elle sauterait.
//
// La vitesse mesurée ne sert que de garde, sur plusieurs images : un défilement demandé par l'app (retour en haut) passe
// bien plus vite au même endroit, et n'est jamais arrêté. Logique pure, testée : l'heure est passée en paramètre.

/** Il reste moins que cela à parcourir (points) : la page avance d'environ un demi-point par image et paraît arrêtée. */
export const GLIDE_STILL_REST = 15;
/** L'élan de l'iPhone (réglage « normal », 0,998 par milliseconde) : la vitesse, en points par seconde, est ce qui reste à
 * parcourir × 2, plus la petite vitesse à laquelle iOS arrête la page. */
export const GLIDE_LAW = { perPoint: 2, end: 9 };
/** Au-delà (points par seconde), ce n'est pas la fin d'un élan : l'app fait défiler la page. */
const GUARD_SPEED = 65;
/** La garde est mesurée sur au moins ce temps (ms) : l'arrondi au pixel n'y compte presque plus. */
const GUARD_MS = 48;
/** Mesure arrivée avec plus de retard que les autres (ms) : téléphone très occupé, on attend la suivante. */
const LATE_MS = 100;
/** Temps d'un ordre jusqu'à l'écran (ms) : une image. */
const FRAME_MS = 16;
/** Page posée pile où elle était déjà : l'iPhone ignore l'ordre et l'élan continue ; on recommence, pas indéfiniment. */
const TRIES = 4;

/** Une position de la page : `y`, l'heure de l'iPhone à cet instant (`timestamp` de l'événement, ms), l'heure de l'app à sa réception. */
export interface GlideSample {
  y: number;
  at: number | undefined;
  now: number;
}

export interface GlideTail {
  /** Le doigt se lève en `y` ; l'élan s'arrêtera en `target` (absent hors de l'iPhone : rien n'est suivi) ; `max` : la page
   * tout en bas. Une arrivée en haut ou en bas de la page (à moins de GLIDE_STILL_REST) n'est jamais suivie : la page doit
   * aller jusqu'au bord. Une page tirée au-delà d'un bord (recharger) non plus : elle revient toute seule. */
  release(y: number, target: number | undefined, max: number): void;
  /** Un doigt se pose, ou l'élan est fini : plus rien à suivre. */
  stop(): void;
  /** Une position pendant l'élan ; rend la place où poser la page quand l'élan est imperceptible, sinon null. */
  sample(position: GlideSample): number | null;
}

/** `pixel` : la taille d'un pixel de l'écran, en points (la page est toujours posée sur un pixel entier : le texte reste net). */
export function createGlideTail(pixel: number): GlideTail {
  let target: number | null = null;
  let way = 1;
  let trail: { y: number; at: number }[] = [];
  let delay = Infinity;
  let placed: { y: number; at: number; tries: number } | null = null;

  const stop = () => {
    target = null;
    trail = [];
    delay = Infinity;
    placed = null;
  };

  return {
    release(y, next, max) {
      stop();
      if (next === undefined || Math.abs(next - y) < 1) return;
      if (y < -pixel || y > max + pixel || next < GLIDE_STILL_REST || next > max - GLIDE_STILL_REST) return;
      target = next;
      way = Math.sign(next - y);
    },
    stop,
    sample({ y, at, now }) {
      if (target === null || at === undefined) return null;
      const late = now - at;
      delay = Math.min(delay, late);
      // La page est à la place demandée : l'iPhone annonce la fin de l'élan (`stop`), ou elle ne fait qu'y passer et on recommence.
      if (placed !== null && Math.abs(y - placed.y) < pixel / 2) return null;
      const rest = (target - y) * way;
      const before = trail[trail.length - 1];
      // Au-delà de l'arrivée (rebond au bord) ou en sens inverse (retour en haut) : ce n'est plus l'élan du doigt.
      if (rest < -1 || (before !== undefined && (y - before.y) * way < -1)) {
        stop();
        return null;
      }
      if (before !== undefined && at <= before.at) return null;
      trail.push({ y, at });
      while (trail.length > 2 && at - trail[1].at >= GUARD_MS) trail.shift();
      if (rest >= GLIDE_STILL_REST || rest < pixel) return null;
      const from = trail[0];
      const gone = (y - from.y) * way;
      if (at - from.at < GUARD_MS || gone < pixel / 2 || (gone / (at - from.at)) * 1000 > GUARD_SPEED) return null;
      const behind = late - delay;
      if (behind > LATE_MS) return null;
      if (placed !== null && (placed.tries >= TRIES || at - placed.at < 2 * FRAME_MS)) return null;
      // Là où la page sera quand l'ordre arrivera : au moins un pixel plus loin, jamais au-delà de l'arrivée.
      const speed = rest * GLIDE_LAW.perPoint + GLIDE_LAW.end;
      const step = Math.min(rest, Math.max(pixel, (speed * (FRAME_MS + behind)) / 1000));
      const next = Math.round((y + step * way) / pixel) * pixel;
      placed = { y: next, at, tries: (placed?.tries ?? 0) + 1 };
      return next;
    },
  };
}
