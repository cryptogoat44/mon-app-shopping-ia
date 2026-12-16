// « Envoyer » une pièce : la logique sans écran de la feuille commune (components/send-sheet.tsx), testée à part
// (tests/envoyer-unique.test.ts). Imports relatifs : fichier lu par vitest.
// Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience » n° 12) : une
// seule feuille partout où une pièce part (un résultat, une envie, une publication) : en haut, les visages des
// personnes à qui vous écrivez et de celles que vous suivez (champ de recherche au-dessus) ; une personne choisie,
// « Envoyer à … » fait partir la pièce dans vos Messages, par le chemin d'« Envoyer dans une conversation »
// (POST /api/messages et sa carte jointe) ; dessous, « Publier sur mon profil », « Copier le lien », « Partager vers… ».
import type { ConversationSummary, MemberRow, MessagesStatus, PublicProfile, SendMessageRequest } from "@monapp/shared-types";
import { attachmentFor } from "./conversations";

/** Ce qui part : une de vos Envies, une proposition d'une de vos recherches, ou une publication que vous voyez. */
export type SendCardKind = "wish" | "match" | "post";

export interface SendCard {
  kind: SendCardKind;
  id: string;
}

/** Par où la pièce part vers une personne :
 * - "messages" : dans une conversation, la carte jointe (le chemin d'« Envoyer dans une conversation ») ;
 * - "received" : une envie, quand le serveur n'a pas la messagerie : dans les « Reçues » de la personne
 *   (POST /api/wishlist/:id/send, l'ancien « Envoyer à quelqu'un sur Spotto »), le seul chemin qui reste alors ;
 * - null : personne à qui l'envoyer (messagerie absente pour une proposition ou une publication ; publication sans
 *   la migration 0044, qui permet de la joindre). La feuille garde alors ses autres actions. */
export type SendRoute = "messages" | "received" | null;

export function sendRoute(card: SendCard, status: Pick<MessagesStatus, "enabled" | "actions">): SendRoute {
  if (status.enabled) return card.kind === "post" && status.actions !== true ? null : "messages";
  return card.kind === "wish" ? "received" : null;
}

/** Une personne de la feuille : son visage et son nom. */
export type SendPerson = Pick<PublicProfile, "id" | "username" | "displayName" | "avatarUrl">;

/** Deux rangées de quatre visages (croquis 39), avant comme pendant une recherche : la feuille ne défile pas. */
export const SEND_PEOPLE_SHOWN = 8;

function person(profile: SendPerson): SendPerson {
  return { id: profile.id, username: profile.username, displayName: profile.displayName, avatarUrl: profile.avatarUrl };
}

/** Les visages proposés d'office : les conversations ouvertes, les plus récentes d'abord (l'ordre du serveur), puis
 * les comptes que vous suivez ; chacun une fois, jamais vous-même, au plus `max`. Une invitation en attente n'est pas
 * proposée (le serveur refuserait l'envoi tant qu'elle n'a pas de réponse). */
export function sendPeople(
  conversations: readonly ConversationSummary[] | null,
  following: readonly MemberRow[] | null,
  me: string | null,
  max: number = SEND_PEOPLE_SHOWN
): SendPerson[] {
  const seen = new Set<string>(me ? [me] : []);
  const people: SendPerson[] = [];
  const add = (profile: SendPerson) => {
    if (people.length >= max || seen.has(profile.id)) return;
    seen.add(profile.id);
    people.push(person(profile));
  };
  for (const summary of conversations ?? []) if (summary.state === "open") add(summary.other);
  for (const member of following ?? []) if (!member.isMe) add(member);
  return people;
}

/** Sans accents ni majuscules : « élise » trouve « Elise ». */
function folded(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Les visages déjà connus qui répondent aux mots tapés (nom ou pseudo), tout de suite, avant la réponse du serveur. */
export function peopleMatching(people: readonly SendPerson[], query: string): SendPerson[] {
  const words = folded(query.trim().replace(/^@/, ""));
  if (!words) return [...people];
  return people.filter((candidate) => folded(candidate.displayName).includes(words) || folded(candidate.username).includes(words));
}

/** Pendant une recherche : les visages connus qui répondent d'abord, puis ceux du serveur ; chacun une fois, jamais
 * vous-même, au plus `max`. */
export function searchedPeople(known: readonly SendPerson[], found: readonly SendPerson[] | null, me: string | null, max: number = SEND_PEOPLE_SHOWN): SendPerson[] {
  const seen = new Set<string>(me ? [me] : []);
  const people: SendPerson[] = [];
  for (const candidate of [...known, ...(found ?? [])]) {
    if (people.length >= max || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    people.push(person(candidate));
  }
  return people;
}

/** Le message qui part dans la conversation : la carte seule, sans texte (comme « Envoyer » de la conversation quand
 * la personne n'ajoute pas de mot). */
export function sendRequest(card: SendCard, recipientId: string): SendMessageRequest {
  return { recipientId, ...attachmentFor({ id: card.id, kind: card.kind }) };
}

// ---- Les visages déjà vus, gardés en mémoire pour la session (jamais sur le téléphone) ----

let remembered: { owner: string; people: SendPerson[] } | null = null;

/** Les visages de la dernière ouverture, pour ce compte seulement : la feuille les montre tout de suite, puis les relit. */
export function rememberedPeople(owner: string | null): SendPerson[] | null {
  return owner && remembered?.owner === owner ? remembered.people : null;
}

export function rememberPeople(owner: string | null, people: SendPerson[]): void {
  remembered = owner ? { owner, people } : null;
}
