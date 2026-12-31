// « Nous écrire » (31 décembre 2026 ; croquis validé par le fondateur le 31 décembre 2026) : la logique sans écran.
// Tant que le serveur ne dit pas exactement `open: true` (interrupteur coupé, serveur plus ancien, réponse illisible),
// l'app propose l'e-mail, comme avant (components/contact-entry.tsx). Des conversations déjà là restent lisibles.
// Imports relatifs : fichier testé par vitest.
import {
  SUPPORT_TOPICS,
  type SupportConversation,
  type SupportDetails,
  type SupportMessage,
  type SupportOverview,
  type SupportThread,
  type SupportTopic,
} from "@monapp/shared-types";
import { APP_NAME_DISPLAY } from "../constants/brand";
import { t } from "../i18n";
import type { ShownError } from "./contact-trail";
import { startOfDay } from "./clock";
import { clockTime, messageMenuDate } from "./message-thread";
import type { Locale } from "./preferences";

export const SUPPORT_CLOSED: SupportOverview = { open: false, threads: [] };

const isText = (value: unknown): value is string => typeof value === "string";
const isDate = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value));

export function supportTopic(value: unknown): SupportTopic | null {
  return SUPPORT_TOPICS.find((topic) => topic === value) ?? null;
}

function readThread(value: unknown): SupportThread | null {
  const thread = value as Partial<SupportThread> | null;
  const topic = supportTopic(thread?.topic);
  if (!thread || !topic || !isText(thread.id) || !isDate(thread.lastAt)) return null;
  return {
    id: thread.id,
    topic,
    closed: thread.closed === true,
    lastAt: thread.lastAt,
    excerpt: isText(thread.excerpt) ? thread.excerpt : "",
    lastFromTeam: thread.lastFromTeam === true,
    unread: thread.unread === true,
  };
}

/** Une ligne illisible (un sujet d'un serveur plus récent) est laissée de côté, jamais toute la liste. */
export function readSupportOverview(value: unknown): SupportOverview {
  const overview = value as Partial<SupportOverview> | null;
  if (typeof overview !== "object" || overview === null) return SUPPORT_CLOSED;
  const threads = Array.isArray(overview.threads) ? overview.threads.map(readThread).filter((thread) => thread !== null) : [];
  return { open: overview.open === true, threads };
}

export function readSupportConversation(value: unknown): SupportConversation | null {
  const talk = value as Partial<SupportConversation> | null;
  const topic = supportTopic(talk?.topic);
  if (!talk || !topic || !isText(talk.id) || !Array.isArray(talk.messages)) return null;
  const messages = talk.messages.filter((message: Partial<SupportMessage> | null): message is SupportMessage => isText(message?.id) && isText(message.body) && isDate(message.at));
  return { id: talk.id, topic, closed: talk.closed === true, messages: messages.map(({ id, fromTeam, body, at }) => ({ id, fromTeam: fromTeam === true, body, at })) };
}

/** Y a-t-il quelque chose à ouvrir ? Sinon, l'e-mail. */
export function supportReachable(overview: SupportOverview): boolean {
  return overview.open || overview.threads.length > 0;
}

export function supportUnread(overview: SupportOverview): boolean {
  return overview.threads.some((thread) => thread.unread);
}

// ---- Ce qui est joint, montré au membre avant l'envoi ----

export interface SupportContext {
  version: string | null;
  build: number | null;
  device: string | null;
  screens: readonly string[];
  error: ShownError | null;
}

export interface SupportDetailLine {
  label: string;
  value: string;
}

/** Une erreur sans réponse du serveur (hors ligne) n'a pas de code : elle n'est ni jointe, ni montrée. */
const codedError = (error: ShownError | null) => (error?.code ? { ...error, code: error.code } : null);

export function supportDetails({ version, build, device, screens, error }: SupportContext): SupportDetails {
  const coded = codedError(error);
  return {
    version: version ? (build === null ? version : `${version} (${build})`) : null,
    device,
    screen: screens.length > 0 ? screens.join(" > ") : null,
    errorCode: coded?.code ?? null,
    errorAt: coded ? new Date(coded.at).toISOString() : null,
  };
}

const NO_DETAILS: SupportDetails = { version: null, device: null, screen: null, errorCode: null, errorAt: null };

/** « Retirer » : le message part seul. */
export function detailsToSend(context: SupportContext, attached: boolean): SupportDetails {
  return attached ? supportDetails(context) : NO_DETAILS;
}

