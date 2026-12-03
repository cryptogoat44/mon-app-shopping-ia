// Choix des images rendues : parmi les images candidates (une toutes les
// 0,5 s au moins, 40 au plus), garder 6 à 16 images nettes, différentes les
// unes des autres et réparties sur toute la vidéo. Logique pure, testée.
//
// Mêmes mesures que l'étage 1 de l'app (apps/mobile/src/lib/video-stage1.ts
// et frame-sample.ts), recopiées ici pour que le service reste sans
// dépendance : netteté (variance du laplacien), empreinte dHash de 64 bits et
// couleurs moyennes de 3 × 3 zones, sur une petite image de 96 × 96 px
// fournie par ffmpeg (rouge-vert-bleu, 3 octets par pixel).
import { WorkerError } from "./contract.js";

/** Côté de la petite image examinée. */
export const SCORING_EDGE = 96;
export const SCORING_BYTES = SCORING_EDGE * SCORING_EDGE * 3;
/** Floue : moins de 40 % de la netteté des meilleures images de la vidéo. */
const BLUR_RATIO = 0.4;
/** Image unie (écran noir, transition) : aucune netteté exploitable. */
export const MIN_SHARPNESS = 2;
/** Quasi-doublon : empreintes différentes sur 6 bits au plus (sur 64)… */
const DUPLICATE_DISTANCE = 6;
/** … ET couleurs proches dans chacune des 9 zones (≤ 12 sur 255). */
const DUPLICATE_COLOR = 12;
/** Écart de luminosité (sur 255) sous lequel deux cases voisines sont égales. */
const HASH_TOLERANCE = 2;
const ZONES = 3;

/**
 * @typedef {object} FrameScore
 * @property {number} sharpness
 * @property {string} hash Empreinte de 64 bits (« 0 » et « 1 »).
 * @property {number[]} colors Couleurs moyennes (rouge, vert, bleu) des 9 zones.
 */

/**
 * Mesures d'une petite image rouge-vert-bleu.
 * @param {Uint8Array} rgb
 * @param {number} [width]
 * @param {number} [height]
 * @returns {FrameScore}
 */
export function scoreFrame(rgb, width = SCORING_EDGE, height = SCORING_EDGE) {
  const gray = new Uint8Array(width * height);
  const sums = new Float64Array(ZONES * ZONES * 3);
  const counts = new Float64Array(ZONES * ZONES);
  for (let pixel = 0; pixel < gray.length; pixel += 1) {
    const base = pixel * 3;
    const red = rgb[base] ?? 0;
    const green = rgb[base + 1] ?? 0;
    const blue = rgb[base + 2] ?? 0;
    gray[pixel] = Math.round(0.299 * red + 0.587 * green + 0.114 * blue);
    const zone = Math.min(ZONES - 1, Math.floor((Math.floor(pixel / width) * ZONES) / height)) * ZONES + Math.min(ZONES - 1, Math.floor(((pixel % width) * ZONES) / width));
    sums[zone * 3] += red;
    sums[zone * 3 + 1] += green;
    sums[zone * 3 + 2] += blue;
    counts[zone] += 1;
  }
  const colors = Array.from(sums, (sum, index) => Math.round(sum / Math.max(1, counts[Math.floor(index / 3)])));
  return { sharpness: sharpness(gray, width, height), hash: differenceHash(gray, width, height), colors };
}

/** Netteté : variance du laplacien (bords francs → valeur élevée). */
export function sharpness(/** @type {Uint8Array} */ gray, /** @type {number} */ width, /** @type {number} */ height) {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const laplacian = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      sum += laplacian;
      sumSquares += laplacian * laplacian;
      count += 1;
    }
  }
  const mean = sum / count;
  return sumSquares / count - mean * mean;
}

/** Empreinte « dHash » : image réduite à 9 × 8 cases ; chaque bit dit si une
 * case est nettement plus claire que sa voisine de gauche. */
export function differenceHash(/** @type {Uint8Array} */ gray, /** @type {number} */ width, /** @type {number} */ height) {
  const cells = [];
  for (let row = 0; row < 8; row += 1) {
    const top = Math.floor((row * height) / 8);
    const bottom = Math.min(height, Math.max(top + 1, Math.floor(((row + 1) * height) / 8)));
    for (let column = 0; column < 9; column += 1) {
      const left = Math.floor((column * width) / 9);
      const right = Math.min(width, Math.max(left + 1, Math.floor(((column + 1) * width) / 9)));
      let total = 0;
      for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) total += gray[y * width + x];
      cells.push(total / ((right - left) * (bottom - top)));
    }
  }
  let hash = "";
  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) hash += cells[row * 9 + column + 1] - cells[row * 9 + column] > HASH_TOLERANCE ? "1" : "0";
  }
  return hash;
}

