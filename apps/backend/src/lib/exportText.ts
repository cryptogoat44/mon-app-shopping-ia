import {
  MINIMUM_AGE,
  minimumAgeFor,
  type AppLocale,
  type CollectionVisibility,
  type ConsentType,
  type MatchFeedbackReason,
  type MatchOrigin,
  type MentionsFrom,
  type MerchantLinkContext,
  type MessageReactionKind,
  type MessagesFrom,
  type ModerationActionType,
  type ModerationReason,
  type NotificationType,
  type PieceSendsFrom,
  type PlatformSource,
  type PostType,
  type PrivacyLevel,
  type PushPlatform,
  type RecognitionMethod,
  type ReportReason,
  type ReportTargetType,
  type SearchStatus,
  type StockState,
  type SupportTopic,
  type VaultCategory,
  type VideoSpotSource,
  type WishAlertKind,
  type WishAlertStatus,
  type SEARCH_FAILURE_MESSAGES,
  type PostTryonVoteKind,
  type TryonReportReason,
} from "@monapp/shared-types";
import type { ExportDataKey } from "./exportData.js";
import { BRAND } from "./brand.js";
import type { TryonFailureCode } from "./tryon/failures.js";
import type { FormulaName } from "./formulas/formula.js";
import type { UsageKind } from "./usageStats/record.js";

// Textes du fichier lisible de l'export RGPD, en français et en anglais
// (langue de l'app sur l'appareil). Vouvoiement, mots simples : le fichier
// s'adresse à une personne, pas à un développeur.
//
// Chaque colonne de chaque section de l'export a son libellé ici ; une
// colonne « technique » (identifiant interne) n'apparaît que dans la version
// JSON en fin de fichier. Une colonne absente d'ici (ajoutée par une future
// migration) n'est jamais perdue : le fichier l'affiche sous son nom brut,
// dans « Autres informations », et le serveur le journalise (nom seulement).
//
// Les libellés des valeurs (visibilité, état d'une recherche…) sont typés sur
// les constantes partagées : une valeur ajoutée sans son libellé ne compile
// pas. Une valeur inconnue s'affiche telle quelle.
//
// Attention (tests/messages.test.ts) : jamais une clé finissant par
// « message » suivie d'un texte entre guillemets — le test la prendrait pour
// un message d'erreur à traduire. Les libellés sont toujours des objets
// { fr, en }.

export interface Bilingual {
  readonly fr: string;
  readonly en: string;
}

export interface ExportColumn {
  readonly label: Bilingual;
  /** Identifiant interne : seulement dans la version JSON du fichier. */
  readonly technical?: true;
}

const shown = (fr: string, en: string): ExportColumn => ({ label: { fr, en } });
const technical = (fr: string, en: string): ExportColumn => ({ label: { fr, en }, technical: true });

const ID = technical("Identifiant interne", "Internal identifier");
const USER_ID = technical("Votre identifiant interne", "Your internal identifier");

const PIECE_SEND_COLUMNS = {
  id: ID,
  title: shown("Pièce", "Piece"),
  image_url: shown(`Image (copie ${BRAND})`, `Image (${BRAND} copy)`),
  image_thumb_url: shown(`Miniature (copie ${BRAND})`, `Thumbnail (${BRAND} copy)`),
  merchant_name: shown("Marchand", "Retailer"),
  merchant_url: shown("Lien vers la pièce", "Link to the piece"),
  product_match_id: technical("Pièce proposée d'origine", "Original suggested piece"),
  price_min: shown("Prix", "Price"),
  currency: shown("Devise", "Currency"),
  hidden_at: shown("Masquée par la modération le", "Hidden by moderation on"),
  image_removed_at: shown("Image retirée par la modération le", "Image removed by moderation on"),
} as const;

const MODERATION_DECISION_COLUMNS = {
  id: ID,
  action: shown("Décision", "Decision"),
  target_type: shown("Concerne", "About"),
  target_id: technical("Contenu ou compte concerné", "Content or account concerned"),
  reason: shown("Motif", "Reason"),
  note: shown("Précision", "Note"),
  undoes_action_id: technical("Décision annulée", "Decision reversed"),
  created_at: shown("Date", "Date"),
} as const;

const MESSAGE_WISH_COLUMNS = {
  wish_title: shown("Envie jointe", "Attached wish"),
  wish_image_url: shown(`Image de l'envie (copie ${BRAND})`, `Wish image (${BRAND} copy)`),
  wish_image_thumb_url: shown(`Miniature de l'envie (copie ${BRAND})`, `Wish thumbnail (${BRAND} copy)`),
  wish_merchant_name: shown("Marchand", "Retailer"),
  wish_merchant_url: shown("Lien vers la pièce", "Link to the piece"),
  wish_product_match_id: technical("Pièce proposée d'origine", "Original suggested piece"),
  wish_price_min: shown("Prix", "Price"),
  wish_currency: shown("Devise", "Currency"),
} as const;

