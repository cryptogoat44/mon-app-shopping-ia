// Tickets du relais vers le lecteur de l'app (build 7, voie B) : le
// téléphone lit un fichier gardé par le service vidéo par GET
// /api/video-links/media/:mediaId, jamais par le jeton du service lui-même.
// Un ticket : 128 bits tirés au hasard, lié au membre qui a fait la demande,
// valable 2 minutes (le service vidéo efface le fichier au plus tard 2
// minutes après l'avoir récupéré). En mémoire seulement : rien dans la base,
// rien dans le journal. Une seule instance de Render (comme singleFlight) :
// un redémarrage efface les tickets, l'app passe alors au lecteur officiel.
import { randomBytes } from "node:crypto";
import type { WorkerMediaFile } from "./videoWorker.js";

/** Durée de vie d'un ticket. */
export const MEDIA_TICKET_TTL_MS = 2 * 60 * 1000;
/** Tickets gardés au plus (au-delà, les plus anciens sont oubliés). Une
 * publication de photos en donne jusqu'à 35. */
export const MEDIA_TICKETS_MAX = 5000;
const TICKET = /^[0-9a-f]{32}$/;

interface Ticket {
  userId: string;
  file: WorkerMediaFile;
  expiresAt: number;
}

const tickets = new Map<string, Ticket>();

function sweep(now: number): void {
  for (const [id, ticket] of tickets) if (ticket.expiresAt <= now) tickets.delete(id);
  // Map garde l'ordre d'insertion : les premiers sont les plus anciens.
  while (tickets.size > MEDIA_TICKETS_MAX) {
    const oldest = tickets.keys().next();
    if (oldest.done) break;
    tickets.delete(oldest.value);
  }
}

/** Un nouveau ticket pour ce membre et ce fichier. */
export function issueMediaTicket(userId: string, file: WorkerMediaFile, now = Date.now()): string {
  const id = randomBytes(16).toString("hex");
  tickets.set(id, { userId, file, expiresAt: now + MEDIA_TICKET_TTL_MS });
  sweep(now);
  return id;
}

/** Le fichier d'un ticket, s'il existe, n'a pas expiré et appartient à ce
 * membre ; sinon null (même réponse dans les trois cas). Le ticket reste
 * valable jusqu'à son expiration : un lecteur lit souvent par morceaux. */
export function readMediaTicket(userId: string, id: string, now = Date.now()): WorkerMediaFile | null {
  if (!TICKET.test(id)) return null;
  const ticket = tickets.get(id);
  if (!ticket) return null;
  if (ticket.expiresAt <= now) {
    tickets.delete(id);
    return null;
  }
  return ticket.userId === userId ? ticket.file : null;
}

/** Tickets en mémoire (tests et journal). */
export function mediaTicketCount(): number {
  return tickets.size;
}

/** Tests seulement. */
export function resetMediaTicketsForTests(): void {
  tickets.clear();
}