export function hammingDistance(/** @type {string} */ a, /** @type {string} */ b) {
  let distance = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) distance += 1;
  return distance;
}

/** Plus grand écart de couleur entre deux images, zone par zone. */
export function colorDifference(/** @type {number[]} */ a, /** @type {number[]} */ b) {
  let largest = 0;
  for (let zone = 0; zone * 3 < a.length; zone += 1) {
    let squares = 0;
    for (let channel = 0; channel < 3; channel += 1) squares += ((a[zone * 3 + channel] ?? 0) - (b[zone * 3 + channel] ?? 0)) ** 2;
    largest = Math.max(largest, Math.sqrt(squares));
  }
  return largest;
}

/** Même forme et mêmes couleurs : deux images du même plan. */
export function isNearDuplicate(/** @type {FrameScore} */ a, /** @type {FrameScore} */ b) {
  return hammingDistance(a.hash, b.hash) <= DUPLICATE_DISTANCE && colorDifference(a.colors, b.colors) <= DUPLICATE_COLOR;
}

/** Valeur au rang `ratio` (0 à 1) d'une liste de nombres. */
function percentile(/** @type {number[]} */ values, /** @type {number} */ ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(ratio * sorted.length))] ?? 0;
}

/**
 * Mode « moment » (image du moment, retours du build 3) : UNE image, celle
 * de la fenêtre décodée la plus proche de `atSeconds` ; si elle est floue
 * (moins de 40 % de la meilleure netteté de la fenêtre : flou de mouvement,
 * image de transition), la plus proche parmi les nettes. Fenêtre unie
 * (noir, fondu) : « blank_moment ». Logique pure.
 * @template {FrameScore & { timeSeconds: number }} T
 * @param {readonly T[]} candidates
 * @param {number} atSeconds
 * @returns {T}
 */
export function pickMoment(candidates, atSeconds) {
  if (candidates.length === 0) throw new WorkerError("unavailable", "no_frames");
  const best = Math.max(...candidates.map((candidate) => candidate.sharpness));
  if (!(best >= MIN_SHARPNESS)) throw new WorkerError("unsupported", "blank_moment");
  const threshold = BLUR_RATIO * best;
  const distance = (/** @type {T} */ candidate) => Math.abs(candidate.timeSeconds - atSeconds);
  const closest = (/** @type {readonly T[]} */ pool) => pool.reduce((chosen, candidate) => (distance(candidate) < distance(chosen) ? candidate : chosen));
  const nearest = closest(candidates);
  if (nearest.sharpness >= threshold) return nearest;
  return closest(candidates.filter((candidate) => candidate.sharpness >= threshold));
}

// ---- Image du moment, règle « v2 » (lot 4a des retours du build 4) ----
//
// Derrière le réglage MOMENT_SHARP_SELECTION du service vidéo (éteint par
// défaut : pickMoment ci-dessus reste alors la règle). L'image est choisie
// comme la voie de l'IA choisissait les siennes : la plus nette de son plan,
// jamais d'un autre plan, au plus près de l'image qui était à l'écran.
//
// D'où viennent ces valeurs : d'UNE vidéo de synthèse (conception « image
// nette » du 29 novembre 2026). Une vraie coupure de montage y donnait 34
// bits et 258 d'écart de couleur ; à l'intérieur d'un plan, 4 bits et 10 au
// plus. À 40 % de la meilleure image de la seconde (règle v1), une image à
// 2 % de la netteté normale du plan passait ; à 60 % du plan, une image
// franche est prise. Toutes sont À CALIBRER sur une dizaine de vraies vidéos
// (mouvements rapides, flash, changement de lumière, coupures) avant
// d'allumer le réglage en production (scripts/comparer-moments.js).