/** Libellé de chaque colonne connue, par section de l'export. */
export const EXPORT_COLUMNS = {
  account: {
    email: shown("Adresse e-mail", "Email address"),
  },
  profile: {
    id: USER_ID,
    username: shown("Nom d'utilisateur", "Username"),
    display_name: shown("Nom affiché", "Display name"),
    avatar_url: shown("Photo de profil", "Profile photo"),
    bio: shown("Bio", "Bio"),
    locale: shown("Langue de l'app", "App language"),
    default_privacy: shown("Visibilité proposée pour vos publications", "Suggested visibility for your posts"),
    piece_sends_from: shown("Qui peut vous envoyer des pièces", "Who can send you pieces"),
    // Lot messages (migration 0032).
    messages_from: shown("Qui peut vous écrire", "Who can write to you"),
    // Lot « messages vus » (migration 0043).
    read_receipts: shown("Confirmations de lecture", "Read receipts"),
    // Depuis quand vos lectures peuvent être montrées (« Vu ») : la migration
    // ou la création du profil, puis chaque fois que vous rallumez le réglage.
    read_receipts_since: shown("Confirmations de lecture activées pour la dernière fois le", "Read receipts last turned on"),
    // Lot alertes prix et stock (migration 0036).
    price_alerts_enabled: shown("Alertes prix et stock", "Price and stock alerts"),
    // Nouvelle version des alertes (migration 0041).
    help_others: shown("Aider les autres membres", "Help other members"),
    // Compte privé (migration 0045).
    is_private: shown("Compte privé", "Private account"),
    // Mentions (migration 0046).
    mentions_from: shown("Qui peut vous mentionner", "Who can mention you"),
    // Lien en bio (migration 0049).
    link_url: shown("Lien affiché sur votre profil", "Link shown on your profile"),
    // Fil « Pour vous » (migration 0050) : oui / non.
    discoverable: shown("Compte proposé aux autres membres", "Account suggested to other members"),
    // Étagères des amis (migration 0058) : oui / non.
    wishes_shown_to_friends: shown("Envies montrées à vos amis", "Wishlist shown to your friends"),
    vault_shown_to_friends: shown("Achats montrés à vos amis", "Purchases shown to your friends"),
    // Information sur les étagères des amis vue dans l'app (migration 0058) : la date, ou vide.
    friend_shelves_informed_at: shown("Information « Ce que vos amis peuvent voir » vue le", "Notice “What your friends can see” seen on"),
    created_at: shown("Compte créé le", "Account created on"),
    updated_at: shown("Profil modifié le", "Profile updated on"),
  },
  productSearches: {
    id: ID,
    user_id: USER_ID,
    source_url: shown("Lien de la vidéo ou de la publication", "Link to the video or post"),
    source_platform: shown("Origine", "Source"),
    method: shown("Image analysée", "Analysed image"),
    thumbnail_url: shown("Image de la vidéo", "Video image"),
    screenshot_url: technical("Adresse interne de l'image analysée", "Internal address of the analysed image"),
    status: shown("État", "Status"),
    error_message: shown("Raison de l'échec", "Reason for the failure"),
    created_at: shown("Date", "Date"),
    query: shown("Texte ajouté", "Text you added"),
    // Mesure de la qualité des résultats (migration 0025) : des nombres et
    // des valeurs d'une liste fermée, dans la version JSON seulement.
    outcome: technical("Issue de la recherche (mesure de qualité)", "Search outcome (quality measure)"),
    failure_kind: technical("Type de panne (mesure de qualité)", "Kind of failure (quality measure)"),
    received_count: technical("Propositions reçues de la recherche visuelle", "Results received from the visual search"),
    removed_incomplete: technical("Propositions écartées : sans titre, lien ou image, ou illisibles", "Results set aside: no title, link or image, or unreadable"),
    removed_social: technical("Propositions écartées : réseaux sociaux et pages où rien ne s'achète", "Results set aside: social networks and pages with nothing for sale"),
    removed_professional: technical("Propositions écartées : vente aux professionnels", "Results set aside: trade-only sellers"),
    removed_duplicates: technical("Propositions écartées : doublons", "Results set aside: duplicates"),
    kept_count: technical("Propositions gardées", "Results kept"),
    kept_with_price: technical("Propositions gardées avec un prix", "Results kept with a price"),
    kept_other_currency: technical("Propositions gardées dans une autre devise", "Results kept in another currency"),
    distinct_sites: technical("Sites différents parmi les propositions", "Different sites among the results"),
    lens_sections: technical("Rubriques de la réponse de la recherche visuelle", "Sections of the visual search answer"),
    google_state: technical("État signalé par la recherche visuelle", "State reported by the visual search"),
    crop_area_pct: technical("Part de l'image analysée (pour cent)", "Share of the image analysed (percent)"),
    call_seconds: technical("Durée de la recherche (secondes)", "Search duration (seconds)"),
    refused_before_call: technical("Lancements refusés avant la recherche", "Launches refused before the search"),
    // Colonnes de la migration 0027, décrites d'avance : l'export reste complet
    // dès que la base est migrée, même avec le serveur d'avant (mise en ligne).
    provider: technical("Fournisseur de la recherche", "Search provider"),
    provider_status_code: technical("Code de réponse du fournisseur (mesure)", "Provider response code (measure)"),
    run_started_at: technical("Heure du lancement de la recherche", "Search start time"),
    // Colonnes de la migration 0028 (voie C), décrites d'avance : des nombres
    // et des valeurs d'une liste fermée, dans la version JSON seulement. La
    // requête des boutiques et vos mots ne sont jamais enregistrés.
    complement_status: technical("Issue du complément « autres boutiques » (mesure)", "Outcome of the “other retailers” complement (measure)"),
    shopping_calls: technical("Recherches en boutiques comptées pour cette photo", "Retailer searches counted for this photo"),
    lens_from_cache: technical("Recherche visuelle reprise du cache (24 h)", "Visual search taken from the cache (24 h)"),
    served_from_cache: technical("Recherche servie entièrement par le cache (24 h)", "Search served entirely from the cache (24 h)"),
    text_suggested: technical("« Que cherchez-vous ? » proposé", "“What are you looking for?” suggested"),
    text_requested_at: technical("Heure de la recherche avec vos mots", "Time of the search with your words"),
    text_status: technical("Issue de la recherche avec vos mots (mesure)", "Outcome of the search with your words (measure)"),
    total_seconds: technical("Durée du lancement (secondes)", "Launch duration (seconds)"),
    // Colonnes de la migration 0031 (boutiques ensuite), décrites d'avance :
    // l'état de la recherche dans d'autres boutiques faite après l'affichage.
    complement_deferred: technical("Recherche dans d'autres boutiques après l'affichage : état", "Search at other retailers after display: state"),
    complement_deferred_at: technical("Recherche dans d'autres boutiques après l'affichage : heure de l'état", "Search at other retailers after display: time of the state"),
    // Colonne de la migration 0059 (effacer l'historique), décrite d'avance :
    // une recherche effacée, gardée sans contenu pour le compte des limites du
    // mois (ou pour une pièce gardée), n'est plus montrée dans l'app.
    erased_at: shown("Effacée de votre historique le", "Erased from your history on"),
  },
  productMatches: {
    id: ID,
    search_id: technical("Recherche", "Search"),
    rank: shown("Rang", "Rank"),
    product_name: shown("Nom de la pièce", "Piece name"),
    brand: shown("Marque", "Brand"),
    image_url: shown("Image (aperçu)", "Image (preview)"),
    image_hd_url: shown("Image en grand", "Large image"),
    price_min: shown("Prix", "Price"),
    price_max: shown("Prix le plus haut", "Highest price"),
    currency: shown("Devise", "Currency"),
    confidence_score: shown("Indice de confiance", "Confidence"),
    merchant_name: shown("Marchand", "Retailer"),
    merchant_url: shown("Lien vers la pièce", "Link to the piece"),
    // Même date que la recherche : seulement dans la version JSON.
    created_at: technical("Proposée le", "Suggested on"),
    // Colonnes de la migration 0027 (« Voir les boutiques »), décrites d'avance.
    provider_page_token: technical("Référence de la pièce chez le fournisseur", "Piece reference at the provider"),
    provider_product_id: technical("Identifiant de la pièce chez le fournisseur", "Piece ID at the provider"),
    stores: technical("Boutiques consultées (« Voir les boutiques »)", "Retailers viewed (“View retailers”)"),
    stores_requested_at: technical("Heure de « Voir les boutiques »", "Time of “View retailers”"),
    // Colonne de la migration 0028 (voie C), décrite d'avance : recherche
    // visuelle, boutiques ou vos mots (libellés : MATCH_ORIGIN_LABELS).
    origin: shown("Origine", "Origin"),
    // Colonne de la migration 0031 (boutiques ensuite), décrite d'avance :
    // place dans la réponse de la recherche visuelle avant le tri par vos
    // mots, effacée dès que la recherche dans d'autres boutiques démarre.
    lens_rank: technical("Place dans la réponse de la recherche visuelle (avant le tri par vos mots)", "Place in the visual search answer (before sorting by your words)"),
    // Colonne de la migration 0054 (ordre des boutiques), décrite d'avance :
    // un oui sur la boutique officielle de la marque de la pièce, dans
    // « Cette pièce dans d'autres boutiques » (la seule qui y passe en tête),
    // et, depuis le lot 7 du build 5 (BRAND_SHOP_FIRST_ENABLED), aussi sur une
    // proposition de la recherche visuelle : la section n'est plus nommée.
    brand_shop: technical("Boutique officielle de la marque de la pièce", "Official store of the piece's brand"),
    // Colonne de la migration 0056 (stock affiché), décrite d'avance : en
    // stock (oui) ou épuisée (non) d'après Google, au moment de la recherche.
    in_stock: technical("En stock d'après Google, au moment de la recherche", "In stock according to Google, at the time of the search"),
    // Colonne de la migration 0055 (verdict), décrite d'avance : le palier du
    // titre de l'offre (0 marque et modèle, 1 marque sans le modèle, 2 tout le
    // reste : marque absente du titre, non donnée ou faite de petits mots comme
    // « On », même si le modèle y est : lib/lightSort.ts, verdictTier).
    title_tier: technical("Le titre de l'offre nomme la marque et le modèle de la pièce (0), la marque sans le modèle (1), sinon (2) : marque absente du titre, non donnée ou trop courte pour être reconnue (« Cette pièce dans d'autres boutiques »)", "The offer's title names the piece's brand and model (0), the brand without the model (1), otherwise (2): brand not in the title, not given or too short to be recognised (“This piece at other shops”)"),
  },
  resultFeedback: {
    id: ID,
    user_id: USER_ID,
    match_id: technical("Pièce proposée signalée", "Reported suggested piece"),
    reason: shown("Motif", "Reason"),
    created_at: shown("Signalée le", "Reported on"),
    updated_at: technical("Motif modifié le", "Reason changed on"),
  },
  vaultItems: {
    id: ID,
    user_id: USER_ID,
    product_match_id: technical("Pièce proposée d'origine", "Original suggested piece"),
    affiliate_conversion_id: technical("Achat suivi", "Tracked purchase"),
    title: shown("Nom", "Name"),
    image_url: shown("Image", "Image"),
    category: shown("Catégorie", "Category"),
    verified: shown("Achat vérifié", "Verified purchase"),
    reported: shown("Achat signalé par la boutique", "Purchase reported by the shop"),
    friends_see: shown("Montrée à vos amis", "Shown to your friends"),
    created_at: shown("Ajoutée le", "Added on"),
  },
  wishlistItems: {
    id: ID,
    user_id: USER_ID,
    product_match_id: technical("Pièce proposée d'origine", "Original suggested piece"),
    title: shown("Nom", "Name"),
    image_url: shown("Image", "Image"),
    reference: shown("Référence", "Reference"),
    price_min: shown("Prix", "Price"),
    currency: shown("Devise", "Currency"),
    merchant_name: shown("Marchand", "Retailer"),
    merchant_url: shown("Lien vers la pièce", "Link to the piece"),
    created_at: shown("Ajoutée le", "Added on"),
  },
  posts: {
    id: ID,
    user_id: USER_ID,
    type: shown("Type", "Type"),
    vault_item_id: technical("Pièce de vos achats montrée", "Piece from your purchases shown"),
    wishlist_item_id: technical("Envie montrée", "Wish shown"),
    caption: shown("Légende", "Caption"),
    media_kind: shown("Format", "Format"),
    media_url: shown("Photo ou vidéo", "Photo or video"),
    media_thumb_url: shown("Miniature", "Thumbnail"),
    media_removed_at: shown("Image retirée par la modération le", "Image removed by moderation on"),
    mux_playback_id: technical("Identifiant de lecture vidéo", "Video playback identifier"),
    privacy: shown("Visible par", "Visible to"),
    hidden_at: shown("Masquée par la modération le", "Hidden by moderation on"),
    // Épingles (migration 0049).
    pinned_at: shown("Épinglée le", "Pinned on"),
    created_at: shown("Publiée le", "Posted on"),
  },
  postTaggedPieces: {
    id: ID,
    post_id: technical("Publication", "Post"),
    vault_item_id: shown("Pièce de vos achats", "Piece from your purchases"),
    product_match_id: shown("Pièce d'une de vos recherches", "Piece from one of your searches"),
    position: shown("Position", "Position"),
    created_at: shown("Ajoutée le", "Added on"),
  },
  reactionsGiven: {
    post_id: shown("Sur", "On"),
    created_at: shown("Aimée le", "Liked on"),
  },
  followers: {
    follower_id: shown("Compte", "Account"),
    created_at: shown("Depuis le", "Since"),
  },
  following: {
    followee_id: shown("Compte", "Account"),
    created_at: shown("Depuis le", "Since"),
  },
  blockedAccounts: {
    blocked_id: shown("Compte", "Account"),
    created_at: shown("Bloqué le", "Blocked on"),
  },
  reportsSubmitted: {
    id: ID,
    reporter_id: USER_ID,
    target_type: shown("Signalé", "Reported"),
    target_id: shown("Compte signalé", "Reported account"),
    reason: shown("Motif", "Reason"),
    note: shown("Votre précision", "Your note"),
    created_at: shown("Signalé le", "Reported on"),
    handled_at: shown("Traité le", "Handled on"),
    moderation_action_id: technical("Décision", "Decision"),
  },
  comments: {
    id: ID,
    user_id: USER_ID,
    post_id: shown("Sur", "On"),
    body: shown("Commentaire", "Comment"),
    // Réponses (migration 0046) : le commentaire auquel celui-ci répond.
    parent_id: shown("Réponse à un autre commentaire", "Reply to another comment"),
    hidden_at: shown("Masqué par la modération le", "Hidden by moderation on"),
    created_at: shown("Écrit le", "Written on"),
  },
  notifications: {
    id: ID,
    user_id: USER_ID,
    actor_id: shown("De", "From"),
    type: shown("Notification", "Notification"),
    post_id: technical("Publication", "Post"),
    comment_id: technical("Commentaire", "Comment"),
    moderation_action_id: technical("Décision", "Decision"),
    piece_send_id: technical("Pièce reçue", "Piece received"),
    read_at: shown("Lue le", "Read on"),
    hidden_at: shown("Masquée le", "Hidden on"),
    created_at: shown("Reçue le", "Received on"),
  },
  affiliateClicks: {
    id: ID,
    user_id: USER_ID,
    affiliate_link_id: shown("Pièce ouverte", "Piece opened"),
    clicked_at: shown("Date", "Date"),
    user_agent: shown("Navigateur et appareil", "Browser and device"),
    context: shown("Ouverte depuis", "Opened from"),
  },
  affiliateConversions: {
    id: ID,
    affiliate_click_id: technical("Clic", "Click"),
    external_conversion_id: technical("Référence du marchand", "Retailer reference"),
    amount: shown("Montant", "Amount"),
    currency: shown("Devise", "Currency"),
    commission: shown(`Commission versée à ${BRAND}`, `Commission paid to ${BRAND}`),
    status: shown("État", "Status"),
    confirmed_at: shown("Confirmé le", "Confirmed on"),
    created_at: shown("Enregistré le", "Recorded on"),
  },
  consents: {
    id: ID,
    user_id: USER_ID,
    type: shown("Document ou choix", "Document or choice"),
    granted_at: shown("Accepté le", "Accepted on"),
    revoked_at: shown("Refusé ou retiré le", "Declined or withdrawn on"),
    // Migration 0074 : absente des lignes d'une base qui ne l'a pas.
    choice: shown("Choix", "Choice"),
    document_version: shown("Version du texte", "Text version"),
    created_at: shown("Enregistré le", "Recorded on"),
  },
  dataExportRequests: {
    id: ID,
    user_id: USER_ID,
    status: shown("État", "Status"),
    file_url: technical("Adresse du fichier", "File address"),
    requested_at: shown("Demandé le", "Requested on"),
    completed_at: shown("Prêt le", "Ready on"),
  },
  piecesSent: {
    ...PIECE_SEND_COLUMNS,
    sender_id: USER_ID,
    recipient_id: shown("Envoyée à", "Sent to"),
    created_at: shown("Envoyée le", "Sent on"),
  },
  piecesReceived: {
    ...PIECE_SEND_COLUMNS,
    sender_id: shown("Envoyée par", "Sent by"),
    recipient_id: USER_ID,
    // Jamais écrite dans le fichier lisible : la personne qui a reçu la pièce
    // est la seule à pouvoir la signaler, elle apprendrait la décision prise
    // (version JSON seulement).
    hidden_at: technical("Masquée par la modération le", "Hidden by moderation on"),
    // Même raison : le fichier lisible dit seulement « Image indisponible »,
    // comme l'app (lot 5, partie B).
    image_removed_at: technical("Image retirée par la modération le", "Image removed by moderation on"),
    created_at: shown("Reçue le", "Received on"),
  },
  adminRole: {
    created_at: shown("Rôle d'administration depuis le", "Administrator role since"),
  },
  suspension: {
    created_at: shown("Compte suspendu depuis le", "Account suspended since"),
    moderation_action_id: technical("Décision", "Decision"),
  },
  moderationDecisionsAboutMe: MODERATION_DECISION_COLUMNS,
  moderationDecisionsTaken: MODERATION_DECISION_COLUMNS,
  // Lot messages (migration 0032) : votre côté de chaque conversation…
  conversations: {
    conversation_id: technical("Conversation", "Conversation"),
    other_user_id: technical("Autre membre", "Other member"),
    other_username: shown("Avec", "With"),
    invitation: shown("Invitation", "Invitation"),
    invitation_at: shown("Invitation envoyée ou réponse le", "Invitation sent or answered on"),
    unread: shown("Message non lu", "Unread message"),
    last_read_at: shown("Lue pour la dernière fois le", "Last read on"),
    cleared_at: shown("Messages antérieurs cachés pour vous depuis le", "Earlier messages hidden for you since"),
    last_message_at: shown("Dernier message le", "Last message on"),
    created_at: shown("Commencée le", "Started on"),
  },
  // … et ses messages, envoyés et reçus.
  messages: {
    id: ID,
    conversation_id: technical("Conversation", "Conversation"),
    sender_id: shown("De", "From"),
    body: shown("Message", "Message"),
    ...MESSAGE_WISH_COLUMNS,
    hidden_at: shown("Masqué par la modération le", "Hidden by moderation on"),
    created_at: shown("Envoyé le", "Sent on"),
    // Lot « messages, plus de confort » (migration 0044).
    reply_to_id: shown("En réponse à un autre message", "In reply to another message"),
    post_id: technical("Publication envoyée", "Post sent"),
    shared_post: shown("Publication envoyée dans ce message", "Post sent in this message"),
    deleted_at: shown("Supprimé le", "Deleted on"),
    updated_at: technical("Aimé ou supprimé pour la dernière fois le", "Last liked or deleted on"),
  },
  // … et vos réactions aux messages (« j'aime », migration 0044 ; lot
  // réactions, migration 0060 : laquelle des six ; 0061 : ou l'émoji du « + »).
  messageReactions: {
    message_id: technical("Message", "Message"),
    conversation_id: technical("Conversation", "Conversation"),
    other_user_id: shown("Dans votre conversation avec", "In your conversation with"),
    kind: shown("Réaction", "Reaction"),
    created_at: shown("Réagi le", "Reacted on"),
  },
  // Lot collections (migration 0033) : vos collections…
  collections: {
    id: ID,
    name: shown("Nom", "Name"),
    visibility: shown("Qui la voit", "Who can see it"),
    visibility_changed_at: shown("Visibilité changée le", "Visibility changed on"),
    // Lot modération des collections (migration 0034).
    hidden_at: shown("Masquée par la modération le", "Hidden by moderation on"),
    created_at: shown("Créée le", "Created on"),
    updated_at: shown("Modifiée le", "Updated on"),
  },
  // … et les envies rangées dans chacune.
  collectionItems: {
    id: ID,
    collection_id: technical("Collection", "Collection"),
    wishlist_item_id: technical("Envie rangée", "Saved wish"),
    wishlist_item_title: shown("Envie", "Wish"),
    friends_image_url: shown(`Image montrée à vos amis (copie ${BRAND})`, `Image shown to your friends (${BRAND} copy)`),
    friends_image_thumb_url: shown(`Miniature montrée à vos amis (copie ${BRAND})`, `Thumbnail shown to your friends (${BRAND} copy)`),
    // Lot modération des collections (migration 0034).
    friends_image_removed_at: shown("Image montrée à vos amis retirée par la modération le", "Image shown to your friends removed by moderation on"),
    created_at: shown("Ajoutée le", "Added on"),
  },
  // Lot notifications (migration 0035) : les appareils prévenus des nouveaux
  // messages ; jamais le jeton de l'appareil.
  pushDevices: {
    platform: shown("Appareil", "Device"),
    // Lot alertes prix et stock (migration 0036).
    notify_messages: shown("Prévenu des nouveaux messages", "Notified of new messages"),
    notify_alerts: shown("Prévenu des alertes prix et stock", "Notified of price and stock alerts"),
    // Lot « découverte » (migration 0051) : les quatre sortes d'activité.
    notify_likes: shown("Prévenu des « j'aime »", "Notified of likes"),
    notify_comments: shown("Prévenu des commentaires et réponses", "Notified of comments and replies"),
    notify_follows: shown("Prévenu des abonnés et demandes d'abonnement", "Notified of followers and follow requests"),
    notify_mentions: shown("Prévenu des mentions et identifications", "Notified of mentions and tags"),
    created_at: shown("Notifications activées le", "Notifications turned on on"),
    updated_at: shown("Dernière mise à jour le", "Last updated on"),
  },
  // Lot alertes prix et stock (migration 0036) : la cloche de vos envies…
  wishWatches: {
    wishlist_item_id: technical("Envie", "Wish"),
    wishlist_item_title: shown("Envie", "Wish"),
    notify_price_drop: shown("Prévenir d'une baisse de prix", "Notify me of a price drop"),
    notify_restock: shown("Prévenir d'un retour en stock", "Notify me when back in stock"),
    notify_sold_out: shown("Prévenir quand elle est épuisée", "Notify me when sold out"),
    created_at: shown("Cloche activée le", "Bell turned on on"),
    updated_at: shown("Cloche modifiée le", "Bell changed on"),
    // Nouvelle version des alertes (migration 0041) : le seuil de la baisse de prix.
    target_price: shown("Prévenir si le prix passe sous", "Notify me if the price drops below"),
    target_currency: shown("Devise du seuil", "Threshold currency"),
    target_country: shown("Pays du seuil", "Threshold country"),
    below_target: shown("Prix actuellement sous le seuil", "Price currently below the threshold"),
  },
  // … le suivi de vos envies (jamais d'où vient une observation)…
  wishTracking: {
    wishlist_item_id: technical("Envie", "Wish"),
    wishlist_item_title: shown("Envie", "Wish"),
    ref_price: shown("Prix de référence", "Reference price"),
    ref_currency: shown("Devise du prix de référence", "Reference price currency"),
    ref_set_on: shown("Prix de référence depuis le", "Reference price since"),
    last_price: shown("Dernier prix vu", "Last price seen"),
    last_currency: shown("Devise du dernier prix vu", "Last price seen currency"),
    last_seen_on: shown("Dernière fois vue le", "Last seen on"),
    stock_state: shown("Stock", "Stock"),
    stock_on: shown("Stock connu le", "Stock known on"),
    sold_out_source: shown("Épuisée selon", "Sold out according to"),
    member_country: shown("Pays de vos prix", "Country of your prices"),
    bought_on: shown("Achetée le", "Bought on"),
  },
  // … vos alertes…
  wishAlertEvents: {
    id: ID,
    wishlist_item_id: technical("Envie", "Wish"),
    wishlist_item_title: shown("Envie", "Wish"),
    kind: shown("Alerte", "Alert"),
    old_price: shown("Ancien prix", "Previous price"),
    new_price: shown("Nouveau prix", "New price"),
    currency: shown("Devise", "Currency"),
    status: shown("État", "Status"),
    created_on: shown("Le", "On"),
    // Migration 0041 : le jour d'envoi (aucune heure n'est gardée).
    sent_on: shown("Envoyée le", "Sent on"),
  },
  // … et vos signalements « Plus disponible ».
  stockReports: {
    id: ID,
    match_key_hash: technical("Empreinte de la pièce signalée", "Fingerprint of the reported piece"),
    created_on: shown("Signalée « Plus disponible » le", "Reported “No longer available” on"),
    // Migration 0041.
    country: shown("Pays de la recherche", "Search country"),
    helps_others: shown("Comptait pour les autres membres", "Counted for other members"),
    in_streak: shown("Dans la série en cours", "In the current series"),
  },
  // Essayage virtuel (migration 0042) : statut d'âge et consentement…
  tryonProfile: {
    age_status: shown("Statut d'âge", "Age status"),
    age_checked_at: shown("Âge vérifié le", "Age checked on"),
    consent_version: shown("Version du texte accepté", "Accepted text version"),
    consent_accepted_at: shown("Consentement donné le", "Consent given on"),
    consent_withdrawn_at: shown("Consentement retiré le", "Consent withdrawn on"),
    // Migration 0063 : l'âge demandé, et l'accord propre à la vidéo et au miroir en direct.
    age_minimum: shown("Âge minimum demandé", "Minimum age required"),
    live_consent_version: shown("Version du texte accepté (vidéo et direct)", "Accepted text version (video and live)"),
    live_consent_accepted_at: shown("Consentement donné le (vidéo et direct)", "Consent given on (video and live)"),
    live_consent_withdrawn_at: shown("Consentement retiré le (vidéo et direct)", "Consent withdrawn on (video and live)"),
  },
  // … les essais (jamais une image)…
  tryonEvents: {
    id: ID,
    item_id: technical("Pièce essayée", "Piece tried on"),
    status: shown("Résultat", "Result"),
    credits_used: technical("Crédits du fournisseur", "Provider credits"),
    quota_source: shown("Décompté sur", "Counted against"),
    bonus_grant_id: technical("Essais offerts utilisés", "Free try-ons used"),
    error_code: shown("Raison de l'échec", "Reason for the failure"),
    duration_ms: technical("Durée (millisecondes)", "Duration (milliseconds)"),
    month: technical("Mois du quota", "Quota month"),
    created_at: shown("Essayé le", "Tried on"),
    finished_at: technical("Terminé le", "Finished on"),
    // Migration 0063 : photo, vidéo ou direct, la formule et la période où il compte.
    mode: shown("Type d'essai", "Type of try-on"),
    formula: shown("Formule", "Plan"),
    period_start: technical("Début de la période", "Start of the period"),
    period_end: technical("Fin de la période", "End of the period"),
    max_seconds: technical("Durée réservée (secondes)", "Reserved duration (seconds)"),
    seconds: shown("Durée décomptée (secondes)", "Duration counted (seconds)"),
    live_started_at: technical("Direct commencé le", "Live started on"),
    delivered_at: technical("Vidéo reçue le", "Video received on"),
    unreported: technical("Direct sans fin annoncée", "Live whose end was not reported"),
    offered: technical("Pris sur les essais offerts", "Taken from the free try-ons granted"),
    cost_usd: technical("Coût estimé (dollars)", "Estimated cost (dollars)"),
  },
  // … les essais offerts…
  tryonBonusGrants: {
    id: ID,
    order_ref: shown("Référence de la commande", "Order reference"),
    quantity: shown("Essais offerts", "Free try-ons granted"),
    remaining: shown("Essais restants", "Try-ons remaining"),
    expires_at: shown("Valables jusqu'au", "Valid until"),
    created_at: shown("Offerts le", "Granted on"),
  },
  // … et les signalements d'un résultat.
  tryonReports: {
    id: ID,
    item_id: technical("Pièce essayée", "Piece tried on"),
    reason: shown("Motif", "Reason"),
    comment: shown("Votre précision", "Your note"),
    created_at: shown("Signalé le", "Reported on"),
  },
  // « Avis » (migration 0064) : les essais envoyés à un ami.
  tryonShares: {
    message_id: technical("Message", "Message"),
    recipient_id: shown("Envoyé à", "Sent to"),
    pieces: shown("Pièces essayées", "Pieces tried on"),
    created_at: shown("Envoyé le", "Sent on"),
    expires_at: shown("Image gardée jusqu'au", "Image kept until"),
  },
  // « Avis dans le Fil » (migration 0067) : les essais publiés…
  tryonPosts: {
    post_id: technical("Publication", "Post"),
    pieces: shown("Pièces essayées", "Pieces tried on"),
    vote: shown("Avis demandé", "Opinion asked for"),
    created_at: shown("Publié le", "Posted on"),
  },
  // … et vos réponses à ceux des autres.
  tryonVotes: {
    post_id: shown("Essai publié", "Try-on posted"),
    vote: shown("Question posée", "Question asked"),
    choice: shown("Votre réponse", "Your answer"),
    created_at: shown("Répondu le", "Answered on"),
    updated_at: shown("Réponse changée le", "Answer changed on"),
  },
  // Mémoire collective des vidéos (migrations 0038 et 0039) : vos spots…
  videoSpots: {
    canonical_url: shown("Vidéo", "Video"),
    source: shown("D'où venait l'image", "Where the image came from"),
    moment_seconds: shown("Moment de la vidéo", "Moment in the video"),
    created_at: shown("Associée le", "Linked on"),
    search_id: technical("Recherche associée", "Linked search"),
  },
  // … et vos « C'est bien cette pièce ».
  videoConfirmations: {
    canonical_url: shown("Vidéo", "Video"),
    product: shown("Pièce", "Piece"),
    created_at: shown("Confirmée le", "Confirmed on"),
  },
  // Compte privé (lot « vie sociale », migration 0045).
  followRequestsSent: {
    target_id: shown("Compte", "Account"),
    created_at: shown("Demandé le", "Requested on"),
  },
  followRequestsReceived: {
    requester_id: shown("Compte", "Account"),
    created_at: shown("Reçue le", "Received on"),
  },
  // Commentaires, suite (lot « vie sociale », migration 0046).
  commentReactionsGiven: {
    comment_id: technical("Commentaire", "Comment"),
    created_at: shown("Aimé le", "Liked on"),
  },
  mentionsReceived: {
    comment_id: technical("Commentaire", "Comment"),
    author_id: shown("Par", "By"),
    handle: shown("Pseudo écrit", "Username as written"),
    created_at: shown("Mentionné(e) le", "Mentioned on"),
  },
  mentionsMade: {
    comment_id: technical("Commentaire", "Comment"),
    user_id: shown("Compte mentionné", "Account mentioned"),
    handle: shown("Pseudo écrit", "Username as written"),
    created_at: shown("Écrite le", "Written on"),
  },
  // Plusieurs photos, identifier des personnes (lot « vie sociale », migration 0047).
  postMedia: {
    id: ID,
    post_id: technical("Publication", "Post"),
    position: shown("Place après la première photo", "Place after the first photo"),
    media_url: shown("Photo", "Photo"),
    media_thumb_url: shown("Miniature", "Thumbnail"),
    created_at: shown("Ajoutée le", "Added on"),
  },
  peopleTagsMade: {
    post_id: shown("Sur", "On"),
    user_id: shown("Compte identifié", "Account tagged"),
    created_at: shown("Identifié(e) le", "Tagged on"),
  },
  peopleTagsReceived: {
    post_id: shown("Sur", "On"),
    author_id: shown("Par", "By"),
    created_at: shown("Identifié(e) le", "Tagged on"),
    post_available: shown("Vous pouvez encore voir la publication", "You can still see the post"),
  },
  // Publications enregistrées (lot « vie sociale », migration 0048).
  savedPosts: {
    post_id: technical("Publication", "Post"),
    collection_id: technical("Collection", "Collection"),
    collection_name: shown("Rangée dans", "In"),
    author_id: shown("Publication de", "Post by"),
    post_available: shown("Vous pouvez encore voir la publication", "You can still see the post"),
    created_at: shown("Enregistrée le", "Saved on"),
  },
  // Pages look partagées (lot « page look », migration 0057).
  sharedLooks: {
    id: ID,
    url: shown("Lien de la page", "Page link"),
    content: shown("Ce que montre la page", "What the page shows"),
    image_url: shown(`Copie de l'image faite par ${BRAND}`, `Copy of the image made by ${BRAND}`),
    created_at: shown("Créée le", "Created on"),
    expires_at: shown("Disparaît le", "Disappears on"),
  },
  // Quotas par membre (migration 0053) : vos droits d'abonnement…
  memberEntitlements: {
    entitlement: shown("Abonnement", "Subscription"),
    expires_at: shown("Jusqu'au", "Until"),
    source: technical("Information reçue de", "Information received from"),
    updated_at: technical("Mis à jour le", "Updated on"),
  },
  // … et vos compteurs du mois.
  monthlyQuota: {
    month: shown("Mois", "Month"),
    searches_counted: shown("Recherches comptées ce mois-ci", "Searches counted this month"),
    tryon_free_used: shown("Essais du mois utilisés", "Monthly try-ons used"),
    tryon_bonus_remaining: shown("Essais offerts restants", "Free try-ons remaining"),
  },
  // Les trois formules (migration 0063) : vos périodes d'abonnement Apple…
  applePeriods: {
    entitlement: shown("Abonnement", "Subscription"),
    started_at: shown("Période commencée le", "Period started on"),
    ends_at: shown("Jusqu'au", "Until"),
    revoked_at: shown("Remboursée ou retirée le", "Refunded or withdrawn on"),
    will_renew: shown("Se renouvelle automatiquement", "Renews automatically"),
    renews_as: shown("Formule du prochain renouvellement", "Plan at the next renewal"),
    renewal_signed_at: technical("Renouvellement confirmé par Apple le", "Renewal confirmed by Apple on"),
    used_searches: technical("Recherches déjà utilisées par un compte supprimé", "Searches already used by a deleted account"),
    used_photos: technical("Essais photo déjà utilisés par un compte supprimé", "Photo try-ons already used by a deleted account"),
    used_videos: technical("Essais vidéo déjà utilisés par un compte supprimé", "Video try-ons already used by a deleted account"),
    used_live_seconds: technical("Miroir déjà utilisé par un compte supprimé (secondes)", "Live mirror already used by a deleted account (seconds)"),
    product_id: technical("Produit de l'App Store", "App Store product"),
    environment: technical("Environnement de l'App Store", "App Store environment"),
    signed_at: technical("Confirmé par Apple le", "Confirmed by Apple on"),
    updated_at: technical("Mis à jour le", "Updated on"),
  },
  // … vos bonus d'achat…
  purchaseBonuses: {
    id: ID,
    network: technical("Réseau d'affiliation", "Affiliate network"),
    order_ref: shown("Référence de la commande", "Order reference"),
    searches: shown("Recherches ajoutées", "Searches added"),
    photos: shown("Essais photo ajoutés", "Photo try-ons added"),
    granted_at: shown("Ajouté le", "Added on"),
  },
  // … ce que vous avez consommé, période par période…
  memberUsage: {
    period_start: shown("Du", "From"),
    period_end: shown("Au", "To"),
    formula: shown("Formule", "Plan"),
    searches: shown("Recherches", "Searches"),
    search_calls: technical("Appels au fournisseur des recherches", "Calls to the search provider"),
    photos: shown("Essais photo", "Photo try-ons"),
    videos: shown("Essais vidéo", "Video try-ons"),
    live_seconds: shown("Miroir en direct (secondes)", "Live mirror (seconds)"),
    tryon_cost_usd: technical("Coût estimé des essais (dollars)", "Estimated try-on cost (dollars)"),
    updated_at: technical("Mis à jour le", "Updated on"),
  },
  // … et les mois où vos liens portaient une référence.
  rewardRefs: {
    month: shown("Mois", "Month"),
    created_at: shown("Créée le", "Created on"),
  },
  // … et les achats qu'une boutique partenaire a signalés (migration 0068).
  reportedPurchases: {
    id: technical("Numéro", "Number"),
    network: technical("Réseau", "Network"),
    order_ref: technical("Empreinte de la commande", "Order fingerprint"),
    product_match_id: technical("Proposition", "Suggestion"),
    vault_item_id: technical("Pièce de Mes achats", "Piece in My purchases"),
    proves: technical("Montant qui correspond à la pièce", "Amount matching the piece"),
    accepted: technical("Acceptée par la boutique", "Accepted by the shop"),
    state: shown("État", "Status"),
    reported_at: shown("Signalé le", "Reported on"),
  },
  // Photos masquées ou retirées par la modération (migration 0069).
  moderatedPhotos: {
    id: technical("Numéro", "Number"),
    url: technical("Adresse d'avant", "Former address"),
    reason: shown("Pourquoi", "Why"),
    state: technical("Rangement", "Storage"),
    temporary_link: shown("Photo", "Photo"),
    purge_after: shown("Effacée après le", "Deleted after"),
    created_at: shown("Rangée le", "Put away on"),
  },
  // Messages à l'équipe (migration 0078).
  supportThreads: {
    id: ID,
    number: shown("Numéro", "Number"),
    topic: shown("Sujet", "Subject"),
    language: technical("Langue de l'app", "App language"),
    state: shown("État", "Status"),
    created_at: shown("Commencée le", "Started on"),
    last_at: technical("Dernier échange", "Last exchange"),
    waiting_since: technical("Attend une réponse depuis", "Waiting for a reply since"),
    closed_at: technical("Terminée le", "Closed on"),
    due_at: shown("Réponse due avant le", "Reply due by"),
    app_version: shown("Version de l'app jointe", "Attached app version"),
    device: shown("Appareil joint", "Attached device"),
    screen: shown("Écrans joints", "Attached screens"),
    error_code: shown("Erreur jointe", "Attached error"),
    error_at: shown("Heure de l'erreur", "Time of the error"),
  },
  supportMessages: {
    id: ID,
    thread_id: technical("Conversation", "Conversation"),
    from_team: technical("Écrit par l'équipe", "Written by the team"),
    body: shown("Texte", "Text"),
    at: shown("Date", "Date"),
    read_at: shown("Lue le", "Read on"),
  },
  // Le pays du compte, et les numéros de vos essais chez le prestataire (migration 0073).
  memberCountry: {
    country: shown("Dernier pays connu", "Last known country"),
    seen_on: technical("Vu le", "Seen on"),
  },
  tryonProviderJobs: {
    job: shown("Numéro", "Number"),
    provider: technical("Prestataire", "Provider"),
    created_at: shown("Date", "Date"),
  },
  // Statistiques sur les pièces (migration 0066).
  usageEvents: {
    kind: shown("Action", "Action"),
    day: shown("Jour", "Day"),
    piece_name: shown("Pièce", "Piece"),
    brand: shown("Marque", "Brand"),
    category: shown("Catégorie", "Category"),
    price: shown("Prix", "Price"),
    currency: shown("Devise", "Currency"),
    country: shown("Pays", "Country"),
    source: shown("Achat signalé par", "Purchase reported by"),
  },
} as const satisfies Record<ExportDataKey, Record<string, ExportColumn>>;

