import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ACCEPTED_CONSENT_VERSIONS, NAMED_PIECE_CONSENT_VERSIONS, type VersionedConsentType } from "@monapp/shared-types";

const latestConsentSchema = z.object({
  granted_at: z.string().nullable(),
  document_version: z.string().nullable(),
});

export class ConsentLookupError extends Error {}

/** Vrai si le DERNIER choix enregistré pour ce consentement est un accord,
 * donné sur un texte encore valable (`accepted`, par défaut
 * ACCEPTED_CONSENT_VERSIONS ; plus étroit pour un usage que seuls les textes
 * récents couvrent, ex. VIDEO_LINK_CONSENT_VERSIONS). Un refus ou un retrait
 * postérieur l'emporte toujours. Relève ConsentLookupError si la base ne
 * répond pas : la route échoue proprement, sans rien envoyer.
 *
 * « analyse_video_ia » porte deux choix séparés (lot 7B, sans migration) : la
 * précision par écrit (NAMED_PIECE_CONSENT_VERSIONS) et l'analyse des vidéos
 * (toutes les autres versions). La version est filtrée AVANT de prendre la
 * ligne la plus récente : accepter ou refuser l'un ne change jamais l'autre. */
export async function hasCurrentConsent(
  fastify: FastifyInstance,
  userId: string,
  type: VersionedConsentType,
  accepted: readonly string[] = ACCEPTED_CONSENT_VERSIONS[type]
): Promise<boolean> {
  const query = fastify.supabaseAdmin
    .from("consents")
    .select("granted_at, document_version")
    .eq("user_id", userId)
    .eq("type", type);
  const scoped = type !== "analyse_video_ia" ? query : isNamedPieceOnly(accepted) ? query.in("document_version", [...NAMED_PIECE_CONSENT_VERSIONS]) : query.not("document_version", "in", `(${NAMED_PIECE_CONSENT_VERSIONS.join(",")})`);
  const { data, error } = await scoped
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new ConsentLookupError("Lecture du consentement impossible");
  const latest = latestConsentSchema.nullable().parse(data);
  if (latest === null || latest.granted_at === null || latest.document_version === null) return false;
  return accepted.includes(latest.document_version);
}

/** La liste acceptée ne vise que la précision par écrit (lot 7B). */
function isNamedPieceOnly(accepted: readonly string[]): boolean {
  return accepted.length > 0 && accepted.every((version) => NAMED_PIECE_CONSENT_VERSIONS.includes(version));
}
