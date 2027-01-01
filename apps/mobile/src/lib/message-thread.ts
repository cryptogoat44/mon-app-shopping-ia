// Build 11, la messagerie plus belle (croquis « Conversation » et
// « Conversations » validés par le fondateur le 14 décembre 2026) : la mise
// en page d'une conversation, sans écran, testée à part
// (tests/messages-verre.test.ts).
// - Les messages qui se suivent du même membre forment un groupe : 2 points
//   entre eux, et un coin plus petit du côté où ils se touchent.
// - L'heure n'est plus écrite dans chaque bulle : une ligne « Aujourd'hui ·
//   14 h 28 » s'intercale quand le jour change ou après un long silence.
// - La liste des conversations dit l'heure du dernier message comme le
//   croquis : « 14 h 32 » aujourd'hui, « Hier », « lun. », puis « 2 nov. ».
// - Le menu en verre d'un message se pose sous le message touché, qu'il
//   remonte s'il le faut pour que tout tienne à l'écran, au-dessus du
//   clavier quand il est ouvert.
// - Retour du fondateur du 15 décembre 2026 (capture : appui long sur le
//   dernier message, le menu posé dessous, sur la zone d'écriture, « ça rend
//   mal ») : sans la place sous le message (au-dessus de la zone d'écriture,
//   du clavier ou du bord sûr), le menu s'ouvre AU-DESSUS de lui et le
//   message reste à sa place (croquis 19 « le menu s'ouvre vers le haut »).
// Imports relatifs : fichier testé par vitest.
import { firstOfMonth } from "./format";
import { localDateText } from "./intl-cache";
import type { Locale } from "./preferences";
import { recentDayLabel } from "./recent-searches";
import { SMALLEST_TEXT_CAP } from "./text-fit";

/** Au-delà de ce silence, une ligne de date et d'heure s'intercale, même le même jour. */
export const SEPARATOR_GAP_MS = 60 * 60_000;
/** Au-delà de ce silence, un nouveau groupe commence, même sans changement de membre. */
export const GROUP_GAP_MS = 10 * 60_000;

/** Place d'une bulle dans son groupe : seule, première, au milieu, dernière. */
export type BubblePosition = "alone" | "first" | "middle" | "last";

export interface ThreadSlot {
  position: BubblePosition;
  /** « Aujourd'hui · 14 h 28 », au-dessus de ce message ; null : rien. */
  separator: string | null;
}

const INTL: Record<Locale, string> = { fr: "fr-FR", en: "en-US" };

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

// Lot 7 (fluidité) puis point 74 des retours du build 12 : « Aujourd'hui », « Hier » et l'heure d'aujourd'hui dépendent
// du jour en cours, donné par l'écran (`now`) depuis l'horloge commune (lib/use-clock.ts, useDayStart), qui prévient
// l'affichage à minuit, au retour sur l'écran et au retour au premier plan.

/** Jours entiers entre deux dates, à l'heure de l'appareil (arrondi : un jour de changement d'heure dure 23 ou 25 heures). */
function daysBetween(date: Date, now: Date): number {
  return Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
}

/** L'heure, à l'heure de l'appareil, comme ailleurs dans l'app (lib/format.ts,
 * formatReadAt) : « 14 h 28 », « 9 h 05 » ; « 2:28 pm », « 9:05 am ». */
export function clockTime(date: Date, locale: Locale): string {
  const minutes = String(date.getMinutes()).padStart(2, "0");
  if (locale === "fr") return `${date.getHours()} h ${minutes}`;
  const hours12 = date.getHours() % 12 === 0 ? 12 : date.getHours() % 12;
  return `${hours12}:${minutes} ${date.getHours() < 12 ? "am" : "pm"}`;
}

/** La ligne entre deux moments d'une conversation : « Aujourd'hui · 14 h 28 »,
 * « Hier · 21 h 10 », « Lundi 2 novembre · 9 h 05 » ; « Today · 2:28 pm ». */
