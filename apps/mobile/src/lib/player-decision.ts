// Écran « vidéo partagée » (mission « liens vidéo ») : lecteur officiel, ou
// écran de secours « Spottez cette vidéo » ? Une seule décision, pure et
// testée. Imports relatifs : fichier testé par vitest.
//
// Quatre interrupteurs indépendants :
// - les options du build, une par plateforme (lib/features.ts) ;
// - les interrupteurs du serveur, une par plateforme (`players` de
//   /api/video-links/lookup). Ils ne peuvent que COUPER un lecteur présent
//   dans le build : jamais en allumer un absent.
// Puis l'accord préalable (CNIL), demandé une fois avant le premier lecteur.
import type { VideoPlayersStatus } from "@monapp/shared-types";
import { ApiError } from "./api-error";
import type { BuildFeatures } from "./features";
import type { PlayerPlatform } from "./player-link";

export type FallbackReason =
  /** Lecteur de cette plateforme absent du build. */
  | "build_off"
  /** Coupé par le serveur. */
  | "server_off"
  /** Interrupteurs du serveur inconnus (réponse perdue) : par prudence, pas de lecteur. */
  | "server_unknown"
  /** Pas sur l'app iPhone (Android) : aucun lecteur. */
  | "not_ios"
  /** Module de l'instantané absent de l'app installée : « Spotter ce moment » ne marcherait pas. */
  | "no_snapshot"
  /** La personne a refusé de lire la vidéo ici. */
  | "consent_refused"
  /** Ensuite, pendant la lecture : code Instagram indisponible (404 / 503) ou refusé, erreur du
   * lecteur TikTok, compte privé, vue web en erreur, lecteur muet, instantané impossible. */
  | "embed_unavailable"
  | "player_error"
  | "no_answer"
  | "webview_error"
  | "snapshot_failed"
  /** Retours du build 3 : l'instantané était flou (contrôle de netteté), et le serveur n'a pas donné l'image du moment. */
  | "snapshot_blurry"
  /** Retours du build 5 : la page d'Instagram ne contient aucune vidéo (« Regarder sur Instagram » : lecture
   * réservée à son application ; signal « no_video » du script). Définitif. */
  | "embed_not_playable"
  /** Retours du build 5 : Meta refuse d'intégrer la publication (404 « embed_unavailable » : compte privé,
   * vidéo retirée, intégration désactivée). Définitif. */
  | "embed_refused"
  /** Retours du build 5 : Instagram ne répond pas pour le moment (503, réseau, réponse inconnue). Passager : « Réessayer ». */
  | "embed_busy"
  /** Build 11 (essai du fondateur du 15 décembre 2026) : NOS limites par membre (429, beaucoup de vidéos ouvertes en peu
   * de temps). Passager : « Réessayez dans N min » (en-tête Retry-After) et « Réessayer ». */
  | "embed_limited";

export type PlayerDecision =
  /** Lecteur officiel. */
  | { kind: "player" }
  /** Accord préalable à demander (une fois). */
  | { kind: "consent" }
  /** Écran de secours « Spottez cette vidéo ». */
  | { kind: "fallback"; reason: FallbackReason }
  /** Site : jamais de lecteur, la mémoire et la consigne « capture, puis glisser-déposer ou coller ». */
  | { kind: "web" };

export interface PlayerDecisionInput {
  platform: PlayerPlatform;
  /** Platform.OS */
  os: string;
  build: BuildFeatures;
  /** null : réponse du serveur inconnue. */
  server: VideoPlayersStatus | null;
  /** Le module natif de l'instantané est relié à l'app installée. */
  snapshotReady: boolean;
  /** Accord donné pour cette plateforme ; « refused » : refusé à l'instant. */
  consent: boolean | "refused";
}

const buildFlag = (build: BuildFeatures, platform: PlayerPlatform) => (platform === "tiktok" ? build.tiktokPlayer : build.instagramPlayer);

export function decidePlayer(input: PlayerDecisionInput): PlayerDecision {
  if (input.os === "web") return { kind: "web" };
  if (input.os !== "ios") return { kind: "fallback", reason: "not_ios" };
  // Le build d'abord : le serveur ne peut rien rallumer de ce qui n'y est pas.
  if (!buildFlag(input.build, input.platform)) return { kind: "fallback", reason: "build_off" };
  if (!input.server) return { kind: "fallback", reason: "server_unknown" };
  if (!input.server[input.platform]) return { kind: "fallback", reason: "server_off" };
  if (!input.snapshotReady) return { kind: "fallback", reason: "no_snapshot" };
  if (input.consent === "refused") return { kind: "fallback", reason: "consent_refused" };
  return input.consent ? { kind: "player" } : { kind: "consent" };
}

/** Bouton « Regarder la vidéo dans le lecteur » (lot « vidéo auto ») : seulement
 * si le lecteur peut vraiment s'ouvrir — même décision que l'écran (build,
 * interrupteur du serveur, module de l'instantané), l'accord mis à part
 * (demandé au toucher). Serveur inconnu ou lecteur coupé : pas de bouton qui
 * mènerait tout droit à l'écran de secours. */
export function playerOffered(input: Omit<PlayerDecisionInput, "consent">): boolean {
  const decision = decidePlayer({ ...input, consent: false });
  return decision.kind === "player" || decision.kind === "consent";
}

