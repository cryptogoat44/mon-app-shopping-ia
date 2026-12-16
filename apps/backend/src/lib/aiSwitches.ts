// Interrupteurs de la voie C (lot c, 2026-11-02) : le seul endroit qui lit
// VOIE_C_ENABLED, VOIE_C_AI_ENABLED et ANTHROPIC_PHOTO_ENABLED (src/env.ts).
// Tous coupés par défaut ; seule la valeur exacte "true" en allume un. Ils ne
// sont pas dans la liste des variables que les outils peuvent changer
// (scripts/lib/render-guard.ts, EDITABLE_VARIABLES) : le fondateur seul les
// allume, à la main, dans le tableau de bord de Render.
//
// L'interrupteur de la photo n'est pas décoratif : assertNoUserImage refuse
// tout bloc image avant chaque appel à Anthropic de la voie C tant qu'il est
// coupé. Dans ce lot, la voie C n'envoie d'ailleurs aucune image : seulement
// les titres et les sites des premiers résultats Lens. Attention : l'analyse
// des vidéos existante (routes/videoMoments.ts, consentement analyse_video_ia)
// envoie déjà des images d'une vidéo à Anthropic, et cet interrupteur ne la
// couvre PAS (décision du fondateur à confirmer).
// Un futur chemin qui enverrait une photo (recadrage par l'IA, requête tirée
// de l'image) devra vérifier cet interrupteur ET, côté serveur, avant de
// traiter l'image, un consentement à jour d'une nouvelle version validée par
// la juriste — version qui n'est PAS ajoutée à ACCEPTED_CONSENT_VERSIONS ici.
// Lot « propositions » (Parcours 2, 21 novembre 2026) : VIDEO_PIECES_ENABLED
// est lu ici aussi, même règle (coupé sauf "true" exact, réglé à la main dans
// Render). Il ne change rien à ce qui précède : les propositions viennent du
// même appel que l'analyse d'un lien (images d'une vidéo publique, même
// consentement), qu'ANTHROPIC_PHOTO_ENABLED ne couvre toujours pas.
// Retours du build 4, lot 7B (1er décembre 2026) : ANTHROPIC_PHOTO_ENABLED a
// désormais un vrai utilisateur, la précision par écrit avec l'IA
// (lib/namedPieceAi.ts) : la zone entourée d'une photo, d'une capture ou d'une
// image de vidéo (le serveur ne cherche pas l'origine : toute image est une
// photo personnelle) part à Anthropic avec les mots du membre. Il faut les
// DEUX interrupteurs (NAMED_PIECE_AI_ENABLED et celui-ci), la clé, et, côté
// serveur, l'accord du membre sur le nouveau texte (NAMED_PIECE_CONSENT_VERSIONS).
// Allumer ANTHROPIC_PHOTO_ENABLED lève, pour ce cas précis, la règle du
// fondateur « pas de photo d'un membre envoyée à l'IA ».
// Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique
// d'une vidéo du téléphone est retirée de l'app ; VIDEO_MOMENTS_ENABLED (lu ici
// aussi, même règle : coupé sauf "true" exact, réglé à la main dans Render)
// coupe sa route (routes/videoMoments.ts) pour les apps déjà installées.
import { env } from "../env.js";

/** Toute la voie C : complément « boutiques » au lancement et route « Que cherchez-vous ? ». */
export function voieCEnabled(): boolean {
  return env.VOIE_C_ENABLED;
}

/** L'étape IA de la voie C (titres Lens → requête) : interrupteur allumé ET clé d'Anthropic présente. */
export function voieCAiEnabled(): boolean {
  return env.VOIE_C_AI_ENABLED && Boolean(env.ANTHROPIC_API_KEY);
}

/** Envoi d'une photo d'un utilisateur à Anthropic : coupé par défaut. */
export function userPhotoToAnthropicAllowed(): boolean {
  return env.ANTHROPIC_PHOTO_ENABLED;
}

/** Précision par écrit (retours du build 4, lot 7A) : la recherche « autres
 * boutiques » part avec les mots du membre quand aucune proposition de la
 * recherche visuelle ne nomme la pièce demandée — à la place de la requête de
 * l'IA (quand celle-ci allait être payée), jamais en plus. Éteint par défaut (seul "true" exact l'allume), hors
 * de la liste des variables modifiables par les outils (render-guard) : à
 * n'allumer qu'après la réécriture de la note sous le champ et de la
 * politique de confidentialité (FR et EN). Aucune IA de plus, aucune image. */