/** Coupure de montage : empreintes différentes de plus de 20 bits (sur 64)… */
export const CUT_HASH_BITS = 20;
/** … OU une des 9 zones qui change de couleur de plus de 40 (sur 255). */
export const CUT_COLOR = 40;
/** Nette : au moins 60 % de la netteté de référence du plan (80e centile). */
export const MOMENT_SHARP_RATIO = 0.6;
/** Paliers de distance à l'image affichée, en secondes : ±0,25 s, puis ±0,5 s, puis ±1,0 s. */
export const MOMENT_TIERS = Object.freeze([0.25, 0.5, 1.0]);
/** Tolérance sur l'horodatage de l'image affichée (arrondis à la milliseconde). */
const ANCHOR_TOLERANCE_SECONDS = 0.001;
/** Tolérance sur les distances (instants arrondis à la milliseconde). */
const DISTANCE_EPSILON = 1e-6;

/** Coupure de montage entre deux images consécutives (logique pure). */
export function isCut(/** @type {FrameScore} */ a, /** @type {FrameScore} */ b) {
  return hammingDistance(a.hash, b.hash) > CUT_HASH_BITS || colorDifference(a.colors, b.colors) > CUT_COLOR;
}

/** Plan trop court pour juger la netteté : moins de 4 images entre deux
 * coupures (avec 1 à 3 images, l'image affichée ne serait comparée qu'à
 * elle-même ou presque, et passerait toujours pour nette). */
export const MIN_SHOT_FRAMES = 4;

/**
 * Règle v2 de l'image du moment. Logique pure.
 * 1. Ancre : l'image qui était à l'écran, la dernière dont l'horodatage est
 *    ≤ `atSeconds` + 1 ms (la première s'il n'y en a pas).
 * 2. Plan : les images consécutives autour de l'ancre, sans franchir une
 *    coupure (isCut).
 * 3. Référence : 80e centile des nettetés du plan dans la fenêtre ; nette =
 *    au moins 60 % de la référence et au moins MIN_SHARPNESS.
 *    Plan de moins de MIN_SHOT_FRAMES images (rien à quoi comparer l'ancre) :
 *    - l'ancre est une image SEULE entre deux coupures, au milieu d'autres
 *      images seules (deux ou plus d'affilée : un panoramique filé coupe
 *      chaque image de la suivante), ou seule entre deux morceaux du MÊME
 *      plan (flash, image parasite) : c'est un passage du plan voisin, pas
 *      un plan ; on y joint les plans d'au moins MIN_SHOT_FRAMES images, et
 *      texturés (un plan uni, noir ou fondu, n'est pas une référence), qui
 *      bordent cette suite d'images seules ; chacun de ces plans est jugé
 *      par sa propre référence, les images du passage par la plus haute des
 *      deux ;
 *    - sinon (morceau de 2 ou 3 images : un vrai plan court, même au milieu
 *      d'un montage rapide ; ou début ou fin de la fenêtre) : aucune image
 *      n'est déclarée nette ; on passe directement au point 5, dans ce
 *      morceau seulement.
 * 4. Paliers, distances mesurées depuis l'ANCRE : la plus proche des nettes
 *    à ±0,25 s, sinon ±0,5 s, sinon ±1,0 s ; égalité : la plus nette. Si
 *    l'ancre est nette, c'est donc elle, exactement l'image vue.
 * 5. Rien de net à ±1,0 s : la plus nette du plan à ±1,0 s
 *    (« best_available ») ; si même celle-là est unie (l'ancre tombe dans
 *    un court passage au noir entre deux plans) : l'image texturée la plus
 *    proche de l'ancre à ±1,0 s, tous plans confondus (« best_available ») ;
 *    « blank_moment » seulement si toute la fenêtre de ±1,0 s est unie
 *    (jamais une image noire rendue).
 * @template {FrameScore & { timeSeconds: number }} T
 * @param {readonly T[]} candidates
 * @param {number} atSeconds
 * @returns {{ frame: T, quality: "sharp" | "best_available" }}
 */
export function pickSharpMoment(candidates, atSeconds) {
  const { frame, quality } = sharpMomentChoice(candidates, atSeconds);
  return { frame, quality };
}

/**
 * Règle v2 avec ses intermédiaires (le plan, quelles images y sont nettes,
 * la distance à l'ancre), pour la règle v3 (pickCalmMoment). Logique pure.
 * @template {FrameScore & { timeSeconds: number }} T
 * @param {readonly T[]} candidates
 * @param {number} atSeconds
 * @returns {{ frame: T, quality: "sharp" | "best_available", shot: T[], isSharp: boolean[], distance: (candidate: T) => number }}
 */
