// « Instagram ne la laisse pas lire ici » : jamais sur une seule lecture.
//
// Retour du fondateur sur le build 16 (1er janvier 2027) : « je veux que tu comprennes pourquoi instagram nous bloque
// parfois. et c'est tout de suite, donc […] que notre app réessaye toute seule automatiquement ne fonctionne pas comme je te
// l'avais demandé ». La relance du 30 décembre (lib/player-patience.ts) ne couvrait que les pages muettes : un « non » lu UNE
// fois (par la pré-lecture du téléphone, par le lecteur, ou dans la réponse de Meta) mettait la carte « À voir dans
// Instagram » tout de suite, et pour de bon. Désormais :
//  1. un « non » est relu, sous « Préparation… », par un autre chargement (IG_DOUBT_LOOKS_MS) ou par le lecteur, qui lit les
//     mêmes oui/non dans sa propre page ;
//  2. la carte ne vient que lorsque les lectures s'accordent : les droits de la publication lus deux fois ; une autre raison,
//     lue trois fois ; ou Meta ET la page d'Instagram. Et jamais avant que la page du lecteur ait eu sa chance de parler ;
//  3. un refus de Meta seul n'arrête plus rien : la page d'Instagram décide (lib/instagram-standard-embed.ts) ;
//  4. la carte montrée continue de vérifier derrière (IG_CARD_LOOKS_MS) : la vidéo prend sa place dès qu'elle se lit ;
//  5. qui décide : le lecteur, puisque c'est lui qui jouera la vidéo. Son « oui » efface tout ; celui du téléphone n'efface
//     que les « non » du téléphone. Un « oui » du téléphone retire la carte une fois ; si le lecteur le dément, elle reste
//     (relecture du même jour : elle clignotait).
// Mesuré le 1er janvier 2027 sur de vraies publications : une vidéo gardée par ses droits (`copyright_blocked`) l'est encore à
// la 16e lecture (7 vidéos, 112 lectures, 0 ouverte). Ce verrou n'est jamais contourné.
// Logique pure, testée par vitest (tests/instagram-verdict.test.ts) : imports relatifs, ni appel ni minuteur.
import type { IgCardReason, IgPlayability } from "./instagram-playability";
import { IG_MUSIC_REASON_CONFIRMED } from "./player-flags";

/** Une lecture : celle du téléphone (lib/instagram-precheck.ts), ou celle du lecteur dans sa page (les mêmes mots). */
export type IgReading = { playable: true } | { playable: false; reason: Extract<IgPlayability, { playable: false }>["reason"] } | { playable: "unknown"; reason: Extract<IgPlayability, { playable: "unknown" }>["reason"] };
export type IgReader = "phone" | "player";

/** Les « non » d'un des deux lecteurs, depuis le dernier « oui » qui les efface. */
interface IgNos {
  /** « Les droits de cette publication ». */
  rights: number;
  /** L'un d'eux nomme la musique. */
  music: boolean;
  /** Une autre raison : pas de fichier vidéo, page introuvable. */
  no: number;
  /** Parmi eux : page introuvable. */
  missing: number;
}

export interface IgReadings {
  /** Meta a refusé de donner le code d'intégration (compte privé, publication retirée, partage désactivé… ou à tort). */
  refused: boolean;
  phone: IgNos;
  player: IgNos;
  /** Pages lues par le téléphone sans y trouver la publication : elles ne disent rien seules, mais confirment un refus de Meta. */
  absent: number;
  /** Pages du lecteur arrivées, puis restées sans la publication : de même. */
  blank: number;
  /** Une page du lecteur s'est tue jusqu'au bout (ou son script est coupé) : elle a eu sa chance. */
  mute: boolean;
  /** La publication a déjà été vue lisible : une page vide ensuite n'est qu'une page vide. */
  seen: boolean;
  /** Le téléphone a déjà retiré la carte : le lecteur a le dernier mot. */
  lifted: boolean;
}

const NO_NOS: IgNos = { rights: 0, music: false, no: 0, missing: 0 };
export const IG_NO_READINGS: IgReadings = { refused: false, phone: NO_NOS, player: NO_NOS, absent: 0, blank: 0, mute: false, seen: false, lifted: false };

/** Deux chargements différents disent la même chose : le verrou des droits est sûr. */
export const IG_RIGHTS_READINGS = 2;
/** Une autre raison peut être passagère : il en faut trois. Les droits aussi, tant que le lecteur n'a rien pu dire. */
export const IG_NO_LOOKS = 3;
/** Retirée par le téléphone, la carte revient sur la parole du lecteur : ses droits lus une fois, une autre raison deux. */
export const IG_LIFTED_NOS = 2;
/** Meta refuse, et la page du lecteur arrive vide tant de fois : c'est bien un refus. */
export const IG_BLANK_PAGES = 2;
/** L'attente avant chaque nouvelle lecture du téléphone tant que le « non » n'est pas sûr. */
export const IG_DOUBT_LOOKS_MS = [1_000, 2_500] as const;
/** La carte est montrée : les vérifications qui continuent derrière elle ; une seule pour les droits (jamais levés aux
 * mesures), et toujours une au retour dans l'app. */