export function wordsShopSearchEnabled(): boolean {
  return env.WORDS_SHOP_SEARCH_ENABLED;
}

/** Analyse automatique d'une vidéo du téléphone (routes/videoMoments.ts),
 * retirée de l'app par décision du fondateur du 16 décembre 2026 (au soir) :
 * VIDEO_MOMENTS_ENABLED (seulement "true" exact, coupé par défaut) ET la clé
 * d'Anthropic. Coupée : la route dit « enabled: false » et refuse tout envoi,
 * sans appeler Anthropic. Hors de la liste des variables modifiables par les
 * outils (render-guard). N'a aucun effet sur la précision par écrit avec
 * l'IA (namedPieceAiEnabled ci-dessous). */
export function videoMomentsEnabled(): boolean {
  return env.VIDEO_MOMENTS_ENABLED && Boolean(env.ANTHROPIC_API_KEY);
}

/** Précision par écrit avec l'IA (lot 7B) : NAMED_PIECE_AI_ENABLED ET
 * ANTHROPIC_PHOTO_ENABLED (chacun seulement "true" exact) ET la clé
 * d'Anthropic. L'accord du membre est vérifié à part, par la route. */
export function namedPieceAiEnabled(): boolean {
  return env.NAMED_PIECE_AI_ENABLED && userPhotoToAnthropicAllowed() && Boolean(env.ANTHROPIC_API_KEY);
}

/** La boutique officielle de la marque passe devant (retours du build 5,
 * lot 7) : « la pièce chez sa marque » notée aussi sur la recherche
 * visuelle, jamais coupée par la limite des 20, et signalée à l'app
 * (ProductMatch.brandShop). Éteint par défaut (seul "true" exact l'allume),
 * hors de la liste des variables modifiables par les outils (render-guard) :
 * à n'allumer qu'après la réécriture de la phrase des conditions sur l'ordre
 * des résultats (FR et EN). Aucun appel de plus, aucune IA de plus. */
export function brandShopFirstEnabled(): boolean {
  return env.BRAND_SHOP_FIRST_ENABLED;
}

/** Boutiques lancées tôt (build 9, lot « vitesse de la recherche »,
 * lib/earlyComplement.ts) : l'étape des boutiques démarre sur le serveur dès
 * que la réponse du lancement est partie ; la demande de l'app la rejoint.
 * Éteint par défaut (seul "true" exact l'allume), hors de la liste des
 * variables modifiables par les outils (render-guard). Aucun appel de plus
 * que la demande de l'app n'en aurait fait, sauf quand la personne quitte
 * l'écran avant de la faire partir (coût connu, SETUP.md). */
export function earlyComplementEnabled(): boolean {
  return env.EARLY_COMPLEMENT_ENABLED;
}

/** « Voir les propositions de l'IA » (mode « pièces » de l'analyse d'un lien) :
 * coupé par défaut. Ne sert qu'avec l'analyse des liens prête
 * (routes/videoLinkAnalysis.ts vérifie les deux). */
export function videoPiecesEnabled(): boolean {
  return env.VIDEO_PIECES_ENABLED;
}

/** Bloc image refusé : le message ne contient jamais de contenu. */
export class UserImageRefusedError extends Error {
  constructor() {
    super("user_image_refused");
    this.name = "UserImageRefusedError";
  }
}

// Profondeur bornée : le corps d'une requête à l'API Messages est peu profond
// (messages → content → bloc → source) ; au-delà, on refuse par prudence.
const MAX_DEPTH = 12;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Un bloc image (type « image »), ou une source d'image (media_type image/…), quelque part dans le corps ? */
function containsImage(value: unknown, depth: number): boolean {
  if (depth > MAX_DEPTH) return true;
  if (Array.isArray(value)) return value.some((item) => containsImage(item, depth + 1));
  if (!isRecord(value)) return false;
  if (value.type === "image") return true;
  if (typeof value.media_type === "string" && value.media_type.toLowerCase().startsWith("image/")) return true;
  return Object.values(value).some((item) => containsImage(item, depth + 1));
}

/** À appeler juste avant chaque appel à Anthropic de la voie C : lève une
 * erreur sans contenu si le corps contient une image alors que l'envoi d'une
 * photo est coupé. */
export function assertNoUserImage(body: unknown): void {
  if (userPhotoToAnthropicAllowed()) return;
  if (containsImage(body, 0)) throw new UserImageRefusedError();
}