export type ExportColumnName<K extends ExportDataKey> = keyof (typeof EXPORT_COLUMNS)[K] & string;

/** Sections du fichier lisible, dans l'ordre, avec les clés de l'export
 * qu'elles présentent (chaque clé dans une seule section). */
export const EXPORT_SECTIONS = {
  account: {
    title: { fr: "Votre compte et votre profil", en: "Your account and profile" },
    intro: {
      fr: "Les informations de votre compte, ce que les autres membres voient sur votre profil, votre abonnement s'il y en a un, et vos compteurs du mois.",
      en: "Your account details, what other members see on your profile, your subscription if you have one, and your counters for the month.",
    },
    keys: ["account", "profile", "memberEntitlements", "monthlyQuota", "applePeriods", "memberUsage", "purchaseBonuses", "rewardRefs", "reportedPurchases", "memberCountry"],
  },
  searches: {
    title: { fr: "Vos recherches", en: "Your searches" },
    intro: {
      fr: `Chaque recherche faite à partir d'une vidéo, d'un lien ou d'une photo, avec les pièces que ${BRAND} vous a proposées.`,
      en: `Every search made from a video, a link or a photo, with the pieces ${BRAND} suggested to you.`,
    },
    keys: ["productSearches", "productMatches", "resultFeedback"],
  },
  wishlist: {
    title: { fr: "Vos Envies", en: "Your Wishlist" },
    intro: {
      fr: "Les pièces que vous avez gardées pour plus tard. Vos Envies sont privées, sauf celles que vous rangez dans une collection montrée à vos amis.",
      en: "The pieces you saved for later. Your Wishlist is private, except the wishes you put in a collection shown to your friends.",
    },
    keys: ["wishlistItems"],
  },
  collections: {
    title: { fr: "Vos collections", en: "Your collections" },
    intro: {
      fr: "Les collections où vous rangez vos Envies, et qui peut les voir : vous seul, ou vos amis (les membres que vous suivez et qui vous suivent).",
      en: "The collections where you sort your Wishlist, and who can see them: you alone, or your friends (members you follow who follow you back).",
    },
    keys: ["collections", "collectionItems"],
  },
  videos: {
    title: { fr: "Vos vidéos spottées", en: "Your spotted videos" },
    intro: {
      fr: `Les vidéos TikTok et Instagram auxquelles une de vos recherches a été associée, et les pièces dont vous avez dit « C'est bien cette pièce ». Les pièces trouvées sont ajoutées, sans votre nom, aux pièces repérées de chaque vidéo ; ${BRAND} ne garde aucune image de ces vidéos.`,
      en: `The TikTok and Instagram videos one of your searches was linked to, and the pieces you marked “That's the piece”. The pieces found are added, without your name, to the pieces spotted in each video; ${BRAND} keeps no image from these videos.`,
    },
    keys: ["videoSpots", "videoConfirmations"],
  },
  alerts: {
    title: { fr: "Vos alertes prix et stock", en: "Your price and stock alerts" },
    intro: {
      fr: `Les envies dont vous suivez le prix ou le stock (la cloche), ce que ${BRAND} sait de leur dernier prix et de leur stock, les alertes préparées pour vous, et les pièces que vous avez signalées « Plus disponible ». Les dates sont au jour près ; qui a cherché, acheté ou signalé une pièce n'est jamais gardé.`,
      en: `The wishes whose price or stock you follow (the bell), what ${BRAND} knows about their last price and stock, the alerts prepared for you, and the pieces you reported as no longer available. Dates are to the day; who searched for, bought or reported a piece is never kept.`,
    },
    keys: ["wishWatches", "wishTracking", "wishAlertEvents", "stockReports"],
  },
  // « Vault » devient « Mes achats » (décision du fondateur du 16 décembre 2026). « Il est privé » n'est plus écrit :
  // depuis les étagères des amis (0058), vos amis voient vos achats si vous le laissez activé.
  vault: {
    title: { fr: "Vos achats", en: "Your purchases" },
    intro: {
      fr: "Les pièces que vous possédez, rangées dans « Mes achats ».",
      en: "The pieces you own, kept in “My purchases”.",
    },
    keys: ["vaultItems"],
  },
  tryon: {
    title: { fr: "Votre essayage virtuel", en: "Your virtual try-on" },
    intro: {
      fr: `Votre statut d'âge et votre consentement pour l'essayage virtuel, vos essais, vos essais offerts, ce que vous avez envoyé à un ami ou publié, vos réponses aux essais des autres et vos signalements. Vos photos ne sont pas conservées par ${BRAND}. L'image d'un essai non plus, sauf si vous l'avez envoyée à un ami (elle est alors gardée 30 jours au plus, et se voit dans votre conversation) ou publiée dans votre Fil (elle est gardée tant que la publication existe, et se voit dans vos publications). Votre date de naissance n'est jamais gardée, seulement « majeur » ou « mineur ».`,
      en: `Your age status and consent for virtual try-on, your try-ons, your free try-ons, what you sent to a friend or posted, your answers to other members' try-ons and your reports. ${BRAND} doesn't keep your photos. It doesn't keep the image of a try-on either, unless you sent it to a friend (it is then kept for up to 30 days, and you can see it in your conversation) or posted it to your feed (it is kept as long as the post exists, and you can see it in your posts). Your date of birth is never kept, only "adult" or "minor".`,
    },
    keys: ["tryonProfile", "tryonEvents", "tryonBonusGrants", "tryonShares", "tryonPosts", "tryonVotes", "tryonReports", "tryonProviderJobs"],
  },
  posts: {
    title: { fr: "Vos publications", en: "Your posts" },
    intro: {
      fr: "Ce que vous avez publié sur votre profil, et qui peut le voir.",
      en: "What you posted on your profile, and who can see it.",
    },
    keys: ["posts", "postTaggedPieces", "postMedia"],
  },
  comments: {
    title: { fr: "Vos commentaires", en: "Your comments" },
    intro: { fr: "Les commentaires que vous avez écrits sous des publications.", en: "The comments you wrote under posts." },
    keys: ["comments"],
  },
  likes: {
    title: { fr: "Vos « j'aime »", en: "Your likes" },
    intro: { fr: "Les publications et les commentaires que vous avez aimés.", en: "The posts and comments you liked." },
    keys: ["reactionsGiven", "commentReactionsGiven"],
  },
  mentions: {
    title: { fr: "Mentions", en: "Mentions" },
    intro: {
      fr: "Les mentions « @pseudo » dans les commentaires : celles où d'autres membres vous mentionnent, et celles que vous avez écrites. Une mention retirée par le membre mentionné, ou effacée par un blocage, n'est plus conservée.",
      en: "The “@username” mentions in comments: the ones where other members mention you, and the ones you wrote. A mention removed by the mentioned member, or erased by a block, is no longer kept.",
    },
    keys: ["mentionsReceived", "mentionsMade"],
  },
  peopleTags: {
    title: { fr: "Personnes identifiées", en: "Tagged people" },
    intro: {
      fr: "Les membres que vous avez identifiés sur vos publications, et les publications des autres où l'on vous a identifié(e). Une identification retirée, ou perdue avec l'accès à la publication (ou par un blocage), n'est plus conservée.",
      en: "The members you tagged in your posts, and other members' posts you are tagged in. A tag that was removed, or lost along with access to the post (or through a block), is no longer kept.",
    },
    keys: ["peopleTagsMade", "peopleTagsReceived"],
  },
  savedPosts: {
    title: { fr: "Publications enregistrées", en: "Saved posts" },
    intro: {
      fr: "Les publications que vous avez enregistrées pour les retrouver, et la collection où vous les avez rangées. Elles ne sont visibles que par vous : ni leur auteur ni vos amis ne les voient. Une publication que vous ne pouvez plus voir est indiquée « une publication indisponible », sans son auteur.",
      en: "The posts you saved to find them again, and the collection you added them to. Only you can see them: neither their author nor your friends can. A post you can no longer see is shown as “an unavailable post”, without its author.",
    },
    keys: ["savedPosts"],
  },
  sharedLooks: {
    title: { fr: "Vos pages look partagées", en: "Your shared look pages" },
    intro: {
      fr: `Les pages que vous avez créées avec « Partager le look » : toute personne qui a le lien peut les voir, même sans compte. Elles montrent le nom de la pièce, les boutiques, les prix et le stock vus le jour de la recherche, et une copie de l'image faite par ${BRAND} ; jamais votre photo, votre nom, vos mots ni le lien d'une vidéo. Une page disparaît 30 jours après sa création, ou dès que vous arrêtez le partage.`,
      en: `The pages you created with “Share the look”: anyone with the link can see them, even without an account. They show the piece's name, the shops, the prices and stock seen on the day of the search, and a copy of the image made by ${BRAND}; never your photo, your name, your words or a video link. A page disappears 30 days after it is created, or as soon as you stop sharing it.`,
    },
    keys: ["sharedLooks"],
  },
  following: {
    title: { fr: "Comptes que vous suivez", en: "Accounts you follow" },
    intro: { fr: "Les comptes dont vous suivez les publications.", en: "The accounts whose posts you follow." },
    keys: ["following"],
  },
  followers: {
    title: { fr: "Vos abonnés", en: "Your followers" },
    intro: { fr: "Les comptes qui suivent vos publications.", en: "The accounts that follow your posts." },
    keys: ["followers"],
  },
  followRequests: {
    title: { fr: "Demandes d'abonnement", en: "Follow requests" },
    intro: {
      fr: "Les demandes d'abonnement encore en attente : celles que vous avez envoyées à un compte privé, et celles que vous avez reçues. Une demande acceptée, refusée ou annulée n'est plus conservée.",
      en: "The follow requests still pending: the ones you sent to a private account, and the ones you received. A request that was accepted, declined or cancelled is no longer kept.",
    },
    keys: ["followRequestsSent", "followRequestsReceived"],
  },
  blocked: {
    title: { fr: "Comptes bloqués", en: "Blocked accounts" },
    intro: {
      fr: "Les comptes que vous avez bloqués : ils ne voient plus votre profil et ne peuvent plus interagir avec vous.",
      en: "The accounts you blocked: they no longer see your profile and can no longer interact with you.",
    },
    keys: ["blockedAccounts"],
  },
  piecesSent: {
    title: { fr: "Pièces envoyées", en: "Pieces sent" },
    intro: {
      fr: `Les pièces de vos Envies que vous avez envoyées à une personne sur ${BRAND}.`,
      en: `The pieces from your Wishlist that you sent to someone on ${BRAND}.`,
    },
    keys: ["piecesSent"],
  },
  piecesReceived: {
    title: { fr: "Pièces reçues", en: "Pieces received" },
    intro: { fr: "Les pièces que d'autres membres vous ont envoyées.", en: "The pieces other members sent you." },
    keys: ["piecesReceived"],
  },
  messages: {
    title: { fr: "Vos messages", en: "Your messages" },
    intro: {
      fr: "Vos conversations privées avec d'autres membres : les messages que vous avez envoyés et ceux que vous avez reçus, et vos réactions aux messages. Un message supprimé par l'autre membre n'a plus de contenu ici.",
      en: "Your private conversations with other members: the messages you sent and the ones you received, and your reactions to messages. A message deleted by the other member no longer has any content here.",
    },
    keys: ["conversations", "messages", "messageReactions", "supportThreads", "supportMessages"],
  },
  devices: {
    title: { fr: "Vos appareils pour les notifications", en: "Your devices for notifications" },
    intro: {
      fr: `Les téléphones sur lesquels une notification vous prévient d'un nouveau message, d'une alerte ou d'une activité (« j'aime », commentaire, abonné, mention), selon ce que vous avez allumé sur chacun. Pour chacun, ${BRAND} garde une adresse technique, donnée par Apple et Expo pour vous envoyer ces notifications ; elle n'est pas recopiée ici.`,
      en: `The phones on which a notification tells you about a new message, an alert or some activity (like, comment, follower, mention), depending on what you turned on for each one. For each one, ${BRAND} keeps a technical address, given by Apple and Expo to send you these notifications; it isn't copied here.`,
    },
    keys: ["pushDevices"],
  },
  notifications: {
    title: { fr: "Vos notifications", en: "Your notifications" },
    intro: { fr: "Les notifications de l'onglet Activité de l'app.", en: "The notifications from the app's Activity tab." },
    keys: ["notifications"],
  },
  clicks: {
    title: { fr: "Vos clics vers les marchands", en: "Your clicks to retailers" },
    intro: {
      fr: `Les sites de marchands que vous avez ouverts depuis ${BRAND} et que nous avons gardés : la pièce et la date. Les plus anciens disent aussi l'endroit de l'app et le navigateur utilisé ; nous n'enregistrons plus ni l'un ni l'autre.`,
      en: `The retailers' sites you opened from ${BRAND} that we kept: the piece and the date. The oldest ones also say where in the app and the browser used; we no longer record either.`,
    },
    keys: ["affiliateClicks", "affiliateConversions"],
  },
  reports: {
    title: { fr: "Vos signalements", en: "Your reports" },
    intro: {
      fr: "Les comptes et les contenus que vous avez signalés. Vous voyez si chaque signalement a été traité ; la décision prise ne vous est pas communiquée.",
      en: "The accounts and content you reported. You can see whether each report was handled; the decision itself is not shared with you.",
    },
    keys: ["reportsSubmitted"],
  },
  consents: {
    title: { fr: "Vos consentements", en: "Your consents" },
    intro: {
      fr: "Chaque accord, refus ou retrait que vous avez donné, avec la version du texte concerné.",
      en: "Every agreement, refusal or withdrawal you gave, with the version of the text concerned.",
    },
    // Les statistiques sur les pièces n'existent que par votre accord : montrées ici, s'il y en a.
    keys: ["consents", "usageEvents"],
  },
  moderation: {
    title: { fr: "Modération", en: "Moderation" },
    intro: {
      fr: "Un éventuel rôle d'administration, une suspension en cours, et les décisions de modération liées à votre compte.",
      en: "Any administrator role, any current suspension, and the moderation decisions linked to your account.",
    },
    keys: ["adminRole", "suspension", "moderationDecisionsAboutMe", "moderationDecisionsTaken", "moderatedPhotos"],
  },
  exports: {
    title: { fr: "Vos exports précédents", en: "Your previous exports" },
    intro: { fr: "Les fois où vous avez demandé une copie de vos données.", en: "The times you asked for a copy of your data." },
    keys: ["dataExportRequests"],
  },
} as const satisfies Record<string, { title: Bilingual; intro: Bilingual; keys: readonly ExportDataKey[] }>;

