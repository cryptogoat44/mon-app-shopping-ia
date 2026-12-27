// Build 9, lot « TikTok officiel » : la géométrie de l'écran du lecteur officiel (components/official-spot.tsx), celle
// des croquis v3 validés par le fondateur le 8 décembre 2026 (gen.js, `frameV3`, `carrousel`, `ligne44`, `ttOverlay`).
// Logique pure, testée. Imports relatifs : fichier testé par vitest.
//
// Sous la vidéo : 4 pt, notre barre et sa rangée (108), puis UNE ligne de 44 pt (« Vidéo TikTok de @compte » /
// « Ouvrir dans TikTok » à gauche, « Toute l'image » à droite). La vidéo prend tout le reste, au format 9:16 :
// 316 × 563 pt sur un iPhone de 390 × 844, 251 × 447 sur l'iPhone SE. Des photos : le cadre prend aussi la place de la
// barre (56), « ‹ 3 / 8 › » à la place de la rangée : 348 × 619.
import type { CropRect } from "@monapp/shared-types";
import { CONTROLS_HEIGHT, CONTROLS_ROW_HEIGHT, SCRUB_ZONE_HEIGHT, type FrameRect } from "./player-state";
import { positionText } from "./viewer-state";

/** La barre du haut (« ‹ Retour / Fermer »). */
export const OFFICIAL_NAV_HEIGHT = 44;
/** L'écart entre la vidéo et notre barre. */
export const OFFICIAL_GAP = 4;
/** La ligne sous la rangée : l'attribution sur deux lignes, « Toute l'image ». */
export const OFFICIAL_LINE_HEIGHT = 44;
/** Sans barre d'accueil (iPhone SE), cette ligne finit au bord même de l'écran, et l'onglet des pièces y était coupé (rapport du
 * simulateur sur d55147f, 27 décembre 2026) : elle remonte de ces points, sans toucher « Lecture ». La vidéo ne change pas. */
export const OFFICIAL_LINE_LIFT = 3;
/** Sous la vidéo : 4 + 108 + 44 = 156. */
export const OFFICIAL_BELOW_VIDEO = OFFICIAL_GAP + CONTROLS_HEIGHT + OFFICIAL_LINE_HEIGHT;
/** Des photos : le cadre prend aussi la place de la barre (la rangée « ‹ 3 / 8 › » reste). */
export const OFFICIAL_PHOTO_EXTRA = SCRUB_ZONE_HEIGHT;
/** Relecture finale du build 9 : une publication à plusieurs éléments dont une vidéo (Instagram). Sous le cadre, la
 * rangée « ‹ 3 / 8 › » PUIS notre barre pour l'élément vidéo (sa place reste réservée sous une photo : rien ne saute
 * d'un élément à l'autre) : 4 + 52 + 108 + 44 = 208, et tout tient sur l'écran. */
export const OFFICIAL_BELOW_MIXED = OFFICIAL_BELOW_VIDEO + CONTROLS_ROW_HEIGHT;
/** Les marges de l'écran, de chaque côté. */
export const OFFICIAL_SIDE_GUTTER = 16;
/** Plancher de lisibilité (comme le lecteur du build 6) : en dessous seulement, l'écran défile. */
export const OFFICIAL_MIN_HEIGHT = 240;
const PORTRAIT = 9 / 16;
/** Build 11 : les formats qu'une publication d'Instagram peut avoir (du 9:16 au paysage 1,91:1) ; hors de ces bornes,
 * le format le plus proche. */
export const OFFICIAL_POST_ASPECT = { min: PORTRAIT, max: 1.91 } as const;

export type OfficialKind = "video" | "photos";

/** Build 11 : le format d'une publication (largeur ÷ hauteur), borné ; null s'il n'est pas lisible. */
export function postAspect(aspect: number | null | undefined): number | null {
  if (typeof aspect !== "number" || !Number.isFinite(aspect) || aspect <= 0) return null;
  return Math.min(OFFICIAL_POST_ASPECT.max, Math.max(OFFICIAL_POST_ASPECT.min, aspect));
}

/** Le cadre du lecteur officiel : hauteur = hauteur sûre − 44 − 156 (+ 56 pour des photos) ; largeur = 9/16 de la
 * hauteur, arrondie vers le bas ; bornée par la largeur sûre moins les marges (alors la hauteur suit). Jamais sous le
 * plancher quand la largeur le permet. `safeWidth`, `safeHeight` : l'écran sans les encarts du système. `mixed` (des
 * photos seulement) : une publication dont un élément est une vidéo, la rangée et notre barre sous le cadre.
 * `aspect` (build 11, une publication mêlée seulement) : son format, lu par la pré-lecture AVANT l'ouverture ; le
 * cadre le prend (toute la largeur, la hauteur qui en découle, bornée par la place) au lieu du 9:16. */
