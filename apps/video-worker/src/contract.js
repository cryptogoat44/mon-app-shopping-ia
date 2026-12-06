// Contrat entre le serveur principal et le service vidéo (décision du
// fondateur des 14 et 15 novembre 2026). Le client du serveur principal est
// apps/backend/src/lib/videoWorker.ts : les deux fichiers doivent rester
// d'accord.
//
// - POST /frames, en-tête « Authorization: Bearer <VIDEO_WORKER_SECRET> »,
//   corps JSON {"url", "platform"} (adresse canonique TikTok ou Instagram,
//   reconstruite par le serveur principal) ;
// - 200 : {"durationSeconds", "frames": [{"timeSeconds", "width", "height",
//   "jpegBase64"}]}, de 6 à 16 images distinctes et nettes, dans l'ordre du
//   temps, 1 280 px au plus sur le grand côté, JPEG peu compressé (-q:v 2) ;
// - image du moment (retours du build 3) : champ FACULTATIF "atSeconds",
//   nombre de 0 à 90 (LIMITS.maxVideoSeconds), sinon 400 bad_request (détail
//   « at_refused ») ; mode « moment » : toutes les images de la seconde
//   autour de cet instant sont décodées (décodage complet, jamais les seules
//   images clés), et la réponse garde la même forme avec UNE SEULE image, la
//   plus proche de l'instant parmi les nettes (un instant au-delà de la fin
//   prend la dernière image) ; fenêtre unie (noir, fondu) : 422 unsupported
//   (détail « blank_moment »). Sans "atSeconds", rien ne change ;
// - image du moment en haute résolution (lot « netteté » des retours du
//   build 5) : champ FACULTATIF "maxEdge", entier de 1 281 à 1 920, lu
//   seulement avec "atSeconds" ET le réglage MOMENT_HIGH_RES=true du service ;
//   l'image rendue a alors au plus ce grand côté et 2,5 Mo. Absent, invalide
//   ou réglage éteint : 1 280 px et 1 Mo comme toujours (jamais d'erreur : un
//   ancien serveur sans ce champ et un nouveau avec marchent pareil) ;
// - relais vers le lecteur de l'app (voie B, build 7) : POST /media, même
//   secret, même corps {"url", "platform"} (TikTok /video/ ou /photo/ ;
//   Instagram /reel/ ou /tv/ seulement, jamais /p/) ; 200 : {"kind": "video",
//   "token", "contentType", "bytes", "durationSeconds", "width", "height",
//   "creatorHandle"?} ou {"kind": "photos", "photos": [{"token",
//   "contentType", "bytes", "width", "height"}], "creatorHandle"?} ; puis
//   GET (ou HEAD) /media/:token (32 caractères hexadécimaux), même secret,
//   requêtes partielles « Range » acceptées, « Cache-Control: no-store ».
//   Le média vit en mémoire seulement : effacé dès que chaque demande l'a lu
//   en entier, 60 s sans lecture, 120 s au plus (LIMITS.storeTtlMs). Mêmes
//   codes d'erreur ; jeton inconnu ou effacé : 404 {"error": "not_found"} ;
// - erreur : {"error": code}, avec le statut HTTP de ERROR_STATUS ;
// - GET /health, sans secret : {"status": "ok", "ytDlp", "ffmpeg"}.

/** Codes d'erreur du contrat, et leur statut HTTP. Le code JSON fait foi ;
 * le client ne lit le statut que si le code manque. « private » et
 * « not_found » partagent 404 (le client accepte aussi 403 pour « private »). */
export const ERROR_STATUS = Object.freeze({
  bad_request: 400,
  unauthorized: 401,
  private: 404,
  not_found: 404,
  too_long: 413,
  unsupported: 422,
  blocked: 451,
  unavailable: 502,
  busy: 503,
  timeout: 504,
});

export const ERROR_CODES = Object.freeze(Object.keys(ERROR_STATUS));

/** Échec d'une demande : un code du contrat et, pour le journal seulement,
 * un détail court et fixe (jamais une adresse ni un texte reçu). */
export class WorkerError extends Error {
  /**
   * @param {keyof typeof ERROR_STATUS} code
   * @param {string} [detail]
   */
  constructor(code, detail = code) {
    super(`video_worker_${code}`);
    this.name = "WorkerError";
    this.code = code;
    this.detail = detail;
    this.status = ERROR_STATUS[code];
  }
}

/** Limites du service. Les valeurs « à mesurer » se règlent après l'essai
 * sur Render (Francfort, offre Starter : 512 Mo, 0,5 processeur). */
