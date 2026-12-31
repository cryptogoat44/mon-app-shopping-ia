import "dotenv/config";
import { z } from "zod";
import { SENTRY_EU_DSN_PATTERN } from "./lib/sentry.js";
import { parseMinimumBuild, parseStoreUrl } from "./lib/appVersion.js";
import { parseServedCommit } from "./lib/serverVersion.js";
import { parseStartDay } from "./lib/startDay.js";

const envSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SERPAPI_KEY: z.string().min(1),
  // Plafond GLOBAL des recherches SerpApi (lot 4 quater, lib/searchCapacity.ts) :
  // par jour (heure de Paris) et par cycle mensuel de SerpApi, qui commence le
  // jour de renouvellement de son quota (le 3 en octobre 2026). Quota réel en
  // octobre 2026 : 250 par mois (offre gratuite) ; la marge de 25 couvre les
  // outils d'essai du fondateur, qui puisent dans le même compte. Changer
  // d'offre ne demande que ces variables (docs/points-de-vigilance.md).
  SERPAPI_DAILY_CAP: z.coerce.number().int().min(1).default(25),
  SERPAPI_MONTHLY_CAP: z.coerce.number().int().min(1).default(225),
  SERPAPI_RENEWAL_DAY: z.coerce.number().int().min(1).max(31).default(3),
  // Part de chaque personne, par jour : qu'une seule personne ne puisse pas
  // épuiser la journée des autres (8 sur 25 : un tiers au plus).
  SERPAPI_USER_DAILY_CAP: z.coerce.number().int().min(1).default(8),
  // Seuil d'avertissement des plafonds du jour et du mois (lot « compteurs
  // quota »), en pourcentage (50 à 99, 80 par défaut). Reste du texte ici :
  // lib/searchCapacity.ts le vérifie ; une valeur invalide est ignorée avec un
  // avertissement dans le journal, jamais un arrêt du serveur.
  SERPAPI_WARN_PERCENT: z.string().optional(),
  // Clé secrète d'Anthropic (lot 4, temps 1 bis), saisie par le fondateur dans
  // Render. Absente : toute l'IA se coupe proprement (voie C, précision par
  // écrit, analyse automatique des vidéos), sans arrêter le serveur.
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  // Analyse automatique d'une vidéo du téléphone (lot 4, temps 1 bis,
  // routes/videoMoments.ts : quelques images réduites et les mots du membre
  // partent à Anthropic, qui rend le moment de la pièce). RETIRÉE de l'app
  // par décision du fondateur du 16 décembre 2026 (au soir) : entourer va
  // bien plus vite ; le membre choisit toujours le moment lui-même, puis
  // entoure la pièce. VIDEO_MOMENTS_ENABLED, COUPÉE par défaut : même règle
  // que les interrupteurs ci-dessous, seule la valeur exacte "true" l'allume
  // (jamais z.coerce.boolean, jamais un arrêt du serveur), et il faut aussi
  // ANTHROPIC_API_KEY. Coupée : GET /api/video-moments/status répond
  // « enabled: false » (une app déjà installée n'envoie alors aucune image
  // et propose de choisir l'image soi-même) et POST /api/video-moments
  // refuse avant tout appel à Anthropic. Ne coupe PAS la précision par écrit
  // avec l'IA (NAMED_PIECE_AI_ENABLED), qui se sert du même service mais pas
  // de cette route. Lue seulement par lib/aiSwitches.ts. Hors de la liste des
  // variables modifiables par les outils (render-guard) : le fondateur seul
  // la change, à la main, dans le tableau de bord de Render.
  VIDEO_MOMENTS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Interrupteurs de la voie C (lot c, 2026-11-02), COUPÉS par défaut. Seule
  // la valeur exacte "true" en allume un ; toute autre valeur (absente,
  // « TRUE », « 1 », « true » suivi d'une espace…) le laisse coupé, sans
  // jamais arrêter le serveur : une faute de frappe dans Render ne doit pas
  // couper toute l'API. Jamais z.coerce.boolean (il lit "false" comme vrai),
  // jamais une liste stricte (elle ferait échouer le démarrage).
  // Lus seulement par lib/aiSwitches.ts. Hors de la liste des variables
  // modifiables par les outils (render-guard) : le fondateur seul les change,
  // à la main, dans le tableau de bord de Render.
  // - VOIE_C_ENABLED : toute la voie C (complément « boutiques » et « Que
  //   cherchez-vous ? »).
  VOIE_C_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // - VOIE_C_AI_ENABLED : l'étape IA (requête écrite à partir des titres
  //   Lens, texte seulement), tant que ses consignes ne sont pas validées ;
  //   demande aussi ANTHROPIC_API_KEY.
  VOIE_C_AI_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // - ANTHROPIC_PHOTO_ENABLED : envoi d'une photo d'un utilisateur à
  //   Anthropic. Coupé : tout bloc image est refusé avant l'appel de la voie C
  //   (lib/aiSwitches.ts, assertNoUserImage). Ne couvre PAS l'analyse des
  //   vidéos existante (consentement analyse_video_ia).
  ANTHROPIC_PHOTO_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // - WORDS_SHOP_SEARCH_ENABLED (retours du build 4, lot 7A) : quand le
  //   membre a précisé la pièce par écrit et qu'aucune proposition de la
  //   recherche visuelle ne la nomme, la recherche « autres boutiques », qui
  //   part de toute façon, part avec SES MOTS au lieu de la requête écrite
  //   par l'IA (elle REMPLACE un appel, n'en ajoute jamais). ÉTEINT par
  //   défaut : allumé, les mots partent vers Google Shopping (SerpApi) — la
  //   note sous le champ et la politique de confidentialité doivent d'abord
  //   être réécrites (lot « textes juridiques »). Lu seulement par
  //   lib/aiSwitches.ts (wordsShopSearchEnabled).
  WORDS_SHOP_SEARCH_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // - NAMED_PIECE_AI_ENABLED (retours du build 4, lot 7B) : quand le membre
  //   a écrit quelle pièce il veut, l'IA d'Anthropic repère cette pièce dans
  //   la zone entourée (image recadrée et réduite + ses mots) et la recherche
  //   visuelle porte sur elle seule. ÉTEINT par défaut (seul "true" exact
  //   l'allume) ; ne sert qu'avec ANTHROPIC_PHOTO_ENABLED allumé aussi et
  //   l'accord du membre sur le nouveau texte. Hors de la liste des réglages
  //   modifiables par les scripts (render-guard). Lu seulement par
  //   lib/aiSwitches.ts (namedPieceAiEnabled).
  NAMED_PIECE_AI_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // - BRAND_SHOP_FIRST_ENABLED (retours du build 5, lot 7) : « la pièce chez
  //   sa marque » (boutique officielle de la marque de la pièce, titre qui
  //   nomme la marque ET le modèle) est notée sur les propositions de la
  //   recherche visuelle à l'arrivée des boutiques, gardée par la coupe à 20,
  //   et signalée à l'app (ProductMatch.brandShop), qui la met en grand.
  //   Aucun appel de plus. ÉTEINT par défaut (seul "true" exact l'allume) :
  //   la phrase des conditions sur l'ordre des résultats doit d'abord être
  //   réécrite (lot « textes juridiques »). Hors de la liste des réglages
  //   modifiables par les scripts (render-guard). Lu seulement par
  //   lib/aiSwitches.ts (brandShopFirstEnabled).
  BRAND_SHOP_FIRST_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // - LENS_CATEGORY_ENABLED (build 9, lot « recherche précise ») : quand
  //   l'app envoie une catégorie de la liste fermée (champ « category » du
  //   lancement : « sac », « robe »…, déduite sur le téléphone des mots qu'iOS
  //   joint à une capture ; jamais ces mots), le serveur la passe à Google
  //   Lens chez SerpApi comme mot de recherche (paramètre q, dans la langue de
  //   la recherche) avec l'image, et elle entre dans la clé du cache. ÉTEINT
  //   par défaut (seul "true" exact l'allume) : éteint, la catégorie reçue est
  //   ignorée dès la lecture du formulaire, et l'appel à Lens comme la clé du
  //   cache restent ceux d'avant. Le fondateur l'allume, à la main, dans
  //   Render, seulement après une mesure favorable sur plusieurs pièces
  //   (pnpm --filter backend mesure-categorie) et la politique de
  //   confidentialité réécrite (FR et EN). Hors de la liste des réglages
  //   modifiables par les scripts (render-guard). Lu seulement par
  //   services/lensCategories.ts (lensCategoryEnabled).
  LENS_CATEGORY_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // - EARLY_COMPLEMENT_ENABLED (build 9, lot « vitesse de la recherche ») :
  //   avec les boutiques ensuite, « Cette pièce dans d'autres boutiques »
  //   (l'IA, puis Google Shopping) démarre sur le serveur dès que la réponse
  //   du lancement est partie, sans attendre la demande de l'app
  //   (POST /api/searches/:id/complement), qui rejoint ce travail au lieu
  //   d'en lancer un second (lib/earlyComplement.ts). Mêmes verrou, plafonds
  //   et budget de temps ; « Annuler » pendant la recherche : rien ne part.
  //   Coût connu : une fois la réponse partie, l'étape va à son terme, même
  //   si la personne quitte l'écran (une recherche Google Shopping et un appel
  //   à l'IA, peut-être pour rien). ÉTEINT par défaut (seul "true" exact
  //   l'allume) : éteint, exactement le chemin d'avant. Hors de la liste des
  //   réglages modifiables par les scripts (render-guard). Lu seulement par
  //   lib/aiSwitches.ts (earlyComplementEnabled).
  EARLY_COMPLEMENT_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Notifications des nouveaux messages sur le téléphone (lot notifications,
  // migration 0035), COUPÉES par défaut. Même règle que les interrupteurs de
  // la voie C : seule la valeur exacte "true" les allume ; toute autre valeur
  // les laisse coupées, sans jamais arrêter le serveur. Coupées : aucun jeton
  // d'appareil enregistré, rien d'envoyé, et l'app ne demande jamais
  // l'autorisation. Lu seulement par lib/push.ts ; le fondateur seul le
  // change, à la main, dans Render.
  PUSH_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Lecteurs TikTok et Instagram de l'app (mission « liens vidéo ») : ils ne
  // peuvent que COUPER un lecteur déjà compilé dans l'app (elle passe alors à
  // la recherche automatique si VIDEO_LINK_ANALYSIS_ENABLED est allumée et
  // prête, sinon à l'écran de secours « Spottez cette vidéo »), jamais faire
  // apparaître une fonction absente. Allumés par défaut ; seule la valeur
  // exacte « false » coupe. Lus par lib/videoPlayers.ts. Voir
  // apps/mobile/BUILD-IPHONE.md (« La vidéo d'abord »).
  TIKTOK_PLAYER_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  INSTAGRAM_PLAYER_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  // Build 9 (lot « branchement ») : le coupe-circuit du script de l'app qui
  // fait piloter la vidéo de la carte d'Instagram par nos commandes (en-tête
  // d'Instagram gardé). PERMIS par défaut ; seule la valeur exacte « false »
  // coupe : la réponse `players` porte alors `instagramControls: false` et
  // l'app montre la carte d'Instagram telle quelle, sans script (filet si Meta
  // change sa page, sans nouveau build). Il ne peut que couper. Lu par
  // lib/videoPlayers.ts.
  INSTAGRAM_CONTROLS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  // Analyse automatique d'un lien TikTok ou Instagram (lot « vidéo auto »,
  // décision du fondateur des 14 et 15 novembre 2026), COUPÉE par défaut.
  // Même règle que la voie C : seule la valeur exacte "true" l'allume.
  // Elle demande aussi les deux variables suivantes (adresse et secret du
  // service vidéo séparé, apps/video-worker) et ANTHROPIC_API_KEY. Les trois
  // ne sont lues que par lib/videoWorker.ts, qui les vérifie au démarrage :
  // un réglage invalide laisse l'analyse coupée, avec un avertissement dans
  // le journal (jamais l'adresse ni le secret), sans arrêter le serveur. Une
  // valeur vide du secret vaut « absent ». Hors de la liste des variables
  // modifiables par les outils (render-guard) : le fondateur seul les règle,
  // à la main, dans Render.
  VIDEO_LINK_ANALYSIS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  VIDEO_WORKER_URL: z.string().optional(),
  VIDEO_WORKER_SECRET: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // Image du moment (retours du build 3, accord du fondateur) : pour une
  // vidéo TikTok, le service vidéo rend l'image exacte du moment choisi dans
  // le lecteur, sans IA. COUPÉE par défaut : seule la valeur exacte "true"
  // l'allume. Demande VIDEO_WORKER_URL et VIDEO_WORKER_SECRET, pas
  // ANTHROPIC_API_KEY. Hors de la liste des variables modifiables par les
  // outils (render-guard) : le fondateur seul la règle, à la main, dans Render.
  VIDEO_LINK_FRAME_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Image du moment pour Instagram (lot 4a des retours du build 4) : avec
  // VIDEO_LINK_FRAME_ENABLED allumée aussi, POST /api/video-links/frame
  // accepte un lien de vidéo Instagram et le service vidéo en rend l'image du
  // moment choisi, sans IA ni appel payant, sans rien garder. COUPÉE par
  // défaut : seule la valeur exacte "true" l'allume. Hors de la liste des
  // variables modifiables par les outils (render-guard) : le fondateur seul la
  // règle, à la main, dans Render (après le lot des textes juridiques).
  VIDEO_LINK_FRAME_INSTAGRAM_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // La pellicule (retours du build 5, lot « lecteur Instagram ») : quand le
  // lecteur de l'app ne peut pas lire une vidéo, POST /api/video-links/filmstrip
  // fait tirer par le service vidéo quelques images fixes de toute la vidéo,
  // sans IA ni appel payant, sans rien garder. Demande VIDEO_LINK_FRAME_ENABLED
  // (et, pour Instagram, VIDEO_LINK_FRAME_INSTAGRAM_ENABLED). COUPÉE par
  // défaut : seule la valeur exacte "true" l'allume. Hors de la liste des
  // variables modifiables par les outils (render-guard) : le fondateur seul la
  // règle, à la main, dans Render (après le lot des textes juridiques).
  VIDEO_LINK_FILMSTRIP_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Le relais vers le lecteur de l'app (build 7, voie B) : POST
  // /api/video-links/media fait chercher par le service vidéo la vidéo (ou les
  // photos) d'une publication TikTok publique, puis la relaie au téléphone par
  // GET /api/video-links/media/:mediaId, sans rien garder (2 minutes en
  // mémoire au plus, chez le service vidéo). Demande VIDEO_WORKER_URL et
  // VIDEO_WORKER_SECRET, pas ANTHROPIC_API_KEY. COUPÉ par défaut : seule la
  // valeur exacte "true" l'allume. Hors de la liste des variables modifiables
  // par les outils (render-guard) : le fondateur seul le règle, à la main.
  VIDEO_LINK_MEDIA_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Le même relais pour les reels Instagram (/reel/ et /tv/, jamais /p/),
  // indépendant du précédent. COUPÉ par défaut : seule la valeur exacte
  // "true" l'allume. Le fondateur seul le règle, à la main.
  VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Propositions de l'IA (Parcours 2, lot « propositions », décision du
  // fondateur du 21 novembre 2026) : « Voir les propositions de l'IA » sur
  // l'écran d'un lien, l'IA nommant jusqu'à 3 pièces visibles sans les mots
  // du membre. COUPÉ par défaut : seule la valeur exacte "true" l'allume, et
  // il ne sert qu'avec l'analyse des liens allumée et prête (ci-dessus). Lu
  // seulement par lib/aiSwitches.ts. Hors de la liste des variables
  // modifiables par les outils (render-guard) : le fondateur seul le règle,
  // à la main, dans Render.
  VIDEO_PIECES_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Build 9, lot « Instagram prévisible » : les pièces déjà trouvées depuis
  // une vidéo, pour la carte « À voir dans Instagram » et la page d'une pièce
  // (GET /api/video-links/pieces, GET /api/video-links/piece, POST
  // /api/video-links/attest, lib/videoFoundPieces.ts : lecture des tables de
  // 0038 et 0039, aucune migration). Une pièce y est montrée aux autres
  // membres, sans aucun nom, quand deux membres l'ont trouvée ou que la
  // personne l'a confirmée ; dès le premier membre, depuis notre lecteur,
  // seulement avec VIDEO_FIRST_MEMBER_SINCE (ci-dessous).
  // ÉTEINT par défaut : seule la valeur exacte "true" l'allume ; éteint, les
  // trois routes répondent 404 « found_pieces_off » et l'app ne montre pas la
  // liste. Allumé par le fondateur, à la main, dans Render, avant l'envoi à
  // Apple, quand le build 9 est assemblé ; ensuite, il ne sert qu'à couper.
  // Hors de la liste des variables modifiables par les outils (render-guard).
  VIDEO_FOUND_PIECES_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // « L'affichage dès le premier membre » (décision du fondateur du
  // 26 décembre 2026) : la première pièce d'une recherche partie de notre
  // lecteur est montrée aux autres membres sous la vidéo sans attendre un
  // deuxième membre, sans aucun nom (lib/videoFirstMember.ts pour GET
  // /api/video-links/lookup et « Garder » ; lib/videoFoundPieces.ts pour la
  // carte « À voir dans Instagram »). Aucune migration.
  // Un seul réglage : LE JOUR à partir duquel une recherche compte, écrit
  // AAAA-MM-JJ. ÉTEINT par défaut : absent ou mal écrit, rien ne change (la
  // règle des deux membres). Aucun effet non plus tant que APP_MIN_IOS_BUILD
  // n'est pas à 9 au moins (certainSince, lib/videoFoundPieces.ts) : les
  // builds 6 à 8 affichent encore l'ancienne promesse « au moins deux
  // membres ». Écrire le LENDEMAIN du jour où APP_MIN_IOS_BUILD est réglé :
  // une recherche faite avant, sous l'ancienne promesse, n'est jamais montrée
  // seule. Réglé à la main dans Render, par le fondateur ; l'effacer coupe.
  // Modération : une pièce retirée d'une vidéo revient si un membre la
  // retrouve ; pour que le retrait dure, masquer aussi la boutique
  // (src/listes/boutiquesMasquees.ts) ou suspendre le compte.
  // Hors de la liste des variables modifiables par les outils (render-guard).
  VIDEO_FIRST_MEMBER_SINCE: z.string().optional().transform(parseStartDay),
  // Build 11, croquis 52 « Les plus spottées cette semaine » (validé par le
  // fondateur le 16 décembre 2026) : GET /api/video-links/most-spotted, le
  // classement des pièces confirmées par plusieurs membres pendant 7 jours,
  // sans aucun nom (lib/mostSpotted.ts : lecture des tables de 0038 et 0039,
  // aucune migration). ÉTEINT par défaut : seule la valeur exacte "true"
  // l'allume, et seulement avec VIDEO_FOUND_PIECES_ENABLED (toucher une pièce
  // ouvre sa page, GET /api/video-links/piece) ; éteint, la route répond 404
  // « most_spotted_off » et l'app cache la section. Allumé par le fondateur, à
  // la main, dans Render, après relecture de la politique de confidentialité.
  // Hors de la liste des variables modifiables par les outils (render-guard).
  MOST_SPOTTED_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // La page look (lot « page look », migration 0057, décisions du fondateur
  // du 23 novembre 2026) : « Partager le look » crée un lien vers une page
  // visible sans compte. COUPÉE par défaut : seule la valeur exacte "true"
  // permet de CRÉER des pages, et seulement avec 0057 (lib/lookPages.ts).
  // Coupée ensuite : plus aucune création ; les pages déjà créées restent
  // lisibles jusqu'à leur expiration (30 jours) et leurs auteurs peuvent les
  // arrêter (arrêt d'urgence de toutes les pages : en tête de 0057). Hors de
  // la liste des variables modifiables par les outils (render-guard) : le
  // fondateur seul la règle, à la main, dans Render.
  LOOK_PAGES_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Grande image lue sur la page publique de la boutique (retours du build 2,
  // lib/merchantImage.ts), ÉTEINTE par défaut. Même règle que la voie C :
  // seule la valeur exacte "true" l'allume ; toute autre valeur la laisse
  // éteinte, sans jamais arrêter le serveur. Allumée : pour une pièce gardée
  // ou achetée qui n'a qu'une petite image, le serveur lit une fois la page
  // publique de la boutique (rien du membre n'est envoyé) et range l'adresse
  // de la grande image si elle manque. Lu seulement par lib/merchantImage.ts ;
  // le fondateur seul le règle, à la main, dans Render.
  MERCHANT_IMAGE_UPGRADE_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Grande image lue sur la page de la boutique pour les RÉSULTATS d'une
  // recherche (retours du build 3, décision du fondateur) : les 8 premières
  // propositions "boutiques" et "vos mots" sans grande image. ÉTEINTE par
  // défaut : seule la valeur exacte "true" l'allume ; à allumer seulement une
  // fois la politique de confidentialité mise à jour. Indépendante de
  // MERCHANT_IMAGE_UPGRADE_ENABLED. Lu seulement par lib/merchantImage.ts ; le
  // fondateur seul la règle, à la main, dans Render.
  MERCHANT_IMAGE_RESULTS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Galerie de photos d'une pièce (retours du build 4, point 7, décision du
  // fondateur : « fait dès maintenant ») : GET /api/product-matches/:id/photos
  // lit, à la demande du membre qui regarde sa pièce en grand, la page
  // publique de la boutique pour y trouver les adresses de ses autres photos
  // (lib/merchantGallery.ts). ÉTEINTE par défaut : seule la valeur exacte
  // "true" l'allume ; éteinte, la route répond « aucune photo » sans rien lire.
  // À allumer seulement une fois la politique de confidentialité mise à jour.
  // Indépendante des deux précédentes. Hors de la liste des variables
  // modifiables par les outils (render-guard) : le fondateur seul la règle, à
  // la main, dans Render.
  MERCHANT_GALLERY_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Faits lus sur la page de la boutique (retours du build 5, demandes 8, 10
  // et 11, lib/shopFacts.ts) : le prix avec sa devise et la disponibilité lus
  // sur la page, la lecture pour les cartes affichées sans prix (GET
  // /api/product-matches/:id/offer), le fichier public des boutiques Shopify,
  // l'image principale vérifiée pour la grande carte, 12 cartes lues après la
  // recherche au lieu de 8. ÉTEINTE par défaut : seule la valeur exacte "true"
  // l'allume ; éteinte, le serveur se comporte comme le build 5. À allumer
  // seulement une fois les textes juridiques mis à jour. Hors de la liste des
  // variables modifiables par les outils (render-guard) : le fondateur seul la
  // règle, à la main, dans Render.
  MERCHANT_PAGE_FACTS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Liens des premières propositions, vérifiés avant de les montrer (décision
  // du fondateur du 30 décembre 2026, lib/resultLinks.ts) : juste après la
  // réponse de Google, le serveur ouvre la page publique des 8 premières (2 s
  // d'attente au plus) ; une page disparue, renvoyée vers l'accueil ou une
  // liste, ou qui montre une autre pièce, passe à la fin ; une page qui ne vend
  // qu'en gros quitte la liste. Rien du membre n'est envoyé ; aucun appel
  // payant. Pour garder aussi le prix, le stock, les tailles et les photos lus :
  // MERCHANT_PAGE_FACTS_ENABLED et MERCHANT_GALLERY_ENABLED. ALLUMÉE par défaut
  // (décision écrite du fondateur, 31 décembre 2026 : « allumer le contrôle qui
  // repousse les pages mortes ou la mauvaise pièce ») : seule la valeur exacte
  // "false" la coupe ; coupée, rien n'est lu et l'ordre est celui de Google. La
  // politique de confidentialité la décrit (« Nos prestataires et les services
  // tiers »). Hors de la liste des variables modifiables par les outils
  // (render-guard) : le fondateur seul la règle, à la main, dans Render.
  RESULT_LINK_CHECK_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  // Vérification des prix la nuit (décision du fondateur, 30 décembre 2026,
  // lib/nightPrices.ts) : chaque nuit, entre 3 h et 7 h (Paris), le serveur
  // relit une fois la page publique de la boutique des Envies dont la cloche
  // est allumée, pour y lire le prix et le stock ; gratuit, lentement, en
  // respectant le robots.txt de la boutique, sans jamais dire à la boutique
  // qui garde la pièce. Allumée, aucune notification d'alerte de prix ne part
  // entre 22 h et 9 h : elles attendent le matin. ÉTEINTE par défaut : seule la
  // valeur exacte "true" l'allume ; éteinte, rien n'est lu et les alertes
  // partent comme avant. À allumer seulement une fois la politique de
  // confidentialité mise à jour, sur un serveur qui ne s'endort pas. Hors de la
  // liste des variables modifiables par les outils (render-guard) : le
  // fondateur seul la règle, à la main, dans Render.
  NIGHT_PRICE_CHECK_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Statistiques d'usage (demande du fondateur, 30 décembre 2026,
  // lib/usageStats/, migrations 0066 et 0076) : pour les seuls membres majeurs
  // qui ont accepté la case « pièces qui plaisent », le serveur note le jour,
  // l'action, la pièce, la marque, la catégorie, le prix et le pays ; puis, une
  // fois le mois terminé, des tendances où un groupe de moins de 50 membres
  // n'existe jamais. Rien n'est vendu ni partagé. ÉTEINTES par défaut : seule la
  // valeur exacte "true" les allume ; éteintes, rien n'est noté ni calculé. À
  // allumer seulement une fois 0066 et 0076 appliquées, les textes relus
  // par l'avocat et l'app qui pose la question installée. Hors de la liste des
  // variables modifiables par les outils (render-guard) : le fondateur seul la
  // règle, à la main, dans Render.
  USAGE_STATS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Cacher une photo dès le PREMIER signalement « inapproprié » (étape 0 du
  // site d'administration, 30 décembre 2026, lib/autoHide.ts, migration 0069) :
  // compte de plus d'un jour, deux par personne et par jour, jusqu'à 1 000
  // membres. ÉTEINT par défaut (la décision est au fondateur) : seule la valeur
  // exacte "true" l'allume ; éteint, il faut trois personnes, comme avant. Hors
  // de la liste des variables modifiables par les outils (render-guard) : le
  // fondateur seul la règle, à la main, dans Render.
  MODERATION_HIDE_FIRST_REPORT: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Affiliation (demande du fondateur, 30 décembre 2026, lib/affiliation/) :
  // les liens « Voir chez … » passent par le réseau des boutiques qui ont
  // accepté Spotto, pour les seuls membres qui ont donné leur accord. ÉTEINTE
  // par défaut : seule la valeur exacte "true" l'allume ; éteinte, tous les
  // liens sont directs, comme avant. AWIN_PUBLISHER_ID : le numéro d'éditeur
  // Awin (public, il se lit dans chaque lien) ; AWIN_API_TOKEN : la clé
  // d'accès d'Awin, un SECRET, serveur seulement. Hors de la liste des
  // variables modifiables par les outils (render-guard) : le fondateur seul
  // les règle, à la main, dans Render, une fois la migration 0062 appliquée
  // et les textes juridiques relus.
  AFFILIATE_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Une valeur vide ou qui n'est pas un numéro vaut « absente », jamais un arrêt du serveur.
  AWIN_PUBLISHER_ID: z
    .string()
    .optional()
    .transform((value) => (/^\d{1,12}$/.test(value?.trim() ?? "") ? value!.trim() : undefined)),
  AWIN_API_TOKEN: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // Awin prévient d'un achat dès qu'il l'enregistre (« Transaction
  // Notifications », routes/awinNotifications.ts) : le mot de passe placé dans
  // l'adresse donnée à Awin, un SECRET (32 à 100 lettres, chiffres, « - » ou
  // « _ »). Absent, trop court ou mal écrit : l'adresse n'existe pas (404), et
  // les achats sont relus toutes les 10 minutes. Hors de la liste des variables
  // modifiables par les outils (render-guard) : le fondateur seul la règle.
  AWIN_NOTIFY_SECRET: z
    .string()
    .optional()
    .transform((value) => (/^[A-Za-z0-9_-]{32,100}$/.test(value?.trim() ?? "") ? value!.trim() : undefined)),
  // Récompense d'achat (30 décembre 2026) : des recherches et des essais photo
  // de plus pour chaque achat signalé. Un interrupteur À PART de l'affiliation,
  // ÉTEINT par défaut : seule la valeur exacte "true" l'allume. Éteint : aucun
  // bonus n'est donné et l'app n'en parle nulle part ; la pièce achetée s'ajoute
  // quand même à Mes achats. À n'allumer qu'une fois l'avocat d'accord (Apple
  // interdit de récompenser l'accord au suivi) ET les conditions et la politique
  // de confidentialité complétées : elles ne parlent plus de récompense. Hors de
  // la liste des variables modifiables par les outils (render-guard).
  PURCHASE_REWARDS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Couleur des bords de la vignette des propositions (retours du build 3,
  // lot « couleur des bords », lib/edgeColor.ts) : le serveur télécharge la
  // petite image d'une proposition affichée, mesure la couleur unie de ses
  // bords et ne garde, EN MÉMOIRE, qu'une empreinte de l'adresse de l'image
  // et cette couleur (ou « non mesurable »), 7 jours au plus (1 jour pour
  // « non mesurable »), rien dans la base ; l'app s'en sert comme fond derrière une photo qui ne remplit pas
  // sa tuile. ÉTEINTE par défaut : seule la valeur exacte "true" l'allume ; à
  // allumer seulement une fois la politique de confidentialité mise à jour
  // (téléchargement nouveau, côté serveur). Hors de la liste des variables
  // modifiables par les outils (render-guard) : le fondateur seul la règle, à
  // la main, dans Render.
  EDGE_COLOR_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Facultatif : jeton d'accès d'Expo, seulement si la « sécurité renforcée
  // des notifications » est activée dans le compte Expo. Absent : les
  // notifications partent sans jeton (le service d'Expo est gratuit). Une
  // valeur vide vaut « absent », jamais un arrêt du serveur.
  EXPO_ACCESS_TOKEN: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // Non requis à l'exécution (jamais utilisée par le serveur lui-même) —
  // seulement par les tests, pour se connecter en tant qu'utilisateur de
  // test via mot de passe, et par le site d'administration, dont chaque
  // connexion prend un client neuf avec cette clé (lib/admin/identity.ts) :
  // sans elle, il reste fermé. Clé publique, sans risque à exiger.
  SUPABASE_ANON_KEY: z.string().min(1).optional(),
  PORT: z.coerce.number().default(3000),
  // Suivi des erreurs (lot 2) : facultatif ; sans DSN, rien n'est envoyé.
  // La région UE est imposée : adresse d'envoi en « ingest.de.sentry.io ».
  SENTRY_DSN: z
    .string()
    .regex(SENTRY_EU_DSN_PATTERN, "SENTRY_DSN doit être une adresse Sentry de la région UE (ingest.de.sentry.io).")
    .optional(),
  SENTRY_ENVIRONMENT: z.enum(["development", "production"]).default("development"),
  // Mise à jour obligatoire de l'app iPhone (lot « app iPhone prête »,
  // lib/appVersion.ts), COUPÉE par défaut. APP_MIN_IOS_BUILD : numéro de build
  // minimal (celui d'EAS et d'App Store Connect, par exemple 12) ; un build
  // plus ancien affiche « Mettez à jour Spotto ». APP_STORE_URL : la fiche de
  // Spotto (https://apps.apple.com/…), pour le bouton de cet écran. Valeur
  // absente ou illisible : aucun minimum, aucun bouton — jamais un arrêt du serveur.
  APP_MIN_IOS_BUILD: z.string().optional().transform(parseMinimumBuild),
  APP_STORE_URL: z.string().optional().transform(parseStoreUrl),
  // Version servie (lot « filets de sécurité », lib/serverVersion.ts) : le
  // commit construit, fourni par Render lui-même (nom à vérifier), renvoyé
  // par /health en 7 caractères. Jamais à saisir à la main ; absente ou
  // illisible : version null, jamais un arrêt du serveur.
  RENDER_GIT_COMMIT: z.string().optional().transform(parseServedCommit),
  // Essayage virtuel photo (lot « essayage virtuel », migration 0042),
  // ÉTEINT par défaut. Interrupteur double : TRYON_ENABLED (seule la valeur
  // exacte "true" l'allume, même règle que la voie C) ET le drapeau
  // feature_flags.tryon de la base (pnpm tryon:flag). Lu seulement par
  // lib/tryon/config.ts ; hors de la liste des variables modifiables par les
  // outils (render-guard) : le fondateur seul l'allume, à la main, dans
  // Render, après l'accord de son avocat.
  TRYON_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Clé secrète de FASHN, serveur seulement (jamais dans l'app ni le site).
  // Une valeur vide vaut « absente ». lib/tryon/config.ts ne la lit que si
  // TRYON_ENABLED est allumé avec le fournisseur « fashn ».
  FASHN_API_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // Les autres réglages de l'essayage restent du texte ici :
  // lib/tryon/config.ts les vérifie. Une valeur invalide laisse l'essayage
  // éteint, avec un avertissement dans le journal, jamais un arrêt du serveur.
  TRYON_PROVIDER: z.string().optional(),
  FASHN_API_BASE_URL: z.string().optional(),
  TRYON_FREE_PER_MONTH: z.string().optional(),
  TRYON_BONUS_PER_PURCHASE: z.string().optional(),
  TRYON_BONUS_VALIDITY_DAYS: z.string().optional(),
  TRYON_REQUIRE_BUY_LINK: z.string().optional(),
  TRYON_MONTHLY_BUDGET_USD: z.string().optional(),
  TRYON_ALERT_THRESHOLD: z.string().optional(),
  TRYON_PRICE_PER_CREDIT_USD: z.string().optional(),
  TRYON_MIN_FASHN_CREDITS: z.string().optional(),
  TRYON_TIMEZONE: z.string().optional(),
  // Contrôle des images de l'essayage photo par l'IA d'Anthropic (avant
  // l'envoi à FASHN, puis avant l'affichage ; lib/tryon/pictureCheck.ts),
  // ÉTEINT par défaut : seule la valeur exacte "true" l'allume. Deux appels
  // payants de plus par essai, et la photo du membre part à Anthropic :
  // l'accord du membre doit d'abord le dire. Demande aussi
  // ANTHROPIC_PHOTO_ENABLED et ANTHROPIC_API_KEY ; il en manque un : l'essayage
  // photo reste fermé. Hors de la liste des variables modifiables par les
  // outils (render-guard).
  TRYON_PICTURE_CHECK_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Quotas par membre (lot quotas, migration 0053). Lus et vérifiés par
  // lib/memberQuotas.ts ; une valeur invalide est ignorée avec un
  // avertissement dans le journal, jamais un arrêt du serveur.
  // - SUBSCRIPTIONS_ENABLED : les abonnements, COUPÉS par défaut (seule la
  //   valeur exacte "true" les allume, même règle que la voie C). Coupés :
  //   personne n'est abonné, et la réserve des abonnés vaut 0.
  SUBSCRIPTIONS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // - SUBSCRIBER_MONTHLY_SEARCH_CAP : garde-fou facultatif, recherches par
  //   mois d'un abonné (entier, 1 au moins). Absent : aucune limite du mois
  //   pour un abonné (seulement celle du jour).
  SUBSCRIBER_MONTHLY_SEARCH_CAP: z.string().optional(),
  // - SUBSCRIBER_RESERVE_PERCENT : part des plafonds SerpApi du jour et du
  //   mois gardée pour les abonnés (0 à 90, 30 par défaut).
  SUBSCRIBER_RESERVE_PERCENT: z.string().optional(),
  // - SUBSCRIPTIONS_SANDBOX_ENABLED : accepter aussi les achats d'ESSAI
  //   d'Apple, les seuls possibles dans TestFlight et pendant l'examen de
  //   CHAQUE mise à jour : à laisser allumé avec les abonnements (SETUP.md).
  //   Ils ne rapportent rien mais ouvrent les vrais quotas, comptés sur 30
  //   jours. Coupé par défaut : seule la valeur exacte "true" l'allume. Les
  //   abonnements coupés, sans effet.
  SUBSCRIPTIONS_SANDBOX_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Essayage vidéo et direct (30 décembre 2026, migration 0063, fournisseur
  // Decart), ÉTEINTS par défaut, chacun son interrupteur (valeur exacte
  // "true"), en plus de celui de l'essayage (TRYON_ENABLED et le drapeau
  // feature_flags.tryon) et des abonnements. Hors de la liste des variables
  // modifiables par les outils (render-guard) : le fondateur seul les allume,
  // à la main, après l'accord de son avocat. DECART_API_KEY : un SECRET,
  // serveur seulement ; l'app ne reçoit qu'un jeton d'une minute.
  TRYON_VIDEO_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  TRYON_LIVE_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  DECART_API_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // Leurs réglages, vérifiés par lib/tryon/liveConfig.ts : « mock » (faux
  // fournisseur) ou « decart » ; budget du mois et prix de la seconde, en
  // dollars ; durée d'un direct au plus, en secondes.
  TRYON_LIVE_PROVIDER: z.string().optional(),
  TRYON_LIVE_MONTHLY_BUDGET_USD: z.string().optional(),
  TRYON_VIDEO_PRICE_PER_SECOND_USD: z.string().optional(),
  TRYON_LIVE_PRICE_PER_SECOND_USD: z.string().optional(),
  TRYON_LIVE_SESSION_MAX_SECONDS: z.string().optional(),
  // Âge minimum de l'essayage : 18 (par défaut) ou 15, l'âge minimum de l'app.
  // Toute autre valeur vaut 18. À 15, la date de naissance n'est plus demandée
  // qu'aux membres déjà refusés pour moins de 18 ans. À ne changer qu'avec l'accord de l'avocat et celui, écrit, des fournisseurs.
  TRYON_MINIMUM_AGE: z
    .string()
    .optional()
    .transform((value): 15 | 18 => (value?.trim() === "15" ? 15 : 18)),
  // « Nous écrire » dans l'app (migration 0078), ÉTEINT par défaut : seule la
  // valeur exacte "true" l'allume, et seulement avec le site d'administration
  // (ADMIN_SITE_ENABLED), où se lisent les messages. Éteint : l'app propose
  // l'e-mail, comme avant ; les conversations déjà commencées restent lisibles.
  // À n'allumer qu'une fois la politique de confidentialité à jour.
  SUPPORT_FORM_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // Site d'administration (étape 1, migration 0070), ÉTEINT par défaut : seule
  // la valeur exacte "true" l'allume (même règle que la voie C). Éteint, ses
  // adresses répondent « introuvable », comme n'importe quelle adresse inconnue.
  // Tout est lu et vérifié par lib/admin/config.ts : une valeur absente ou mal
  // recopiée laisse le site fermé, sans jamais arrêter le serveur. Hors de la
  // liste des variables modifiables par les outils (render-guard) : le
  // fondateur seul les saisit, à la main, dans Render (GUIDE-SITE-ADMIN.md).
  ADMIN_SITE_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  // L'heure où la page d'installation des codes se ferme (« 2027-01-12 18:30 »,
  // heure de Paris) : deux heures au plus. Vide le reste du temps.
  ADMIN_ENROLL_UNTIL: z.string().optional(),
  // L'adresse du site, et de quoi reconnaître la porte de Cloudflare.
  ADMIN_ORIGIN: z.string().optional(),
  ADMIN_GATE_TEAM: z.string().optional(),
  ADMIN_GATE_AUD: z.string().optional(),
  ADMIN_GATE_EMAIL: z.string().optional(),
  // Le compte d'administration : son numéro, ses applications de codes, et
  // l'empreinte de son mot de passe (aucun n'est un secret).
  ADMIN_ACCOUNT_ID: z.string().optional(),
  ADMIN_FACTOR_IDS: z.string().optional(),
  ADMIN_PASSWORD_MARK: z.string().optional(),
  // Les alertes : l'adresse de tous les jours, et le mot qui prouve qu'un
  // e-mail est vrai. RESEND_API_KEY est secrète.
  ADMIN_ALERT_EMAIL: z.string().optional(),
  ADMIN_ALERT_WORD: z.string().optional(),
  RESEND_API_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // La notification d'alerte sur l'iPhone du fondateur, à part de PUSH_ENABLED
  // (qui vaut pour tous les membres), et le numéro de son compte de tous les jours.
  ADMIN_ALERT_PUSH_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  ADMIN_ALERT_MEMBER_ID: z.string().optional(),
  // L'empreinte de l'adresse de la fiche rouge (scripts/fiche-rouge.ts).
  ADMIN_STOP_HASH: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Variables d'environnement invalides ou manquantes :");
  console.error(parsed.error.flatten().fieldErrors);
  console.error("\nAstuce : copiez apps/backend/.env.example vers apps/backend/.env et remplissez les valeurs.");
  process.exit(1);
}

export const env = parsed.data;