export function officialFrame(safeWidth: number, safeHeight: number, kind: OfficialKind, mixed = false, aspect: number | null = null): { width: number; height: number } {
  const maxWidth = Math.max(0, safeWidth - 2 * OFFICIAL_SIDE_GUTTER);
  // Des photos seules gardent leur grand cadre (la place de la barre en plus). Essai du 14 décembre 2026 : les ramener
  // au cadre d'une vidéo ne réglait pas les photos « coupées » de TikTok et les rétrécissait (« ça rétrécit beaucoup
  // trop les photos », le fondateur) : retiré.
  const below = kind !== "photos" ? OFFICIAL_BELOW_VIDEO : mixed ? OFFICIAL_BELOW_MIXED : OFFICIAL_BELOW_VIDEO - OFFICIAL_PHOTO_EXTRA;
  const wanted = safeHeight - OFFICIAL_NAV_HEIGHT - below;
  // Build 11 (croquis 20 validé par le fondateur le 15 décembre 2026, « Instagram mêlé en plein cadre ») : une
  // publication mêlée au format connu a un cadre à SON format, le même pour chaque élément (Instagram les met tous au
  // format de la publication) ; l'image le remplit, plus de bandes grises autour d'une photo 4:5 dans un cadre 9:16.
  const fitted = kind === "photos" && mixed ? postAspect(aspect) : null;
  if (fitted !== null) {
    const height = Math.max(0, Math.min(Math.floor(maxWidth / fitted), wanted));
    // Arrondie au point le plus proche (jamais plus large que la place) : l'image remplit le cadre, au point près.
    return { width: Math.min(maxWidth, Math.round(height * fitted)), height };
  }
  const maxByWidth = Math.floor(maxWidth / PORTRAIT);
  // Bornée par maxByWidth, la largeur (9/16 de la hauteur, vers le bas) ne dépasse jamais la largeur sûre.
  const height = Math.max(0, Math.min(maxByWidth, Math.max(wanted, Math.min(OFFICIAL_MIN_HEIGHT, maxByWidth))));
  return { width: Math.floor(height * PORTRAIT), height };
}

/** Le lecteur de TikTok est rendu plus grand puis réduit à l'écran, dans notre page hôte (lib/player-host-page.ts,
 * tiktokScaleRule) : sa colonne, son en-tête et son logo deux fois plus petits, tous visibles. RÉGLAGE (pas un
 * interrupteur) : 1 si le prototype sur l'iPhone montre que TikTok met mal en page ou que l'image se dégrade. */
export const TIKTOK_PLAYER_SCALE = 0.5;

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/** « Toute l'image » d'une vidéo ou de photos TikTok : la zone sans la colonne de droite ni l'en-tête de l'auteur,
 * que TikTok dessine PAR-DESSUS l'image. À l'échelle 1, c'est la zone d'examen BLANK_ZONE (gauche 6 %, haut 15 %,
 * droite 80 %, bas 85 %) ; réduite, ses marges le sont d'autant (0,5 : 3 %, 7,5 %, 90 %, 92,5 %). */
export function tiktokWholeZone(scale: number): FrameRect {
  const s = Number.isFinite(scale) && scale > 0 ? Math.min(1, scale) : 1;
  return { left: round4(0.06 * s), top: round4(0.15 * s), right: round4(1 - 0.2 * s), bottom: round4(1 - 0.15 * s) };
}

/** La même zone, en rectangle de recherche (proportions de l'image entière). */
export function tiktokWholeCrop(scale: number): CropRect {
  const zone = tiktokWholeZone(scale);
  return { x: zone.left, y: zone.top, width: round4(zone.right - zone.left), height: round4(zone.bottom - zone.top) };
}

/** « Toute l'image » d'Instagram (variante A, en-tête gardé) : l'image de la vidéo (ou de la photo) sous l'en-tête, en
 * proportions du cadre entier (l'image posée est le cadre entier, en-tête compris, comme à l'écran). `rect` : le
 * rectangle exact de l'image, envoyé par le script (points de la vue web, en-tête compris) ; à défaut, tout ce qui est
 * sous l'en-tête ; sans en-tête connu, toute l'image. */
export function instagramWholeCrop(frame: { width: number; height: number }, header: number | null, rect: { x: number; y: number; width: number; height: number } | null): CropRect {
  const whole: CropRect = { x: 0, y: 0, width: 1, height: 1 };
  if (!(frame.width > 0) || !(frame.height > 0)) return whole;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  if (rect && rect.width > 0 && rect.height > 0) {
    const x = clamp(rect.x / frame.width);
    const y = clamp(rect.y / frame.height);
    const width = Math.min(1 - x, rect.width / frame.width);
    const height = Math.min(1 - y, rect.height / frame.height);
    if (width > 0.05 && height > 0.05) return { x: round4(x), y: round4(y), width: round4(width), height: round4(height) };
  }
  if (header !== null && header > 0 && header < frame.height * 0.5) {
    const top = round4(header / frame.height);
    return { x: 0, y: top, width: 1, height: round4(1 - top) };
  }
  return whole;
}

/** Le compteur des photos : « 3 / 8 » quand le nombre est connu, sinon « 3 » (jamais un total deviné). */
export function photoPositionText(index: number, count: number | null): string {
  if (count === null || !Number.isFinite(count) || count < 1) return String(Math.max(0, Math.floor(Number.isFinite(index) ? index : 0)) + 1);
  return positionText(index, count);
}

/** Build 10 : le compte tel qu'il s'écrit sur le cadre du lecteur d'Instagram (« @compte » : le même dans toutes les
 * langues, ce n'est pas un texte à traduire). */
export const accountTag = (handle: string): string => `@${handle}`;
