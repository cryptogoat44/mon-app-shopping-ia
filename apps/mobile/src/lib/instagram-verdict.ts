// « Instagram ne la laisse pas lire ici » : jamais sur une seule lecture.
//
// Retour du fondateur sur le build 16 (1er janvier 2027) : « je veux que tu comprennes pourquoi instagram nous bloque
// parfois. et c'est tout de suite, donc […] que notre app réessaye toute seule automatiquement ne fonctionne pas comme je te
// l'avais demandé ». La relance du 30 décembre (lib/player-patience.ts) ne couvrait que les pages muettes : un « non » lu UNE
// fois (par la pré-lecture du téléphone, par le lecteur, ou dans la réponse de Meta) mettait la carte « À voir dans
// Instagram » tout de suite, et pour de bon. Désormais :
//  1. un « non » est relu, sous « Préparation… », par un autre chargement (IG_DOUBT_LOOKS_MS) ou par le lecteur, qui lit les
//     mêmes oui/non dans sa propre page ; un seul « oui » efface tous les « non » et la vidéo s'ouvre ;
//  2. la carte ne vient que lorsque les lectures s'accordent : les droits de la publication lus deux fois ; une autre raison,
//     lue trois fois ; ou Meta ET la page d'Instagram ;
//  3. un refus de Meta seul n'arrête plus rien : la page d'Instagram décide (lib/instagram-standard-embed.ts) ;
//  4. la carte montrée continue de vérifier derrière (IG_CARD_LOOKS_MS) : la vidéo prend sa place dès qu'elle se lit.
// Mesuré le 1er janvier 2027 sur de vraies publications : une vidéo gardée par ses droits (`copyright_blocked`) l'est encore à
// la 16e lecture (7 vidéos, 112 lectures, 0 ouverte). Ce verrou n'est jamais contourné.
// Logique pure, testée par vitest (tests/instagram-verdict.test.ts) : imports relatifs, ni appel ni minuteur.
import type { IgCardReason, IgPlayability } from "./instagram-playability";
import { IG_MUSIC_REASON_CONFIRMED } from "./player-flags";

/** Une lecture : celle du téléphone (lib/instagram-precheck.ts), ou celle du lecteur dans sa page (les mêmes mots). */
export type IgReading = { playable: true } | { playable: false; reason: Extract<IgPlayability, { playable: false }>["reason"] } | { playable: "unknown"; reason: Extract<IgPlayability, { playable: "unknown" }>["reason"] };

export interface IgReadings {
  /** Meta a refusé de donner le code d'intégration (compte privé, publication retirée, partage désactivé… ou à tort). */
  refused: boolean;
  /** Lectures « les droits de cette publication » depuis le dernier « oui ». */
  rights: number;
  /** L'une d'elles nomme la musique. */
  music: boolean;
  /** Lectures « non » sans cette raison : pas de fichier vidéo, page introuvable. */
  no: number;
  /** Pages arrivées sans la publication : elles ne disent rien seules, mais confirment un refus de Meta. */
  absent: number;
  /** La publication a déjà été vue lisible : une page vide ensuite n'est qu'une page vide. */
  seen: boolean;
}

export const IG_NO_READINGS: IgReadings = { refused: false, rights: 0, music: false, no: 0, absent: 0, seen: false };

/** Deux chargements différents disent la même chose : le verrou des droits est sûr. */
export const IG_RIGHTS_READINGS = 2;
/** Une autre raison peut être passagère : il en faut trois. */
export const IG_NO_LOOKS = 3;
/** L'attente avant chaque nouvelle lecture du téléphone tant que le « non » n'est pas sûr. */
export const IG_DOUBT_LOOKS_MS = [1_000, 2_500] as const;
/** La carte est montrée : les vérifications qui continuent derrière elle ; une seule pour les droits (jamais levés aux
 * mesures), et toujours une au retour dans l'app. */
export const IG_CARD_LOOKS_MS = [5_000, 15_000, 40_000, 60_000] as const;
export const IG_RIGHTS_CARD_LOOKS_MS = [10_000] as const;
/** Avec celles faites au retour dans l'app, jamais davantage par ouverture. */
export const IG_CARD_LOOKS_MAX = 8;

/** Une lecture de plus. */
export function igRead(readings: IgReadings, reading: IgReading): IgReadings {
  if (reading.playable === true) return { ...IG_NO_READINGS, refused: readings.refused, seen: true };
  if (reading.playable === "unknown") return reading.reason === "page_changed" ? { ...readings, absent: readings.absent + 1 } : readings;
  if (reading.reason === "copyright_blocked" || reading.reason === "music_locked") return { ...readings, rights: readings.rights + 1, music: readings.music || reading.reason === "music_locked" };
  return { ...readings, no: readings.no + 1 };
}

/** Meta refuse. */
export function igRefused(readings: IgReadings): IgReadings {
  return readings.refused ? readings : { ...readings, refused: true };
}

/** La carte à montrer, ou null : rien de sûr, la vidéo est encore demandée. */
export function igCard(readings: IgReadings): IgCardReason | null {
  const { refused, rights, no } = readings;
  const absent = readings.seen ? 0 : readings.absent;
  const sure = rights >= IG_RIGHTS_READINGS || rights + no >= IG_NO_LOOKS || (refused && rights + no + absent > 0);
  if (!sure) return null;
  if (rights > 0) return readings.music && IG_MUSIC_REASON_CONFIRMED ? "music" : "app_only";
  return refused ? "refused" : "app_only";
}

/** Dans combien de temps le téléphone relit la page (un « non » à confirmer, ou un refus de Meta que rien ne confirme
 * encore) ; null : pas d'autre lecture prévue. `looks` : ses lectures faites
 * avant la carte ; `cardLooks` : celles faites derrière elle. */
export function igNextLook(input: { readings: IgReadings; looks: number; cardLooks: number }): number | null {
  if (input.looks === 0) return null;
  const after: readonly number[] = input.readings.rights > 0 ? IG_RIGHTS_CARD_LOOKS_MS : IG_CARD_LOOKS_MS;
  if (igCard(input.readings) !== null) return after[input.cardLooks] ?? null;
  const { refused, rights, no, seen } = input.readings;
  if (rights + no === 0 && !(refused && !seen)) return null;
  return IG_DOUBT_LOOKS_MS[input.looks - 1] ?? null;
}