function sharpMomentChoice(candidates, atSeconds) {
  if (candidates.length === 0) throw new WorkerError("unavailable", "no_frames");
  const frames = [...candidates].sort((a, b) => a.timeSeconds - b.timeSeconds);
  const best = Math.max(...frames.map((candidate) => candidate.sharpness));
  if (!(best >= MIN_SHARPNESS)) throw new WorkerError("unsupported", "blank_moment");

  let anchor = 0;
  for (let index = 0; index < frames.length; index += 1) if (frames[index].timeSeconds <= atSeconds + ANCHOR_TOLERANCE_SECONDS) anchor = index;
  // Morceaux sans coupure : [première, dernière] (indices dans `frames`).
  /** @type {Array<{ from: number, to: number }>} */
  const pieces = [{ from: 0, to: 0 }];
  for (let index = 1; index < frames.length; index += 1) {
    if (isCut(frames[index - 1], frames[index])) pieces.push({ from: index, to: index });
    else pieces[pieces.length - 1].to = index;
  }
  const home = pieces.findIndex((piece) => piece.from <= anchor && anchor <= piece.to);
  const isShort = (/** @type {{ from: number, to: number }} */ piece) => piece.to - piece.from + 1 < MIN_SHOT_FRAMES;
  const referenceOf = (/** @type {{ from: number, to: number }} */ piece) => percentile(frames.slice(piece.from, piece.to + 1).map((candidate) => candidate.sharpness), 0.8);

  // Plan de l'ancre et seuil de netteté de chacune de ses images ; `null` :
  // rien à quoi comparer, aucune image ne sera déclarée nette.
  let from = pieces[home].from;
  let to = pieces[home].to;
  /** @type {((index: number) => number) | null} */
  let thresholdAt = null;
  if (!isShort(pieces[home])) {
    const threshold = Math.max(MIN_SHARPNESS, MOMENT_SHARP_RATIO * referenceOf(pieces[home]));
    thresholdAt = () => threshold;
  } else {
    // PRIORITÉ : une image légèrement floue du bon moment vaut mieux qu'une
    // image nette d'un autre plan. Une image d'un autre morceau n'est donc
    // jamais rendue, sauf si l'ancre et tout ce qui la sépare de ce morceau
    // sont des images SEULES (chacune coupée de ses deux voisines : la
    // signature du panoramique filé, qu'un vrai plan de 2 ou 3 images n'a
    // pas). Dès qu'un morceau de 2 ou 3 images est en jeu (montage rapide de
    // vrais plans courts, fin de vidéo), on ne peut pas distinguer un
    // mouvement d'un vrai plan : on reste dans le morceau de l'ancre
    // (« best_available »).
    const isSingle = (/** @type {{ from: number, to: number }} */ piece) => piece.from === piece.to;
    if (isSingle(pieces[home])) {
      let first = home;
      let last = home;
      while (first > 0 && isSingle(pieces[first - 1])) first -= 1;
      while (last < pieces.length - 1 && isSingle(pieces[last + 1])) last += 1;
      // Seuls les vrais plans (au moins MIN_SHOT_FRAMES images) qui bordent la suite d'images seules ; un morceau de 2 ou 3 images n'est jamais joint.
      // Un plan uni (noir, fondu : référence sous MIN_SHARPNESS) n'est pas joint non plus : comparée à lui, une image ne serait comparée à rien.
      const isJoinable = (/** @type {{ from: number, to: number }} */ piece) => !isShort(piece) && referenceOf(piece) >= MIN_SHARPNESS;
      const before = first > 0 && isJoinable(pieces[first - 1]) ? pieces[first - 1] : null;
      const after = last < pieces.length - 1 && isJoinable(pieces[last + 1]) ? pieces[last + 1] : null;
      const movement = last > first && (before !== null || after !== null);
      const interruption = last === first && before !== null && after !== null && !isCut(frames[before.to], frames[after.from]);
      if (movement || interruption) {
        const referenceBefore = before ? referenceOf(before) : 0;
        const referenceAfter = after ? referenceOf(after) : 0;
        const referencePassage = Math.max(referenceBefore, referenceAfter);
        from = (before ?? pieces[first]).from;
        to = (after ?? pieces[last]).to;
        thresholdAt = (index) => {
          const reference = before && index <= before.to ? referenceBefore : after && index >= after.from ? referenceAfter : referencePassage;
          return Math.max(MIN_SHARPNESS, MOMENT_SHARP_RATIO * reference);
        };
      }
    }
  }
  const shot = frames.slice(from, to + 1);

  const anchorTime = frames[anchor].timeSeconds;
  const distance = (/** @type {T} */ candidate) => Math.abs(candidate.timeSeconds - anchorTime);
  // La plus proche de l'ancre ; à égalité de distance, la plus nette.
  const closer = (/** @type {T} */ chosen, /** @type {T} */ candidate) => {
    const gap = distance(candidate) - distance(chosen);
    if (gap < -DISTANCE_EPSILON) return candidate;
    if (Math.abs(gap) <= DISTANCE_EPSILON && candidate.sharpness > chosen.sharpness) return candidate;
    return chosen;
  };
  const sharpThreshold = thresholdAt;
  const isSharp = shot.map((candidate, offset) => sharpThreshold !== null && candidate.sharpness >= sharpThreshold(from + offset));
  const details = { shot, isSharp, distance };
  if (thresholdAt) {
    for (const tier of MOMENT_TIERS) {
      const sharp = shot.filter((candidate, offset) => isSharp[offset] && distance(candidate) <= tier + DISTANCE_EPSILON);
      if (sharp.length > 0) return { frame: sharp.reduce(closer), quality: "sharp", ...details };
    }
  }
  // Rien de net : la plus nette du plan à ±1,0 s (à égalité, la plus proche).
  const near = shot.filter((candidate) => distance(candidate) <= MOMENT_TIERS[MOMENT_TIERS.length - 1] + DISTANCE_EPSILON);
  const sharpest = near.reduce((chosen, candidate) => {
    if (candidate.sharpness > chosen.sharpness) return candidate;
    return candidate.sharpness === chosen.sharpness ? closer(chosen, candidate) : chosen;
  });
  if (sharpest.sharpness >= MIN_SHARPNESS) return { frame: sharpest, quality: "best_available", ...details };
  // Le plan de l'ancre est tout uni (court passage au noir ou flash entre deux
  // plans, ou noir du tout début) : l'image texturée la plus proche de l'ancre
  // parmi TOUTES les images à ±1,0 s, même d'un plan voisin (à égalité, la
  // plus nette), plutôt qu'une erreur. « blank_moment » seulement si toute la
  // fenêtre de ±1,0 s est unie.
  const textured = frames.filter((candidate) => distance(candidate) <= MOMENT_TIERS[MOMENT_TIERS.length - 1] + DISTANCE_EPSILON && candidate.sharpness >= MIN_SHARPNESS);
  if (textured.length === 0) throw new WorkerError("unsupported", "blank_moment");
  return { frame: textured.reduce(closer), quality: "best_available", ...details };
}