export const IG_CARD_LOOKS_MS = [5_000, 15_000, 40_000, 60_000] as const;
export const IG_RIGHTS_CARD_LOOKS_MS = [10_000] as const;
/** Avec celles faites au retour dans l'app, jamais davantage par ouverture. */
export const IG_CARD_LOOKS_MAX = 8;

const nos = (from: IgNos): number => from.rights + from.no;

/** Le téléphone lit « oui », le lecteur « non » : relire avec le téléphone n'apprend plus rien. */
export function igDisputed(readings: IgReadings): boolean {
  return readings.seen && nos(readings.player) > 0;
}

/** Une lecture de plus. */
export function igRead(readings: IgReadings, reading: IgReading, reader: IgReader): IgReadings {
  if (reading.playable === true) {
    if (reader === "player") return { ...IG_NO_READINGS, refused: readings.refused, seen: true };
    if (igCard(readings) === null) return { ...readings, phone: NO_NOS, absent: 0, seen: true };
    return igDisputed(readings) ? readings : { ...IG_NO_READINGS, refused: readings.refused, seen: true, lifted: true };
  }
  if (reading.playable === "unknown") {
    if (reader === "player") return reading.reason === "page_changed" ? { ...readings, blank: readings.blank + 1 } : { ...readings, mute: true };
    return reading.reason === "page_changed" ? { ...readings, absent: readings.absent + 1 } : readings;
  }
  const before = readings[reader];
  const rights = reading.reason === "copyright_blocked" || reading.reason === "music_locked";
  const now: IgNos = rights
    ? { ...before, rights: before.rights + 1, music: before.music || reading.reason === "music_locked" }
    : { ...before, no: before.no + 1, missing: before.missing + (reading.reason === "not_embeddable" ? 1 : 0) };
  return reader === "player" ? { ...readings, player: now } : { ...readings, phone: now };
}

/** Meta refuse. `driven` : notre script lit la page du lecteur ; coupé par le serveur, elle ne dira jamais rien, et le refus
 * vaut réponse, comme avant. */
export function igRefused(readings: IgReadings, driven: boolean): IgReadings {
  return { ...readings, refused: true, blank: driven ? readings.blank : Math.max(readings.blank, IG_BLANK_PAGES) };
}

/** La carte à montrer, ou null : rien de sûr, la vidéo est encore demandée. */
export function igCard(readings: IgReadings): IgCardReason | null {
  const { refused, phone, player, absent, blank, mute, seen, lifted } = readings;
  const rights = phone.rights + player.rights;
  const no = phone.no + player.no;
  const heard = nos(player) > 0 || blank > 0 || mute;
  const sure =
    rights >= (heard ? IG_RIGHTS_READINGS : IG_NO_LOOKS) ||
    (heard && rights + no >= IG_NO_LOOKS) ||
    (lifted && (player.rights > 0 || player.no >= IG_LIFTED_NOS)) ||
    (refused && !seen && (rights + no + absent > 0 || blank >= IG_BLANK_PAGES));
  if (!sure) return null;
  if (rights > 0) return (phone.music || player.music) && IG_MUSIC_REASON_CONFIRMED ? "music" : "app_only";
  // Introuvable à chaque lecture : « compte privé, publication retirée… », même si notre serveur avait encore son code.
  return refused || (no > 0 && phone.missing + player.missing === no) ? "refused" : "app_only";
}

/** Dans combien de temps le téléphone relit la page (un « non » à confirmer, ou un refus de Meta que rien ne confirme
 * encore) ; null : pas d'autre lecture prévue. `looks` : ses lectures faites
 * avant la carte ; `cardLooks` : celles faites derrière elle. */
export function igNextLook(input: { readings: IgReadings; looks: number; cardLooks: number }): number | null {
  const { readings, looks, cardLooks } = input;
  if (looks === 0) return null;
  const rights = readings.phone.rights + readings.player.rights;
  if (igCard(readings) !== null) {
    if (igDisputed(readings)) return null;
    const after: readonly number[] = rights > 0 ? IG_RIGHTS_CARD_LOOKS_MS : IG_CARD_LOOKS_MS;
    return after[cardLooks] ?? null;
  }
  // Le téléphone l'a vue lisible : au lecteur de parler. Ni « non » ni refus : rien à confirmer.
  if (readings.seen && nos(readings.phone) === 0) return null;
  if (nos(readings.phone) + nos(readings.player) === 0 && !readings.refused) return null;
  return IG_DOUBT_LOOKS_MS[looks - 1] ?? null;
}
