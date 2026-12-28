// Catalogue FERMÉ des événements de statistiques d'usage (lot 2, annexe B du
// programme, adaptée aux fonctions actuelles). Chaque propriété n'accepte
// qu'une liste de valeurs, un nombre, une durée ou un oui/non : aucun texte
// libre ne peut passer — donc jamais d'e-mail, de nom d'utilisateur, de
// commentaire, de légende ni d'adresse d'image. Toute propriété absente du
// catalogue est supprimée avant l'envoi. Imports relatifs : fichier testé
// par vitest.
// ATTENTION : jamais de nouvelle propriété « platform » — analytics.ts la
// remplace par celle de l'appareil (web, ios). Celles d'avant (spot_started,
// player_*, video_link_*) n'arrivent donc pas chez PostHog : la plateforme
// d'un lien s'appelle « link_platform » (lot « mesure du parcours »).
import {
  COMPLEMENT_STATUSES,
  MERCHANT_LINK_CONTEXTS,
  MODERATION_DECISIONS,
  OFFER_MARKS,
  PIECE_SENDS_FROM,
  PRIVACY_LEVELS,
  REPORT_TARGET_TYPES,
  TEXT_SEARCH_STATUSES,
  VERDICT_LEVELS,
  VIDEO_LINK_FAILURE_CAUSES,
} from "@monapp/shared-types";
import { RESULT_SORTS } from "./result-sort";
import { WISHLIST_SORTS } from "./wishlist-view";
import { LINK_AI_FAILURES } from "./video-link-failures";
import { JOURNEY_ENTRIES } from "./journey-entries";
import { PURCHASE_CONTEXTS } from "./purchase-question";
import { FRAME_FAILURES } from "./spot-moment";
import { VISUAL_CAPTURE_OUTCOMES, VISUAL_CAPTURE_SHAPES } from "./visual-search-link";
import { CAPTURE_METHODS, CAPTURE_OUTCOMES } from "./player-capture-rules";

type Rule = { kind: "enum"; values: readonly string[] } | { kind: "count" } | { kind: "bool" } | { kind: "duration" };

/** Temps d'attente le plus long envoyé (10 minutes) : au-delà, 10 minutes. */
export const DURATION_MAX_MS = 600_000;

const oneOf = (values: readonly string[]): Rule => ({ kind: "enum", values });
const count: Rule = { kind: "count" };
const bool: Rule = { kind: "bool" };
// Lot « mesure du parcours » : un temps d'attente en millisecondes, arrondi à
// 100 ms et borné entre 0 et 10 minutes (la règle « count » s'arrête à 1 000).
const duration: Rule = { kind: "duration" };
const VISIBILITY = oneOf(PRIVACY_LEVELS);
// Lot 4 : vidéo importée dans le Spotter — photothèque (app iPhone) ou fichier (site) ;
// lot 4 ter : dernière vidéo de la galerie, proposée sur l'accueil (app iPhone) ;
// lot « partager vers Spotto » : vidéo reçue par la feuille de partage d'iOS.
const VIDEO_SOURCE = oneOf(["library", "file", "latest", "share"]);
// Lot « lecteur intégré » (app iPhone) : la plateforme du lecteur officiel.
const PLAYER_PLATFORM = oneOf(["tiktok", "instagram"]);
// Lot « mesure du parcours » : la plateforme d'un lien de vidéo, ou « none »
// (pas de lien). Jamais nommée « platform » (voir l'en-tête).
const LINK_PLATFORM = oneOf(["tiktok", "instagram", "none"]);