export type ExportSectionId = keyof typeof EXPORT_SECTIONS;

// ---- Valeurs (libellés typés sur les constantes partagées) ----

export const PRIVACY_LABELS: Record<PrivacyLevel, Bilingual> = {
  public: { fr: "Tout le monde (public)", en: "Everyone (public)" },
  followers: { fr: "Vos abonnés", en: "Your followers" },
  private: { fr: "Vous uniquement (privé)", en: "Only you (private)" },
};

export const PIECE_SENDS_FROM_LABELS: Record<PieceSendsFrom, Bilingual> = {
  following: { fr: "Les comptes que vous suivez", en: "Accounts you follow" },
  everyone: { fr: "Tout le monde", en: "Everyone" },
  nobody: { fr: "Personne", en: "Nobody" },
};

/** « Qui peut me mentionner » (migration 0046). */
export const MENTIONS_FROM_LABELS: Record<MentionsFrom, Bilingual> = {
  everyone: { fr: "Tout le monde", en: "Everyone" },
  following: { fr: "Les comptes que vous suivez", en: "Accounts you follow" },
  nobody: { fr: "Personne", en: "No one" },
};

/** « Qui peut m'écrire » (lot messages) : vos amis peuvent toujours vous écrire. */
export const MESSAGES_FROM_LABELS: Record<MessagesFrom, Bilingual> = {
  following: { fr: "Vos amis et les comptes que vous suivez", en: "Your friends and accounts you follow" },
  everyone: { fr: "Tout le monde (sous forme d'invitation)", en: "Everyone (as an invitation)" },
  nobody: { fr: "Seulement vos amis", en: "Only your friends" },
};