export function separatorLabel(iso: string, locale: Locale, now: Date = new Date()): string {
  const day = recentDayLabel(iso, locale, now);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${clockTime(new Date(iso), locale)}`;
}

/** Croquis 59 « Réactions comme Instagram » (validé par le fondateur le 18 décembre 2026) : la date en tête du menu
 * d'un message, le jour en mots puis l'heure comme partout dans l'app (clockTime) ; le menu écrit le jour en capitales
 * (« HIER, 23 h 27 »). Le jour : « Aujourd'hui », « Hier », le jour de la semaine jusqu'à six jours (« lundi »), puis la
 * date (« 2 novembre », l'année seulement si ce n'est pas l'année en cours). Date illisible : null (pas de ligne). */
export function messageMenuDate(iso: string, locale: Locale, now: Date = new Date()): { day: string; time: string } | null {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  const days = daysBetween(date, now);
  // L'heure ne se coupe jamais en deux (relecture du lot 6 : « AUJOURD'HUI, 13 h / 30 » en texte très agrandi) :
  // des espaces insécables entre ses morceaux, comme « 129 € » sur le croquis 59.
  const time = clockTime(date, locale).replace(/ /g, "\u00a0");
  // Une date un peu en avance (horloge de l'appareil) reste « aujourd'hui ».
  if (days <= 1) return { day: recentDayLabel(iso, locale, now), time };
  if (days < 7) return { day: localDateText(date, INTL[locale], { weekday: "long" }), time };
  const sameYear = date.getFullYear() === now.getFullYear();
  return { day: firstOfMonth(localDateText(date, INTL[locale], { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) }), locale), time };
}

/** L'heure du dernier message, dans la liste des conversations : « 14 h 32 »
 * aujourd'hui, « Hier », le jour de la semaine (« lun. », « Mon ») jusqu'à
 * six jours, puis la date courte (« 2 nov. », « Nov 2 »), l'année seulement
 * si ce n'est pas l'année en cours. Date illisible : rien. */
export function conversationTime(iso: string, locale: Locale, now: Date = new Date()): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const days = daysBetween(date, now);
  // Une date un peu en avance (horloge de l'appareil) reste « aujourd'hui ».
  if (days <= 0) return clockTime(date, locale);
  if (days === 1) return recentDayLabel(iso, locale, now);
  if (days < 7) return localDateText(date, INTL[locale], { weekday: "short" });
  const sameYear = date.getFullYear() === now.getFullYear();
  return firstOfMonth(localDateText(date, INTL[locale], { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }), locale);
}

/** La même heure, en mots entiers pour VoiceOver (analyse VoiceOver du 16 décembre 2026 : « lun. », « 2 nov. » se
 * lisaient tels quels) : « 14 h 32 », « hier », « lundi », « 2 novembre » ; « 2:32 pm », « yesterday », « Monday »,
 * « November 2 ». Date illisible : rien. */
export function conversationTimeSpoken(iso: string, locale: Locale, now: Date = new Date()): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const days = daysBetween(date, now);
  if (days <= 0) return clockTime(date, locale);
  if (days === 1) return recentDayLabel(iso, locale, now);
  if (days < 7) return localDateText(date, INTL[locale], { weekday: "long" });
  const sameYear = date.getFullYear() === now.getFullYear();
  return firstOfMonth(localDateText(date, INTL[locale], { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) }), locale);
}

/** Pour chaque message (du plus ancien au plus récent) : sa place dans son
 * groupe, et la ligne de date à poser au-dessus de lui. Le premier message
 * affiché a toujours la sienne ; ensuite, quand le jour change ou après plus
 * d'une heure de silence. Un groupe s'arrête au changement de membre, à une
 * ligne de date, ou après dix minutes de silence. */
export function threadLayout(messages: readonly { createdAt: string; mine: boolean }[], locale: Locale, now: Date = new Date()): ThreadSlot[] {
  const times = messages.map((message) => new Date(message.createdAt));
  const separators = messages.map((message, index) => {
    if (index === 0) return separatorLabel(message.createdAt, locale, now);
    const previous = times[index - 1]!;
    const current = times[index]!;
    const sameDay = startOfDay(previous) === startOfDay(current);
    const gap = current.getTime() - previous.getTime();
    return !sameDay || gap >= SEPARATOR_GAP_MS ? separatorLabel(message.createdAt, locale, now) : null;
  });
  // Un nouveau groupe commence-t-il à ce message ?
  const breaks = messages.map((message, index) => {
    if (index === 0 || separators[index] !== null) return true;
    if (messages[index - 1]!.mine !== message.mine) return true;
    return times[index]!.getTime() - times[index - 1]!.getTime() > GROUP_GAP_MS;
  });
  return messages.map((_, index) => {
    const joinedAbove = !breaks[index];
    const joinedBelow = index + 1 < messages.length && !breaks[index + 1];
    const position: BubblePosition = joinedAbove ? (joinedBelow ? "middle" : "last") : joinedBelow ? "first" : "alone";
    return { position, separator: separators[index]! };
  });
}

/** Les coins plus petits d'une bulle, du côté de son auteur (à droite pour
 * vous, à gauche pour l'autre membre), comme le croquis : en bas pour une
 * bulle seule ou la première d'un groupe, en haut et en bas au milieu, en
 * haut pour la dernière. */
export function bubbleCorners(position: BubblePosition): { smallTop: boolean; smallBottom: boolean } {
  return { smallTop: position === "middle" || position === "last", smallBottom: position !== "last" };
}

/** La bulle touche-t-elle la précédente (2 points d'écart au lieu d'un nouveau groupe) ? */
export function joinedAbove(position: BubblePosition): boolean {
  return position === "middle" || position === "last";
}

export interface MenuPlacement {
  /** Le menu sous le message (la mise en page d'avant) ou, faute de place dessous, au-dessus de lui. */
  side: "below" | "above";
  /** Haut du message soulevé, dans la fenêtre. */
  previewTop: number;
  /** Hauteur de la place du message soulevé (un très long message y est réduit : previewFitFor). */
  previewHeight: number;
  /** Haut du menu : juste sous le message ; au-dessus de lui, son bas posé sur la capsule des réactions (ou à `gap`
   * du message sans elle). */
  menuTop: number;
}

/** La pastille des réactions (ou du cœur) pend de ce nombre de points sous la bulle qui en porte une ; la conversation
 * lui garde cette place sous la bulle, et le menu posé sous le message soulevé aussi (croquis 59 : la bulle soulevée et
 * le menu ne se touchent jamais, 10 points entre eux). */
export const REACTION_BADGE_OVERHANG = 16;

/** La largeur de la pastille des réactions, donnée et non mesurée (retour du build 15 : sur « ? », le smiley était
 * coupé en deux). Posée sous la bulle, la pastille était mesurée par iOS dans la largeur de la bulle : sur une bulle
 * d'un caractère, il restait 14 points pour un émoji qui en demande 18. Un émoji de 14 a une place de 20 ; un cœur, sa
 * taille. Autour : 2 de cerne et 4 de marge de chaque côté. */
export const REACTION_GLYPH_ROOM = 20;
export const REACTION_HEART = 13;
export function reactionPillWidth(count: number, kind: "emoji" | "heart" = "emoji"): number {
  const shown = Math.max(1, count);
  const [room, gap] = kind === "emoji" ? [REACTION_GLYPH_ROOM, 1] : [REACTION_HEART, 3];
  return Math.max(28, 2 * (2 + 4) + shown * room + (shown - 1) * gap);
}

/** Le bas de la zone où le menu peut se poser, dans la fenêtre : au-dessus du
 * bord sûr du bas ou, s'il est ouvert, du clavier, avec une marge. Sur
 * l'iPhone, le clavier reste au-dessus d'une fenêtre (Modal) : un menu posé
 * dessous était caché (appui long en écrivant). Retour du fondateur du 15
 * décembre 2026 : au-dessus aussi de la zone d'écriture de la conversation
 * (`composerHeight`, posée sur le clavier ou, fermé, sur le bas de l'écran,
 * bord sûr compris) ; le menu ne se pose plus sur elle. */
export function menuBottom(input: { windowHeight: number; insetBottom: number; keyboardHeight: number; composerHeight?: number; margin: number }): number {
  const { windowHeight, insetBottom, keyboardHeight, composerHeight = 0, margin } = input;
  return windowHeight - Math.max(insetBottom, keyboardHeight + composerHeight) - margin;
}

/** Où le message peut se poser entre `low` (son haut au plus haut) et `high` (son bas au plus bas) : à sa place s'il
 * y tient, sinon déplacé juste assez ; plus haut que la place, il y est réduit (previewFitFor). `fits` : faux quand,
 * même réduit à rien, il n'y a pas la place (le menu sortirait de l'écran de ce côté). */
function fitPreview(anchorTop: number, anchorHeight: number, low: number, high: number): { previewTop: number; previewHeight: number; fits: boolean } {
  const previewHeight = Math.max(0, Math.min(anchorHeight, high - low));
  return { previewTop: Math.max(low, Math.min(anchorTop, high - previewHeight)), previewHeight, fits: high >= low };
}

/** Où poser le message touché, la capsule des réactions et le menu.
 * - Sous le message (la mise en page d'avant, gardée quand elle tient) : la
 *   capsule au-dessus du message, le menu dessous.
 * - Retour du fondateur du 15 décembre 2026 : sans la place dessous (le
 *   dernier message, juste au-dessus de la zone d'écriture), le menu s'ouvre
 *   au-dessus : de haut en bas, le menu, la capsule, le message, qui reste à
 *   sa place (croquis 19). La capsule reste toujours collée au haut du message.
 * - Sans place ni dessous ni dessus sans bouger le message, le côté qui le
 *   déplace le moins ; à égalité, dessous, comme avant. Jamais un côté où le
 *   menu sortirait de l'écran quand l'autre tient ; si aucun ne tient (texte
 *   très agrandi, clavier ouvert), au-dessus : le menu reste sous la zone de
 *   l'heure, le message est réduit à la place restante.
 * Le message ne passe jamais au-dessus de `messageTop` (le bas de l'en-tête
 * de l'écran) ni le reste au-dessus de `top` ; un message plus haut que la
 * place restante y est réduit pour tenir en entier (previewFitFor, recette du
 * lot 6 ; il était coupé avant). `top` et `bottom` : la zone
 * utilisable (marges, bords sûrs, clavier et zone d'écriture déjà ôtés) ;
 * `capsuleHeight` : 0 sans capsule ; `side` : un côté imposé (la confirmation
 * de « Supprimer » garde celui du menu : rien ne saute).
 * Croquis 59 : `overhang`, ce qui pend sous le message soulevé (la pastille
 * de ses réactions, REACTION_BADGE_OVERHANG ; 0 sans elle) : le menu posé
 * dessous commence `gap` points sous elle, jamais sur elle. Au-dessus, rien
 * ne change : la pastille pend vers le bas, loin du menu.
 * Lot 11 : `need`, la hauteur qu'il faut au message pour rester lisible (0 :
 * la règle d'avant). Un seul côté la lui laisse : celui-là, même s'il déplace
 * plus le message ; aucun : le côté qui lui en laisse le plus. Recette du lot
 * 10 (iPhone SE, très grand texte) : l'en-tête, très haut, ne laissait
 * qu'une ligne au message, menu dessous, quand il y en avait deux, menu
 * au-dessus. */
export function menuPlacement(input: {
  anchorTop: number;
  anchorHeight: number;
  menuHeight: number;
  top: number;
  bottom: number;
  gap: number;
  capsuleHeight?: number;
  messageTop?: number;
  side?: MenuPlacement["side"];
  overhang?: number;
  need?: number;
}): MenuPlacement {
  const { anchorTop, anchorHeight, menuHeight, top, bottom, gap, capsuleHeight = 0 } = input;
  const overhang = Math.max(0, input.overhang ?? 0);
  const messageTop = Math.max(top, input.messageTop ?? top);
  // La place de la capsule au-dessus du message (elle et son écart) ; rien sans elle.
  const capsule = capsuleHeight > 0 ? capsuleHeight + gap : 0;
  const below = fitPreview(anchorTop, anchorHeight, Math.max(messageTop, top + capsule), bottom - gap - menuHeight - overhang);
  const above = fitPreview(anchorTop, anchorHeight, Math.max(messageTop, top + menuHeight + gap + capsule), bottom);
  const need = Math.min(anchorHeight, Math.max(0, input.need ?? 0)) - 0.01;
  const roomiest = Math.max(below.previewHeight, above.previewHeight) - 0.01;
  // Un côté convient s'il laisse au message la hauteur qu'il lui faut ou, si aucun ne la laisse, le plus de place.
  const suits = (option: { previewHeight: number }) => need <= 0 || option.previewHeight >= Math.min(need, roomiest);
  const chosen: MenuPlacement["side"] =
    below.fits && above.fits
      ? suits(below) !== suits(above)
        ? suits(below)
          ? "below"
          : "above"
        : Math.abs(below.previewTop - anchorTop) <= Math.abs(above.previewTop - anchorTop)
          ? "below"
          : "above"
      : below.fits
        ? "below"
        : "above";
  // Le côté imposé (« Supprimer ? ») seulement s'il tient encore : la confirmation, plus haute, ne sort pas de l'écran.
  const side = input.side && (input.side === "below" ? below.fits : above.fits) ? input.side : chosen;
  if (side === "below") {
    return { side: "below", previewTop: below.previewTop, previewHeight: below.previewHeight, menuTop: below.previewTop + below.previewHeight + overhang + gap };
  }
  return { side: "above", previewTop: above.previewTop, previewHeight: above.previewHeight, menuTop: above.previewTop - capsule - gap - menuHeight };
}

/** Recette du lot 6 (très grand texte, ×1,8 : le message soulevé tranché au milieu d'une ligne, sous le menu) : un
 * message plus haut que la place que lui laisse le menu (menuPlacement, `previewHeight`) n'est plus coupé, il est réduit
 * pour y tenir en entier, tenu par son coin haut du côté de son auteur (à droite pour les vôtres), comme le menu d'un
 * message d'iOS. null quand il tient à sa taille (rien ne change) ; une place nulle le réduit à rien (le menu seul,
 * comme avant). */
export function previewFitFor(anchorHeight: number, previewHeight: number, mine: boolean): { scale: number; origin: "top left" | "top right" } | null {
  if (!(anchorHeight > 0) || !(previewHeight < anchorHeight)) return null;
  return { scale: Math.max(0, previewHeight) / anchorHeight, origin: mine ? "top right" : "top left" };
}

/** Recette du lot 8 au simulateur (point 77, limite AX5 : la copie d'un long message, réduite par previewFitFor pour
 * tenir dans la place que lui laisse le menu, devenait illisible). Un message dont le texte est plus haut que cette
 * place n'est plus réduit : il en montre le DÉBUT, à la taille du texte de la conversation (son plafond compris), sur les
 * lignes qui y tiennent, terminé par « … ». `anchorHeight` : la bulle mesurée ; `textHeight` : son texte ;
 * `line` : la hauteur d'une de ses lignes ; `room` : la place (menuPlacement, `previewHeight`). Rend le nombre de lignes
 * gardées et la hauteur de la bulle ainsi raccourcie ; null quand le message tient (rien ne change : un message court,
 * ou à la taille normale), sans texte mesuré, ou quand même une ligne n'y tiendrait pas (la réduction d'avant). */
export function previewLinesFor(input: { anchorHeight: number; room: number; textHeight: number; line: number }): { lines: number; height: number } | null {
  const { anchorHeight, room, textHeight, line } = input;
  if (!(anchorHeight > room) || !(textHeight > 0) || !(line > 0)) return null;
  // Ce qui entoure le texte dans la bulle (ses marges, une citation, une carte) reste entier.
  const around = Math.max(0, anchorHeight - textHeight);
  const lines = Math.floor((room - around) / line + 0.001);
  if (lines < 1) return null;
  return { lines, height: around + lines * line };
}

/** Recette du lot 9 au simulateur (iPhone SE, 375 × 667, troisième et cinquième tailles d'accessibilité : un long message
 * n'avait plus de copie au-dessus de son menu ; un court, « Je te l'envoie ce soir ! », n'en montrait qu'une ligne,
 * coupée au milieu d'un mot). Le menu, très haut au très grand texte, prenait toute la place. La place que le message
 * soulevé garde au moins : ce qui entoure son texte dans la bulle, et ses deux premières lignes (toutes s'il en a
 * moins). 0 sans texte mesuré (une carte seule : réduite comme avant, previewFitFor). */
export const PREVIEW_MIN_LINES = 2;
export function previewMinRoom(input: { anchorHeight: number; textHeight: number; line: number }): number {
  const { anchorHeight, textHeight, line } = input;
  if (!(anchorHeight > 0) || !(textHeight > 0) || !(line > 0)) return 0;
  const around = Math.max(0, anchorHeight - textHeight);
  const lines = Math.max(1, Math.round(textHeight / line));
  return Math.min(anchorHeight, around + Math.min(lines, PREVIEW_MIN_LINES) * line);
}

/** La hauteur que le menu d'un message peut prendre : la zone utilisable, moins la capsule des réactions et son écart,
 * l'écart entre le menu et le message, et la place gardée au message (`previewMin`). Jamais moins de la moitié de la
 * zone : le menu reste un menu. Lot 11 : le texte du menu vise cette hauteur (menuFitCap), sans jamais cacher une
 * action pour faire de la place au message ; la liste ne défile qu'au-delà de la zone entière (`previewMin` : 0). */
export function menuMaxHeight(input: { top: number; bottom: number; capsuleRoom: number; gap: number; previewMin: number }): number {
  const { top, bottom, capsuleRoom, gap, previewMin } = input;
  const zone = Math.max(0, bottom - top);
  return Math.max(zone / 2, zone - Math.max(0, capsuleRoom) - Math.max(0, gap) - Math.max(0, previewMin));
}

/** Lot 10 (recette du lot 10, iPhone SE à la plus grande taille : le menu, plus haut que sa place, ne montrait plus que
 * « Répondre » et « Copier », sans rien qui dise que la liste défile ; les barres de défilement sont cachées partout,
 * point 18). Le texte du menu grandit d'abord moins : le plus grand plafond, au centième, sous lequel le menu entier
 * (`heightAt` : sa hauteur estimée, large, à une taille du texte) tient dans `room`. undefined quand il tient à la
 * taille de l'appareil (rien ne change) ; jamais sous 1,4 (R20) : s'il ne tient toujours pas, sa liste défile. */
export function menuFitCap(heightAt: (scale: number) => number, fontScale: number, room: number): number | undefined {
  const scale = Math.max(1, fontScale || 1);
  if (Number.isNaN(room) || heightAt(scale) <= room) return undefined;
  for (let cap = Math.floor(scale * 100) / 100; cap > SMALLEST_TEXT_CAP; cap = Math.round(cap * 100 - 2) / 100) {
    if (heightAt(cap) <= room) return cap;
  }
  return SMALLEST_TEXT_CAP;
}

/** Lot 11 (recette du lot 10 : « Je te l'envoie… », un long message sans copie, sur l'iPhone SE et le 17e au très grand
 * texte) : la copie du message au-dessus de son menu, dans la place `room` (menuPlacement, `previewHeight`).
 * 1. Elle tient : à sa taille, entière (rien ne change).
 * 2. Sinon, réduite tout entière, comme le menu d'un message d'iOS, tant que son texte reste lisible : jamais sous
 *    1,4 fois la taille normale (R20 ; `textScale` : l'agrandissement du texte de la bulle).
 * 3. Un message trop long pour cela : son début, terminé par « … », à sa taille si deux lignes y tiennent ; sinon réduit
 *    juste assez pour deux lignes, sans passer sous cette même limite.
 * À la taille normale (jusqu'à 1,4), rien n'est réduit : le début du message, comme avant (previewLinesFor).
 * `scale` : la réduction (1 : aucune) ; `lines` : les lignes de texte gardées (null : toutes) ; `height` : la hauteur
 * de la copie à l'écran. null : pas même une ligne lisible (le menu seul). */
export function copyFitFor(input: { anchorHeight: number; room: number; textHeight: number; line: number; textScale: number }): { scale: number; lines: number | null; height: number } | null {
  const { anchorHeight, room, textHeight, line } = input;
  if (!(anchorHeight > room)) return { scale: 1, lines: null, height: anchorHeight };
  if (!(room > 0) || !(textHeight > 0) || !(line > 0)) return null;
  const smallest = Math.min(1, SMALLEST_TEXT_CAP / Math.max(1, input.textScale || 1));
  if (room / anchorHeight >= smallest) return { scale: room / anchorHeight, lines: null, height: room };
  const asIs = previewLinesFor({ anchorHeight, room, textHeight, line });
  if (asIs && asIs.lines >= PREVIEW_MIN_LINES) return { scale: 1, ...asIs };
  const two = Math.max(0, anchorHeight - textHeight) + PREVIEW_MIN_LINES * line;
  if (room / two >= smallest) return { scale: room / two, lines: PREVIEW_MIN_LINES, height: room };
  const last = previewLinesFor({ anchorHeight, room: room / smallest, textHeight, line });
  return last ? { scale: smallest, lines: last.lines, height: last.height * smallest } : null;
}

/** Glisser sur les émojis (retours du fondateur sur le build 11, point 8, 16 décembre 2026 : « glisser sur les
 * émojis ») : le doigt posé sur la capsule des réactions glisse d'un émoji à l'autre, lâché il choisit celui qu'il
 * survole. L'émoji sous le doigt (son rang dans la capsule), ou null quand le doigt en est sorti : sur les côtés, au
 * delà du bord de la capsule ; en haut ou en bas, au delà de `slop` (le doigt a le droit de déborder un peu, comme sur
 * Instagram, sans quitter la rangée). Les marges intérieures de la capsule comptent pour l'émoji du bout. Points de la
 * fenêtre (ceux du menu, posé sur tout l'écran). */
export function reactionIndexAt(
  point: { x: number; y: number },
  capsule: { left: number; top: number; width: number; height: number; padding: number; count: number; slop: number }
): number | null {
  const { left, top, width, height, padding, count, slop } = capsule;
  if (count <= 0 || width <= 2 * padding) return null;
  if (point.x < left || point.x > left + width) return null;
  if (point.y < top - slop || point.y > top + height + slop) return null;
  const cell = (width - 2 * padding) / count;
  return Math.min(count - 1, Math.max(0, Math.floor((point.x - left - padding) / cell)));
}

/** Où défiler pour voir la fin de la conversation : `content`, sa hauteur ; `view`, celle qu'elle aura à l'écran, clavier
 * compris. Essai dans le simulateur du 29 décembre 2026 : le clavier cachait les derniers messages. « Aller à la fin »
 * (scrollToEnd) lit la hauteur du moment, et la conversation rétrécit peu à peu avec le clavier : au départ, elle s'y
 * croyait déjà. null : pas encore mesurée. */
export function threadEndOffset(content: number, view: number): number | null {
  return content > 0 && view > 0 ? Math.max(0, content - view) : null;
}

/** À moins de cette distance de la fin (points), la fin était en vue. */
const END_SLACK = 24;

/** La fin de la conversation est-elle à l'écran ? (`end` : threadEndOffset ; pas encore mesurée : oui) */
export function endInView(offset: number, end: number | null): boolean {
  return end === null || offset >= end - END_SLACK;
}

/** Où défiler quand la place de « Pas de connexion » s'ajoute ou se retire en haut de la conversation (`shift`). `end` : la fin
 * avant ce changement (threadEndOffset). Plus haut, la ligne lue reste où elle est ; null : la fin était en vue, elle le reste
 * (30 décembre 2026 : une conversation s'ouvrait parfois un peu au-dessus de sa fin). */
export function offsetAfterShift(shift: number, offset: number, end: number | null): number | null {
  if (shift === 0 || end === null || endInView(offset, end)) return null;
  return offset > 0 ? Math.max(0, offset + shift) : 0;
}