export const ANALYTICS_EVENTS = {
  // Lot « app iPhone prête » (point 21) : ouverture de l'app, pour savoir si
  // les gens reviennent (rétention J1, J7). « launch » : au lancement, une
  // fois ; « resume » : retour dans l'app après 30 minutes au moins (app-opening.ts).
  app_opened: { context: oneOf(["launch", "resume"]) },
  // Lot « mesure du parcours » : une fois par ouverture comptée par app_opened,
  // la durée de la première requête au serveur qui aboutit (ok) ou échoue ;
  // au-dessus de 10 s, le serveur dormait (server-first-response.ts).
  server_first_response: { wait_ms: duration, context: oneOf(["launch", "resume"]), ok: bool },
  signup_completed: { locale: oneOf(["fr", "en"]) },
  // Lot « mesure du parcours » : où commence un parcours (journey-entries.ts),
  // une fois, dès que l'app accepte l'entrée (lien reconnu, fichier lisible),
  // avant toute analyse — jamais le lien ni le fichier.
  journey_started: { entry: oneOf(JOURNEY_ENTRIES), link_platform: LINK_PLATFORM },
  spot_started: { source: oneOf(["link", "photo"]), platform: oneOf(["tiktok", "instagram", "pinterest", "photo", "other"]) },
  // Ciblage : zone recadrée, capture importée. Plus de texte depuis le petit lot (2026-10-25) : les mots ne partent plus avec l'image.
  // Build 9, recherche précise : category_sent, une catégorie de la liste fermée est partie avec l'image (oui / non
  // seulement, jamais laquelle ; toujours non tant que CAPTURE_CATEGORY_SENT est éteint).
  spot_launched: { zone_adjusted: bool, image_imported: bool, category_sent: bool },
  spot_cancelled: {},
  // Voie C (lot c) : results_count compte la recherche visuelle seule ; le
  // complément a son issue (« none » quand il n'a pas tourné) et son nombre.
  // Boutiques ensuite (2026-11-08) : envoyé quand l'issue des boutiques est
  // connue, quelques secondes après l'affichage ; « unknown » quand l'app ne
  // l'a pas reçue (réseau, délai dépassé, refus du serveur).
  // Mesure du parcours : wait_ms, du lancement (runSearch) à la réponse qui
  // porte les premiers résultats ; shops_wait_ms, du lancement à l'issue des
  // boutiques (absente quand elle est « unknown »).
  spot_completed: {
    outcome: oneOf(["results", "none", "failed"]),
    results_count: count,
    complement: oneOf([...COMPLEMENT_STATUSES, "none", "unknown"]),
    complement_count: count,
    wait_ms: duration,
    shops_wait_ms: duration,
  },
  // Build 9, lot « chrono dans les statistiques » (rangé avec la recherche) : le chronomètre de notre serveur
  // (SearchChronoReply, la ligne « Chrono recherche » de son journal), rendu dans la réponse du lancement puis
  // dans celle qui apporte les boutiques ; UNE fois par lancement, avec spot_completed (api.ts,
  // trackSearchChrono). La durée de chaque étape du serveur, sous son nom en minuscules (prepareMs : prepare_ms ;
  // absente : l'étape n'a pas eu lieu) ; lens_from : Lens appelé ou servi par le cache ; lens : son issue ;
  // shops_mode : où les boutiques ont été cherchées ; shops : leur issue (« pending » : leurs durées ne sont pas
  // revenues, seulement celles du lancement). Jamais l'identifiant de la recherche, une adresse, un mot, une
  // requête, un titre ni une image.
  search_chrono: {
    lens_from: oneOf(["call", "cache"]),
    lens: oneOf(["found", "nothing_buyable", "empty_lens", "failure"]),
    shops_mode: oneOf(["launch", "app", "early"]),
    shops: oneOf([...COMPLEMENT_STATUSES, "none", "save_failed", "pending"]),
    prepare_ms: duration,
    gap_ms: duration,
    auth_ms: duration,
    photo_ms: duration,
    checks_ms: duration,
    image_ms: duration,
    lock_ms: duration,
    framing_ms: duration,
    cache_ms: duration,
    upload_ms: duration,
    reserve_ms: duration,
    lens_ms: duration,
    discard_ms: duration,
    save_ms: duration,
    breaker_ms: duration,
    launch_ms: duration,
    app_request_ms: duration,
    shops_start_ms: duration,
    join_wait_ms: duration,
    ai_ms: duration,
    shopping_ms: duration,
    shops_save_ms: duration,
    shops_ms: duration,
    shops_ready_ms: duration,
  },
  // Voie C (lot c) : recherche par les mots — l'issue et un nombre, jamais les mots ni la requête.
  // Mesure du parcours : wait_ms, du départ de la recherche à son issue.
  text_search_launched: {},
  text_search_completed: { outcome: oneOf([...TEXT_SEARCH_STATUSES, "failed"]), results_count: count, wait_ms: duration },
  // « Voir plus » sous « Autres propositions ». ATTENTION, changement de sens
  // avec le lot « prix d'abord » (2026-11-03) : quand une proposition a un
  // prix, cette section ne montre plus que celles avec prix (les autres sont
  // repliées sous « Sans prix »). price_first dit lequel : vrai, la section ne
  // compte que des propositions avec prix ; faux ou absent (versions
  // d'avant), toute la recherche visuelle, comme avant — séries comparables
  // en filtrant sur price_first différent de vrai (relecture, F5).
  similar_results_opened: { price_first: bool },
  // Prix d'abord (2026-11-03) : section repliée « Sans prix » ouverte, avec son
  // nombre de propositions, et d'où : son bouton (« section ») ou « Ce n'est
  // pas la bonne pièce ? » (« not_right », avant toute nouvelle recherche).
  no_price_results_opened: { results_count: count, context: oneOf(["section", "not_right"]) },
  // Tri des résultats (2026-11-08, lib/result-sort.ts) : tri ou filtre « Avec
  // prix seulement » changé sur l'écran Résultat — le nouveau choix et ce qui
  // a changé, jamais la recherche ni les pièces. Stock affiché (lot « stock
  // visible ») : in_stock_only, l'état de « En stock seulement », et la
  // valeur « stock_filter » quand c'est lui qui change ; « filter » reste
  // « Avec prix seulement ».
  result_view_changed: { sort: oneOf(RESULT_SORTS), with_price_only: bool, change: oneOf(["sort", "filter", "stock_filter"]), in_stock_only: bool },
  // Écran Envies (2026-11-09, lib/wishlist-view.ts) : tri changé — le nouveau
  // tri et s'il est choisi dans une collection, jamais la recherche tapée.
  wishlist_sort_changed: { sort: oneOf(WISHLIST_SORTS), in_collection: bool },
  wishlist_item_added: { context: oneOf(["result"]) },
  vault_item_added: { source: oneOf(["spotter", "photo"]), category: oneOf(["clothing", "watches", "accessories", "shoes", "bags", "home", "other"]) },
  // Prix d'abord (2026-11-03), écran Résultat seulement (lib/price-first.ts) :
  // rang d'origine (ordre du serveur, inchangé), place affichée et section
  // repliée « Sans prix ». La place est celle de la disposition proposée
  // d'office (1 = la grande carte d'office). Sans geste de la personne, c'est
  // celle de l'écran au moment du clic : elle change quand « vos mots »
  // répondent, comme l'écran. Dès qu'elle touche une carte ou agit sur la
  // grande carte, la disposition reste celle qu'elle avait sous les yeux (les
  // propositions de vos mots y prennent leur place), et la carte mise en grand
  // garde la place où elle l'a trouvée (relecture, ORD-6, F6). Ailleurs
  // (Envies, Vault, publication…) : le contexte seul.
  // Mesure du parcours : `mark`, la mention de l'offre sur l'écran Résultat
  // (OFFER_MARKS, lot « recherche confiance » ; « none » : aucune mention),
  // pour savoir si les boutiques officielles sont davantage choisies. Absente
  // ailleurs (pas d'offre, ou pièces déjà repérées d'une vidéo).
  merchant_link_opened: { context: oneOf(MERCHANT_LINK_CONTEXTS), rank: count, displayed_position: count, in_no_price_section: bool, mark: oneOf([...OFFER_MARKS, "none"]) },
  post_published: { type: oneOf(["lifestyle", "purchase"]), visibility: VISIBILITY, tagged_count: count },
  post_visibility_changed: { visibility: VISIBILITY },
  post_shared: { method: oneOf(["native", "copy"]) },
  comment_posted: {},
  like_added: {},
  // Publications enregistrées (migration 0048) : une publication enregistrée —
  // rien d'autre, jamais laquelle ni dans quelle collection.
  post_saved: {},
  // Lot « découverte » : « suggestion », un compte suivi depuis « Comptes à découvrir ».
  follow_added: { context: oneOf(["search", "profile", "list", "suggestion"]) },
  // Fil « Pour vous » (lot « découverte ») : la première page ouverte — rien
  // d'autre, ni les publications vues, ni le temps passé.
  for_you_opened: {},
  report_submitted: { target_type: oneOf(REPORT_TARGET_TYPES) },
  // Lot 5 : décisions de la modération (administrateurs) — la décision et le type de contenu, jamais lequel.
  // Partie B : « remove_image », retrait d'une image copiée. Lot « conformité
  // Apple » : « remove_bio » et « remove_avatar », sur un profil.
  moderation_decision: { decision: oneOf([...MODERATION_DECISIONS, "remove_image", "remove_bio", "remove_avatar"]), target_type: oneOf(REPORT_TARGET_TYPES) },
  moderation_undone: { decision: oneOf(["hide", "suspend"]) },
  // Lot 5 : partage d'une envie — le canal et des choix, jamais la pièce ni la personne.
  wish_republished: { visibility: VISIBILITY },
  piece_sent: {},
  // « Envoyer à un ami » (écran Résultat, lib/send-to-friend.ts) : une proposition
  // envoyée dans une conversation, et d'où — jamais la pièce, le texte ni la personne.
  // Depuis les retours du build 2, l'app n'envoie plus que "big_card" (grande carte) ;
  // "section" et "price_list" restent acceptés : des builds installés les envoient encore.
  piece_sent_to_friend: { from: oneOf(["big_card", "section", "price_list"]) },
  wish_shared_external: { method: oneOf(["native", "copy"]), affiliate: bool },
  received_piece_removed: {},
  piece_sends_setting_changed: { value: oneOf(PIECE_SENDS_FROM) },
  photo_changed: { target: oneOf(["vault", "avatar"]) },
  // Lot 3 : préférences d'affichage.
  language_changed: { locale: oneOf(["fr", "en"]), context: oneOf(["welcome", "settings"]) },
  theme_changed: { theme: oneOf(["system", "light", "dark"]) },
  // Lot 4 : vidéo dans le Spotter — durée en secondes et source, jamais le contenu.
  video_imported: { duration_s: count, source: VIDEO_SOURCE },
  video_rejected: { reason: oneOf(["too_long", "too_large", "unreadable"]), duration_s: count, source: VIDEO_SOURCE },
  video_frame_chosen: { duration_s: count, source: VIDEO_SOURCE },
  // Lot 4, temps 1 bis : analyse automatique — des nombres et des choix, jamais le contenu.
  video_ai_consent: { decision: oneOf(["granted", "declined", "withdrawn"]), context: oneOf(["first_use", "settings"]) },
  video_ai_frames_sent: { frames_count: count, duration_s: count },
  // Mesure du parcours : wait_ms, du départ de l'analyse (images sur l'appareil comprises) à son issue.
  video_ai_result: { outcome: oneOf(["found", "not_found", "unavailable", "limit"]), moments_count: count, wait_ms: duration },
  // Moment essayé parmi les 3 proposés (1 = le meilleur).
  video_ai_moment_tried: { rank: count },
  // Lot « lecteur intégré » (app iPhone) : la plateforme et l'origine du lien
  // (collé ou partagé) — jamais le lien, la vidéo ni l'image. L'événement de
  // la capture (« player_capture ») est parti avec le module natif de capture
  // (lot « nettoyage avant le premier build ») ; il revient au build 9 (lot 2),
  // avec d'autres propriétés, après visual_capture_opened.
  // Mesure du parcours : link_platform, la même plateforme, la seule des deux
  // qui arrive chez PostHog (voir l'en-tête) ; « platform » reste, inchangée,
  // pour les séries existantes.
  player_opened: { platform: PLAYER_PLATFORM, source: oneOf(["paste", "share"]), link_platform: PLAYER_PLATFORM },
  player_unavailable: {
    platform: PLAYER_PLATFORM,
    // Retours du build 3 : « snapshot_blurry », l'instantané flou refusé (et pas d'image du serveur).
    reason: oneOf(["build_off", "server_off", "server_unknown", "not_ios", "no_snapshot", "consent_refused", "embed_unavailable", "player_error", "no_answer", "webview_error", "snapshot_failed", "snapshot_blurry", "embed_not_playable", "embed_refused", "embed_busy", "embed_limited"]),
    link_platform: PLAYER_PLATFORM,
    // Retours du build 2 (« la vidéo d'abord ») : ce qui suit, « ai » (la recherche
    // automatique) ou « screenshot » (l'écran de secours) ; absent : version d'avant.
    // Retours du build 5 : « filmstrip », la pellicule prend le relais (interrupteur du serveur allumé).
    next: oneOf(["ai", "screenshot", "filmstrip"]),
  },
  // Retours du build 5 : « retry », « Réessayer » sur l'écran de secours (Instagram ou le lecteur ne répondait pas).
  player_fallback: { platform: PLAYER_PLATFORM, choice: oneOf(["screenshot", "open_app", "retry"]), link_platform: PLAYER_PLATFORM },
  player_consent: { platform: PLAYER_PLATFORM, choice: oneOf(["play", "refuse"]), link_platform: PLAYER_PLATFORM },
  // Retours du build 3 : image_source, « server » (l'image du moment rendue par
  // notre serveur, TikTok) ou « snapshot » (l'instantané contrôlé de l'écran) ;
  // absent : version d'avant (toujours l'instantané).
  // Lot 4b : adjusted, comment le membre a visé avant de spotter — « drag »
  // (la barre), « step » (« ‹ » « › »), « both » ou « none ». Jamais le temps.
  // Retours du build 5 : image_source « filmstrip », l'image choisie dans la pellicule.
  player_spot: { platform: PLAYER_PLATFORM, link_platform: PLAYER_PLATFORM, image_source: oneOf(["server", "snapshot", "filmstrip"]), adjusted: oneOf(["drag", "step", "both", "none"]) },
  // Retours du build 3 : l'image du moment n'est pas venue du serveur (l'instantané
  // prend le relais). La raison seulement : jamais l'adresse ni le temps. Pas de
  // « platform » (règle de l'en-tête) : link_platform seul.
  player_frame_failed: { reason: oneOf(FRAME_FAILURES), link_platform: PLAYER_PLATFORM },
  // Retours du build 2 : « Trouver la pièce automatiquement », touché sous le lecteur.
  player_to_ai: { platform: PLAYER_PLATFORM, from: oneOf(["player"]), link_platform: PLAYER_PLATFORM },
  // Lot 4b : la vidéo ouverte en pause (« amorçage ») — « ready » (arrêtée sur
  // sa première image), « timeout » (4 s sans y arriver : le voile se lève tel
  // quel) ou « autoplay_refused » (le membre doit toucher la vidéo).
  player_prime: { result: oneOf(["ready", "timeout", "autoplay_refused"]), link_platform: PLAYER_PLATFORM },
  // Lot 4b : après « Spotter ce moment » — « cancel » (Annuler), « use_screen »
  // (« Continuer avec l'image de l'écran ») ou « blurry » (image floue, le
  // membre reste sur le lecteur). Jamais le temps de la vidéo.
  // Retours du build 5 : « frame_failed », aucune image prise au premier essai, on reste sur le lecteur.
  player_moment: { action: oneOf(["cancel", "use_screen", "blurry", "frame_failed"]), link_platform: PLAYER_PLATFORM },
  // Lot 4c : Instagram comme TikTok — « adopted » (la vidéo seule, nos
  // commandes), « not_found » (pas de vidéo trouvée en 6 s), « not_adopted »
  // (pas d'adoption en 1,5 s), « lost » (vidéo perdue, ou vue web arrêtée) :
  // les trois derniers rendent la carte d'Instagram figée. Jamais l'adresse,
  // le temps ni le nom du compte.
  // Retours du build 5 : « no_video », la page d'Instagram ne contient aucune vidéo (lecture réservée à son application).
  player_ig_video: { result: oneOf(["adopted", "not_found", "not_adopted", "lost", "no_video"]), link_platform: PLAYER_PLATFORM },
  // Retours du build 5 : la pellicule (images fixes tirées par notre serveur quand le lecteur ne peut pas lire) —
  // « shown » (montrée) ou « failed » (pas d'images : l'écran « Spottez cette vidéo »). Jamais l'adresse, un
  // instant ni une image.
  player_filmstrip: { result: oneOf(["shown", "failed"]), link_platform: PLAYER_PLATFORM },
  // Lot « vidéo auto » : analyse d'une vidéo à partir de son lien — la
  // plateforme, l'issue, la cause d'un échec et des nombres ; jamais le lien,
  // les mots, la vidéo ni ses images.
  // Mesure du parcours : wait_ms, du départ de l'analyse à son issue
  // (« Annuler » compris : le temps d'attente avant d'abandonner) ;
  // link_platform, la plateforme (« platform » n'arrive pas chez PostHog, voir
  // l'en-tête), aussi au départ et au moment choisi. Plan B montré (une seule
  // capture proposée) = issue « failed », reason « private » (vidéo privée ou
  // supprimée) ou « refused ».
  // Lot « propositions » (Parcours 2) : `mode`, « words » (avec les mots de
  // la personne) ou « pieces » (« Voir les propositions de l'IA ») ; absent,
  // il vient d'une version d'avant et veut dire « words ». En mode « pieces »,
  // moments_count compte les pièces proposées (une image chacune) et rank
  // désigne la pièce lancée (1 = la première, présélectionnée). Jamais un nom
  // proposé ni le texte du champ.
  video_link_ai_started: { platform: PLAYER_PLATFORM, link_platform: PLAYER_PLATFORM, mode: oneOf(["words", "pieces"]) },
  video_link_ai_result: {
    platform: PLAYER_PLATFORM,
    outcome: oneOf(["found", "not_found", "failed", "cancelled"]),
    reason: oneOf(LINK_AI_FAILURES),
    moments_count: count,
    wait_ms: duration,
    link_platform: PLAYER_PLATFORM,
    mode: oneOf(["words", "pieces"]),
  },
  // Moment choisi parmi ceux proposés (1 = le meilleur) avant la recherche habituelle.
  video_link_ai_moment_chosen: { platform: PLAYER_PLATFORM, rank: count, moments_count: count, link_platform: PLAYER_PLATFORM, mode: oneOf(["words", "pieces"]) },
  // Mesure du parcours, plan B (lot « recherche confiance ») : « Faire une
  // capture d'écran » touché après une vidéo privée ou supprimée
  // (private_or_removed) ou refusée par la plateforme (refused).
  plan_b_screenshot_chosen: { link_platform: PLAYER_PLATFORM, cause: oneOf(VIDEO_LINK_FAILURE_CAUSES) },
  // Mesure du parcours : guide de la première recherche (lib/first-run-guide.ts)
  // montré, passé (« Passer ») ou terminé (dernière étape) ; step : l'étape
  // (1 à 3) où la personne passe ou termine (absente pour « shown »).
  first_search_guide: { action: oneOf(["shown", "skipped", "finished"]), step: count },
  // Le verdict (lot « verdict », lib/verdict.ts ; rangé avant les quatre
  // événements du Parcours 3, que leurs tests veulent en fin de catalogue) :
  // la phrase de tête de l'écran Résultat montrée, et son niveau
  // (identified, close, lookalikes), une fois par résultat affiché, et de
  // nouveau si le niveau change quand les boutiques arrivent. Jamais la
  // pièce, la marque, une boutique, un prix ni le nombre de boutiques.
  verdict_shown: { level: oneOf(VERDICT_LEVELS) },
  // Seconde main de luxe (lot « seconde main de luxe », lib/luxury-resale.ts ;
  // rangés juste après verdict_shown, avant les événements que leurs tests
  // veulent en fin de catalogue) : l'entrée montrée (une fois par résultat
  // affiché, et quand elle apparaît avec les boutiques arrivées ensuite), la
  // feuille ouverte, puis un site touché ; sites_count : combien de sites
  // dans la feuille ; position : la place du site touché (1 à 5, dans l'ordre
  // alphabétique affiché ; à traduire avec la liste en vigueur ce jour-là).
  // Rien n'est envoyé si l'adresse est refusée. Jamais la maison, les mots,
  // la pièce, une boutique, un prix ni le nom d'un site.
  luxury_resale_shown: { sites_count: count },
  luxury_resale_opened: { sites_count: count },
  luxury_resale_site_opened: { position: count, sites_count: count },
  // « Mes vidéos » (build 7, lot « garder », app iPhone ; rangés ici, avant
  // les événements que leurs tests veulent en fin de catalogue) : une
  // publication gardée sur le téléphone (kind : une vidéo, une photo,
  // plusieurs éléments), ou pas gardée (trop lourde, ou téléphone qui manque
  // de place) ; rouverte depuis les résultats (« Une autre pièce de cette
  // vidéo ») ou depuis la rangée de l'accueil ; retirée (appui long,
  // Réglages, effacement de l'historique, 30 jours passés, ou pour faire de
  // la place). Jamais le lien, le pseudo, l'adresse d'un fichier, un
  // identifiant de recherche, la pièce ni le nombre de publications gardées.
  library_kept: { kind: oneOf(["video", "photo", "photos"]), link_platform: oneOf(["tiktok", "instagram"]) },
  library_not_kept: { reason: oneOf(["too_big", "low_space"]) },
  library_reopened: { from: oneOf(["result", "list"]), kind: oneOf(["video", "photo", "photos"]) },
  library_removed: { how: oneOf(["one", "all", "history", "expired", "space"]) },
  // Le lecteur de Spotto (build 7, lot « branchement », app iPhone) : la publication s'est ouverte dans l'app (media :
  // une vidéo seule, des photos, ou un mélange ; from : lue par le téléphone, relayée par notre serveur, ou rouverte
  // depuis « Mes vidéos ») ; le lecteur
  // officiel a pris le relais (reason : rien à obtenir, injoignable, trop lourd, illisible, délai) ; l'image cherchée
  // prise sur le téléphone (du premier coup, par le secours, ou pas). Jamais le lien, le pseudo, l'adresse d'un fichier
  // ni un temps exact.
  // ready_ms : le temps d'ouverture, de l'ouverture du lien par l'écran (ou du « Lecture » de l'accord) à la première
  // image peinte, obtention et téléchargement compris (arrondi comme les autres durées).
  viewer_opened: { link_platform: PLAYER_PLATFORM, media: oneOf(["video", "photos", "mixed"]), from: oneOf(["phone", "server", "kept"]), ready_ms: duration },
  viewer_fallback: { link_platform: PLAYER_PLATFORM, reason: oneOf(["no_media", "unreachable", "too_large", "unreadable", "timeout"]) },
  viewer_frame: { result: oneOf(["ok", "retried", "failed"]) },
  // Build 9, lot 7a (rangé ici, avant les événements que leurs tests veulent en fin de catalogue) : une capture reçue
  // de la recherche d'image d'iOS, prise par le Spotter (lib/visual-search-link.ts, visualCaptureOpenedProps).
  // outcome : ce que l'app en a fait ; shape : ce qu'iOS a envoyé, d'après les proportions ; width_pct, height_pct :
  // la taille d'origine en % de l'écran (en pixels), arrondie à 5 ; calls : appels d'iOS (plafonnés à 20) ;
  // since_call_ms : du dernier appel d'iOS à la prise par le Spotter ; labels_count : nombre d'étiquettes d'iOS
  // (plafonné à 20). Jamais l'image, une étiquette, un nom de fichier ni une taille en pixels.
  visual_capture_opened: {
    outcome: oneOf(VISUAL_CAPTURE_OUTCOMES),
    shape: oneOf(VISUAL_CAPTURE_SHAPES),
    width_pct: count,
    height_pct: count,
    calls: count,
    since_call_ms: duration,
    labels_count: count,
  },
  // Build 9, lot 2 (rangé ici, avant les événements que leurs tests veulent en fin de catalogue) : l'image du
  // lecteur officiel prise sur le téléphone (lib/player-capture-rules.ts), une fois par méthode essayée.
  // method : redraw (la vue web redessinée par l'iPhone), canvas (le script du canevas, puis l'instantané) ou
  // snapshot (l'instantané) ; outcome : ok, blank (image noire ou blanche), blurry (fond flou : vidéo TikTok
  // absente), failed (rien rendu), timeout (4 s sans réponse, 0,8 s pour poser le canevas) ; ms : durée de la
  // méthode, contrôles compris. Jamais l'image, son adresse, l'instant, la publication ni le compte. (Revient sous
  // ce nom : l'ancien « player_capture » était parti avec le premier module de capture.)
  player_capture: { link_platform: PLAYER_PLATFORM, method: oneOf(CAPTURE_METHODS), outcome: oneOf(CAPTURE_OUTCOMES), ms: duration },
  // Build 9, lot « TikTok officiel » (branché par le lot « branchement » ; rangé ici, avant les événements que
  // leurs tests veulent en fin de catalogue) : le lecteur officiel de TikTok piloté
  // par notre écran. Une erreur du lecteur (son code officiel) ; un agrandissement ×2 (deux touchers, ou un
  // pincement). L'image posée sur le lecteur en pause, prise sur le téléphone, est comptée par « player_capture »
  // (ci-dessus, lot 2 : la méthode et son issue). Jamais d'adresse, d'identifiant de vidéo, d'instant ni de compte.
  player_error: { link_platform: PLAYER_PLATFORM, code: oneOf(["1001", "2001", "3001", "3002"]) },
  player_zoom: { gesture: oneOf(["double_tap", "pinch"]) },
  // Build 9, lot « Instagram prévisible » (rangé ici, avant les événements que leurs tests veulent en fin de catalogue) :
  // ce que la pré-lecture de la page d'intégration d'Instagram a dit d'une publication (verdict : lisible, ou la
  // raison ; source : la pré-lecture du téléphone, ou l'oEmbed de notre serveur ; kind : la sorte, « unknown » sans
  // verdict lisible ; late : verdict arrivé après l'attente de 1,5 s, donc pas appliqué) ; puis, sur la carte « À voir
  // dans Instagram », le geste de la personne. Jamais le lien, le code de la publication, le compte, la musique, la
  // pièce ni une adresse.
  ig_playability: {
    verdict: oneOf(["playable", "music_locked", "copyright_blocked", "no_video_url", "not_embeddable", "login_wall", "unreachable", "timeout", "page_changed"]),
    source: oneOf(["precheck", "oembed"]),
    kind: oneOf(["video", "photos", "mixed", "unknown"]),
    late: oneOf(["yes", "no"]),
  },
  ig_not_playable_action: { action: oneOf(["open_instagram", "open_piece", "screenshot_steps", "back"]) },
  // Parcours 3 (« Vous l'avez achetée ? », lib/purchase-question.ts) : un
  // retour de la boutique repéré, depuis l'écran Résultat (result, similar)
  // ou la fiche d'une Envie (wishlist, price_alert), question posée ou non,
  // sous 30 s compris ; away_ms : le temps passé dans la boutique, du clic au
  // retour (règle « durée »). Jamais la pièce, la boutique, le prix ni un
  // identifiant.
  shop_returned: { context: oneOf(PURCHASE_CONTEXTS), away_ms: duration },
  // La question montrée (shown, une fois), puis une seule réponse : « Oui,
  // je l'ai achetée » (yes), « Non, pas encore » (no), ou la feuille fermée
  // (later : le fond, « Fermer », le geste de retour).
  purchase_question: { action: oneOf(["shown", "yes", "no", "later"]), context: oneOf(PURCHASE_CONTEXTS) },
  // L'alerte de baisse de prix allumée par « Garder » (save) ou depuis la
  // question (question : « Garder » ou « Activer l'alerte »), ou coupée par
  // « Couper l'alerte » (undo), ou choisie dans la page (page : la ligne
  // sous la pièce, build 15). Rien de nouveau depuis la cloche
  // (components/wish-alert-sheet.tsx ne change pas). Nommé d'après le suivi
  // du prix (« watch ») : les tests du serveur (alertesPrixChemins) refusent
  // dans ce catalogue tout nom formé sur « alert » suivi d'un tiret bas.
  price_watch_changed: { origin: oneOf(["save", "undo", "question", "page"]) },
  // La grille des Envies montre au moins une « Baisse de prix » : une fois au
  // plus tant que l'app reste ouverte (mémoire de l'app, rien sur
  // l'appareil) ; count : combien.
  price_drop_shown: { count },
  // Lot « alertes visibles » : le bandeau des nouveautés en tête des Envies
  // affiche des nouveautés pas encore vues (count : combien), puis une ligne
  // touchée (kind : baisse de prix ou retour en stock). Jamais la pièce, la
  // boutique, le prix, le jour ni un identifiant. Nommés d'après le bandeau :
  // les tests du serveur (alertesPrixChemins) refusent « wish » ou « alert »
  // dans un appel de statistiques des écrans des alertes.
  news_banner_shown: { count },
  news_line_opened: { kind: oneOf(["price_drop", "restock"]) },
  // La page look (lot « page look », décision du fondateur n° 3) : rien n'est
  // compté chez le visiteur. Chez le membre qui a accepté les statistiques :
  // un lien partagé (feuille du téléphone ou lien copié ; reused : la page
  // existait déjà pour cette pièce), une page arrêtée depuis les Réglages, et
  // une inscription partie de « Trouver la mienne » dans la même session de
  // l'onglet (drapeau en mémoire seulement). Jamais la pièce, la boutique, le
  // prix, le lien ni un identifiant.
  look_shared: { method: oneOf(["native", "copy"]), reused: bool },
  look_stopped: { from: oneOf(["settings"]) },
  look_signup: {},
  // Retours du build 4 (galerie d'une pièce, lot 9b) : sur la grande carte
  // d'un résultat, le membre est passé à une autre photo de la pièce (balayage,
  // flèche du site ou VoiceOver), une fois au plus par pièce montrée. Aucune
  // propriété : jamais la pièce, la boutique, le prix, l'adresse d'une photo
  // ni leur nombre.
  piece_gallery_swiped: {},
} as const satisfies Record<string, Record<string, Rule>>;

export type AnalyticsEvent = keyof typeof ANALYTICS_EVENTS;
export type AnalyticsProps = Record<string, string | number | boolean | null | undefined>;

/** Ne garde que les propriétés du catalogue dont la valeur est admise. */
export function sanitizeProps(event: AnalyticsEvent, props: AnalyticsProps = {}): Record<string, string | number | boolean> {
  const rules: Record<string, Rule> = ANALYTICS_EVENTS[event];
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, rule] of Object.entries(rules)) {
    const value = props[key];
    if (rule.kind === "enum" && typeof value === "string" && rule.values.includes(value)) clean[key] = value;
    if (rule.kind === "bool" && typeof value === "boolean") clean[key] = value;
    if (rule.kind === "count" && typeof value === "number" && Number.isFinite(value)) clean[key] = Math.max(0, Math.min(1000, Math.round(value)));
    if (rule.kind === "duration" && typeof value === "number" && Number.isFinite(value)) clean[key] = Math.max(0, Math.min(DURATION_MAX_MS, Math.round(value / 100) * 100));
  }
  return clean;
}