/** Qui voit une collection (lot collections). */
export const COLLECTION_VISIBILITY_LABELS: Record<CollectionVisibility, Bilingual> = {
  private: { fr: "Vous seul (privée)", en: "You alone (private)" },
  friends: { fr: "Vos amis", en: "Your friends" },
};

/** Sorte d'une alerte (lot alertes prix et stock). */
export const WISH_ALERT_KIND_LABELS: Record<WishAlertKind, Bilingual> = {
  price_drop: { fr: "Baisse de prix", en: "Price drop" },
  restock: { fr: "De retour en stock", en: "Back in stock" },
  sold_out: { fr: "Épuisée", en: "Sold out" },
};

/** État d'une alerte (lot alertes prix et stock). */
export const WISH_ALERT_STATUS_LABELS: Record<WishAlertStatus, Bilingual> = {
  pending: { fr: "En attente d'envoi", en: "Waiting to be sent" },
  sent: { fr: "Envoyée", en: "Sent" },
  expired: { fr: "Jamais envoyée (expirée)", en: "Never sent (expired)" },
  stale: { fr: "Jamais envoyée (plus d'actualité)", en: "Never sent (no longer accurate)" },
  limited: { fr: "Jamais envoyée (trop d'alertes)", en: "Never sent (too many alerts)" },
  disabled: { fr: "Jamais envoyée (alertes coupées)", en: "Never sent (alerts turned off)" },
};

/** Dernier état de stock connu (lot alertes prix et stock). */
export const STOCK_STATE_LABELS: Record<StockState, Bilingual> = {
  unknown: { fr: "Inconnu", en: "Unknown" },
  in_stock: { fr: "Disponible", en: "Available" },
  sold_out: { fr: "Épuisée", en: "Sold out" },
};

/** D'où vient un « épuisée » (0040 ; « vous », 0041 : votre signalement,
 * pas encore confirmé par trois membres). */
export const SOLD_OUT_SOURCE_LABELS: Record<"shop" | "members" | "reported", Bilingual> = {
  shop: { fr: "la boutique", en: "the shop" },
  members: { fr: "des membres", en: "members" },
  reported: { fr: "vous", en: "you" },
};

/** Statut d'âge de l'essayage virtuel (jamais la date de naissance). */
export const TRYON_AGE_STATUS_LABELS: Record<"adult" | "minor", Bilingual> = {
  adult: { fr: "Majeur (18 ans ou plus)", en: "Adult (18 or older)" },
  minor: { fr: "Mineur (moins de 18 ans)", en: "Minor (under 18)" },
};

/** Résultat d'un essai : seul un essai réussi est décompté. */
export const TRYON_EVENT_STATUS_LABELS: Record<"pending" | "succeeded" | "failed", Bilingual> = {
  pending: { fr: "En cours", en: "In progress" },
  succeeded: { fr: "Réussi", en: "Succeeded" },
  failed: { fr: "Échoué (non décompté)", en: "Failed (not counted)" },
};

/** D'où vient un essai réussi. */
/** Droits d'abonnement (migration 0053). */
export const ENTITLEMENT_LABELS: Record<"video" | "miroir", Bilingual> = {
  video: { fr: `${BRAND} Vidéo`, en: `${BRAND} Video` },
  miroir: { fr: `${BRAND} Miroir`, en: `${BRAND} Miroir` },
};

/** Formule d'une période ou d'un essai (migration 0063). */
export const FORMULA_LABELS: Record<FormulaName, Bilingual> = {
  gratuit: { fr: "Compte gratuit", en: "Free account" },
  ...ENTITLEMENT_LABELS,
};

/** Où en est un achat signalé par une boutique (migration 0068). */
export const SUPPORT_TOPIC_LABELS: Record<SupportTopic, Bilingual> = {
  problem: { fr: "Un problème", en: "A problem" },
  wrong_result: { fr: "Un résultat faux", en: "A wrong result" },
  subscription: { fr: "Mon abonnement", en: "My subscription" },
  decision: { fr: "Une décision sur mon compte", en: "A decision about my account" },
  data: { fr: "Mes données", en: "My data" },
  idea: { fr: "Une idée", en: "An idea" },
};

export const SUPPORT_STATE_LABELS: Record<"waiting" | "answered" | "closed", Bilingual> = {
  waiting: { fr: "Attend notre réponse", en: "Waiting for our reply" },
  answered: { fr: "Nous avons répondu", en: "We replied" },
  closed: { fr: "Terminée", en: "Closed" },
};

export const REPORTED_PURCHASE_LABELS: Record<"ready" | "to_confirm" | "added" | "dismissed" | "returned", Bilingual> = {
  ready: { fr: "Attend votre prochaine visite", en: "Waiting for your next visit" },
  to_confirm: { fr: "Attend votre réponse", en: "Waiting for your answer" },
  added: { fr: "Dans vos achats", en: "In your purchases" },
  dismissed: { fr: "Écarté par vous", en: "Dismissed by you" },
  returned: { fr: "Annulé ou retourné", en: "Cancelled or returned" },
};

