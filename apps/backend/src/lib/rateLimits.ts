// Configuration centrale de toutes les limites de débit (rate limiting).
// Toute nouvelle limite doit être ajoutée ici, jamais codée en dur dans une
// route — c'est la seule liste à relire pour savoir ce qui est limité et à
// quel rythme.
export interface RateLimitRule {
  /** Nombre de requêtes autorisées par fenêtre. */
  max: number;
  /** Durée de la fenêtre glissante, en millisecondes. */
  windowMs: number;
  /** "global" : un seul compteur pour tout le service (plafond commun) ;
   * par défaut, un compteur par utilisateur (ou par adresse IP sans compte). */
  scope?: "user" | "global";
  /** Code et message propres à cette limite (sinon : « Trop de tentatives… »). */
  error?: string;
  message?: string;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const RATE_LIMITS = {
  // ---- Limites strictes : actions coûteuses ou sensibles à l'abus ----

  // Identification visuelle : seuls les lancements avec au moins un appel
  // réel (Lens, boutiques ou vos mots) comptent, une fois par lancement, et
  // une fois par recherche avec vos mots (voie C). Une préparation, un
  // lancement refusé (image illisible, recherche déjà lancée…), annulé avant
  // l'appel ou servi entièrement par le cache ne comptent pas (voir
  // `rateLimitCheck` / `countRateLimitHit`).
  searchCreate: { max: 10, windowMs: HOUR },
  // Voie C (lot c, 2026-11-02) : lancements servis entièrement par le cache
  // (aucun appel, donc hors des plafonds) : chacun écrit encore une recherche
  // et ses propositions. Au-delà : 429, comme toute limite.
  searchCacheServed: { max: 30, windowMs: HOUR },
  // Boutiques ensuite (2026-11-08) : POST /api/searches/:id/complement, une
  // demande par lancement en usage normal (10 lancements avec appel + 30
  // servis par le cache par heure, au plus). Chaque demande compte, même sans
  // appel payant (l'étape payante, elle, ne tourne qu'une fois par recherche).
  // Pas la limite searchCreate : le dernier lancement permis de l'heure
  // perdrait ses boutiques ; un appel réel aux boutiques y est compté, comme
  // au lancement. Au-delà : 429, et l'app retire la ligne d'attente sans rien dire.
  searchComplement: { max: 60, windowMs: HOUR },
  // Lecture du compteur des recherches (lot limites annoncées) : gratuite,
  // mais chaque lecture interroge la base. L'app relit au plus toutes les
  // 20 s en usage normal ; au-delà, l'app n'affiche simplement rien.
  searchCapacityRead: { max: 30, windowMs: 10 * MINUTE },
  // Affiliation : le lien d'une boutique juste après l'accord (une fois par
  // membre en usage normal). Au-delà : 429, et l'app ouvre le lien direct.
  affiliationLink: { max: 30, windowMs: HOUR },
  // Abonnement : l'achat signé par Apple, présenté par l'app après un paiement,
  // à l'ouverture ou par « Restaurer mes achats ». Par membre.
  applePurchase: { max: 30, windowMs: HOUR },
  // Date de naissance avant un abonnement : elle ne s'enregistre qu'une fois ;
  // 5 essais par heure suffisent (fautes de frappe). Par membre.
  subscriptionAge: { max: 5, windowMs: HOUR },
  // Messages de l'App Store REFUSÉS (signature fausse, autre app), sans compte :
  // par adresse. Comme tout arrive par le relais de Render, c'est en pratique un
  // plafond commun : ceux qu'Apple a vraiment signés ne comptent donc pas, et ne
  // sont jamais refusés ici (routes/membership.ts).
  appleNotification: { max: 600, windowMs: MINUTE },
  // Signalement d'un utilisateur ou d'une publication.
  report: { max: 20, windowMs: HOUR },
  // Abonnement à un autre utilisateur — limite un usage abusif type bot de
  // masse-follow.
  follow: { max: 60, windowMs: HOUR },
  // Création d'une publication avec pièces taguées (POST /api/posts) —
  // compte chaque publication, pas chaque pièce à l'intérieur (une
  // publication contient jusqu'à MAX_TAGGED_PIECES pièces en un seul appel).
  pieceTag: { max: 30, windowMs: HOUR },

  // Commentaire sous une publication (POST /api/posts/:id/comments, Lot F).
  comment: { max: 30, windowMs: HOUR },

  // Envoi d'une envie à une personne (lot 5, 5.C) : un geste entre deux
  // personnes, jamais une diffusion de masse. Chaque envoi copie aussi une image.
  pieceSend: {
    max: 20,
    windowMs: HOUR,
    error: "piece_send_limit",
    message: "Vous avez envoyé beaucoup de pièces en peu de temps. Réessayez dans une heure.",
  },

  // Messages privés (lot messages) : chaque message envoyé (texte, envie
  // jointe ou les deux). Large pour une vraie conversation, bloque un script.
  // Une envie jointe compte aussi dans pieceSend (elle copie une image).
  messageSend: {
    max: 120,
    windowMs: HOUR,
    error: "message_send_limit",
    message: "Vous avez envoyé beaucoup de messages en peu de temps. Réessayez dans un moment.",
  },
  // Invitations (premier message à un membre qui n'est pas un ami) : comptées
  // seulement quand une invitation est vraiment créée (consumeRateLimit).
  messageInvite: {
    max: 10,
    windowMs: HOUR,
    error: "invitation_limit",
    message: "Vous avez envoyé beaucoup d'invitations en peu de temps. Réessayez dans une heure.",
  },

  // Notifications sur le téléphone (lot notifications) : enregistrer ou
  // oublier un appareil (PUT et DELETE /api/me/push-token, comptés ensemble).
  // L'app rafraîchit son jeton à l'ouverture et l'oublie à la déconnexion :
  // quelques appels par jour en usage normal ; au-delà, un script.
  pushToken: {
    max: 30,
    windowMs: HOUR,
    error: "push_token_limit",
    message: "Trop de changements des notifications en peu de temps. Réessayez dans une heure.",
  },

  // Liens de vidéos TikTok et Instagram (mission « liens vidéo ») :
  // - lire ce que la mémoire sait d'une vidéo (chaque lien partagé ou collé) ;
  videoLookup: { max: 240, windowMs: HOUR },
  // - résoudre un lien court TikTok : une demande part vers TikTok (en-têtes
  //   seulement). Comptée seulement quand elle part vraiment (pas pour une
  //   réponse gardée en mémoire), par membre et pour tout le service. 40 par
  //   membre depuis le 29 décembre 2026 (demande du fondateur : aucun membre
  //   arrêté parce qu'il enchaîne les vidéos) : à 10, le bouton « Copier le
  //   lien » de TikTok, qui donne toujours un lien court, bloquait un vrai
  //   membre au onzième lien de l'heure. Le prix (revue de sécurité) : 50
  //   comptes, et non plus 200, suffiraient à épuiser le plafond commun avec
  //   des liens inventés ; au pire « Réessayer » jusqu'à la fin de l'heure ;
  videoShortLink: { max: 40, windowMs: HOUR },
  videoShortLinkGlobal: { max: 2_000, windowMs: HOUR, scope: "global" },
  // - code d'intégration Instagram (Meta limite à 1 000 demandes par heure,
  //   le serveur en garde chacun 24 h : lib/instagramEmbed.ts). videoEmbed
  //   compte chaque appel de la route ; videoEmbedFetch, seulement les
  //   demandes qui partent vraiment vers Meta (vidéo absente de la mémoire).
  //   Build 11 (essai du fondateur du 15 décembre 2026 : plus aucune vidéo
  //   Instagram après 8 ou 9 liens, le 429 lu comme « ne peut pas être lue
  //   ici ») : 10 demandes vers Meta par heure arrêtaient un vrai membre qui
  //   enchaîne les liens. Relevées à 60 (et 240 appels de la route : un
  //   « Réessayer » ou une réouverture comptent aussi). Depuis le 29 décembre
  //   2026, videoEmbedFetch et le budget du service (900 par heure) n'arrêtent
  //   plus personne : passé ces limites, aucune demande ne part vers Meta et le
  //   serveur écrit lui-même le code d'intégration ; seul videoEmbed répond 429.
  videoEmbed: { max: 240, windowMs: HOUR },
  videoEmbedFetch: { max: 60, windowMs: HOUR },
  // - noter un spot (une fois par recherche) et « C'est bien cette pièce ».
  videoSpot: { max: 60, windowMs: HOUR },
  videoConfirm: { max: 120, windowMs: HOUR },
  // - build 9 (lot « Instagram prévisible ») : lire les pièces déjà trouvées
  //   depuis une vidéo et la page d'une pièce (les deux lectures, comptées
  //   ensemble) ; l'attestation (« C'est bien cette pièce » sur ses propres
  //   résultats) reprend videoConfirm.
  videoPieces: { max: 240, windowMs: HOUR },
  // Oublier un appareil par son seul jeton, sans session (POST
  // /api/push-token/forget, lot « durcissement des alertes ») : l'app le fait
  // après une déconnexion forcée ou hors réseau, à l'ouverture suivante. Sans
  // compte, comptée par adresse IP : quelques appels en usage normal ;
  // stricte, pour qu'un script ne puisse pas essayer des jetons en masse.
  // Comptée par appareil (empreinte du jeton, routes/pushTokens.ts), jamais
  // par adresse IP : chez l'hébergeur, tous les appareils peuvent arriver par
  // la même adresse, et 10 oublis par heure auraient suffi à bloquer tout le
  // monde. Plus un plafond commun, large, pour tout le service.
  pushTokenForget: {
    max: 10,
    windowMs: HOUR,
    error: "push_token_forget_limit",
    message: "Trop de demandes pour les notifications en peu de temps. Réessayez dans une heure.",
  },
  pushTokenForgetGlobal: {
    max: 3_000,
    windowMs: HOUR,
    scope: "global",
    error: "push_token_forget_limit",
    message: "Trop de demandes pour les notifications en peu de temps. Réessayez dans une heure.",
  },

  // Photo de profil (revue de sécurité du 12 novembre 2026) : envoyer ou
  // supprimer sa photo (POST et DELETE /api/me/avatar, comptés ensemble,
  // refus compris). Chaque envoi fait décoder une image au serveur : la
  // limite par défaut (300 par minute) ne suffisait pas.
  avatarWrite: {
    max: 20,
    windowMs: HOUR,
    error: "avatar_limit",
    message: "Vous avez changé de photo de profil plusieurs fois en peu de temps. Réessayez dans une heure.",
  },

  // Alertes prix et stock (lot 2) : régler une cloche ou l'interrupteur des
  // Réglages. Large pour un vrai usage, bloque un script.
  wishAlertWrite: {
    max: 120,
    windowMs: HOUR,
    error: "wish_alert_write_limit",
    message: "Vous avez changé beaucoup d'alertes en peu de temps. Réessayez dans un moment.",
  },
  // « Plus disponible » : 20 signalements par jour et par membre. Ici, la
  // limite en mémoire (filet) ; la vraie limite, par jour de Paris, est
  // comptée dans la base (wish_stock_report, migration 0036), où chaque
  // signalement est gardé 30 jours.
  stockReport: {
    max: 20,
    windowMs: DAY,
    error: "stock_report_limit",
    message: "Vous avez signalé beaucoup de pièces aujourd'hui. Réessayez demain.",
  },

  // Collections d'envies (lot collections) : créer, renommer, supprimer une
  // collection, y ranger ou en retirer une envie. Large pour ranger ses
  // envies, bloque un script.
  collectionWrite: {
    max: 120,
    windowMs: HOUR,
    error: "collection_write_limit",
    message: "Vous avez modifié beaucoup de collections en peu de temps. Réessayez dans un moment.",
  },
  // Montrer une collection à ses amis, ou la rendre privée : chaque passage
  // à « Mes amis » copie les images de ses envies (jusqu'à 100). Compté en
  // plus de collectionWrite.
  collectionVisibility: {
    max: 20,
    windowMs: HOUR,
    error: "collection_visibility_limit",
    message: "Vous avez changé souvent la visibilité de vos collections. Réessayez dans une heure.",
  },
  // « Garder » une envie d'une collection d'un ami.
  collectionKeep: {
    max: 60,
    windowMs: HOUR,
    error: "collection_keep_limit",
    message: "Vous avez gardé beaucoup d'envies en peu de temps. Réessayez dans un moment.",
  },

  // Export des données (RGPD) : chaque export relit toutes les tables du
  // compte. Large pour une personne, mais protège la base d'un script. Le
  // fichier lisible et le format technique comptent ensemble.
  dataExport: {
    max: 10,
    windowMs: HOUR,
    error: "export_limit",
    message: "Vous avez demandé plusieurs exports en peu de temps. Réessayez dans une heure.",
  },

  // Analyse automatique d'une vidéo par l'IA (lot 4, temps 1 bis) : chaque
  // appel coûte (jusqu'à 12 images envoyées à Claude Sonnet, de l'ordre de 1 à
  // 3 centimes, services/videoMoments.ts). Seuls les appels réellement
  // envoyés comptent. Depuis le lot garde-fous, comptés dans la base par jour
  // (heure de Paris), lib/aiQuota.ts et migration 0029 : un redémarrage ne
  // remet plus rien à zéro. Sans 0029 : compteurs en mémoire, fenêtre de 24 h
  // à partir du premier appel, comme avant. La limite de dépense du compte
  // Anthropic reste le dernier filet (voir docs/points-de-vigilance.md).
  videoAiUser: {
    max: 10,
    windowMs: DAY,
    error: "video_ai_user_limit",
    message: "Vous avez atteint la limite quotidienne d'analyses automatiques. Choisissez l'image avec le curseur, ou réessayez demain.",
  },
  videoAiGlobal: {
    max: 300,
    windowMs: DAY,
    scope: "global",
    error: "video_ai_global_limit",
    message: "L'analyse automatique est très demandée aujourd'hui et momentanément indisponible. Choisissez l'image avec le curseur.",
  },
  // Analyse automatique d'un lien TikTok ou Instagram (lot « vidéo auto »,
  // routes/videoLinkAnalysis.ts) : chaque demande peut faire récupérer une
  // vidéo par le service vidéo séparé, puis appeler l'IA (comptée en plus
  // dans videoAiUser et videoAiGlobal, comme l'analyse d'une vidéo du téléphone).
  // - chaque demande d'un membre, refus compris : bloque un script ;
  videoLinkAnalysis: {
    max: 20,
    windowMs: HOUR,
    message: "Vous avez demandé beaucoup d'analyses de liens en peu de temps. Réessayez dans un moment.",
  },
  // Image du moment d'une vidéo TikTok (retours du build 3, route POST
  // /api/video-links/frame, interrupteur VIDEO_LINK_FRAME_ENABLED) : chaque
  // demande fait récupérer la vidéo par le service vidéo, sans IA. Par membre,
  // refus compris : bloque un script ; la vidéo demandée compte aussi dans le
  // plafond commun ci-dessous (videoLinkFetchGlobal).
  videoLinkFrame: {
    max: 30,
    windowMs: HOUR,
    message: "Vous avez demandé beaucoup d'images de vidéos en peu de temps. Réessayez dans un moment.",
  },
  // La pellicule (retours du build 5, route POST /api/video-links/filmstrip,
  // interrupteur VIDEO_LINK_FILMSTRIP_ENABLED) : une demande par vidéo que le
  // lecteur ne peut pas lire, sans IA. Par membre, refus compris ; la vidéo
  // demandée compte aussi dans le plafond commun ci-dessous.
  videoLinkFilmstrip: {
    max: 20,
    windowMs: HOUR,
    message: "Vous avez demandé beaucoup d'images de vidéos en peu de temps. Réessayez dans un moment.",
  },
  // Le relais vers le lecteur de l'app (build 7, route POST
  // /api/video-links/media, interrupteurs VIDEO_LINK_MEDIA_ENABLED et
  // VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED) : une demande par publication ouverte
  // dans le lecteur. Par membre, refus compris ; la publication demandée
  // compte aussi dans le plafond commun ci-dessous.
  videoLinkMedia: {
    max: 30,
    windowMs: HOUR,
    message: "Vous avez ouvert beaucoup de vidéos en peu de temps. Réessayez dans un moment.",
  },
  // - plafond commun des vidéos demandées au service vidéo, compté juste
  //   avant chaque demande (au-delà : 503 « video_busy », l'app propose la
  //   capture d'écran). Ménage les adresses de Render auprès de TikTok et
  //   d'Instagram, en plus du plafond quotidien de l'IA.
  videoLinkFetchGlobal: { max: 200, windowMs: HOUR, scope: "global" },
  // Requête des boutiques écrite par l'IA (voie C, titres Lens seulement,
  // ≈ 0,25 centime l'appel) : plafond commun à tout le service, compté juste
  // avant l'appel (lib/aiQuota.ts, dans la base depuis le lot garde-fous ;
  // en mémoire sans la migration 0029). Atteint : l'IA est sautée, les
  // résultats Lens sont montrés seuls — jamais de 429.
  shoppingQueryAiGlobal: { max: 300, windowMs: DAY, scope: "global" },
  // Précision par écrit avec l'IA (retours du build 4, lot 7B,
  // lib/namedPieceAi.ts) : un appel à l'IA par recherche où le membre a
  // écrit la pièce. 10 par membre et 300 en tout, par jour, comptés à part
  // (jamais dans ceux de l'analyse des vidéos). Au-delà : la recherche part
  // sur la zone du membre, en silence (jamais de 429, aucun message).
  namedPieceAiUser: { max: 10, windowMs: DAY },
  namedPieceAiGlobal: { max: 300, windowMs: DAY, scope: "global" },
  // La pièce écrite, repérée avant la recherche (POST /api/searches/named-piece) :
  // compte chaque envoi d'image, même sans IA. Au-delà : 429, et l'app lance la
  // recherche comme avant, sans rien afficher.
  namedPieceLocate: { max: 30, windowMs: 10 * MINUTE },

  // Essayage virtuel photo (lot « essayage virtuel ») : chaque route a sa
  // limite par membre, au code commun « tryon_rate_limited » (contrat
  // partagé avec le site). Un essai n'est décompté du quota que s'il réussit :
  // ces limites comptent chaque demande, contre les abus (décision 9 du plan).
  // Le statut : l'app le relit à l'ouverture des pièces.
  tryonStatus: {
    max: 60,
    windowMs: MINUTE,
    error: "tryon_rate_limited",
    message: "Trop de demandes en peu de temps. Réessayez dans un instant.",
  },
  // La porte d'âge ne se passe qu'une fois ; 5 essais par heure suffisent.
  tryonAgeGate: {
    max: 5,
    windowMs: HOUR,
    error: "tryon_rate_limited",
    message: "Trop de tentatives en peu de temps. Réessayez dans une heure.",
  },
  // Accepter ou retirer le consentement (comptés ensemble).
  tryonConsent: {
    max: 20,
    windowMs: HOUR,
    error: "tryon_rate_limited",
    message: "Vous avez changé votre consentement plusieurs fois en peu de temps. Réessayez dans une heure.",
  },
  // Les essais : 10 par heure et 30 par jour par membre, et un plafond commun
  // à tout le service (le budget, lui, est tenu par la base).
  tryonRunUser: {
    max: 10,
    windowMs: HOUR,
    error: "tryon_rate_limited",
    message: "Vous avez lancé beaucoup d'essais en peu de temps. Réessayez dans une heure.",
  },
  tryonRunUserDaily: {
    max: 30,
    windowMs: DAY,
    error: "tryon_rate_limited",
    message: "Vous avez lancé beaucoup d'essais aujourd'hui. Réessayez demain.",
  },
  tryonRunGlobal: {
    max: 100,
    windowMs: HOUR,
    scope: "global",
    error: "tryon_rate_limited",
    message: "Les essais sont très demandés en ce moment. Réessayez dans un moment.",
  },
  // Essayage vidéo et direct (30 décembre 2026, routes/tryonLive.ts) : chaque
  // demande peut coûter bien plus cher qu'une photo. Les quotas de la formule
  // et le budget sont tenus par la base ; ici, les abus.
  tryonVideoUser: {
    max: 10,
    windowMs: HOUR,
    error: "tryon_rate_limited",
    message: "Vous avez lancé beaucoup d'essais en peu de temps. Réessayez dans une heure.",
  },
  tryonVideoUserDaily: {
    max: 20,
    windowMs: DAY,
    error: "tryon_rate_limited",
    message: "Vous avez lancé beaucoup d'essais aujourd'hui. Réessayez demain.",
  },
  // Un direct arrêté tôt est décompté au membre à sa durée réelle, mais rien ne
  // permet de reprendre le jeton déjà donné : une app modifiée pourrait
  // continuer jusqu'à la durée accordée. La dépense compte donc le jeton entier,
  // et ces deux limites bornent ce qu'un membre peut coûter.
  tryonLiveUser: {
    max: 10,
    windowMs: HOUR,
    error: "tryon_rate_limited",
    message: "Vous avez lancé beaucoup d'essais en peu de temps. Réessayez dans une heure.",
  },
  tryonLiveUserDaily: {
    max: 20,
    windowMs: DAY,
    error: "tryon_rate_limited",
    message: "Vous avez lancé beaucoup d'essais aujourd'hui. Réessayez demain.",
  },
  // Vidéos et directs de tout le service, comptés ensemble, une fois réservés :
  // les demandes refusées d'un seul membre n'arrêtent pas celles des autres.
  tryonLiveGlobal: {
    max: 100,
    windowMs: HOUR,
    scope: "global",
    error: "tryon_rate_limited",
    message: "Les essais sont très demandés en ce moment. Réessayez dans un moment.",
  },
  // Suivre un essai : état d'une vidéo (toutes les 3 à 5 s), signe de vie et fin d'un direct.
  tryonFollow: {
    max: 60,
    windowMs: MINUTE,
    error: "tryon_rate_limited",
    message: "Trop de demandes en peu de temps. Réessayez dans un instant.",
  },
  // Télécharger la vidéo produite (relayée par le serveur).
  tryonVideoContent: {
    max: 30,
    windowMs: HOUR,
    error: "tryon_rate_limited",
    message: "Trop de demandes en peu de temps. Réessayez dans un instant.",
  },
  // Changer de pièce pendant un direct.
  tryonLivePiece: {
    max: 120,
    windowMs: HOUR,
    error: "tryon_rate_limited",
    message: "Trop de demandes en peu de temps. Réessayez dans un instant.",
  },
  // Signaler un résultat.
  tryonReport: {
    max: 10,
    windowMs: HOUR,
    error: "tryon_rate_limited",
    message: "Vous avez envoyé beaucoup de signalements en peu de temps. Réessayez dans une heure.",
  },
  // Lot « messages, plus de confort » : aimer un message, ou ne plus
  // l'aimer. Large (un double appui par message), bloque un script.
  messageReact: {
    max: 300,
    windowMs: HOUR,
    error: "message_react_limit",
    message: "Vous avez aimé beaucoup de messages en peu de temps. Réessayez dans un moment.",
  },

  // ---- Limite large, appliquée automatiquement à toutes les autres routes ----
  // Sert de simple filet anti-script — je préfère être trop permissif que
  // bloquer un vrai utilisateur. Voir le plugin rateLimit.ts : appliquée
  // d'office à toute route qui ne déclare pas sa propre limite nommée.
  default: { max: 300, windowMs: MINUTE },

  // Compte privé (lot « vie sociale ») : demandes d'abonnement d'un membre au
  // MÊME compte privé, comptées par paire de comptes, seulement quand une
  // demande est vraiment créée (consumeRateLimitFor). Annuler puis redemander
  // en boucle ne peut pas harceler ; le remède définitif reste le blocage.
  followRequestPair: {
    max: 2,
    windowMs: DAY,
    error: "follow_request_limit",
    message: "Vous avez déjà demandé à suivre ce compte récemment. Réessayez plus tard.",
  },

  // Listes des abonnés et des abonnements (lot « vie sociale ») : large pour
  // un membre qui fait défiler de longues listes (30 lignes par page), juste
  // assez pour gêner un script qui recopierait les listes de tous les comptes.
  memberList: {
    max: 600,
    windowMs: HOUR,
    error: "member_list_limit",
    message: "Trop de listes ouvertes. Réessayez dans un moment.",
  },

  // Aimer / ne plus aimer une publication (lot « vie sociale », « Aimé par ») :
  // sans limite jusque-là. 300 par heure ne gêne personne qui fait défiler son
  // fil, et arrête un script qui aimerait en boucle.
  postReact: {
    max: 300,
    windowMs: HOUR,
    error: "post_react_limit",
    message: "Trop de j'aime en peu de temps. Réessayez dans un moment.",
  },

  // Répondre à un essai publié, ou changer sa réponse (« Avis dans le Fil »,
  // migration 0067) : la même largeur que pour un « j'aime ».
  postVote: {
    max: 300,
    windowMs: HOUR,
    error: "post_vote_limit",
    message: "Trop de réponses en peu de temps. Réessayez dans un moment.",
  },

  // Aimer / ne plus aimer un commentaire (lot « vie sociale », migration 0046) :
  // la même largeur que pour une publication.
  commentLike: {
    max: 300,
    windowMs: HOUR,
    error: "comment_like_limit",
    message: "Trop de j'aime en peu de temps. Réessayez dans un moment.",
  },

  // Mentions « @pseudo » ACCEPTÉES par heure et par auteur (lot « vie
  // sociale ») : chacune prévient un membre. Comptée seulement quand une
  // mention est vraiment retenue (consumeRateLimit, lib/mentions.ts) ; au-delà,
  // le commentaire est publié quand même et le « @pseudo » reste un simple
  // texte, sans erreur. Les identifications sur une photo (migration 0047)
  // puiseront dans le même budget.
  mentionNotify: { max: 20, windowMs: HOUR },

  // Photos 2 à 5 d'une publication (lot « vie sociale », migration 0047) :
  // une requête par photo, 4 au plus par publication. 60 par heure laisse
  // 15 publications complètes ; chaque photo est traitée par sharp et rangée
  // dans le stockage. Les identifications puisent dans mentionNotify.
  postMedia: {
    max: 60,
    windowMs: HOUR,
    error: "post_media_limit",
    message: "Vous avez ajouté beaucoup de photos en peu de temps. Réessayez dans un moment.",
  },

  // Enregistrer une publication, ou la ranger dans une autre collection (lot
  // « vie sociale », migration 0048) : 300 par heure ne gêne personne qui fait
  // défiler son fil, et arrête un script qui remplirait la table. Retirer une
  // publication de ses enregistrées n'est jamais limité au-delà du filet commun.
  savePost: {
    max: 300,
    windowMs: HOUR,
    error: "save_post_limit",
    message: "Vous avez enregistré beaucoup de publications en peu de temps. Réessayez dans un moment.",
  },

  // Changer le lien en bio (lot « vie sociale », migration 0049) : comptée
  // seulement quand le lien change vraiment (consumeRateLimit, routes/me.ts),
  // jamais pour le retirer. Un lien ne peut pas être échangé en boucle autour
  // d'une vérification de la modération.
  profileLink: {
    max: 10,
    windowMs: DAY,
    error: "profile_link_limit",
    message: "Vous avez changé de lien trop souvent. Réessayez demain.",
  },

  // Pages du fil « Pour vous » (lot « découverte », migration 0050) : une page
  // relit quelques lignes par auteur du classement commun. 120 par heure
  // laisse 30 visites complètes (4 pages chacune), et arrête un script qui
  // relirait le fil en boucle.
  forYou: {
    max: 120,
    windowMs: HOUR,
    error: "for_you_limit",
    message: "Trop de pages « Pour vous » en peu de temps. Réessayez dans un moment.",
  },

  // La page look (lot « page look », migration 0057) : créer un lien copie
  // une image (480 px) dans le stockage. 20 par heure et par membre (une
  // page encore active pour la même pièce renvoie le même lien, mais compte
  // aussi), et 300 par jour pour tout le service.
  lookCreate: {
    max: 20,
    windowMs: HOUR,
    error: "look_create_limit",
    message: "Vous avez créé beaucoup de liens en peu de temps. Réessayez dans une heure.",
  },
  lookCreateGlobal: {
    max: 300,
    windowMs: DAY,
    scope: "global",
    error: "look_create_limit",
    message: "Les liens de partage sont très demandés aujourd'hui. Réessayez demain.",
  },
  // Lecture d'une page par un visiteur, sans compte (GET
  // /api/looks/public/:token). Le serveur ne voit pas l'adresse du visiteur
  // (pas de trustProxy : toutes les requêtes semblent venir du relais de
  // Render), donc un seul compteur pour tout le service, prudent : 120 pages
  // par minute (2 par seconde). Chaque demande compte, jeton mal formé
  // compris : la route ne peut servir à essayer des jetons en masse (il y en
  // a 2^128). Au-delà : 429, la page dit « La page n'a pas pu être chargée ».
  lookPublicGlobal: {
    max: 120,
    windowMs: MINUTE,
    scope: "global",
    error: "look_read_limit",
    message: "Trop de demandes en ce moment. Réessayez dans un instant.",
  },

  // Demander le retrait d'une image, sans compte (migration 0073). L'adresse du
  // visiteur n'est pas connue (voir lookPublicGlobal) : un seul compteur pour
  // tout le service, large, pour que l'abus d'une personne ne ferme pas la
  // porte à une victime. Le suivi : assez pour chacun, trop peu pour deviner un
  // numéro (il y en a 2^60).
  removalCreateGlobal: {
    max: 60,
    windowMs: HOUR,
    scope: "global",
    error: "removal_limit",
    message: "Trop de demandes en ce moment. Réessayez dans une heure, ou écrivez-nous à l'adresse de nos mentions légales.",
  },
  removalStatusGlobal: { max: 120, windowMs: MINUTE, scope: "global", error: "removal_limit", message: "Trop de demandes en ce moment. Réessayez dans un instant." },

  // Galerie d'une pièce (retours du build 4, GET /api/product-matches/:id/photos,
  // interrupteur MERCHANT_GALLERY_ENABLED) : une demande par pièce regardée en
  // grand. Chaque demande compte, mémoire comprise (consumeRateLimit). Au-delà :
  // JAMAIS de 429, la route répond « aucune photo » (la grande image reste
  // celle d'aujourd'hui). Le plafond des pages lues pour tout le serveur (30
  // par minute) est tenu à part, dans lib/merchantGallery.ts.
  productMatchPhotos: { max: 60, windowMs: HOUR },
  // Prix lu sur la page de la boutique pour une carte affichée sans prix
  // (retours du build 5, GET /api/product-matches/:id/offer, interrupteur
  // MERCHANT_PAGE_FACTS_ENABLED) : l'app en demande 24 au plus par écran de
  // résultats. Chaque demande compte, mémoire comprise. Au-delà : JAMAIS de
  // 429, la route répond « aucun prix ». Les plafonds des pages lues (60 par
  // minute pour tout le serveur, 12 par boutique, 30 par recherche) sont tenus
  // à part, dans lib/shopFacts.ts.
  productMatchOffer: { max: 240, windowMs: HOUR },

  // Effacer l'historique de ses recherches (lot « effacer l'historique »,
  // migration 0059) : une recherche ou tout l'historique, 30 demandes par
  // heure et par membre (large pour un membre, bloque un script).
  historyErase: {
    max: 30,
    windowMs: HOUR,
    error: "history_erase_limit",
    message: "Vous avez effacé beaucoup de recherches en peu de temps. Réessayez dans une heure.",
  },

  // Étagères des amis (migration 0058) : ouvrir les Envies ou le Vault d'un
  // ami. Une page de Envies peut faire copier jusqu'à 24 images (une seule
  // fois chacune) : large pour qui fait défiler, juste assez pour arrêter un
  // script qui ferait travailler le serveur en boucle.
  friendShelfRead: {
    max: 300,
    windowMs: HOUR,
    error: "friend_shelf_read_limit",
    message: "Trop de pages ouvertes. Réessayez dans un moment.",
  },
  // Allumer ou éteindre « Montrer mes Envies / mon Vault à mes amis » :
  // éteindre remet en ordre les copies des images.
  friendShelvesSetting: {
    max: 20,
    windowMs: HOUR,
    error: "friend_shelves_setting_limit",
    message: "Vous avez changé souvent ce réglage. Réessayez dans une heure.",
  },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;