export const LIMITS = Object.freeze({
  /** Vidéo de 90 s au plus (vérifié avant tout décodage). */
  maxVideoSeconds: 90,
  /** Toute la demande, attente comprise : 25 s au plus. */
  requestDeadlineMs: 25_000,
  /** Demandes traitées à la fois. */
  maxConcurrentJobs: 2,
  /** Petite file d'attente ; au-delà, « busy » tout de suite. */
  maxQueuedJobs: 2,
  /** Attente au plus dans la file, puis « busy ». */
  maxQueueWaitMs: 4_000,
  /** Corps de la demande : quelques centaines d'octets suffisent. */
  maxBodyBytes: 4 * 1024,
  maxUrlLength: 2048,
  /** Images rendues : 6 à 12, jusqu'à 16 pour une vidéo de plus de 40 s. */
  minFrames: 6,
  maxFramesShort: 12,
  maxFrames: 16,
  longVideoSeconds: 40,
  maxFrameEdge: 1280,
  /** Image du moment en haute résolution (lot « netteté » des retours du
   * build 5, réglage MOMENT_HIGH_RES ET champ "maxEdge" du serveur) : 1 920
   * px au plus sur le grand côté, 2,5 Mo au plus. */
  maxMomentHighResEdge: 1920,
  maxMomentHighResBytes: 2_500_000,
  /** Qualité JPEG de ffmpeg. Retours du build 2 (« les captures proposées
   * sont de piètre qualité ») : -q:v 2 au lieu de 4 (≈ qualité 82 de libjpeg,
   * mesuré sur ses tables), soit moins de compression (≈ qualité 92 par la
   * même règle, à confirmer par une mesure). Les images envoyées à l'IA, elles,
   * sont réduites par le serveur (512 px) : inchangées. */
  jpegQscale: 2,
  /** Une image : 1 Mo au plus (le client refuse au-delà). */
  maxFrameBytes: 1_000_000,
  /** Toutes les images : 9 Mo au plus (≈ 12,0 Mo en base64, plus quelques Ko
   * de JSON). Tient sous les 12 Mio que lit le serveur en ligne aujourd'hui
   * comme sous les 16 Mio du nouveau : serveur et service vidéo se déploient
   * donc dans n'importe quel ordre. Avant : 8 Mo (au-delà, les images les
   * plus lourdes sont retirées). */
  maxTotalFrameBytes: 9_000_000,
  /** Images candidates examinées au plus (une toutes les 0,5 s au moins). */
  maxCandidates: 40,
  minCandidateSpacingSeconds: 0.5,
  /** Au-delà (durée × images par seconde), seules les images clés sont
   * décodées : ≈ 45 s à 30 images/s. À mesurer sur Render. */
  fullDecodeMaxFrames: 1400,
  /** Réponse JSON de yt-dlp lue au plus. */
  maxMetadataBytes: 8 * 1024 * 1024,
  /** Fichier vidéo téléchargé par yt-dlp, gardé en mémoire le temps de
   * l'extraction : 64 Mo au plus (90 s en 720p pèsent ≈ 10 à 30 Mo). */
  maxMediaBytes: 64 * 1024 * 1024,
  /** Images produites par ffmpeg lues au plus (toutes candidates confondues). */
  maxFfmpegOutputBytes: 48 * 1024 * 1024,
  /** Silence réseau toléré par yt-dlp et ffmpeg. */
  networkTimeoutSeconds: 8,

  // ---- Relais vers le lecteur de l'app (voie B, build 7 : POST /media, GET /media/:token) ----
  /** POST /media : toute la demande, attente comprise. */
  mediaDeadlineMs: 20_000,
  /** Vidéo relayée : 40 Mo au plus (le fichier suivant, plus petit, sinon). */
  maxRelayVideoBytes: 40 * 1024 * 1024,
  /** Publication de photos : 20 photos au plus (le plafond du lecteur de l'app, MEDIA_MAX_ITEMS : au-delà, rien
   * n'est téléchargé pour rien), 4 Mo chacune, 40 Mo en tout. */
  maxRelayPhotos: 20,
  maxRelayPhotoBytes: 4 * 1024 * 1024,
  maxRelayTotalBytes: 40 * 1024 * 1024,
  /** Ligne JSON de tiktok_post.py (descripteur 3). */
  maxRelayMetaBytes: 64 * 1024,
  /** Magasin en mémoire : 96 Mo et 6 publications au plus (au-delà : busy). */
  maxStoreBytes: 96 * 1024 * 1024,
  maxStoreEntries: 6,
  /** Un média est effacé 120 s après sa récupération au plus tard, 60 s
   * sans aucune lecture, ou dès que chaque demande l'a lu en entier. */
  storeTtlMs: 120_000,
  storeIdleMs: 60_000,
  /** GET /media/:token : lectures simultanées, silence et durée au plus. */
  maxConcurrentReads: 12,
  readIdleMs: 20_000,
  readDeadlineMs: 120_000,
});