/** Pourquoi une photo a quitté son adresse publique (migration 0069). */
export const MODERATED_PHOTO_LABELS: Record<"hidden" | "removed", Bilingual> = {
  hidden: { fr: "Photo masquée", en: "Hidden photo" },
  removed: { fr: "Photo retirée", en: "Removed photo" },
};

/** Type d'un essai (migration 0063). */
export const TRYON_MODE_LABELS: Record<"photo" | "video" | "direct", Bilingual> = {
  photo: { fr: "Photo", en: "Photo" },
  video: { fr: "Vidéo", en: "Video" },
  direct: { fr: "Miroir en direct", en: "Live mirror" },
};

export const TRYON_QUOTA_SOURCE_LABELS: Record<"free" | "bonus", Bilingual> = {
  free: { fr: "Essais gratuits du mois", en: "Free try-ons for the month" },
  bonus: { fr: "Essais offerts", en: "Free try-ons granted" },
};

/** Statistiques sur les pièces (migration 0066) : ce que vous avez fait… */
export const USAGE_KIND_LABELS: Record<UsageKind, Bilingual> = {
  recherche: { fr: "Recherche", en: "Search" },
  clic_boutique: { fr: "Boutique ouverte", en: "Shop opened" },
  envie_ajoutee: { fr: "Ajoutée aux Envies", en: "Added to your Wishlist" },
  envie_retiree: { fr: "Retirée des Envies", en: "Removed from your Wishlist" },
  achat: { fr: "Achetée", en: "Bought" },
};

/** … sur une pièce de quelle catégorie (USAGE_CATEGORIES, lib/usageStats/pieceFacts.ts ; un test vérifie qu'aucune ne manque)… */
export const USAGE_CATEGORY_LABELS: Readonly<Record<string, Bilingual>> = Object.fromEntries(
  Object.entries({
    "Pantalons et jeans": "Trousers and jeans",
    "Vestes et manteaux": "Jackets and coats",
    Robes: "Dresses",
    Jupes: "Skirts",
    Shorts: "Shorts",
    Chemises: "Shirts",
    "T-shirts et hauts": "T-shirts and tops",
    "Pulls et sweats": "Jumpers and sweatshirts",
    Combinaisons: "Jumpsuits",
    "Costumes et tailleurs": "Suits",
    "Maillots de bain": "Swimwear",
    Survêtements: "Tracksuits",
    Pyjamas: "Pyjamas",
    Chaussures: "Shoes",
    Sacs: "Bags",
    "Petite maroquinerie": "Small leather goods",
    Bagages: "Luggage",
    Ceintures: "Belts",
    "Écharpes et foulards": "Scarves",
    "Chapeaux, casquettes et bonnets": "Hats and caps",
    Lunettes: "Glasses",
    Montres: "Watches",
    Bijoux: "Jewellery",
    Gants: "Gloves",
    "Chaussettes et collants": "Socks and tights",
  }).map(([fr, en]) => [fr, { fr, en }])
);

/** … et qui a signalé un achat. */
export const USAGE_SOURCE_LABELS: Record<"membre" | "reseau", Bilingual> = {
  membre: { fr: "Vous", en: "You" },
  reseau: { fr: "La boutique", en: "The shop" },
};

/** Motifs d'un signalement de résultat. */
export const TRYON_REPORT_REASON_LABELS: Record<TryonReportReason, Bilingual> = {
  inappropriate: { fr: "Image inappropriée", en: "Inappropriate image" },
  wrong_piece: { fr: "Ce n'est pas la bonne pièce", en: "Not the right piece" },
  poor_quality: { fr: "Mauvaise qualité", en: "Poor quality" },
  other: { fr: "Autre", en: "Other" },
};

/** L'avis demandé sous un essai publié (migration 0067). */
export const TRYON_VOTE_LABELS: Record<PostTryonVoteKind, Bilingual> = {
  yes_no: { fr: "« Oui » ou « Non »", en: "“Yes” or “No”" },
  which: { fr: "Laquelle des pièces", en: "Which of the pieces" },
};

const TRYON_TECHNICAL_FAILURE: Bilingual = { fr: "Incident technique", en: "Technical problem" };
const TRYON_SERVICE_UNAVAILABLE: Bilingual = { fr: "Service momentanément indisponible", en: "Service temporarily unavailable" };
const TRYON_SERVICE_BUSY: Bilingual = { fr: "Service très demandé", en: "Service very busy" };

/** Raison d'un essai échoué (codes de lib/tryon/failures.ts ; « not_started »
 * est écrit par la base elle-même, migration 0063). */
export const TRYON_FAILURE_LABELS: Record<TryonFailureCode | "not_started", Bilingual> = {
  pose_not_detected: { fr: "Silhouette non reconnue sur la photo", en: "Figure not detected in the photo" },
  moderation_blocked: { fr: "Refusé par la modération", en: "Blocked by moderation" },
  image_load: { fr: "Image de la pièce illisible", en: "Piece image unreadable" },
  invalid_input: { fr: "Images refusées par le fournisseur", en: "Images refused by the provider" },
  bad_request: TRYON_TECHNICAL_FAILURE,
  unauthorized: TRYON_SERVICE_UNAVAILABLE,
  not_found: TRYON_TECHNICAL_FAILURE,
  rate_limited: TRYON_SERVICE_BUSY,
  out_of_credits: TRYON_SERVICE_UNAVAILABLE,
  unavailable: TRYON_SERVICE_UNAVAILABLE,
  timeout: { fr: "Trop long : interrompu", en: "Took too long: stopped" },
  invalid_response: TRYON_TECHNICAL_FAILURE,
  expired: { fr: "Interrompu", en: "Interrupted" },
  low_credits: TRYON_SERVICE_UNAVAILABLE,
  balance_unreadable: TRYON_SERVICE_UNAVAILABLE,
  photo_invalid: { fr: "Photo illisible ou d'un format refusé", en: "Photo unreadable or in a refused format" },
  server_busy: TRYON_SERVICE_BUSY,
  garment_unavailable: { fr: "Image de la pièce introuvable", en: "Piece image not found" },
  result_unreadable: TRYON_TECHNICAL_FAILURE,
  internal: TRYON_TECHNICAL_FAILURE,
  job_failed: TRYON_TECHNICAL_FAILURE,
  job_lost: TRYON_TECHNICAL_FAILURE,
  token_failed: TRYON_SERVICE_UNAVAILABLE,
  not_started: { fr: "Direct jamais commencé", en: "Live session never started" },
};

/** D'où venait l'image d'un spot (mémoire des vidéos). */
export const VIDEO_SPOT_SOURCE_LABELS: Record<VideoSpotSource, Bilingual> = {
  tiktok_player: { fr: "Image du lecteur TikTok", en: "Image from the TikTok player" },
  instagram_player: { fr: "Image du lecteur Instagram", en: "Image from the Instagram player" },
  share: { fr: `Image partagée avec ${BRAND}`, en: `Image shared with ${BRAND}` },
  visual_intelligence: { fr: "Recherche d'image de l'iPhone", en: "iPhone image lookup" },
  app: { fr: "Image choisie dans l'app", en: "Image chosen in the app" },
  web: { fr: "Image choisie sur le site", en: "Image chosen on the website" },
};

/** Système d'un appareil des notifications (lot notifications). */
export const PUSH_PLATFORM_LABELS: Record<PushPlatform, Bilingual> = {
  ios: { fr: "iPhone", en: "iPhone" },
  android: { fr: "Téléphone Android", en: "Android phone" },
};

/** Votre réaction à un message (lot réactions, migration 0060) : des mots,
 * jamais l'émoji, que l'app peut dessiner à sa façon. Un autre émoji, choisi
 * avec le « + » (migration 0061), n'est pas ici : l'export le montre tel quel. */
export const MESSAGE_REACTION_LABELS: Record<MessageReactionKind, Bilingual> = {
  heart: { fr: "J'aime (cœur)", en: "Like (heart)" },
  laugh: { fr: "Rire", en: "Laugh" },
  wow: { fr: "Étonnement", en: "Wow" },
  sad: { fr: "Tristesse", en: "Sad" },
  angry: { fr: "Colère", en: "Angry" },
  thumbs: { fr: "Pouce levé", en: "Thumbs up" },
};

/** Votre côté d'une conversation (conversation_participants.invitation). */
export const INVITATION_LABELS: Record<"none" | "sent" | "received" | "declined", Bilingual> = {
  none: { fr: "Aucune : conversation ouverte", en: "None: open conversation" },
  sent: { fr: "Envoyée par vous, en attente de réponse", en: "Sent by you, awaiting a reply" },
  received: { fr: "Reçue, en attente de votre réponse", en: "Received, awaiting your reply" },
  declined: { fr: "Reçue, refusée par vous", en: "Received, declined by you" },
};

export const APP_LOCALE_LABELS: Record<AppLocale, Bilingual> = {
  fr: { fr: "Français", en: "French" },
  en: { fr: "Anglais", en: "English" },
};

export const PLATFORM_LABELS: Record<PlatformSource, Bilingual> = {
  tiktok: { fr: "Lien TikTok", en: "TikTok link" },
  instagram: { fr: "Lien Instagram", en: "Instagram link" },
  other: { fr: "Autre lien", en: "Other link" },
  photo: { fr: "Photo importée", en: "Imported photo" },
};

export const RECOGNITION_METHOD_LABELS: Record<RecognitionMethod, Bilingual> = {
  oembed: { fr: "Image de la vidéo fournie par la plateforme", en: "Video image provided by the platform" },
  manual_screenshot: { fr: "Image importée ou choisie par vous", en: "Image you imported or chose" },
};

export const SEARCH_STATUS_LABELS: Record<SearchStatus, Bilingual> = {
  pending: { fr: "Préparée, jamais lancée", en: "Prepared, never started" },
  processing: { fr: "Analyse commencée, sans résultat enregistré", en: "Analysis started, no result saved" },
  completed: { fr: "Terminée", en: "Completed" },
  failed: { fr: "Échouée", en: "Failed" },
};

/** Raisons d'échec enregistrées en français par le serveur (constantes
 * partagées), traduites ici ; une autre raison s'affiche telle quelle. */
export const SEARCH_FAILURE_LABELS: Record<keyof typeof SEARCH_FAILURE_MESSAGES, Bilingual> = {
  noMatch: { fr: "Aucune pièce identifiée sur cette image.", en: "No piece was identified in this image." },
  technical: { fr: "La recherche visuelle a échoué (incident technique).", en: "The visual search failed (technical problem)." },
};

export const VAULT_CATEGORY_LABELS: Record<VaultCategory, Bilingual> = {
  clothing: { fr: "Vêtements", en: "Clothing" },
  watches: { fr: "Montres", en: "Watches" },
  accessories: { fr: "Accessoires", en: "Accessories" },
  shoes: { fr: "Chaussures", en: "Shoes" },
  bags: { fr: "Sacs", en: "Bags" },
  home: { fr: "Maison", en: "Home" },
  other: { fr: "Autre", en: "Other" },
};

export const POST_TYPE_LABELS: Record<PostType, Bilingual> = {
  lifestyle: { fr: "Photo", en: "Photo" },
  purchase: { fr: "Achat", en: "Purchase" },
  wish: { fr: "Envie", en: "Wish" },
};

/** Liste locale (aucune constante partagée) : type media_kind de la base. */
export const MEDIA_KIND_LABELS: Record<"photo" | "video", Bilingual> = {
  photo: { fr: "Photo", en: "Photo" },
  video: { fr: "Vidéo", en: "Video" },
};

/** Origine d'une proposition (voie C, migration 0028). */
export const MATCH_ORIGIN_LABELS: Record<MatchOrigin, Bilingual> = {
  lens: { fr: "Recherche visuelle", en: "Visual search" },
  shopping: { fr: "Boutiques", en: "Retailers" },
  words: { fr: "Vos mots", en: "Your words" },
};

export const MERCHANT_LINK_CONTEXT_LABELS: Record<MerchantLinkContext, Bilingual> = {
  result: { fr: "Résultat d'une recherche", en: "Search result" },
  similar: { fr: "Pièces similaires", en: "Similar pieces" },
  vault: { fr: "Vos achats", en: "Your purchases" },
  wishlist: { fr: "Vos Envies", en: "Your Wishlist" },
  post: { fr: "Une publication", en: "A post" },
  price_alert: { fr: "Alerte de prix", en: "Price alert" },
  received: { fr: "Une pièce reçue", en: "A piece you received" },
};