// ---- Image du moment, règle « v3 » (lot « netteté » des retours du build 5) ----
//
// La v2 juge la netteté sur l'image ENTIÈRE réduite à 96 × 96 px : quand une
// personne bouge devant un décor fixe (ou sous un texte incrusté), le décor
// reste net, toutes les images passent pour nettes, et la v2 garde l'image de
// la pause, floue (étude « netteté », 6 pauses sur 6 sur une vidéo de
// synthèse). La v3 part du choix v2 et, dans le même plan, au plus près, à
// ±1,0 s au plus, préfère l'image où ça BOUGE LE MOINS : celle-ci a le moins
// de flou de mouvement. Toujours une seule image, sans IA.
//
// Valeurs de départ, d'une vidéo de synthèse : À RÉGLER sur de vraies vidéos
// (scripts/comparer-moments.js). Le chiffre à changer est MOMENT_CALM_RATIO.

/** L'image calme doit bouger au plus 60 % autant que le choix v2. */
export const MOMENT_CALM_RATIO = 0.6;
/** Sous ce mouvement (écart moyen de gris, sur 255, ramené à 1/30 s), le
 * choix v2 ne bouge pas assez pour être remplacé : bruit de compression d'une
 * vidéo immobile, jamais une raison de changer d'image. */
export const MOMENT_CALM_MIN_MOTION = 1;
/** L'image calme doit garder au moins 95 % de la netteté du choix v2 : une
 * image plus calme du MÊME sujet n'est pas moins nette. Une image où la
 * personne (le vêtement) est en partie ou tout à fait sortie du cadre bouge
 * peu (moins de surface en mouvement) mais perd du détail : jamais choisie.
 * À RÉGLER sur de vraies vidéos, comme MOMENT_CALM_RATIO. */
