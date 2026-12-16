import type { CollectionsStatus } from "@monapp/shared-types";
import { t } from "../i18n";

// Enregistrements (croquis 40 « Un seul endroit pour ce qu'on garde », validé par le fondateur le 16 décembre 2026 ;
// analyse « expérience », point 19) : ce qu'on garde, au même endroit, comme les « Enregistrements » d'Instagram,
// ouvert depuis Profil › Envies. Une puce par sorte de chose gardée : Pièces (les Envies : ce que « Garder » met de côté),
// Publications (ce que le signet d'une publication enregistre), Collections, Reçues (les pièces envoyées par d'autres).
// Le signet veut dire la même chose partout : « gardé dans Enregistrements » (une pièce → Pièces, une publication →
// Publications). La logique sans écran, testée à part (tests/enregistrements.test.ts) ; imports relatifs (vitest).
// Les anciennes adresses (/enregistrees, /pieces-recues) mènent ici : liens, notifications et site continuent de s'ouvrir.

export type SavedSection = "pieces" | "posts" | "collections" | "received";

/** L'ordre des puces (croquis 40). */
export const SAVED_SECTIONS: readonly SavedSection[] = ["pieces", "posts", "collections", "received"];

/** La valeur de `section` dans l'adresse (en français, comme les adresses de l'app). */
const SECTION_PARAM: Record<SavedSection, string> = { pieces: "pieces", posts: "publications", collections: "collections", received: "recues" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'adresse d'Enregistrements, ouvert sur une puce (Pièces par défaut). `collectionId` : les publications enregistrées
 * ajoutées à une de vos collections (« Publications rangées ici », depuis le menu d'une collection). */
export function savedHubRoute(section: SavedSection = "pieces", collectionId?: string | null): { pathname: "/enregistrements"; params: { section: string; collection?: string } } {
  return collectionId ? { pathname: "/enregistrements", params: { section: SECTION_PARAM.posts, collection: collectionId } } : { pathname: "/enregistrements", params: { section: SECTION_PARAM[section] } };
}

/** Lit l'adresse « /enregistrements?section=…&collection=… ». Section absente ou inconnue : Pièces. Une collection
 * donnée : ses publications (la section n'y change rien). Un identifiant de collection qui n'en est pas un : null
 * (l'écran ne demande rien au serveur et revient au Profil). */
export function parseSavedHubParams(params: { section?: unknown; collection?: unknown }): { section: SavedSection; collectionId: string | null } | null {
  const collection = params.collection;
  if (collection !== undefined && collection !== null && collection !== "") {
    return typeof collection === "string" && UUID.test(collection) ? { section: "posts", collectionId: collection.toLowerCase() } : null;
  }
  const found = SAVED_SECTIONS.find((section) => SECTION_PARAM[section] === params.section);
  return { section: found ?? "pieces", collectionId: null };
}

/** Les puces que le serveur permet : Publications seulement avec les publications enregistrées (migration 0048),
 * Collections seulement avec les collections (migration 0033) ; Pièces et Reçues toujours. */
export function availableSections(status: Pick<CollectionsStatus, "enabled" | "savedPosts">): SavedSection[] {
  return SAVED_SECTIONS.filter((section) => (section === "posts" ? status.enabled && status.savedPosts === true : section === "collections" ? status.enabled : true));
}

/** La puce affichée : celle demandée si le serveur la permet, sinon Pièces. */
export function shownSection(requested: SavedSection, available: readonly SavedSection[]): SavedSection {
  return available.includes(requested) ? requested : "pieces";
}

/** Le libellé d'une puce. */
export function savedSectionLabel(section: SavedSection): string {
  switch (section) {
    case "pieces":
      return t.savedHub.pieces;
    case "posts":
      return t.savedHub.posts;
    case "collections":
      return t.savedHub.collections;
    case "received":
      return t.savedHub.received;
  }
}