/** « tryon_photo » et « tryon_live » : notés par la base elle-même (migration 0074), jamais reçus d'une app par /api/consents. */
export const CONSENT_TYPE_LABELS: Record<ConsentType | "tryon_photo" | "tryon_live", Bilingual> = {
  terms: { fr: "Conditions d'utilisation", en: "Terms of use" },
  privacy_policy: { fr: "Politique de confidentialité", en: "Privacy policy" },
  age_declaration: { fr: `Déclaration d'âge (${MINIMUM_AGE} ans ou plus, ${minimumAgeFor(["US"])} aux États-Unis)`, en: `Age declaration (${MINIMUM_AGE} or older, ${minimumAgeFor(["US"])} in the United States)` },
  analytics: { fr: "Statistiques d'usage", en: "Usage statistics" },
  marketing_email: { fr: "E-mails d'information", en: "Information emails" },
  analyse_video_ia: { fr: "Analyse automatique des vidéos par une IA", en: "Automatic video analysis by an AI" },
  affiliate_links: { fr: "Ouvrir avec un lien affilié", en: "Open with an affiliate link" },
  piece_trends: { fr: "Savoir quelles pièces plaisent", en: "Knowing which pieces people like" },
  tryon_photo: { fr: "Essayage virtuel photo", en: "Virtual try-on with a photo" },
  tryon_live: { fr: "Essayage virtuel, vidéo et miroir", en: "Virtual try-on, video and mirror" },
};

/** Le choix fait (colonne `choice`, migration 0074). */
export const CONSENT_CHOICE_LABELS: Record<"granted" | "refused" | "withdrawn", Bilingual> = {
  granted: { fr: "Accord", en: "Agreed" },
  refused: { fr: "Refus", en: "Declined" },
  withdrawn: { fr: "Retrait de l'accord", en: "Consent withdrawn" },
};

/** Phrase qui suit l'auteur de la notification. */
export const NOTIFICATION_LABELS: Record<NotificationType, Bilingual> = {
  follow: { fr: "a commencé à vous suivre.", en: "started following you." },
  like: { fr: "a aimé votre publication.", en: "liked your post." },
  comment: { fr: "a commenté votre publication.", en: "commented on your post." },
  moderation: { fr: "a pris une décision qui vous concerne.", en: "made a decision about you." },
  report_handled: { fr: "a traité votre signalement.", en: "handled your report." },
  piece_received: { fr: "vous a envoyé une pièce.", en: "sent you a piece." },
  // Compte privé (migration 0045).
  follow_request: { fr: "demande à vous suivre.", en: "asked to follow you." },
  follow_accepted: { fr: "a accepté votre demande d'abonnement.", en: "accepted your follow request." },
  // Commentaires : réponses et mentions (migration 0046).
  reply: { fr: "a répondu à votre commentaire.", en: "replied to your comment." },
  mention: { fr: "vous a mentionné(e) dans un commentaire.", en: "mentioned you in a comment." },
  // Identifications sur une publication (migration 0047).
  tag: { fr: "vous a identifié(e) dans une publication.", en: "tagged you in a post." },
};

export const REPORT_TARGET_LABELS: Record<ReportTargetType | "look", Bilingual> = {
  user: { fr: "Un profil", en: "A profile" },
  post: { fr: "Une publication", en: "A post" },
  comment: { fr: "Un commentaire", en: "A comment" },
  piece: { fr: "Une pièce reçue", en: "A piece you received" },
  message: { fr: "Un message reçu", en: "A message you received" },
  // Lot modération des collections : la collection d'un ami (ou la vôtre, pour une décision qui vous concerne).
  collection: { fr: "Une collection", en: "A collection" },
  // Seulement dans une décision (migration 0077) : jamais dans un signalement.
  look: { fr: "La page web d'un look", en: "The web page of a look" },
};

/** « Signalement traité » : seulement le type du contenu signalé, jamais la
 * décision prise (comme dans l'app). */
export const REPORT_HANDLED_LABELS: Record<ReportTargetType, Bilingual> = {
  user: { fr: "Votre signalement d'un profil a été traité.", en: "Your report about a profile was handled." },
  post: { fr: "Votre signalement d'une publication a été traité.", en: "Your report about a post was handled." },
  comment: { fr: "Votre signalement d'un commentaire a été traité.", en: "Your report about a comment was handled." },
  piece: { fr: "Votre signalement d'une pièce reçue a été traité.", en: "Your report about a piece you received was handled." },
  message: { fr: "Votre signalement d'un message a été traité.", en: "Your report about a message was handled." },
  collection: { fr: "Votre signalement d'une collection a été traité.", en: "Your report about a collection was handled." },
};

export const REPORT_REASON_LABELS: Record<ReportReason, Bilingual> = {
  spam: { fr: "Spam", en: "Spam" },
  inappropriate: { fr: "Contenu inapproprié", en: "Inappropriate content" },
  harassment: { fr: "Harcèlement", en: "Harassment" },
  other: { fr: "Autre", en: "Other" },
};

/** Motifs du bouton « Résultat incohérent » (validés par le fondateur, 2026-10-15). */
export const FEEDBACK_REASON_LABELS: Record<MatchFeedbackReason, Bilingual> = {
  image_title_mismatch: { fr: "L'image et le titre ne correspondent pas", en: "The image and the title don't match" },
  wrong_item: {
    fr: "Ce n'est pas la pièce cherchée (autre type, autre couleur, autre modèle)",
    en: "Not the piece I was looking for (different type, color or model)",
  },
  not_for_sale: { fr: "Impossible à acheter (la page ne vend rien)", en: "Can't be bought (the page doesn't sell anything)" },
  wrong_price: { fr: "Prix faux ou absent", en: "Wrong or missing price" },
  duplicate: { fr: "Doublon d'une autre proposition", en: "Duplicate of another suggestion" },
};

/** Motifs d'une décision : ceux des signalements, plus le motif neutre du
 * retrait d'une image copiée (lot 5, partie B). */
export const MODERATION_REASON_LABELS: Record<ModerationReason, Bilingual> = {
  ...REPORT_REASON_LABELS,
  image_rights: { fr: "Droits sur l'image", en: "Image rights" },
};

export const MODERATION_ACTION_LABELS: Record<ModerationActionType, Bilingual> = {
  dismiss: { fr: "Classé sans suite", en: "Dismissed" },
  hide: { fr: "Contenu masqué", en: "Content hidden" },
  suspend: { fr: "Compte suspendu", en: "Account suspended" },
  restore: { fr: "Contenu rétabli", en: "Content restored" },
  unsuspend: { fr: "Suspension levée", en: "Suspension lifted" },
  remove_image: { fr: "Image retirée", en: "Image removed" },
  // Lot « conformité Apple » (migration 0037).
  remove_bio: { fr: "Bio retirée", en: "Bio removed" },
  remove_avatar: { fr: "Photo de profil retirée", en: "Profile photo removed" },
};

/** Liste locale (aucune constante partagée) : type conversion_status de la base. */
export const CONVERSION_STATUS_LABELS: Record<"pending" | "confirmed" | "rejected", Bilingual> = {
  pending: { fr: "En attente de confirmation", en: "Awaiting confirmation" },
  confirmed: { fr: "Confirmé", en: "Confirmed" },
  rejected: { fr: "Refusé par le marchand", en: "Rejected by the retailer" },
};

/** Liste locale (aucune constante partagée) : type export_status de la base. */
export const EXPORT_STATUS_LABELS: Record<"requested" | "processing" | "ready" | "failed", Bilingual> = {
  requested: { fr: "Demandé", en: "Requested" },
  processing: { fr: "En préparation", en: "Being prepared" },
  ready: { fr: "Prêt", en: "Ready" },
  failed: { fr: "Échoué", en: "Failed" },
};

// ---- Phrases du fichier ({nom} : valeur insérée, puis échappée) ----