export const MOMENT_CALM_MAX_SHARPNESS_LOSS = 0.05;
/** Cadence de référence du mouvement : un écart entre deux images est ramené
 * à ce qu'il serait à 30 images par seconde. */
const MOTION_REFERENCE_SECONDS = 1 / 30;

/**
 * Écart moyen de gris (0 à 255) entre deux petites images rouge-vert-bleu de
 * même taille (même formule de gris que scoreFrame). Logique pure.
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 */
export function grayDifference(a, b) {
  const pixels = Math.min(a.length, b.length) / 3;
  if (pixels < 1) return 0;
  let total = 0;
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const base = pixel * 3;
    const grayA = 0.299 * (a[base] ?? 0) + 0.587 * (a[base + 1] ?? 0) + 0.114 * (a[base + 2] ?? 0);
    const grayB = 0.299 * (b[base] ?? 0) + 0.587 * (b[base + 1] ?? 0) + 0.114 * (b[base + 2] ?? 0);
    total += Math.abs(grayA - grayB);
  }
  return total / pixels;
}

/**
 * Mouvement depuis l'image précédente, ramené à 1/30 s (les images ne sont
 * pas toujours espacées pareil : 60 images/s, cadence variable). Écart de
 * temps nul ou négatif : compté comme 1/30 s.
 * @param {number} difference grayDifference des deux images.
 * @param {number} gapSeconds Écart de temps entre elles.
 */
export function motionPerFrame(difference, gapSeconds) {
  if (!(gapSeconds > 0)) return difference;
  return (difference * MOTION_REFERENCE_SECONDS) / gapSeconds;
}

/**
 * Règle v3 de l'image du moment. Logique pure. Chaque image peut porter
 * `motionBefore` : son mouvement depuis l'image précédente de la passe 1
 * (motionPerFrame), absent pour la première.
 * 1. Choix v2 (pickSharpMoment). « best_available » : rendu tel quel.
 * 2. Mouvement d'une image = le plus grand des deux écarts avec ses
 *    voisines DU MÊME PLAN (une image doublée, identique à sa voisine, n'est
 *    donc pas prise pour une image calme) ; une seule voisine dans le plan :
 *    cet écart ; aucune : inconnu, jamais préférée.
 * 3. Choix v2 au mouvement inconnu, ou sous MOMENT_CALM_MIN_MOTION : gardé.
 * 4. Paliers ±0,25 s, ±0,5 s, ±1,0 s depuis l'ancre : parmi les images
 *    NETTES du plan, la plus calme (à égalité, la plus proche) ; acceptée au
 *    PREMIER palier où elle bouge au plus MOMENT_CALM_RATIO fois autant que
 *    le choix v2, sans perdre plus de MOMENT_CALM_MAX_SHARPNESS_LOSS de sa
 *    netteté (sujet sorti du cadre). Sinon, le choix v2.
 * @template {FrameScore & { timeSeconds: number, motionBefore?: number }} T
 * @param {readonly T[]} candidates
 * @param {number} atSeconds
 * @returns {{ frame: T, quality: "sharp" | "best_available", calm: boolean }}
 */
export function pickCalmMoment(candidates, atSeconds) {
  const choice = sharpMomentChoice(candidates, atSeconds);
  const kept = { frame: choice.frame, quality: choice.quality, calm: false };
  if (choice.quality !== "sharp") return kept;
  const { shot, isSharp, distance } = choice;
  const motionAt = (/** @type {number} */ offset) => {
    const before = offset > 0 ? shot[offset].motionBefore : undefined;
    const after = offset < shot.length - 1 ? shot[offset + 1].motionBefore : undefined;
    const known = [before, after].filter((value) => typeof value === "number" && Number.isFinite(value));
    return known.length === 0 ? null : Math.max(.../** @type {number[]} */ (known));
  };
  const motions = shot.map((_, offset) => motionAt(offset));
  const chosenOffset = shot.indexOf(choice.frame);
  const chosenMotion = chosenOffset >= 0 ? motions[chosenOffset] : null;
  if (chosenMotion === null || chosenMotion < MOMENT_CALM_MIN_MOTION) return kept;
  for (const tier of MOMENT_TIERS) {
    let calmest = -1;
    for (let offset = 0; offset < shot.length; offset += 1) {
      const motion = motions[offset];
      if (!isSharp[offset] || motion === null || distance(shot[offset]) > tier + DISTANCE_EPSILON) continue;
      const best = calmest < 0 ? null : /** @type {number} */ (motions[calmest]);
      if (best === null || motion < best - DISTANCE_EPSILON || (Math.abs(motion - best) <= DISTANCE_EPSILON && distance(shot[offset]) < distance(shot[calmest]))) calmest = offset;
    }
    if (
      calmest >= 0 &&
      calmest !== chosenOffset &&
      /** @type {number} */ (motions[calmest]) <= MOMENT_CALM_RATIO * chosenMotion &&
      shot[calmest].sharpness >= (1 - MOMENT_CALM_MAX_SHARPNESS_LOSS) * choice.frame.sharpness
    ) {
      return { frame: shot[calmest], quality: "sharp", calm: true };
    }
  }
  return kept;
}