/** Retours du build 2 (« la vidéo d'abord ») : premier écran d'un lien reconnu.
 * App iPhone, lecteur possible (playerOffered) : l'accord, puis le lecteur
 * (« decide »), même analyse allumée. Ailleurs (site, lecteur coupé par le
 * build ou le serveur) : comme avant, l'analyse si elle est allumée. */
export function openingPath(input: { os: string; offered: boolean; analysis: boolean }): "decide" | "auto" {
  if (input.os !== "web" && input.offered) return "decide";
  return input.analysis ? "auto" : "decide";
}

/** Après un lecteur qui n'a pas pu s'ouvrir, qui a échoué ou que la personne a
 * refusé : la recherche automatique (app, analyse allumée), sinon l'écran de
 * secours « Spottez cette vidéo » (capture d'écran), comme avant. `aiFailed` :
 * l'analyse de ce lien a déjà échoué (limite du jour, vidéo privée…) ; l'écran
 * de secours, jamais l'échec d'avant réaffiché. */
export function afterPlayerFailure(input: { os: string; analysis: boolean; aiFailed?: boolean }): "ai" | "screenshot" {
  return input.os !== "web" && input.analysis && !input.aiFailed ? "ai" : "screenshot";
}

/** Après un échec du lecteur (`broken`, null : aucun) : le bouton du lecteur
 * reste-t-il proposé ? Un lecteur en échec n'est pas reproposé, SAUF un
 * instantané refusé pour flou (snapshot_blurry) : la mesure de netteté peut
 * refuser à tort une image nette (tissu uni à plis doux, player-state.ts) ; la
 * personne peut alors revenir au lecteur et spotter un autre moment. */
export function playerStaysOffered(broken: FallbackReason | null): boolean {
  return broken === null || broken === "snapshot_blurry";
}

/** Le lecteur de cette plateforme peut-il exister dans ce build, sur cet appareil (sans le serveur ni l'accord) ? */
export function playerPossible(os: string, build: BuildFeatures, platform?: PlayerPlatform): boolean {
  if (os !== "ios") return false;
  return platform ? buildFlag(build, platform) : build.tiktokPlayer || build.instagramPlayer;
}

/** Réponses de notre serveur qui ne changeront pas en réessayant : lien refusé (400, 422), pas de session ou compte
 * suspendu (401, 403), lecteur coupé (404 « player_off »), mise à jour de l'app exigée (426). */
const EMBED_DEFINITIVE_STATUSES: readonly number[] = [400, 401, 403, 404, 422, 426];

/** Retours du build 5 : pourquoi le code d'intégration d'Instagram n'est pas venu. 404 « embed_unavailable »
 * (Meta refuse) : définitif ; 503 (ou autre 5xx) ou réseau (pas de réponse de notre serveur) : passager.
 * Build 11 (essai du fondateur du 15 décembre 2026 : après 8 ou 9 vidéos, « ne peut pas être lue ici » sans rien à
 * faire) : 429 (NOS limites par membre) a sa raison, « Réessayez dans N min » et « Réessayer » ; une réponse inconnue
 * est passagère (« Réessayer ») ; seuls les refus connus (EMBED_DEFINITIVE_STATUSES) gardent la phrase d'avant. */
export function embedFailureReason(error: unknown): "embed_refused" | "embed_busy" | "embed_unavailable" | "embed_limited" {
  if (error instanceof ApiError) {
    if (error.status === 404 && error.body?.error === "embed_unavailable") return "embed_refused";
    if (error.status === 429) return "embed_limited";
    if (error.status >= 500) return "embed_busy";
    return EMBED_DEFINITIVE_STATUSES.includes(error.status) ? "embed_unavailable" : "embed_busy";
  }
  // Annulation, ou pas de session : rien de passager à réessayer.
  if (error instanceof Error && (error.name === "AbortError" || /session/i.test(error.message))) return "embed_unavailable";
  return "embed_busy";
}

/** Retours du build 5 : l'écran de secours propose « Réessayer » seulement quand la panne est passagère
 * (Instagram ne répond pas, ou le lecteur est resté muet 12 s ; build 11 : nos limites par membre, le temps
 * qu'elles passent) ; jamais pour un refus définitif. */
export function retryOffered(reason: FallbackReason): boolean {
  return reason === "embed_busy" || reason === "no_answer" || reason === "embed_limited";
}

/** Build 11 : « Réessayez dans N min », N lu dans l'en-tête Retry-After d'un 429 (arrondi à la minute du dessus, au
 * moins 1) ; null quand le serveur ne l'a pas donné (« dans quelques minutes »). */
export function retryAfterMinutes(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.status !== 429) return null;
  const seconds = error.retryAfterSeconds;
  return typeof seconds === "number" && seconds > 0 ? Math.max(1, Math.ceil(seconds / 60)) : null;
}

/** Retours du build 5 : « Spotter ce moment » sans aucune image utilisable. Avec nos commandes (la vidéo
 * se pilote), le premier échec garde le lecteur (en pause au même instant, avis, « Faire une capture à la
 * place ») ; au deuxième échec DE SUITE seulement, on quitte le lecteur. Sans nos commandes (carte figée,
 * commandes de TikTok), comme avant : on quitte. `failuresBefore` : échecs de suite déjà vus. */
export function afterSpotFailure(input: { ourControls: boolean; failuresBefore: number }): "stay" | "leave" {
  return input.ourControls && input.failuresBefore < 1 ? "stay" : "leave";
}