/** Le nom d'un écran, comme le membre le connaît ; les autres : « un autre écran ». */
export function screenWord(name: string): string {
  // Une Map : une adresse tapée à la main (« /constructor ») ne trouve rien.
  const words = new Map(Object.entries(t.support.screens));
  return words.get(name) ?? words.get(name.split("/")[0]!) ?? t.support.otherScreen;
}

/** La même chose que ce qui part, en mots : une ligne par détail joint. La phrase de l'erreur est celle qu'il a lue. */
export function detailLines(context: SupportContext, locale: Locale): SupportDetailLine[] {
  const { support } = t;
  const sent = supportDetails(context);
  const lines: SupportDetailLine[] = [];
  if (sent.version) lines.push({ label: support.version, value: sent.version });
  if (sent.device) lines.push({ label: support.device, value: sent.device });
  if (sent.screen) {
    const words = context.screens.map(screenWord).filter((word, index, all) => word !== all[index - 1]);
    lines.push({ label: support.lastScreens, value: words.length > 1 ? support.then(words.slice(0, -1).join(", "), words.at(-1)!) : words[0]! });
  }
  const error = codedError(context.error);
  if (error) {
    const sentence = error.text.split(/(?<=[.!?])\s/)[0]!.replace(/\.$/, "");
    lines.push({ label: support.lastError, value: `${sentence}, ${unbroken(clockTime(new Date(error.at), locale))}` });
  }
  return lines;
}

const unbroken = (time: string) => time.replace(/ /g, "\u00a0");

// ---- L'heure sous un message ----

/** « 9 h 20 » aujourd'hui, « Hier, 11 h 12 » avant ; de l'équipe : « Spotto, 9 h 20 », « Spotto, hier, 11 h 12 ». */
export function messageStamp(message: SupportMessage, locale: Locale, now: Date): string {
  const date = messageMenuDate(message.at, locale, now);
  if (!date) return message.fromTeam ? APP_NAME_DISPLAY : "";
  const today = startOfDay(Date.parse(message.at)) >= startOfDay(now.getTime());
  // En anglais, seul « Yesterday » perd sa majuscule au milieu d'une ligne (« Monday », « November 2 » la gardent).
  const day = locale === "fr" ? date.day.toLocaleLowerCase("fr") : date.day.replace(/^Yesterday$/, "yesterday");
  const parts = [message.fromTeam ? APP_NAME_DISPLAY : null, today ? null : day, date.time].filter((part) => part !== null);
  const text = parts.join(", ");
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

// ---- Un envoi dont on ne sait pas s'il est arrivé (réseau coupé après « Envoyer ») ----

export interface UncertainMessage {
  text: string;
  startedAt: number;
}

/** L'horloge du téléphone n'est pas celle du serveur. */
const CLOCK_MARGIN_MS = 2 * 60_000;
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/** La conversation que ce premier message a déjà ouverte, si elle est dans la liste relue. */
export function landedThread(overview: SupportOverview, topic: SupportTopic, sent: UncertainMessage): string | null {
  const text = flat(sent.text);
  const found = overview.threads.find((thread) => {
    const start = flat(thread.excerpt).replace(/…$/, "").trim();
    return thread.topic === topic && !thread.lastFromTeam && Date.parse(thread.lastAt) >= sent.startedAt - CLOCK_MARGIN_MS && start !== "" && text.startsWith(start);
  });
  return found?.id ?? null;
}

export function landedReply(talk: SupportConversation, sent: UncertainMessage): boolean {
  const text = flat(sent.text);
  return talk.messages.some((message) => !message.fromTeam && flat(message.body) === text && Date.parse(message.at) >= sent.startedAt - CLOCK_MARGIN_MS);
}

// ---- Ce qui est commencé : gardé par compte tant que l'app reste ouverte, jamais écrit sur l'iPhone ----

const drafts = new Map<string, string>();
const draftKey = (userId: string | null, place: string) => `${userId ?? ""}/${place}`;

export function supportDraft(userId: string | null, place: string): string {
  return drafts.get(draftKey(userId, place)) ?? "";
}

export function keepSupportDraft(userId: string | null, place: string, text: string): void {
  if (text.trim() === "") drafts.delete(draftKey(userId, place));
  else drafts.set(draftKey(userId, place), text);
}
