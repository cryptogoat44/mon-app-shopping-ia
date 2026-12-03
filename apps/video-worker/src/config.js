// Réglages du service vidéo, lus une seule fois au démarrage, dans
// l'environnement (jamais dans un fichier). Un réglage invalide est signalé
// par son nom et une raison fixe, jamais par sa valeur.
import { createHash, timingSafeEqual } from "node:crypto";

export const DEFAULT_PORT = 10000;
/** Même règle que le serveur principal (env.ts puis lib/videoWorker.ts) : les
 * espaces et retours à la ligne autour de la valeur sont retirés (une valeur
 * collée telle quelle dans les deux services vaut la même chose des deux
 * côtés), puis 32 à 512 caractères visibles, sans espace. */
const SECRET_SHAPE = /^[\x21-\x7e]{32,512}$/;
const BEARER = /^Bearer ([\x21-\x7e]{1,1024})$/;

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ port: number, secret: string | null, momentSharpSelection: boolean, momentCalmSelection: boolean, momentHighRes: boolean, problems: string[] }}
 */
export function readConfig(env) {
  const problems = [];
  let secret = null;
  // Valeur vide après nettoyage : « absent », comme sur le serveur principal.
  const raw = env.VIDEO_WORKER_SECRET?.trim();
  if (!raw) problems.push("VIDEO_WORKER_SECRET : absent (toutes les demandes d'images seront refusées)");
  else if (!SECRET_SHAPE.test(raw)) problems.push("VIDEO_WORKER_SECRET : forme invalide, 32 à 512 caractères visibles sans espace (toutes les demandes d'images seront refusées)");
  else secret = raw;

  let port = DEFAULT_PORT;
  const rawPort = env.PORT?.trim();
  if (rawPort) {
    const parsed = Number(rawPort);
    if (/^\d{1,5}$/.test(rawPort) && parsed >= 1 && parsed <= 65535) port = parsed;
    else problems.push(`PORT : nombre de 1 à 65535 attendu (port ${DEFAULT_PORT} utilisé)`);
  }
  // Image du moment, règle « v2 » (lot 4a des retours du build 4) : l'image
  // nette la plus proche, de son plan, en deux passes. ÉTEINTE par défaut :
  // seule la valeur exacte « true » l'allume (« 1 », « TRUE », « true » avec
  // des espaces : éteinte). Le fondateur seul la pose, à la main, dans Render,
  // après la calibration sur de vraies vidéos (README.md).
  const momentSharpSelection = env.MOMENT_SHARP_SELECTION === "true";
  // Règle « v3 » (lot « netteté » des retours du build 5) : avec la v2
  // allumée, l'image où ça bouge le moins. ALLUMÉE par défaut ; seule la
  // valeur exacte « false » ramène à la v2, sans redéployer de code.
  const momentCalmSelection = env.MOMENT_CALM_SELECTION !== "false";
  // Image du moment en haute résolution (même lot) : fichier jusqu'à 1 080 px
  // de petit côté et image jusqu'à 1 920 px. ÉTEINTE par défaut : seule la
  // valeur exacte « true » l'allume.
  const momentHighRes = env.MOMENT_HIGH_RES === "true";
  return { port, secret, momentSharpSelection, momentCalmSelection, momentHighRes, problems };
}

/**
 * Nom de la règle de l'image du moment, pour la ligne de démarrage.
 * @param {{ momentSharpSelection: boolean, momentCalmSelection: boolean }} config
 * @returns {"v1" | "v2" | "v3"}
 */
export function momentSelectionName({ momentSharpSelection, momentCalmSelection }) {
  if (!momentSharpSelection) return "v1";
  return momentCalmSelection ? "v3" : "v2";
}

/**
 * Vérification du secret en temps constant. Sans secret valide, tout est
 * refusé (fermé par défaut). Les deux valeurs sont d'abord réduites à leur
 * empreinte SHA-256 : même longueur, quelle que soit celle reçue.
 * @param {string | null} secret
 * @returns {(header: string | undefined) => boolean}
 */
export function createAuthorizer(secret) {
  if (!secret) return () => false;
  const expected = createHash("sha256").update(secret, "utf8").digest();
  return (header) => {
    const match = typeof header === "string" ? BEARER.exec(header) : null;
    const given = createHash("sha256")
      .update(match ? match[1] : "", "utf8")
      .digest();
    const same = timingSafeEqual(given, expected);
    return same && match !== null;
  };
}