export const EXPORT_TEXT = {
  documentTitle: { fr: `Vos données ${BRAND}`, en: `Your ${BRAND} data` },
  accountLine: { fr: "Compte {account}", en: "Account {account}" },
  createdLine: { fr: "Fichier créé le {date} (fuseau horaire : {zone})", en: "File created on {date} (time zone: {zone})" },
  introWhat: {
    fr: `Ce fichier rassemble toutes les données personnelles que ${BRAND} conserve sur votre compte, au moment de votre demande. Il s'ouvre sans connexion, dans n'importe quel navigateur.`,
    en: `This file brings together all the personal data ${BRAND} holds about your account, at the time of your request. It opens offline, in any browser.`,
  },
  introPrivate: {
    fr: "Il contient des informations personnelles : gardez-le pour vous et partagez-le avec prudence.",
    en: "It contains personal information: keep it to yourself and share it with care.",
  },
  introPhotos: {
    fr: "Vos photos s'affichent seulement quand votre appareil est connecté à Internet, et tant que votre compte existe. Les images des marchands, de Google ou de TikTok ne sont jamais chargées : ce sont de simples liens.",
    en: "Your photos only appear while your device is online, and while your account exists. Images from retailers, Google or TikTok are never loaded: they are plain links.",
  },
  /** Avec la migration 0074 : les adresses des photos expirent (lib/photoAddresses.ts). */
  introPhotosExpire: {
    fr: "Vos photos s'affichent pendant 24 heures, quand votre appareil est connecté à Internet : enregistrez celles que vous voulez garder. Les images des marchands, de Google ou de TikTok ne sont jamais chargées : ce sont de simples liens.",
    en: "Your photos appear for 24 hours, while your device is online: save the ones you want to keep. Images from retailers, Google or TikTok are never loaded: they are plain links.",
  },
  introPurposes: {
    fr: "Pourquoi ces données sont utilisées, à qui elles sont transmises et combien de temps elles sont conservées : lisez la politique de confidentialité (Réglages > Politique de confidentialité).",
    en: "Why this data is used, who it is shared with and how long it is kept: read the privacy policy (Settings > Privacy policy).",
  },
  introTechnical: {
    fr: "La version technique complète (JSON), avec les identifiants internes, se trouve à la fin du fichier.",
    en: "The complete technical version (JSON), with internal identifiers, is at the end of the file.",
  },
  tocTitle: { fr: "Sommaire", en: "Contents" },
  noData: { fr: "Aucune donnée.", en: "No data." },
  otherInfo: { fr: "Autres informations", en: "Other information" },
  emptyValue: { fr: "(vide)", en: "(empty)" },
  yes: { fr: "Oui", en: "Yes" },
  no: { fr: "Non", en: "No" },
  someone: { fr: `un compte ${BRAND}`, en: `a ${BRAND} account` },
  moderationActor: { fr: `${BRAND} (modération)`, en: `${BRAND} (moderation)` },
  yourself: { fr: "vous", en: "you" },
  yourPost: { fr: "votre publication", en: "your post" },
  postBy: { fr: "une publication de {person}", en: "a post by {person}" },
  postBySomeone: { fr: `une publication d'un compte ${BRAND}`, en: `a post by a ${BRAND} account` },
  priceRange: { fr: "{min} à {max}", en: "{min} to {max}" },
  // Liens : toujours un libellé court, jamais l'adresse elle-même.
  openTiktok: { fr: "Ouvrir la vidéo TikTok", en: "Open the TikTok video" },
  openInstagram: { fr: "Ouvrir la publication Instagram", en: "Open the Instagram post" },
  openLink: { fr: "Ouvrir le lien ({site})", en: "Open the link ({site})" },
  temporaryImage: {
    fr: "Ouvrir l'image ({site}) : lien temporaire, sans doute expiré",
    en: "Open the image ({site}): temporary link, probably expired",
  },
  viewImage: { fr: "Voir l'image ({site})", en: "View the image ({site})" },
  viewLargeImage: { fr: "Voir l'image en grand ({site})", en: "View the large image ({site})" },
  viewPieceAt: { fr: "Voir la pièce chez {merchant}", en: "View the piece at {merchant}" },
  viewPiece: { fr: "Voir la pièce ({site})", en: "View the piece ({site})" },
  openMedia: { fr: "Ouvrir la photo ou la vidéo ({site})", en: "Open the photo or video ({site})" },
  notWebLink: { fr: "adresse qui n'est pas un lien web : {value}", en: "address that is not a web link: {value}" },
  photoAlt: { fr: "Votre photo", en: "Your photo" },
  // Recherches.
  searchTitle: { fr: "Recherche du {date}", en: "Search on {date}" },
  pendingExplained: {
    fr: "Recherche préparée mais jamais lancée : aucune image n'a été analysée.",
    en: "This search was prepared but never started: no image was analysed.",
  },
  analysedImageDeleted: {
    fr: "L'image analysée n'est pas conservée : elle est supprimée juste après la recherche.",
    en: "The analysed image is not kept: it is deleted right after the search.",
  },
  matchesTitle: { fr: "Pièces proposées ({count})", en: "Suggested pieces ({count})" },
  reportedInconsistent: { fr: "Signalée comme incohérente", en: "Reported as inconsistent" },
  reportedInconsistentValue: { fr: "{reason}, le {date}", en: "{reason}, on {date}" },
  orphanMatches: { fr: "Pièces proposées pour une recherche introuvable", en: "Suggested pieces for a search that could not be found" },
  // Publications.
  postTitle: { fr: "{type} publiée le {date}", en: "{type} posted on {date}" },
  shownPiece: { fr: "Pièce montrée", en: "Piece shown" },
  taggedTitle: { fr: "Pièces taguées ({count})", en: "Tagged pieces ({count})" },
  orphanTagged: { fr: "Pièces taguées d'une publication introuvable", en: "Tagged pieces from a post that could not be found" },
  pieceGone: { fr: "Pièce qui n'existe plus", en: "A piece that no longer exists" },
  // Image copiée retirée par la modération (lot 5, partie B) : la date et le
  // motif pour la personne qui l'avait partagée ; « indisponible » seulement
  // pour celle qui a reçu la pièce, comme dans l'app.
  imageRemovedOn: {
    fr: "Retirée par la modération le {date} (droits sur l'image)",
    en: "Removed by moderation on {date} (image rights)",
  },
  imageUnavailable: { fr: "Image indisponible", en: "Image unavailable" },
  // Notifications.
  unread: { fr: "Non lue", en: "Unread" },
  // Seulement pour une notification liée à une publication masquée de la
  // personne (jamais une pièce reçue ni le commentaire d'un autre compte).
  hiddenWithContent: {
    fr: "Masquée avec votre publication.",
    en: "Hidden together with your post.",
  },
  decision: { fr: "Décision : {action}", en: "Decision: {action}" },
  decisionAbout: { fr: "Concerne : {target}", en: "About: {target}" },
  decisionReason: { fr: "Motif : {reason}", en: "Reason: {reason}" },
  decisionNote: { fr: "Précision : {note}", en: "Note: {note}" },
  decisionUnknown: { fr: "Une décision de la modération vous concerne.", en: "A moderation decision concerns you." },
  reportHandled: { fr: "Votre signalement a été traité.", en: "Your report was handled." },
  // Clics et achats suivis.
  pieceAt: { fr: "{piece} chez {merchant}", en: "{piece} at {merchant}" },
  unknownBrowser: { fr: "Navigateur non reconnu", en: "Unknown browser" },
  ownApp: { fr: `App ${BRAND}`, en: `${BRAND} app` },
  conversionsTitle: { fr: "Achats suivis", en: "Tracked purchases" },
  conversionsIntro: {
    fr: "Les achats qu'un marchand partenaire a signalés après un de vos clics.",
    en: "Purchases a partner retailer reported after one of your clicks.",
  },
  // Messages (lot messages).
  conversationWith: { fr: "Conversation avec {person}", en: "Conversation with {person}" },
  messagesTitle: { fr: "Messages échangés ({count})", en: "Messages exchanged ({count})" },
  orphanMessages: { fr: "Messages d'une conversation introuvable", en: "Messages from a conversation that could not be found" },
  // Messages, plus de confort (migration 0044).
  messageDeleted: { fr: "Message supprimé", en: "Message deleted" },
  messageDeletedKept: { fr: "Supprimé par vous, conservé pour la modération", en: "Deleted by you, kept for moderation" },
  messageReactionsTitle: { fr: "Vos réactions aux messages ({count})", en: "Your reactions to messages ({count})" },
  // Collections (lot collections).
  collectionItemsTitle: { fr: "Envies rangées ({count})", en: "Saved wishes ({count})" },
  // Alertes prix et stock (lot 2).
  alertWatchesTitle: { fr: "Cloches ({count})", en: "Bells ({count})" },
  alertTrackingTitle: { fr: "Suivi de vos envies ({count})", en: "Tracking of your wishes ({count})" },
  alertEventsTitle: { fr: "Alertes ({count})", en: "Alerts ({count})" },
  stockReportsTitle: { fr: "Signalements « Plus disponible » ({count})", en: "“No longer available” reports ({count})" },
  stockReportPiece: { fr: "Une pièce signalée « Plus disponible »", en: "A piece reported as no longer available" },
  // Mémoire des vidéos (migrations 0038 et 0039).
  videoSpotsTitle: { fr: "Vidéos spottées ({count})", en: "Spotted videos ({count})" },
  videoConfirmationsTitle: { fr: "Pièces confirmées ({count})", en: "Confirmed pieces ({count})" },
  // Compte privé (migration 0045).
  followRequestsSentTitle: { fr: "Demandes envoyées ({count})", en: "Requests sent ({count})" },
  followRequestsReceivedTitle: { fr: "Demandes reçues ({count})", en: "Requests received ({count})" },
  // Commentaires, suite (migration 0046).
  likedPostsTitle: { fr: "Publications aimées ({count})", en: "Liked posts ({count})" },
  likedCommentsTitle: { fr: "Commentaires aimés ({count})", en: "Liked comments ({count})" },
  likedComment: { fr: "Un commentaire", en: "A comment" },
  mentionsReceivedTitle: { fr: "Mentions de vous ({count})", en: "Mentions of you ({count})" },
  mentionsMadeTitle: { fr: "Mentions que vous avez écrites ({count})", en: "Mentions you wrote ({count})" },
  // Plusieurs photos, identifier des personnes (migration 0047).
  morePhotos: { fr: "Autres photos", en: "Other photos" },
  peopleTagsMadeTitle: { fr: "Personnes que vous avez identifiées ({count})", en: "People you tagged ({count})" },
  peopleTagsReceivedTitle: { fr: "Publications où l'on vous a identifié(e) ({count})", en: "Posts you are tagged in ({count})" },
  postUnavailable: { fr: "une publication indisponible", en: "an unavailable post" },
  // Publications enregistrées (migration 0048).
  savedNoCollection: { fr: "Sans collection", en: "No collection" },
  videoTiktok: { fr: "Vidéo TikTok", en: "TikTok video" },
  videoInstagram: { fr: "Vidéo Instagram", en: "Instagram video" },
  videoMoment: { fr: "à {minutes} min {seconds} s", en: "at {minutes} min {seconds} s" },
  openVideo: { fr: "Ouvrir la vidéo ({site})", en: "Open the video ({site})" },
  orphanCollectionItems: { fr: "Envies d'une collection introuvable", en: "Wishes from a collection that could not be found" },
  // Essayage virtuel (lot essayage virtuel).
  tryonProfileTitle: { fr: "Statut d'âge et consentement", en: "Age status and consent" },
  tryonEventsTitle: { fr: "Essais ({count})", en: "Try-ons ({count})" },
  tryonEventTitle: { fr: "Essai du {date}", en: "Try-on on {date}" },
  tryonGrantsTitle: { fr: "Essais offerts ({count})", en: "Free try-ons granted ({count})" },
  tryonGrantTitle: { fr: "{count} essais offerts", en: "{count} free try-ons" },
  tryonSharesTitle: { fr: "Essais envoyés à un ami ({count})", en: "Try-ons sent to a friend ({count})" },
  tryonShareTitle: { fr: "Envoyé le {date}", en: "Sent on {date}" },
  tryonPostsTitle: { fr: "Essais publiés dans votre Fil ({count})", en: "Try-ons posted to your feed ({count})" },
  tryonPostTitle: { fr: "Publié le {date}", en: "Posted on {date}" },
  tryonVotesTitle: { fr: "Vos réponses aux essais publiés ({count})", en: "Your answers to posted try-ons ({count})" },
  tryonVotePiece: { fr: "Pièce n° {count}", en: "Piece no. {count}" },
  tryonProviderJobsTitle: { fr: "Numéros de vos essais chez le prestataire ({count})", en: "Your try-on numbers at the provider ({count})" },
  tryonReportsTitle: { fr: "Signalements de résultats ({count})", en: "Result reports ({count})" },
  // Quotas par membre (migration 0053).
  entitlementsTitle: { fr: "Votre abonnement", en: "Your subscription" },
  entitlementNoEnd: { fr: "Sans date de fin", en: "No end date" },
  monthlyQuotaTitle: { fr: "Vos compteurs du mois", en: "Your counters for the month" },
  // Les trois formules (migration 0063).
  applePeriodsTitle: { fr: "Vos périodes d'abonnement ({count})", en: "Your subscription periods ({count})" },
  applePeriodsIntro: {
    fr: "Ce qu'Apple a confirmé de chaque mois payé. Les numéros d'achat sont sur vos reçus d'Apple. Gardé 13 mois après la fin de la période.",
    en: "What Apple confirmed about each month you paid for. The purchase numbers are on your Apple receipts. Kept for 13 months after the period ends.",
  },
  memberUsageTitle: { fr: "Votre consommation, période par période ({count})", en: "Your usage, period by period ({count})" },
  memberUsageIntro: {
    fr: "Une période dure un mois : elle commence le jour de votre inscription, ou celui de votre abonnement. Ces compteurs sont gardés 13 mois.",
    en: "A period lasts one month: it starts on the day you signed up, or the day your subscription started. These counters are kept for 13 months.",
  },
  purchaseBonusesTitle: { fr: "Vos bonus d'achat ({count})", en: "Your purchase bonuses ({count})" },
  purchaseBonusesIntro: {
    fr: "Ce que chaque achat signalé par un réseau d'affiliation a ajouté à votre période.",
    en: "What each purchase reported by an affiliate network added to your period.",
  },
  rewardRefsTitle: { fr: "Vos liens affiliés ({count})", en: "Your affiliate links ({count})" },
  rewardRefsIntro: {
    fr: "Les mois où vos liens vers les boutiques portaient une référence tirée au hasard, pour rattacher à votre compte un achat signalé par la boutique. Effacée après 13 mois, ou dès que vous retirez votre accord.",
    en: "The months when your links to shops carried a random reference, to link a purchase reported by the shop to your account. Erased after 13 months, or as soon as you withdraw your consent.",
  },
  reportedPurchasesTitle: { fr: "Achats signalés par une boutique ({count})", en: "Purchases reported by a shop ({count})" },
  reportedPurchasesIntro: {
    fr: "Ce qu'une boutique partenaire nous a signalé, pour ajouter la pièce à vos achats. Ni le montant ni le numéro de la commande ne sont gardés. Effacé après 13 mois.",
    en: "What a partner shop reported to us, so that the piece is added to your purchases. Neither the amount nor the order number is kept. Deleted after 13 months.",
  },
  // Messages à l'équipe (migration 0078).
  supportTitle: { fr: `Vos messages à l'équipe de ${BRAND} ({count})`, en: `Your messages to the ${BRAND} team ({count})` },
  supportIntro: {
    fr: "Ce que vous nous avez écrit dans l'app, et nos réponses. Tout est effacé 12 mois après le dernier échange ; ce que l'app avait joint, au bout de 30 jours.",
    en: "What you wrote to us in the app, and our replies. Everything is erased 12 months after the last exchange; what the app attached, after 30 days.",
  },
  supportYou: { fr: "Vous", en: "You" },
  supportTeam: { fr: "Notre équipe", en: "Our team" },
  // Photos masquées ou retirées par la modération (migration 0069).
  moderatedPhotosTitle: { fr: "Vos photos masquées ou retirées ({count})", en: "Your hidden or removed photos ({count})" },
  moderatedPhotosIntro: {
    fr: "Une photo masquée revient si la décision est annulée. Une photo retirée est effacée après 30 jours. Le lien s'ouvre pendant 24 heures : enregistrez la photo si vous voulez la garder.",
    en: "A hidden photo comes back if the decision is undone. A removed photo is deleted after 30 days. The link opens for 24 hours: save the photo if you want to keep it.",
  },
  moderatedPhotoLink: { fr: "Voir la photo", en: "View the photo" },
  // Statistiques sur les pièces (migration 0066).
  usageEventsTitle: { fr: "Statistiques sur les pièces ({count})", en: "Piece statistics ({count})" },
  usageEventsIntro: {
    fr: "Notées parce que vous l'avez accepté, avec le jour, jamais l'heure. Effacées après 3 mois, ou dès que vous retirez votre accord.",
    en: "Recorded because you agreed to it, with the day, never the time. Deleted after 3 months, or as soon as you withdraw your agreement.",
  },
  // Signalements.
  followUp: { fr: "Suivi", en: "Follow-up" },
  handledOn: { fr: "Traité le {date}", en: "Handled on {date}" },
  notHandled: { fr: "Pas encore traité", en: "Not handled yet" },
  // Modération.
  adminSince: { fr: `Vous avez un rôle d'administration sur ${BRAND} depuis le {date}.`, en: `You have had an administrator role on ${BRAND} since {date}.` },
  adminNone: { fr: "Vous n'avez pas de rôle d'administration.", en: "You do not have an administrator role." },
  suspendedSince: { fr: "Votre compte est suspendu depuis le {date}.", en: "Your account has been suspended since {date}." },
  suspendedNone: { fr: "Votre compte n'est pas suspendu.", en: "Your account is not suspended." },
  aboutMeTitle: { fr: "Décisions qui vous concernent", en: "Decisions about you" },
  aboutMeIntro: {
    fr: "Prises par l'équipe de modération ; la personne qui les a prises n'est jamais indiquée.",
    en: "Made by the moderation team; the person who made them is never shown.",
  },
  takenTitle: { fr: "Décisions que vous avez prises", en: "Decisions you made" },
  // Exports.
  currentExportNote: {
    fr: "L'export que vous venez de demander (ce fichier) n'apparaît pas encore : il figurera dans le prochain.",
    en: "The export you just requested (this file) is not listed yet: it will appear in the next one.",
  },
  // Version technique.
  appendixTitle: { fr: "Version technique complète (JSON)", en: "Complete technical version (JSON)" },
  appendixIntro: {
    fr: "Toutes vos données telles qu'elles sont enregistrées, avec les identifiants internes (des codes qui relient les données entre elles). Ce format sert à transférer vos données vers un autre service.",
    en: "All your data as it is stored, with internal identifiers (codes that link the data together). This format is for moving your data to another service.",
  },
} as const satisfies Record<string, Bilingual>;