/**
 * @template {FrameScore & { timeSeconds: number }} T
 * @param {readonly T[]} candidates
 * @param {{ minFrames: number, maxFrames: number }} limits
 * @returns {T[]} Images gardées, dans l'ordre du temps.
 *
 * 1. Nettes : au moins 40 % de la netteté des meilleures (80e centile) ;
 * 2. réparties : la vidéo est coupée en `maxFrames` tranches égales, et la
 *    plus nette de chaque tranche est gardée si elle n'est pas un
 *    quasi-doublon d'une image déjà gardée ;
 * 3. complétées : les plus nettes qui restent, sans quasi-doublon ;
 * 4. au moins `minFrames` (si la vidéo en a assez) : une vidéo presque fixe
 *    n'offre parfois que 2 ou 3 images vraiment différentes ; on ajoute
 *    alors les images les plus éloignées dans le temps de celles déjà
 *    gardées (d'abord celles qui ne sont pas unies).
 */
export function selectFrames(candidates, { minFrames, maxFrames }) {
  if (candidates.length === 0 || maxFrames <= 0) return [];
  const threshold = Math.max(MIN_SHARPNESS, BLUR_RATIO * percentile(candidates.map((candidate) => candidate.sharpness), 0.8));
  const good = candidates.filter((candidate) => candidate.sharpness >= threshold);
  /** @type {T[]} */
  const kept = [];
  const isNew = (/** @type {T} */ candidate) => !kept.includes(candidate) && !kept.some((other) => isNearDuplicate(other, candidate));

  // 2. Une par tranche de temps.
  const first = Math.min(...candidates.map((candidate) => candidate.timeSeconds));
  const last = Math.max(...candidates.map((candidate) => candidate.timeSeconds));
  const span = Math.max(last - first, 1e-6);
  for (let slice = 0; slice < maxFrames; slice += 1) {
    const from = first + (slice * span) / maxFrames;
    const to = first + ((slice + 1) * span) / maxFrames;
    const inSlice = good
      .filter((candidate) => candidate.timeSeconds >= from && (slice === maxFrames - 1 ? candidate.timeSeconds <= to : candidate.timeSeconds < to))
      .sort((a, b) => b.sharpness - a.sharpness);
    const chosen = inSlice.find(isNew);
    if (chosen) kept.push(chosen);
  }

  // 3. Les plus nettes qui restent.
  for (const candidate of [...good].sort((a, b) => b.sharpness - a.sharpness)) {
    if (kept.length >= maxFrames) break;
    if (isNew(candidate)) kept.push(candidate);
  }

  // 4. Le minimum, si la vidéo est presque fixe.
  const target = Math.min(minFrames, maxFrames, candidates.length);
  while (kept.length < target) {
    const rest = candidates.filter((candidate) => !kept.includes(candidate));
    const textured = rest.filter((candidate) => candidate.sharpness >= MIN_SHARPNESS);
    const pool = textured.length > 0 ? textured : rest;
    let best = pool[0];
    let bestGap = -1;
    for (const candidate of pool) {
      const gap = kept.length === 0 ? candidate.sharpness : Math.min(...kept.map((other) => Math.abs(other.timeSeconds - candidate.timeSeconds)));
      if (gap > bestGap || (gap === bestGap && candidate.sharpness > best.sharpness)) {
        best = candidate;
        bestGap = gap;
      }
    }
    kept.push(best);
  }
  return kept.sort((a, b) => a.timeSeconds - b.timeSeconds);
}
