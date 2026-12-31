export type PrivacyLevel = "public" | "followers" | "private";
export const PRIVACY_LEVELS = ["public", "followers", "private"] as const satisfies readonly PrivacyLevel[];

export interface Profile {
  id: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  locale: string;
  defaultPrivacy: PrivacyLevel;
  followersCount: number;
  followingCount: number;
  /** Ses publications (toutes). Le nombre de pièces du Vault n'est jamais
   * exposé ici : il ne s'affiche que sur son propre profil. */
  postsCount: number;
  createdAt: string;
  updatedAt: string;
  /** Administrateur (lot 5, table « admins », attribuée par SQL) : seule
   * condition d'affichage de l'entrée « Modération » des Réglages. Le serveur
   * revérifie le rôle à chaque route d'administration. */
  isAdmin: boolean;
  /** Qui peut vous envoyer des pièces (lot 5, section 5.C). */
  pieceSendsFrom: PieceSendsFrom;
  /** Qui peut vous écrire (lot messages, migration 0032) : invitations des
   * membres qui ne sont pas vos amis. « everyone » tant que la migration
   * n'est pas appliquée. */
  messagesFrom: MessagesFrom;
  /** Réglage « Confirmations de lecture » (lot « messages vus », migration
   * 0043), allumé par défaut. Éteint : l'autre membre ne voit plus « Vu »
   * pour vos lectures, et vous ne voyez plus les siennes. Rallumé : seules vos
   * lectures faites à partir de ce moment sont montrées, jamais celles faites
   * pendant qu'il était éteint. Absent : le serveur ne propose pas les
   * confirmations de lecture (migration 0043 absente, ou serveur plus ancien) ;
   * l'app ne montre alors pas le réglage. */
  readReceipts?: boolean;
  /** Compte privé (migration 0045) ; absent tant que la migration manque :
   * l'app cache alors le réglage. */
  isPrivate?: boolean;
  /** Demandes d'abonnement reçues, en attente (migration 0045). */
  followRequestsCount?: number;
  /** Qui peut vous mentionner (migration 0046) ; absent tant que la migration manque : l'app cache alors le réglage. */
  mentionsFrom?: MentionsFrom;
  /** Le lien affiché sous votre bio, ou null (migration 0049) ; absent tant que la migration manque : l'app cache alors le champ. */
  linkUrl?: string | null;
  /** « Proposer mon compte aux autres membres » (migration 0050) ; absent tant que la migration manque : l'app cache alors le réglage. */
  discoverable?: boolean;
  /** « Montrer mes Envies à mes amis » (migration 0058), allumé au départ ; absent tant que la migration manque : l'app cache alors le réglage. */
  showWishesToFriends?: boolean;
  /** « Montrer mon Vault à mes amis » (migration 0058), allumé au départ ; absent tant que la migration manque : l'app cache alors le réglage. */
  showVaultToFriends?: boolean;
  /** Le membre a-t-il vu l'information sur les étagères des amis (migration
   * 0058) ? Faux : ses étagères restent fermées à ses amis, même réglages
   * allumés, et l'app lui montre l'information. Absent avec la migration
   * absente (ou d'un serveur plus ancien) : l'app ne montre rien. */
  friendShelvesInformed?: boolean;
}

/** Réglage « Qui peut m'envoyer des pièces » : les comptes que je suis (par
 * défaut), tout le monde, ou personne. */
export type PieceSendsFrom = "following" | "everyone" | "nobody";
export const PIECE_SENDS_FROM = ["following", "everyone", "nobody"] as const satisfies readonly PieceSendsFrom[];

export interface UpdatePieceSendsFromRequest {
  pieceSendsFrom: PieceSendsFrom;
}

/** Réglage « Qui peut m'écrire » (lot messages) : mêmes valeurs que celui
 * des pièces, mais pour les invitations. Vos amis (vous vous suivez l'un
 * l'autre) peuvent toujours vous écrire ; « everyone » : tout membre peut
 * vous envoyer UNE invitation ; « following » : seulement les comptes que
 * vous suivez ; « nobody » : seulement vos amis. */
export type MessagesFrom = PieceSendsFrom;
export const MESSAGES_FROM = PIECE_SENDS_FROM;
/** Valeur par défaut (migration 0032) : une invitation reste une demande,
 * que la personne accepte, refuse ou bloque. */
export const DEFAULT_MESSAGES_FROM: MessagesFrom = "everyone";

export interface UpdateMessagesFromRequest {
  messagesFrom: MessagesFrom;
}

/** PUT /api/me/read-receipts : réglage « Confirmations de lecture ». */
export interface UpdateReadReceiptsRequest {
  readReceipts: boolean;
}

/** True once the user has picked a username — the app shows the
 * "complete your profile" screen until this is true. */
export function isProfileComplete(profile: Profile): boolean {
  return profile.username !== null;
}

/** Langues de l'interface (lot 3) — colonne profiles.locale. */
export const APP_LOCALES = ["fr", "en"] as const;
export type AppLocale = (typeof APP_LOCALES)[number];

export interface UpdateLocaleRequest {
  locale: AppLocale;
}

/** La phrase générique d'une requête refusée par le serveur (apps/backend/src/lib/messages.ts), dans chaque langue.
 * Du texte technique : l'app ne la montre jamais telle quelle (apps/mobile/src/lib/api-error.ts, build 11). Un seul
 * endroit pour les deux côtés, pour qu'ils ne divergent pas. */
export const GENERIC_CLIENT_ERROR_MESSAGES = { fr: "Requête invalide.", en: "Invalid request." } as const satisfies Record<AppLocale, string>;

/** Mot à taper pour confirmer la suppression de son compte (lot 5), dans la
 * langue de l'app. */
export const ACCOUNT_DELETION_WORDS = { fr: "SUPPRIMER", en: "DELETE" } as const satisfies Record<AppLocale, string>;

/** Vrai si `typed` est le mot de confirmation de `locale` — ou, sans langue
 * (le serveur, qui vérifie l'intention), de l'une des langues —, sans tenir
 * compte de la casse ni des espaces autour. */
export function isAccountDeletionWord(typed: string, locale?: AppLocale): boolean {
  const word = typed.trim().toUpperCase();
  return (locale ? [locale] : APP_LOCALES).some((l) => word === ACCOUNT_DELETION_WORDS[l]);
}

/** Corps de DELETE /api/me. */
export interface DeleteAccountRequest {
  confirmation: string;
}

export interface UpdateMeRequest {
  username: string;
  displayName: string;
  bio?: string;
  /** Lien en bio (migration 0049) : absent, le lien ne change pas ; null ou "" le retire. */
  linkUrl?: string | null;
}

// Bio du profil (lot « profil et icône des réglages ») : 160 caractères et
// 3 lignes au plus. Mêmes règles dans l'app (compteur) et au serveur (seul juge).
export const BIO_MAX_LENGTH = 160;
export const BIO_MAX_LINES = 3;

/** Retire une moitié d'émoji restée seule en fin de texte (coupure à N caractères). */
function withoutBrokenEnd(text: string): string {
  return /[\uD800-\uDBFF]$/.test(text) ? text.slice(0, -1) : text;
}

// Revue de sécurité du 12 novembre 2026 : tout ce qui fait un retour à la
// ligne compte pour une ligne (retour Windows, tabulation verticale, saut de
// page, et les séparateurs Unicode « ligne suivante » U+0085, « ligne »
// U+2028 et « paragraphe » U+2029, qui coupent la ligne sur iPhone), et les
// caractères de contrôle, invisibles, ne sont jamais gardés (la base refuse
// le caractère nul).
const LINE_BREAKS = /\r\n?|[\u000B\u000C\u0085\u2028\u2029]/g;
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/g;

/** Retours à la ligne de toute sorte ramenés à « \n », caractères de contrôle retirés (la tabulation reste). */
function withPlainLineBreaks(text: string): string {
  return text.replace(LINE_BREAKS, "\n").replace(CONTROL_CHARACTERS, "");
}

/** Texte d'une seule ligne (nom affiché) : retours à la ligne et tabulations
 * remplacés par une espace, caractères de contrôle retirés, espaces retirés
 * au début et à la fin. */
export function singleLine(text: string): string {
  return withPlainLineBreaks(text).replace(/[\n\t]+/g, " ").trim();
}

/** Bio telle qu'enregistrée : retours à la ligne unifiés (withPlainLineBreaks),
 * espaces de fin de ligne retirés, plusieurs lignes vides de suite réduites à
 * une seule, puis espaces et lignes vides retirés au début et à la fin. */
export function normalizeBio(text: string): string {
  return withPlainLineBreaks(text)
    .split("\n")
    .map((line) => line.replace(/[ \t ]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Nombre de lignes d'une bio (0 si elle est vide). */
export function bioLineCount(text: string): number {
  return text === "" ? 0 : text.split("\n").length;
}

export type BioProblem = "too_long" | "too_many_lines";

/** Ce qui empêche d'enregistrer une bio déjà normalisée, ou null. */
export function bioProblem(normalized: string): BioProblem | null {
  if (normalized.length > BIO_MAX_LENGTH) return "too_long";
  if (bioLineCount(normalized) > BIO_MAX_LINES) return "too_many_lines";
  return null;
}

/** Pendant la saisie : 3 lignes au plus (le texte d'éventuelles lignes en
 * plus, collé par exemple, rejoint la 3ᵉ ; un retour à la ligne de trop est
 * ignoré), une seule ligne vide de suite, 160 caractères au plus. Les espaces
 * ne sont pas retirés ici (on tape une espace avant le mot suivant) :
 * normalizeBio s'en charge à l'enregistrement. */
export function limitBioInput(text: string): string {
  const lines = withPlainLineBreaks(text).replace(/\n{3,}/g, "\n\n").split("\n");
  if (lines.length > BIO_MAX_LINES) {
    const last = lines
      .slice(BIO_MAX_LINES - 1)
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .join(" ");
    lines.splice(BIO_MAX_LINES - 1, lines.length, last);
  }
  return withoutBrokenEnd(lines.join("\n").slice(0, BIO_MAX_LENGTH));
}

// Photo de profil (même lot) : l'app envoie un carré JPEG déjà recadré sur
// l'appareil (une photo HEIC d'iPhone y est convertie) ; le serveur le refait
// en AVATAR_SIDE × AVATAR_SIDE, sans aucune métadonnée.
/** Taille maximale du fichier reçu par le serveur. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
/** Côté du carré enregistré, en pixels. */
export const AVATAR_SIDE = 512;

export interface ApiErrorBody {
  error: string;
  message: string;
}

// Listes de valeurs : servent aussi au serveur pour valider les lignes lues
// dans la base (charte, règle 19).
export const PLATFORM_SOURCES = ["tiktok", "instagram", "other", "photo"] as const;
export type PlatformSource = (typeof PLATFORM_SOURCES)[number];
// « oembed » : valeur de la base gardée pour relire les recherches d'avant le
// 12 novembre 2026 (image de la vidéo demandée à la plateforme : voie
// retirée) ; plus aucune recherche n'est créée avec.
export const RECOGNITION_METHODS = ["oembed", "manual_screenshot"] as const;
export type RecognitionMethod = (typeof RECOGNITION_METHODS)[number];
export const SEARCH_STATUSES = ["pending", "processing", "completed", "failed"] as const;
export type SearchStatus = (typeof SEARCH_STATUSES)[number];

// ---- Voie C (lot c, 2026-11-02) : complément des résultats Lens ----
// Les résultats Lens sont toujours gardés, montrés en premier et jamais
// remplacés ; toute panne du complément laisse les résultats Lens seuls.

/** Origine d'une proposition (product_matches.origin, 0028, « lens » par
 * défaut) : « lens », la recherche visuelle ; « shopping », la même pièce dans
 * d'autres boutiques (Google Shopping, requête tirée des titres Lens) ;
 * « words », la recherche lancée avec les mots de la personne (voie B). */
export const MATCH_ORIGINS = ["lens", "shopping", "words"] as const;
export type MatchOrigin = (typeof MATCH_ORIGINS)[number];

/** Issue du complément (product_searches.complement_status, 0028 ; null quand
 * la voie C n'a pas tourné). Toute issue autre que « shown » = Lens seul.
 * - shown : des propositions du complément sont montrées ;
 * - empty : requête valable, mais rien de gardé après les filtres ;
 * - no_query : pas de requête sûre (Lens n'a rien gardé, ou la requête
 *   proposée est vide, invente des mots ou contient des opérateurs) ;
 * - ai_failed : l'IA a échoué, refusé, dépassé son temps ou mal répondu ;
 * - shopping_failed : la recherche Shopping a échoué, ou ses lignes n'ont
 *   pas pu être enregistrées ;
 * - no_time : plus assez de temps dans le budget de la recherche ;
 * - no_capacity : plafond des recherches ou limite de l'IA atteints (jamais
 *   de 429 pour le complément) ;
 * - skipped : étape IA coupée (interrupteur) ;
 * - error : exception inattendue — distincte de « skipped », pour que la
 *   mesure révèle les anomalies. */
export const COMPLEMENT_STATUSES = ["shown", "empty", "no_query", "ai_failed", "shopping_failed", "no_time", "no_capacity", "skipped", "error"] as const;
export type ComplementStatus = (typeof COMPLEMENT_STATUSES)[number];

/** Issue de la recherche par mots (voie B ; product_searches.text_status,
 * 0028 ; null tant qu'elle n'a pas été lancée). */
export const TEXT_SEARCH_STATUSES = ["shown", "empty", "shopping_failed"] as const;
export type TextSearchStatus = (typeof TEXT_SEARCH_STATUSES)[number];

export interface ProductMatch {
  id: string;
  rank: number;
  productName: string;
  brand: string | null;
  imageUrl: string;
  priceMin: number | null;
  priceMax: number | null;
  currency: string | null;
  merchantName: string | null;
  merchantUrl: string;
  /** Image originale du marchand (haute définition), quand Google Lens la
   * fournit — à afficher en priorité, avec repli sur `imageUrl` (petite
   * vignette) si elle ne se charge pas : certains marchands bloquent
   * l'affichage de leurs images hors de leur site. */
  imageHdUrl: string | null;
  /** Couleur unie des bords de la vignette ("#rrggbb"), mesurée par le
   * serveur (lot couleur des bords) ; absente : bords non uniformes, pas
   * encore mesurée, ou fonction coupée. */
  edgeColor?: string;
  /** Lien à ouvrir au clic — affilié si un programme d'affiliation est
   * rejoint pour ce marchand, sinon identique à `merchantUrl`. Renvoyé dès
   * les résultats de recherche pour que l'app puisse l'ouvrir immédiatement,
   * sans attendre un aller-retour serveur au moment du clic. */
  affiliateUrl: string;
  /** Motif choisi si la personne a signalé cette proposition comme
   * incohérente (bouton « Résultat incohérent »), sinon null. */
  feedbackReason: MatchFeedbackReason | null;
  /** Voie C (lot c) : d'où vient la proposition. Absente = « lens » — le
   * serveur ne l'envoie que pour « shopping » et « words », et un ancien
   * serveur ne l'envoie jamais. */
  origin?: MatchOrigin;
  /** Alertes prix et stock (lot 2) : la pièce a une clé « même pièce »
   * (même boutique, même produit) ; seulement alors « Plus disponible ? »
   * s'affiche sur sa carte. Envoyée seulement quand elle est vraie ; absente
   * (ancien serveur, place de marché, page de liste…) = non. */
  alertTrackable?: true;
  /** Boutiques douteuses (lot « recherche confiance ») : une mention neutre
   * sur la carte (OFFER_MARKS). Absente (aucune mention, ancien serveur) :
   * rien à afficher. Une app plus ancienne l'ignore. */
  offerMark?: OfferMark;
  /** « Cette pièce dans d'autres boutiques » (origine « shopping »)
   * seulement : le serveur a rangé l'offre en fin de section (prix
   * inhabituellement bas, ou adresse douteuse, qui n'a pas de mention).
   * Jamais affiché : la grande carte prise dans cette section ne la choisit
   * pas. Envoyé seulement quand il est vrai ; absent (ancien serveur, autres
   * sections) = non. Une app plus ancienne l'ignore. */
  demoted?: true;
  /** Page de liste d'une boutique (recherche, modèle, marque, catégorie),
   * reconnue à coup sûr par le serveur (lib/listingPage.ts, 30 décembre 2026),
   * et non la page de la pièce : rangée après les vraies pages de sa section,
   * sans prix, jamais « Meilleure proposition ». Absent (vraie page, doute,
   * ancien serveur) = non. Une app plus ancienne l'ignore. */
  listing?: true;
  /** Vrai quand notre serveur a ouvert la page et reconnu à coup sûr un mauvais
   * lien (lib/resultLinks.ts, 30 décembre 2026) : page disparue, renvoyée vers
   * l'accueil ou une liste, qui montre une autre pièce, ou qui ne vend qu'en
   * gros. Rangé à la fin de sa section, jamais « Meilleure proposition ».
   * Absent (bon lien, doute, boutique qui refuse les robots, interrupteur
   * éteint, ancien serveur) = non. Une app plus ancienne l'ignore. */
  badLink?: true;
  /** Stock affiché (lot « stock visible », migration 0056) : ce que Google
   * disait au moment de la recherche — true « En stock », false « Épuisée ».
   * Absent : inconnu (Google n'a rien dit, recherche d'avant 0056, base
   * sans 0056, ancien serveur). Une app plus ancienne l'ignore. */
  inStock?: boolean;
  /** Prix lu sur la page de la boutique (retours du build 5, interrupteur
   * serveur MERCHANT_PAGE_FACTS_ENABLED, éteint par défaut) : seulement sur
   * une proposition SANS prix (priceMin null), quand notre serveur a déjà lu
   * la page (mémoire de 24 h, aucune lecture faite pour la relecture) et que
   * la devise est celle du pays de la recherche. Absent sinon (et toujours
   * d'un ancien serveur). Une app plus ancienne l'ignore. */
  shopOffer?: ShopOffer;
  /** La boutique officielle de la marque passe devant (retours du build 5,
   * lot 7, interrupteur BRAND_SHOP_FIRST_ENABLED) : « la pièce chez sa
   * marque ». Envoyé seulement quand il est vrai, et seulement si les trois
   * conditions le sont : le site de l'offre est dans la liste des boutiques
   * officielles (offerMark « official_shop »), la marque de la pièce —
   * lue par l'IA, vérifiée par le serveur dans au moins deux titres — est
   * exactement celle de ce site, et le titre de l'offre nomme cette marque ET
   * le modèle. Jamais sur « Résultats pour vos mots » (origine « words »).
   * Arrive avec les boutiques (POST /api/searches/:id/complement), y compris
   * sur des propositions de la recherche visuelle déjà affichées. L'ordre
   * des sections envoyé ne change pas : c'est l'app qui met l'offre en grand.
   * Absent (interrupteur éteint, ancien serveur, modèle inconnu) = non. Une
   * app plus ancienne l'ignore. */
  brandShop?: true;
}

/** Mentions d'une offre, calculées par le serveur (apps/backend/src/lib/shopTrust.ts) :
 * - official_shop : site officiel de la marque (« Boutique officielle de la
 *   marque ») ;
 * - known_shop : boutique de la liste des boutiques connues (« Boutique connue ») ;
 * - unusual_price : prix très inférieur à ceux des autres offres de la même
 *   recherche (« Prix inhabituellement bas »), un constat, jamais une accusation.
 * Les mentions ne rangent que « Cette pièce dans d'autres boutiques » (origine
 * « shopping ») : boutique officielle de la marque de la pièce en tête, quand
 * le serveur l'a reconnue (toute autre est rangée comme une boutique
 * connue), boutiques connues un peu remontées, prix inhabituellement bas en fin. Ailleurs, chaque proposition
 * garde sa place, avec sa mention (décision du fondateur, 21 novembre 2026).
 * Les offres des boutiques masquées, et celles qui cumulent un prix très bas
 * et une adresse douteuse, ne sont jamais envoyées.
 * Retours du build 5 (lot 7, BRAND_SHOP_FIRST_ENABLED) : la mention parle
 * du SITE ; « la pièce chez sa marque » se lit dans ProductMatch.brandShop,
 * et c'est l'app, pas le serveur, qui la met en grand. */
export const OFFER_MARKS = ["official_shop", "known_shop", "unusual_price"] as const;
export type OfferMark = (typeof OFFER_MARKS)[number];

// ---- Bouton « Résultat incohérent » (fiabilité des résultats, 2026-10-15) ----

/** Les cinq motifs, validés par le fondateur le 2026-10-15, dans l'ordre de
 * l'écran. Seuls l'identifiant de la proposition et le motif partent : ni
 * texte libre, ni image. */
export const MATCH_FEEDBACK_REASONS = ["image_title_mismatch", "wrong_item", "not_for_sale", "wrong_price", "duplicate"] as const;
export type MatchFeedbackReason = (typeof MATCH_FEEDBACK_REASONS)[number];

/** Signalements au plus par personne et par jour (jour de Paris), comptés
 * par le serveur dans la base. Changer de motif ou retirer ne compte pas. */
export const MATCH_FEEDBACK_DAILY_LIMIT = 30;

export interface MatchFeedbackRequest {
  reason: MatchFeedbackReason;
}

export interface ProductSearch {
  id: string;
  /** Adresse publique de la vidéo TikTok ou Instagram jointe à la recherche
   * (sans paramètre de suivi) ; null pour une photo. Jamais une image. */
  sourceUrl: string | null;
  sourcePlatform: PlatformSource;
  method: RecognitionMethod;
  status: SearchStatus;
  errorMessage: string | null;
  /** Texte « Que cherchez-vous ? » saisi au lancement, s'il y en a un. */
  query: string | null;
  createdAt: string;
  /** true : la recherche a échoué chez le fournisseur, qui l'a refusée, et
   * n'a été comptée dans aucune limite (place rendue, 0027). Affiché par l'app
   * à partir de la mise en ligne 2 (« Cette tentative n'a pas été comptée. »). */
  notCounted?: boolean;
  matches: ProductMatch[];
  /** Réponse du lancement seulement (petit lot 2) : les propositions dont le
   * nom contient un des mots tapés sous la photo ont été remontées en tête.
   * Les mots ne sont pas enregistrés : une recherche relue n'en dit rien. */
  sortedByWords?: boolean;
  /** Réponse du lancement seulement (30 décembre 2026) : les propositions de la
   * recherche visuelle sont dans l'ordre de ressemblance de Google (vos mots
   * d'abord : sortedByWords). L'app peut écrire « Classés par ressemblance ».
   * Absent d'une recherche relue (elle ne dit pas si des mots l'avaient
   * rangée, ni si elle date d'avant cet ordre) et d'un ancien serveur : l'app
   * n'affirme alors rien. */
  rankedByLikeness?: true;
  /** Voie C (lot c) : absent quand elle n'a pas tourné sur cette recherche
   * (interrupteur coupé, recherche plus ancienne, ancien serveur). Les
   * propositions du complément sont dans `matches`, avec leur `origin`. */
  complement?: SearchComplement;
  /** Relecture d'une recherche (GET /api/searches/:id) : ses
   * propositions déjà gardées dans les Envies de la personne, ou rangées dans
   * son Vault — le résultat rouvert affiche « Gardée » et « Ajoutée au Vault ».
   * Croquis 44 « Un historique qui raconte » (validé par le fondateur le
   * 16 décembre 2026) : aussi dans l'historique (GET /api/searches), pour la
   * seule proposition montrée sur la case (« Gardée », « Achetée ») ; ajout
   * compatible, sans migration. Absents d'un ancien serveur (aucune mention). */
  wishlistMatchIds?: string[];
  vaultMatchIds?: string[];
  /** Historique (GET /api/searches) : la proposition montrée sur la case, gardée, a une alerte allumée (prix ou stock) :
   * la case porte une petite cloche (retour du fondateur sur le build 15, 29 décembre 2026). Ajout compatible, sans
   * migration ; absent sans alerte, ou d'un ancien serveur. */
  alertMatchIds?: string[];
  /** Relecture d'une recherche (GET /api/searches/:id) : l'alerte de chacune de ces propositions gardées, pour que la
   * ligne de l'alerte, sous la pièce, dise encore « On vous prévient sous … » quand le résultat est rouvert (essai dans
   * le simulateur du 28 décembre 2026 : elle reproposait « Fixez votre prix », comme si l'alerte avait disparu). Ajout
   * compatible, sans migration ; absent sans pièce gardée, sans les alertes, ou d'un ancien serveur (la ligne se
   * propose alors comme avant). */
  wishlistAlerts?: KeptMatchAlert[];
  /** Le verdict (lot « verdict », migration facultative 0055) : la phrase de
   * tête de l'écran Résultat, calculée par le serveur à chaque relecture à
   * partir des propositions réellement montrées (apps/backend/src/lib/verdict.ts).
   * Absent quand on ne sait pas : base sans 0055, recherche d'avant 0055,
   * boutiques encore attendues ou en échec, historique, ancien serveur.
   * Une app plus ancienne l'ignore. */
  verdict?: SearchVerdict;
  /** Seconde main de luxe (lot « seconde main de luxe », sans migration) :
   * la pièce semble venir d'une seule maison de luxe, d'après les
   * propositions montrées (apps/backend/src/lib/luxuryResale.ts), recalculé
   * à chaque relecture. Absent : aucune entrée (dans le doute, historique,
   * ancien serveur). Une app plus ancienne l'ignore. */
  luxuryResale?: LuxuryResale;
  /** Couleur des bords (lot « couleur des bords ») : présent (true)
   * seulement quand cette réponse vient de mettre en file la mesure d'au
   * moins une vignette ; l'app relit alors la recherche à +6 s et +16 s pour
   * recevoir les couleurs. Absent : rien en file, fonction coupée, ancien
   * serveur. Une app plus ancienne l'ignore. */
  edgeColorsPending?: boolean;
  /** Précision par écrit (retours du build 4, lot 7A) — réponse du lancement
   * seulement, comme sortedByWords : les mots nomment une pièce et ces
   * propositions de la recherche visuelle (identifiants de `matches`, tels
   * qu'envoyés) la nomment (famille de la pièce, couleurs et matières
   * demandées). Absent sans mot de pièce, sans proposition qui la nomme, sur
   * une recherche relue, ou d'un ancien serveur. */
  wordsMatchedIds?: string[];
  /** Même lot : les mots nomment une pièce et AUCUNE proposition ne la
   * nomme (l'app le dit honnêtement). Absent sinon. */
  wordsUnmatched?: boolean;
  /** Build 11 (décision du fondateur du 15 décembre 2026, « talons » : rien
   * n'avait changé, sans un mot) — réponse du lancement seulement, comme
   * wordsUnmatched : des mots ont été tapés, aucun ne nomme une pièce connue,
   * aucune proposition ne contient un des mots, et l'IA n'a pas resserré la
   * zone : les mots n'ont rien changé (l'app le dit en une ligne). Absent
   * sinon, et d'un ancien serveur ; une app plus ancienne l'ignore. */
  wordsIgnored?: boolean;
  /** Précision par écrit avec l'IA (lot 7B) — réponse du lancement
   * seulement, jamais enregistrée : l'IA a repéré la pièce écrite et la
   * recherche visuelle a porté sur cette zone resserrée (proportions de
   * l'image entière, dans la zone du membre). Absent : pas d'IA (éteinte,
   * sans accord, en échec, peu sûre, trop lente…), ou ancien serveur. */
  cropByAi?: CropRect;
  /** Retours du build 5 (interrupteur serveur MERCHANT_PAGE_FACTS_ENABLED
   * allumé) : le serveur sait lire le prix sur la page de la boutique ;
   * l'app peut demander GET /api/product-matches/:id/offer pour les cartes
   * affichées sans prix, et lire 12 cartes au lieu de 8. Absent : interrupteur
   * éteint, ou ancien serveur (l'app ne demande rien). */
  shopOffers?: true;
  /** Build 9 (lot « chrono dans les statistiques ») : le chronomètre de
   * cette recherche (SearchChronoReply), dans la réponse du lancement et
   * dans celle des boutiques qui les apporte ; absent ailleurs, et d'un
   * ancien serveur. Une app plus ancienne l'ignore. */
  chrono?: SearchChronoReply;
}

/** Seconde main de luxe : la maison retenue et les liens vers la recherche
 * publique des sites de revente choisis par le fondateur
 * (apps/backend/src/listes/secondeMainDeLuxe.ts). Aucun prix : le serveur
 * n'appelle jamais ces sites. */
export interface LuxuryResale {
  /** Le nom de la maison retenue, tel qu'écrit dans la liste (« Dior »). */
  house: string;
  /** Les mots déjà mis dans chaque adresse (tirés du titre d'une offre montrée, jamais des mots du membre). */
  words: string;
  /** Les sites de revente, par ordre alphabétique de leur nom ; 1 à 5. */
  sites: { name: string; url: string }[];
}

/** Niveaux du verdict, du plus affirmé au plus modeste :
 * - identified : au moins deux boutiques connues ou sites officiels de marque,
 *   distincts (places de marché et revente exclues), nomment dans leur titre
 *   la marque ET le modèle de la pièce ;
 * - close : une seule de ces boutiques le fait ;
 * - lookalikes : rien de tel (marque seule, boutiques inconnues seulement,
 *   pièce sans marque, IA coupée, aucun accord). */
export const VERDICT_LEVELS = ["identified", "close", "lookalikes"] as const;
export type VerdictLevel = (typeof VERDICT_LEVELS)[number];

export interface SearchVerdict {
  level: VerdictLevel;
  /** « identified » seulement : le nombre de boutiques distinctes qui s'accordent (2 au moins). */
  shopCount?: number;
  /** « identified » seulement, et seulement quand au moins deux de ces
   * boutiques affichaient un prix, tous dans la même devise (code ISO, jamais
   * converti) : le plus bas et le plus haut, au moment de la recherche. */
  priceRange?: { min: number; max: number; currency: string };
}

/** Complément d'une recherche (voie C, lot c). */
export interface SearchComplement {
  /** Issue du complément ; null quand il n'a pas tourné sur cette recherche. */
  status: ComplementStatus | null;
  /** Requête envoyée à la recherche Shopping : réponse du lancement (ou,
   * boutiques ensuite, de POST /api/searches/:id/complement) seulement,
   * jamais enregistrée — une recherche relue n'en dit rien. */
  query?: string;
  /** Proposer « Que cherchez-vous ? » (voie B) : enregistré par le serveur
   * (text_suggested), et faux dès que la recherche par mots a été lancée.
   * L'invitation survit donc à un rechargement et à l'historique. */
  suggestText: boolean;
  /** Issue de la recherche par mots ; null tant qu'elle n'a pas été lancée. */
  textStatus: TextSearchStatus | null;
  /** Boutiques ensuite (lancement avec `complement: "deferred"`) : la
   * recherche dans d'autres boutiques n'est pas encore faite. L'app montre
   * les résultats Lens, puis appelle POST /api/searches/:id/complement, qui
   * renvoie la recherche avec son complément. Absent sinon (un ancien serveur
   * ne l'envoie jamais) ; `status` est alors null. */
  pending?: boolean;
  /** Précision par écrit (lot 7A, interrupteur WORDS_SHOP_SEARCH_ENABLED) :
   * la recherche « autres boutiques » est partie avec les mots du membre (à
   * la place de la requête de l'IA) ; ses propositions ont l'origine
   * « words ». Réponse de POST /api/searches/:id/complement seulement. */
  fromWords?: boolean;
}

/** Corps facultatif de POST /api/searches/:id/complement (lot 7A) : les mots
 * tapés sous la photo, renvoyés par la nouvelle app seulement. Le serveur ne
 * s'en sert que si WORDS_SHOP_SEARCH_ENABLED est allumé et qu'aucune
 * proposition de la recherche visuelle ne nomme la pièce ; jamais
 * enregistrés, jamais journalisés, jamais mis en cache. */
export interface SearchComplementRequest {
  words?: string;
}

/** Chronomètre d'une recherche (build 9, lot « vitesse de la recherche ») :
 * les étapes mesurées par notre serveur, dans l'ordre du parcours, en
 * millisecondes (apps/backend/src/lib/searchChrono.ts, CHRONO_STEPS). */
export const SEARCH_CHRONO_STEPS = [
  // Préparation (POST /api/searches/prepare), puis le temps passé sur le
  // téléphone et le réseau jusqu'à l'arrivée du lancement.
  "prepareMs",
  "gapMs",
  // Lancement (POST /api/searches/:id/run).
  /** Arrivée → début du traitement (session vérifiée auprès de Supabase, limites). */
  "authMs",
  /** Réception de la photo (formulaire lu en entier). */
  "photoMs",
  /** Recherche relue, disjoncteur. */
  "checksMs",
  /** Image prête (recadrée, réduite). */
  "imageMs",
  /** Verrou du lancement. */
  "lockMs",
  /** Cadrage par l'IA (lot 7B) ; quelques millisecondes quand il ne sert pas. */
  "framingMs",
  /** Cache de Lens (voie C) : lecture, ou attente d'un appel identique. */
  "cacheMs",
  /** Image déposée, lien signé. */
  "uploadMs",
  /** Place réservée dans les plafonds. */
  "reserveMs",
  /** Google Lens. */
  "lensMs",
  /** Image effacée. */
  "discardMs",
  /** Enregistrement des propositions et de la recherche. */
  "saveMs",
  /** Disjoncteur, après l'appel. */
  "breakerMs",
  /** Total du lancement : arrivée → réponse partie. */
  "launchMs",
  // Autres boutiques.
  /** Réponse du lancement partie → arrivée de la demande des boutiques de l'app. */
  "appRequestMs",
  /** Réponse du lancement partie → début de l'étape payante (verrou posé). */
  "shopsStartMs",
  /** Boutiques lancées tôt : attente de la demande de l'app jointe au travail en cours. */
  "joinWaitMs",
  /** L'IA (requête des boutiques). */
  "aiMs",
  /** Google Shopping. */
  "shoppingMs",
  /** Enregistrement des boutiques. */
  "shopsSaveMs",
  /** Étape des boutiques entière. */
  "shopsMs",
  /** Réponse du lancement partie → boutiques enregistrées. */
  "shopsReadyMs",
] as const;
export type SearchChronoStep = (typeof SEARCH_CHRONO_STEPS)[number];

/** Build 9 (lot « chrono dans les statistiques ») : le chronomètre d'une
 * recherche, tel que la ligne « Chrono recherche » du journal du serveur,
 * sans l'identifiant ni le code de réponse. Rendu à l'app dans la réponse du
 * lancement (les étapes faites jusque-là ; `launchMs` compté jusqu'à l'envoi
 * de la réponse), puis, boutiques ensuite, dans la réponse de
 * POST /api/searches/:id/complement qui apporte les boutiques (la ligne
 * entière, une fois). L'app en fait UN événement de statistiques par
 * recherche (search_chrono, avec accord seulement). Des millisecondes
 * entières (null : étape qui n'a pas eu lieu) et des issues tirées de listes
 * fermées : jamais un identifiant, un compte, des mots, une requête ni un
 * titre. */
export type SearchChronoReply = {
  /** Google Lens appelé, ou sa réponse servie par le cache. */
  lensFrom: "call" | "cache" | null;
  /** Issue de Google Lens. */
  lens: "found" | "nothing_buyable" | "empty_lens" | "failure" | null;
  /** Où l'étape des boutiques a tourné : dans le lancement, dans la demande
   * de l'app, ou lancée tôt par le serveur. */
  shopsMode: "launch" | "app" | "early" | null;
  /** Issue des boutiques ; « pending » : toujours attendues. */
  shops: ComplementStatus | "none" | "save_failed" | "pending" | null;
} & Record<SearchChronoStep, number | null>;

/** Boutiques ensuite : valeur du champ « complement » du lancement
 * (POST /api/searches/:id/run). Avec elle, et la voie C en service, la
 * réponse arrive dès Lens ; « Cette pièce dans d'autres boutiques » est
 * cherchée ensuite, par POST /api/searches/:id/complement. Sans elle (app
 * déjà installée), rien ne change. */
export const COMPLEMENT_DEFERRED = "deferred";

/** Refus propres à POST /api/searches/:id/complement (l'app retire alors la
 * ligne « Recherche dans d'autres boutiques… », sans rien dire) :
 * - unavailable : voie C coupée sur le serveur (404) ;
 * - notDeferred : recherche lancée sans « boutiques ensuite » (409). */
export const COMPLEMENT_ERRORS = {
  unavailable: "complement_unavailable",
  notDeferred: "complement_not_deferred",
} as const;

/** Zone choisie par l'utilisateur sur l'image, en proportions (0 à 1) de
 * la largeur et de la hauteur de l'image : indépendante de la taille à
 * laquelle l'image est affichée à l'écran. Seule cette zone est analysée. */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Zone analysée par défaut : centrée, 70 % de l'image (cadre proposé au
 * recadrage ; photo lancée sans recadrage au lot 4 ter). */
export const DEFAULT_CROP: CropRect = { x: 0.15, y: 0.15, width: 0.7, height: 0.7 };

/** Longueur maximale du texte « Que cherchez-vous ? ». */
export const SEARCH_QUERY_MAX_LENGTH = 60;

/** Lot 4, temps 1 bis : analyse automatique d'une vidéo du téléphone. Étage 1
 * sur l'appareil (images nettes et différentes, réduites) ; étage 2 par une
 * IA, seulement avec le consentement « analyse_video_ia ». La vidéo entière ne
 * quitte jamais l'appareil. (Lien TikTok ou Instagram : jusqu'à 16 images,
 * extraites par le service vidéo séparé.) */
export const VIDEO_AI = {
  /** Images envoyées au plus (8 à 12 quand la vidéo en offre autant de différentes). */
  maxFrames: 12,
  /** Grand côté des images envoyées, en pixels. */
  frameEdge: 512,
  /** Moments proposés par l'IA. */
  moments: 3,
  /** Texte de l'utilisateur : quelques mots (la limite haute est SEARCH_QUERY_MAX_LENGTH). */
  queryMinLength: 2,
} as const;

/** Un moment proposé : une des images envoyées, et le cadre de la pièce. */
export interface VideoMoment {
  /** Position de l'image dans l'envoi (0 = la première). */
  frame: number;
  /** Cadre de la pièce dans cette image, en proportions 0–1. */
  box: CropRect;
}

export interface VideoMomentsResponse {
  moments: VideoMoment[];
}

/** La fonction est-elle active sur le serveur (clé d'API présente) ? */
export interface VideoAiStatus {
  enabled: boolean;
}

export type VideoAiErrorCode =
  | "video_ai_disabled"
  | "video_ai_consent_required"
  | "video_ai_user_limit"
  | "video_ai_global_limit"
  | "video_ai_unavailable"
  | "invalid_frames";

/** Plafond des recherches atteint (lot 4 quater) : réponse 429 du lancement
 * d'une recherche, et de l'analyse automatique avant tout envoi à l'IA.
 * « day » : tout le service, jusqu'à minuit (heure de Paris) ; « month » : tout
 * le service, cycle mensuel de SerpApi, de nouveau possible le jour
 * `resumesOn` (son prochain renouvellement, date de Paris « AAAA-MM-JJ ») ;
 * « user » : la part de la personne pour la journée. */
export type SearchCapacityLimit = "day" | "month" | "user";
export const SEARCH_CAPACITY_LIMITS = ["day", "month", "user"] as const satisfies readonly SearchCapacityLimit[];
export const SEARCH_CAPACITY_ERRORS = {
  day: "search_capacity_day",
  month: "search_capacity_month",
  user: "search_capacity_user",
} as const satisfies Record<SearchCapacityLimit, string>;

export interface SearchCapacityReached {
  limit: SearchCapacityLimit;
  /** Plafond du mois seulement : jour du prochain renouvellement (« AAAA-MM-JJ »), sinon null. */
  resumesOn: string | null;
}

export interface SearchCapacityErrorBody extends ApiErrorBody {
  resumesOn?: string;
}

/** Une vraie date du calendrier, au format « AAAA-MM-JJ ». */
export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Lit le corps d'une erreur sans lui faire confiance ; null si ce n'est pas un plafond atteint. */
export function parseSearchCapacityError(body: unknown): SearchCapacityReached | null {
  if (typeof body !== "object" || body === null || !("error" in body)) return null;
  const limit = SEARCH_CAPACITY_LIMITS.find((candidate) => SEARCH_CAPACITY_ERRORS[candidate] === body.error);
  if (!limit) return null;
  const resumesOn = limit === "month" && "resumesOn" in body && isCalendarDay(body.resumesOn) ? body.resumesOn : null;
  return { limit, resumesOn };
}

/** Compteur des recherches, lu sans rien réserver (lot limites annoncées,
 * GET /api/searches/capacity) : l'app annonce une pause du service, ou les
 * dernières recherches du jour, AVANT qu'on prépare une photo. Instants en
 * ISO 8601 (UTC) ; l'app les affiche à l'heure de l'appareil.
 * - user : la part de la personne pour la journée (heure de Paris), en
 *   photos ; remaining = limit − used, jamais négatif ; resetsAt : le minuit
 *   (heure de Paris) qui vient ;
 * - service : ouvert, ou en pause jusqu'à `reopensAt` (plafond du jour :
 *   minuit, heure de Paris ; du mois : minuit du jour du renouvellement) ;
 * - remainingToday : ce que la personne peut encore lancer aujourd'hui, le
 *   plus petit de sa part et de ce que le service peut encore servir
 *   (converti prudemment en photos par le serveur). */
export interface SearchCapacityStatus {
  user: { used: number; limit: number; remaining: number; resetsAt: string };
  service: { status: "open" } | { status: "paused"; reason: Exclude<SearchCapacityLimit, "user">; reopensAt: string };
  remainingToday: number;
  /** Part du mois (lot quotas, 0053) : absente d'un serveur sans elle ; null : aucune part du mois pour vous. */
  monthlyQuota?: SearchMonthlyQuota | null;
  /** Précision par écrit (lot 7A) : présent (true) quand la recherche
   * « autres boutiques » peut partir avec les mots du membre
   * (WORDS_SHOP_SEARCH_ENABLED) ; l'app affiche alors la note qui le dit.
   * Absent : éteint, ou ancien serveur. */
  wordsShop?: boolean;
  /** Précision par écrit avec l'IA (lot 7B) : présent (true) quand les deux
   * interrupteurs sont allumés ; l'app montre alors la note et, si l'accord
   * manque, la demande d'accord. Absent : éteint, ou ancien serveur. */
  namedPieceAi?: boolean;
}

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isInstant(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
}

/** Lit le compteur sans lui faire confiance ; null si la forme est mauvaise (l'app n'affiche alors rien). */
export function parseSearchCapacityStatus(value: unknown): SearchCapacityStatus | null {
  const user = fieldOf(value, "user");
  const [used, limit, remaining, resetsAt] = ["used", "limit", "remaining", "resetsAt"].map((key) => fieldOf(user, key));
  const remainingToday = fieldOf(value, "remainingToday");
  if (!isCount(used) || !isCount(limit) || !isCount(remaining) || !isInstant(resetsAt) || !isCount(remainingToday)) return null;
  const parsedUser = { used, limit, remaining, resetsAt };
  const service = fieldOf(value, "service");
  const status = fieldOf(service, "status");
  if (status === "open") return { user: parsedUser, service: { status }, remainingToday };
  const reason = fieldOf(service, "reason");
  const reopensAt = fieldOf(service, "reopensAt");
  if (status !== "paused" || (reason !== "day" && reason !== "month") || !isInstant(reopensAt)) return null;
  return { user: parsedUser, service: { status, reason, reopensAt }, remainingToday };
}

function isProportion(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/** Lit la réponse du serveur sans lui faire confiance : moments distincts,
 * numéros d'images existants, cadres dans l'image. Null si la forme est
 * mauvaise. */
export function parseVideoMomentsResponse(value: unknown, frameCount: number): VideoMoment[] | null {
  if (typeof value !== "object" || value === null || !("moments" in value) || !Array.isArray(value.moments)) return null;
  const moments: VideoMoment[] = [];
  for (const item of value.moments) {
    if (typeof item !== "object" || item === null || !("frame" in item) || !("box" in item)) return null;
    const { frame, box } = item;
    if (typeof frame !== "number" || !Number.isInteger(frame) || frame < 0 || frame >= frameCount) return null;
    if (typeof box !== "object" || box === null || !("x" in box) || !("y" in box) || !("width" in box) || !("height" in box)) return null;
    const { x, y, width, height } = box;
    if (!isProportion(x) || !isProportion(y) || !isProportion(width) || !isProportion(height)) return null;
    if (width <= 0 || height <= 0 || x + width > 1.001 || y + height > 1.001) return null;
    if (moments.some((moment) => moment.frame === frame)) return null;
    moments.push({ frame, box: { x, y, width, height } });
  }
  return moments.length <= VIDEO_AI.moments ? moments : null;
}

/** Messages enregistrés par le serveur quand une recherche échoue : l'app
 * s'en sert pour distinguer « rien trouvé » (proposer de recadrer) d'une
 * panne (proposer de réessayer). Source unique pour les deux côtés. */
export const SEARCH_FAILURE_MESSAGES = {
  noMatch: "Aucun produit identifié sur cette image.",
  technical: "La recherche visuelle a échoué.",
} as const;

/** Corps de POST /api/searches/prepare. `sourceUrl` (facultatif) : le lien
 * de la vidéo d'où vient la capture. Le serveur n'en garde que l'adresse
 * publique d'une vidéo TikTok ou Instagram reconnue (normalizeVideoLink) ; il
 * ne demande rien à la plateforme et ne récupère aucune image. */
export interface CreateSearchRequest {
  sourceUrl?: string;
}

/** Corps de POST /api/searches/:id/text (voie B, lot c) : une recherche
 * Google Shopping avec les mots de la personne, ajoutée à la MÊME recherche,
 * une seule fois. `words` : SEARCH_QUERY_MAX_LENGTH caractères au plus. Les
 * mots ne sont ni enregistrés, ni journalisés, ni mis en cache. */
export interface RunTextSearchRequest {
  words: string;
}

/** Refus propres à la recherche par mots (le plafond des recherches garde
 * ses codes, SEARCH_CAPACITY_ERRORS) :
 * - alreadyUsed : déjà lancée pour cette recherche (409) — l'app retire
 *   l'invitation ;
 * - unavailable : fonction coupée sur le serveur (404) ;
 * - notAllowed : recherche non admissible, ou budget de la photo épuisé (409). */
export const TEXT_SEARCH_ERRORS = {
  alreadyUsed: "text_search_already_used",
  unavailable: "text_search_unavailable",
  notAllowed: "text_search_not_allowed",
} as const;

export interface ProductMatchClickResponse {
  url: string;
}

/** D'où l'utilisateur a ouvert un lien marchand. Envoyé par l'app, mais plus
 * enregistré par le serveur depuis le 30 décembre 2026 (avis de l'avocat,
 * points 9 et 10 : routes/productMatches.ts) ; les lignes d'avant le gardent. Source unique : le mobile et le
 * backend importent `MERCHANT_LINK_CONTEXTS` plutôt que de dupliquer la
 * liste, pour qu'une faute de frappe ou un contexte oublié soit impossible. */
export const MERCHANT_LINK_CONTEXTS = ["result", "similar", "vault", "wishlist", "post", "price_alert", "received"] as const;
export type MerchantLinkContext = (typeof MERCHANT_LINK_CONTEXTS)[number];

export interface TrackProductMatchClickRequest {
  context?: MerchantLinkContext;
}

/** Galerie d'une pièce (retours du build 4) : photos rendues au plus. */
export const PRODUCT_MATCH_PHOTOS_MAX = 6;

/** GET /api/product-matches/:id/photos (retours du build 4, galerie d'une
 * pièce ; interrupteur serveur MERCHANT_GALLERY_ENABLED, éteint par défaut) :
 * les autres photos d'un résultat d'une recherche de la personne, lues sur la
 * page publique de la boutique. Adresses https, PRODUCT_MATCH_PHOTOS_MAX au
 * plus, sans doublon, toutes sur le site de la boutique ou sur l'hôte de la
 * grande image déjà affichée ; la première est l'image déjà affichée
 * (imageHdUrl, sinon imageUrl) quand elle figure dans la liste. Liste vide :
 * aucune galerie (interrupteur éteint, pas de page de boutique, page
 * illisible, plafond atteint) — jamais une erreur. 404 « product_match_not_found »
 * : résultat inexistant ou d'une autre personne (même réponse). */
export interface ProductMatchPhotosResponse {
  photos: string[];
  /** Retours du build 5 (interrupteur MERCHANT_PAGE_FACTS_ENABLED allumé) :
   * le prix lu sur la page, seulement si le résultat n'a PAS de prix et que
   * la devise est celle du pays de la recherche. Absent sinon. */
  offer?: ShopOffer;
  /** Même interrupteur : l'image principale de la page, téléchargée et
   * mesurée par notre serveur (la première d'au moins 800 px de petit côté,
   * sinon la plus grande d'au moins 400 px). Absente : aucune assez grande,
   * page illisible, interrupteur éteint. */
  image?: ShopImage;
  /** Même interrupteur (27 décembre 2026) : les tailles de la pièce et leur
   * disponibilité, quand la page les dit sans aucun doute. Absent sinon. Une
   * app plus ancienne l'ignore. */
  sizes?: ShopSizes;
}

/** Une taille lue sur la page de la boutique, écrite comme la boutique. */
export interface ShopSize {
  label: string;
  /** En vente (true) ou épuisée (false) ; absente : la boutique ne dit rien. */
  inStock?: boolean;
}

/** Les tailles d'une pièce, dans l'ordre de la boutique (40 au plus). */
export interface ShopSizes {
  list: ShopSize[];
  /** Heure de la lecture de la page (ISO 8601). */
  readAt: string;
}

// ---- Page de la boutique : prix et image lus par notre serveur (retours du build 5) ----

/** Un prix lu par notre serveur sur la page publique de la boutique, pour une
 * proposition que Google donnait sans prix. Toujours avec sa devise (celle du
 * pays de la recherche) ; jamais un prix barré ni un prix « de référence ». */
export interface ShopOffer {
  /** Le prix (> 0), dans `currency`. */
  price: number;
  /** Code de trois lettres (ex. « EUR »), lu sur la page. */
  currency: string;
  /** Présent (true) quand la page affiche plusieurs prix (tailles,
   * couleurs) : `price` est le plus bas, à dire « à partir de ». */
  from?: true;
  /** Disponibilité lue sur la page : true « en stock » (au moins une offre),
   * false « épuisée » (toutes). Absente : inconnue (précommande, rien de dit).
   * À n'afficher que si Google n'a rien dit (`inStock` de la proposition absent). */
  inStock?: boolean;
  /** Heure de la lecture de la page (ISO 8601). */
  readAt: string;
}

/** L'image principale d'une page de boutique, vérifiée par notre serveur. */
export interface ShopImage {
  /** Adresse https (sur le site de la boutique, ou là où notre serveur a vu l'image). */
  url: string;
  width: number;
  height: number;
}

/** GET /api/product-matches/:id/offer (interrupteur MERCHANT_PAGE_FACTS_ENABLED) :
 * le prix lu sur la page de la boutique d'un résultat SANS prix d'une
 * recherche de la personne. `offer: null` pour toute difficulté (interrupteur
 * éteint, résultat qui a déjà un prix, page de Google, page illisible,
 * boutique en pause, devise d'un autre pays, prix ambigu, plafonds, limite
 * du membre) — jamais une erreur. 404 « product_match_not_found » : résultat
 * inexistant ou d'une autre personne (même réponse). */
export interface ProductMatchOfferResponse {
  offer: ShopOffer | null;
}

export type VaultCategory = "clothing" | "watches" | "accessories" | "shoes" | "bags" | "home" | "other";

export interface VaultItem {
  id: string;
  title: string;
  imageUrl: string;
  /** Image haute définition du marchand, quand la pièce vient du Spotter et
   * garde son image d'origine — à afficher en priorité, avec repli sur
   * `imageUrl`. Null pour une photo personnelle. */
  imageHdUrl: string | null;
  /** Couleur unie des bords de la vignette ("#rrggbb"), mesurée par le
   * serveur (lot couleur des bords) ; absente : bords non uniformes, pas
   * encore mesurée, ou fonction coupée. */
  edgeColor?: string;
  category: VaultCategory;
  /** « Achat vérifié » : la boutique a accepté la vente pour de bon. Jamais pour une pièce ajoutée à la main. */
  verified: boolean;
  /** « Achat signalé par la boutique » : elle peut encore refuser la vente (migration 0071). Jamais avec `verified`. */
  reported?: boolean;
  /** Une pièce ajoutée toute seule (migration 0071) : false, le membre seul la voit ; true, il l'a montrée, elle suit alors
   * « Montrer mes achats à mes amis ». Absent : ajoutée à la main, elle suit ce réglage. */
  friendsSee?: boolean;
  productMatchId: string | null;
  createdAt: string;
}

/** Détail d'un objet (GET /api/vault/:id) — ajoute le nombre de
 * publications "achat" qui le montrent, pour avertir l'utilisateur avant
 * un retrait qui les supprimerait aussi. */
export interface VaultItemDetail extends VaultItem {
  purchasePostCount: number;
  /** Marchand de la pièce identifiée d'origine — null pour une pièce
   * ajoutée à la main (aucun bouton « Voir chez le marchand »). */
  merchantName: string | null;
  merchantUrl: string | null;
  affiliateUrl: string | null;
  /** Publication « achat » qui montre déjà cette pièce (la plus récente),
   * ou null. Une pièce ne se partage qu'une fois à la fois (Lot F). */
  sharedPost: { id: string; privacy: PrivacyLevel; createdAt: string } | null;
}

// `friendsSee` : seulement pour une pièce ajoutée toute seule (404 sinon).
export interface UpdateVaultItemRequest {
  title?: string;
  category?: VaultCategory;
  friendsSee?: boolean;
}

/** Réponse de POST /api/vault. `alreadyInVault` : la même proposition du
 * Spotter était déjà dans le Vault de la personne — c'est cette pièce qui
 * est renvoyée et rien n'est créé (un second « Je l'ai achetée » ne fait
 * plus de doublon). Absent d'un ancien serveur. */
export interface CreateVaultItemResponse extends VaultItem {
  alreadyInVault?: boolean;
}

export interface VaultPage {
  items: VaultItem[];
  nextCursor: string | null;
  /** Nombre total d'objets, tous les toutes pages confondues — seulement
   * calculé pour la première page (sans curseur), `null` au-delà. */
  totalCount: number | null;
}

export interface WishlistItem {
  id: string;
  title: string;
  imageUrl: string;
  /** Image haute définition du marchand (pièce venue du Spotter), avec
   * repli sur `imageUrl`. */
  imageHdUrl: string | null;
  /** Couleur unie des bords de la vignette ("#rrggbb"), mesurée par le
   * serveur (lot couleur des bords) ; absente : bords non uniformes, pas
   * encore mesurée, ou fonction coupée. */
  edgeColor?: string;
  reference: string | null;
  priceMin: number | null;
  currency: string | null;
  merchantName: string | null;
  merchantUrl: string | null;
  /** Lien affilié de la pièce identifiée d'origine, s'il existe. */
  affiliateUrl: string | null;
  productMatchId: string | null;
  createdAt: string;
}

export interface CreateWishlistItemRequest {
  title: string;
  imageUrl: string;
  reference?: string | null;
  priceMin?: number | null;
  currency?: string | null;
  merchantName?: string | null;
  merchantUrl?: string | null;
  productMatchId?: string | null;
}

export interface WishlistPage {
  items: WishlistItem[];
  nextCursor: string | null;
}

/** Détail d'une envie (GET /api/wishlist/:id) : ajoute sa publication
 * « envie » si elle a été republiée (une seule à la fois, lot 5). */
export interface WishlistItemDetail extends WishlistItem {
  sharedPost: { id: string; privacy: PrivacyLevel; createdAt: string } | null;
  /** Sa proposition d'origine est déjà dans le Vault de la personne : la
   * fiche affiche « Ajoutée au Vault » au lieu de « Je l'ai achetée ».
   * Absent d'un ancien serveur. */
  inVault?: boolean;
}

// ---- Partage d'une envie (lot 5, section 5.C) ----
// Toujours un geste volontaire : les envies restent privées par défaut.

/** Republier une envie sur son profil (publication « envie »). */
export interface RepublishWishRequest {
  privacy: PrivacyLevel;
}

/** Envoyer une envie à une personne sur Spotto. */
export interface SendPieceRequest {
  recipientId: string;
}

/** Une pièce reçue (onglet « Reçues ») : un instantané de l'envie au moment
 * de l'envoi, avec la copie de son image faite par notre serveur. */
export interface ReceivedPiece {
  id: string;
  sender: PostAuthor;
  title: string;
  /** Null quand l'image a été retirée par la modération (`imageRemoved`). */
  imageUrl: string | null;
  imageThumbUrl: string | null;
  /** Lot 5 : image retirée par la modération (droits sur l'image) — afficher
   * « Image indisponible », le titre et le lien du marchand. */
  imageRemoved: boolean;
  merchantName: string | null;
  /** Lien à ouvrir : affilié s'il existe, sinon le lien marchand ; null sans marchand. */
  merchantUrl: string | null;
  /** true quand `merchantUrl` est un lien affilié (mention obligatoire). */
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  productMatchId: string | null;
  priceMin: number | null;
  currency: string | null;
  createdAt: string;
}

export interface ReceivedPiecesPage {
  pieces: ReceivedPiece[];
  nextCursor: string | null;
}

export interface PublicProfile {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isFollowing: boolean;
  /** Compte privé (migration 0045) ; absent d'un serveur plus ancien. */
  isPrivate?: boolean;
  /** Suivre / Demandé / Abonné(e) (migration 0045) ; absent d'un serveur plus ancien. */
  followState?: FollowState;
}

/** Profil d'un autre utilisateur (Lot Q, décision 6). Jamais le nombre de
 * pièces de son Vault. Son Vault et ses Envies seulement s'il a choisi de les
 * montrer à ses amis et que le visiteur en est un (`friendShelves`, migration
 * 0058), par leurs propres routes. */
export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  followersCount: number;
  followingCount: number;
  /** Publications que le visiteur peut voir (jamais le Vault). */
  postsCount: number;
  isFollowing: boolean;
  /** true quand c'est le profil de la personne connectée elle-même. */
  isMe: boolean;
  /** Compte privé (migration 0045). Pour un visiteur qui n'est pas un abonné
   * accepté, le profil ne montre alors que nom, photo, bio et compteurs. */
  isPrivate?: boolean;
  /** Suivre / Demandé / Abonné(e) (migration 0045). */
  followState?: FollowState;
  /** Son lien en bio (migration 0049) : null s'il n'en a pas ou s'il est
   * suspendu ; absent sans 0049, et pour qui n'est pas un abonné accepté de
   * son compte privé (qui ne reçoit que nom, photo, bio et compteurs). */
  linkUrl?: string | null;
  /** Étagères des amis (migration 0058) : présent seulement quand au moins
   * une étagère est ouverte à CE visiteur (amis, sans blocage, compte non
   * suspendu, réglage allumé) ; absent dans tous les autres cas, sans dire
   * pourquoi. */
  friendShelves?: FriendShelvesOpen;
}

/** « wish » (lot 5) : une envie republiée sur son profil — jamais un achat,
 * jamais de badge d'achat vérifié. */
export type PostType = "lifestyle" | "purchase" | "wish";
export const POST_TYPES = ["lifestyle", "purchase", "wish"] as const satisfies readonly PostType[];

export interface PostAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface PostVaultItem {
  id: string;
  title: string;
  verified: boolean;
}

/** Publication « envie » : la pièce, son marchand et son prix. */
export interface PostWish {
  title: string;
  merchantName: string | null;
  /** Lien à ouvrir : affilié s'il existe, sinon le lien marchand ; null sans marchand. */
  merchantUrl: string | null;
  /** true quand `merchantUrl` est un lien affilié (mention obligatoire). */
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  productMatchId: string | null;
  priceMin: number | null;
  currency: string | null;
}

/** Une pièce taguée sur une publication (étape 1.E) — issue soit d'un objet
 * du Vault de l'auteur, soit d'un `product_match` d'une de ses recherches
 * récentes. `merchantUrl`/`merchantName` restent `null` pour une pièce
 * d'origine Vault (aucun lien marchand associé dans ce cas). */
export interface PostTaggedPiece {
  id: string;
  productName: string;
  imageUrl: string;
  merchantName: string | null;
  /** Lien à ouvrir : affilié s'il existe, sinon le lien marchand ; null pour une pièce du Vault. */
  merchantUrl: string | null;
  /** true quand `merchantUrl` est un lien affilié (mention obligatoire). */
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  productMatchId: string | null;
}

// ---- Un essai publié dans le Fil (migration 0067, 30 décembre 2026) ----
// Le membre publie l'image de son essai avec les pièces essayées, et peut
// demander l'avis des personnes qui voient la publication. C'est une
// publication « Une photo » ordinaire (visibilité, « j'aime », commentaires,
// signalement, suppression), sauf pour son image : l'app y écrit toujours
// « Image générée par IA ». Une app plus ancienne (niveau de vocabulaire
// sous 3), qui ne sait pas l'écrire, reçoit la publication sans son image,
// avec ses pièces dans `taggedPieces`.

/** « yes_no » : « Oui » ou « Non » (une image). « which » : une réponse par image, donc par pièce. */
export type PostTryonVoteKind = "yes_no" | "which";

export interface PostTryonVote {
  kind: PostTryonVoteKind;
  /** Réponses par choix, dans l'ordre : [oui, non], ou une par pièce. null :
   * ce lecteur n'a pas encore répondu (l'auteur, lui, les voit toujours).
   * Jamais qui a répondu quoi. */
  counts: number[] | null;
  /** La réponse de ce lecteur : sa place dans `counts` ; null : aucune. */
  choice: number | null;
}

export interface PostTryon {
  /** Une à cinq pièces ; avec plusieurs images, la pièce n est celle de l'image n. Vide seulement quand le serveur n'a pas
   * pu les lire : l'image reste celle d'un essai. */
  pieces: MessageWishCard[];
  /** null : la publication ne demande pas d'avis (ou plus, l'essayage étant éteint). */
  vote: PostTryonVote | null;
}

/** POST /api/posts/:id/tryon-vote : répond, ou change sa réponse. Réponse : PostTryonVote. */
export interface PostTryonVoteRequest {
  choice: number;
}

/** Entrée envoyée par le client pour taguer une pièce à la création d'une
 * publication : exactement l'une des deux origines. */
export type TaggedPieceInput = { vaultItemId: string } | { productMatchId: string };

export interface Post {
  id: string;
  type: PostType;
  caption: string | null;
  /** Null quand l'image copiée d'une envie a été retirée par la modération
   * (`mediaRemoved`). */
  mediaUrl: string | null;
  /** Lot 5 : image copiée retirée par la modération (droits sur l'image) —
   * la publication reste, avec « Image indisponible ». */
  mediaRemoved: boolean;
  /** « Achat » venu du Spotter : image haute définition du marchand, avec
   * repli sur `mediaUrl`. Null sinon. */
  mediaHdUrl: string | null;
  /** Photo publiée : miniature (480 px) pour les grilles. Null pour un
   * « achat » ou une photo publiée avant l'optimisation. */
  mediaThumbUrl: string | null;
  privacy: PrivacyLevel;
  createdAt: string;
  author: PostAuthor;
  vaultItem: PostVaultItem | null;
  /** Publication « envie » (lot 5) ; null pour les autres types. */
  wish: PostWish | null;
  taggedPieces: PostTaggedPiece[];
  reactionCount: number;
  viewerHasReacted: boolean;
  /** Les « j'aime » n'ont pas pu être lus : les deux valeurs au-dessus (0, non) ne veulent rien dire, l'app garde ce
   * qu'elle affiche. Absent sinon. */
  likesUnread?: true;
  /** Commentaires visibles (Lot F). */
  commentCount: number;
  /** Toutes les photos, la première comprise, quand il y en a au moins deux (migration 0047). */
  media?: PostPhoto[];
  /** Membres identifiés que ce lecteur peut voir (migration 0047) ; absent quand il n'y en a aucun. */
  people?: PostAuthor[];
  /** Le lecteur a enregistré cette publication (migration 0048) ; absent sans 0048 : l'app cache le signet. */
  viewerHasSaved?: boolean;
  /** Sa collection où elle est rangée, ou null (migration 0048) : vu de lui seul. */
  viewerSavedCollectionId?: string | null;
  /** Épinglée sur le profil depuis cette date, ou null (migration 0049) : sur
   * ses propres publications seulement ; absent sans 0049 (l'app cache l'entrée). */
  pinnedAt?: string | null;
  /** Un essai publié, avec ses pièces et l'avis demandé (migration 0067) ; absent sinon. Présent : l'image est générée par
   * IA, et l'app l'écrit. */
  tryon?: PostTryon;
}

// Commentaires (Lot F, section 5.A du programme) : à plat, 1 000 caractères
// au plus ; le compteur de caractères ne s'affiche qu'à partir de 900.
export const COMMENT_MAX_LENGTH = 1000;
export const COMMENT_COUNTER_FROM = 900;

export interface PostComment {
  id: string;
  body: string;
  createdAt: string;
  author: PostAuthor;
  /** Son propre commentaire, ou un commentaire sous sa propre publication. */
  canDelete: boolean;
  /** Réponse : le commentaire d'origine (migration 0046). Absent ou null : commentaire ordinaire. */
  parentId?: string | null;
  /** « J'aime » du commentaire, sans les comptes en blocage avec le lecteur (migration 0046, « v=2 »). */
  likeCount?: number;
  viewerHasLiked?: boolean;
  /** Mentions à transformer en liens ; tout autre « @pseudo » reste un simple texte. */
  mentions?: CommentMention[];
  /** Réponses montrées à ce lecteur (commentaire d'origine seulement). */
  replyCount?: number;
}

export interface CommentsPage {
  comments: PostComment[];
  nextCursor: string | null;
}

export interface ReactToPostResponse {
  reactionCount: number;
  viewerHasReacted: boolean;
}

export interface FeedPage {
  posts: Post[];
  nextCursor: string | null;
}

/** Types de consentement enregistrés (une seule liste, serveur et app). */
export const CONSENT_TYPES = ["terms", "privacy_policy", "age_declaration", "analytics", "marketing_email", "analyse_video_ia", "affiliate_links", "piece_trends"] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

/** Consentements facultatifs : ils peuvent être refusés ou retirés à tout
 * moment (chaque choix est un nouvel événement daté). « analyse_video_ia »
 * (lot 4, temps 1 bis) : quelques images réduites d'une vidéo envoyées à un
 * prestataire d'IA pour y trouver la pièce. « affiliate_links » (30 décembre
 * 2026, migration 0062) : compter un achat fait par un « Lien affilié ».
 * « analytics » et « piece_trends » (avis de l'avocat du 30 décembre 2026,
 * point 13, migration 0076) : deux cases SÉPARÉES, les statistiques d'usage
 * que reçoit PostHog, et les pièces qui plaisent, que garde notre serveur.
 * Accepter ou retirer l'une ne change jamais l'autre. */
export const OPTIONAL_CONSENTS: readonly ConsentType[] = ["analytics", "analyse_video_ia", "affiliate_links", "piece_trends"];

/** Documents juridiques dont l'acceptation est enregistrée avec sa version. */
export type LegalDocumentType = "terms" | "privacy_policy";

/** Version en vigueur de chaque document (Lot Q, bloc 5). À changer à
 * chaque modification du texte : le serveur refuse l'acceptation d'une
 * autre version, et l'historique garde la version acceptée. */
export const LEGAL_DOCUMENT_VERSIONS: Record<LegalDocumentType, string> = {
  terms: "projet-2026-09-25",
  // 2026-09-29 : serveur déménagé à Francfort (UE) ; 2026-09-30 : rapports
  // d'erreur (Sentry) et statistiques d'usage facultatives (PostHog) —
  // simples informations, pas de nouvelle acceptation (décisions du
  // fondateur) ; pour PostHog, c'est le consentement « statistiques » qui fait foi.
  // « projet-2026-09-30-b » (lot 3) : langue et thème enregistrés sur
  // l'appareil — simple information, sans nouvelle acceptation ni message.
  // « projet-2026-10-05 » (lot 3bis) : identifiant d'installation pseudonyme
  // dans les rapports de plantage de l'app iPhone — simple information, sans
  // nouvelle acceptation ni message (décision du fondateur).
  // « projet-2026-10-05-b » (lot 4) : vidéo importée lue seulement sur
  // l'appareil, jamais envoyée ni conservée — simple information, sans
  // nouvelle acceptation ni message (décision du fondateur).
  // « projet-2026-10-06 » (lot 4, temps 1 bis ; remplace le brouillon
  // « -10-05-c », jamais publié) : analyse automatique d'une vidéo par une IA
  // (Anthropic, États-Unis ; ce que prévoient ses conditions : pas
  // d'entraînement, suppression sous 30 jours, exceptions, lieux), seulement
  // avec le consentement « analyse_video_ia » — simple information, sans
  // nouvelle acceptation (décision du fondateur, 2026-10-06 : le consentement
  // propre à la fonction, demandé à son premier usage, fait foi ; à confirmer
  // par le juriste).
  // « projet-2026-10-25 » (petit lot) : les mots tapés ne partent plus avec
  // l'image vers SerpApi et Google, et ne sont plus enregistrés avec la
  // recherche ; la description d'une vidéo n'est pas enregistrée — simple
  // information, sans nouvelle acceptation ni message (décision du fondateur).
  // « projet-2026-10-27 » (petit lot 2) : les mots tapés ne sont envoyés ni à
  // SerpApi ni à Google, ni enregistrés ; sous une photo, notre serveur s'en
  // sert seulement pour trier les propositions — simple information, sans
  // nouvelle acceptation ni message (décision du fondateur du 2026-10-27).
  // « projet-2026-11-05 » (lot politique exacte) : la voie C décrite
  // interrupteurs allumés — recherche de la même pièce dans d'autres boutiques
  // (une IA d'Anthropic lit les titres et les sites des premiers résultats,
  // jamais l'image ni les mots, sans consentement), « Que cherchez-vous ? »
  // (les mots partent vers SerpApi puis Google Shopping), cache commun de 24 h,
  // aucun identifiant du compte transmis à SerpApi ni à Google — simple
  // information, sans nouvelle acceptation, AVEC le court message promis par
  // la section « Modifications » (POLICY_UPDATE_NOTICE ci-dessous). Textes du
  // document pour l'avocat du 2026-11-05 ; à valider par le fondateur.
  privacy_policy: "projet-2026-11-05",
};

/** Suivi des erreurs (lot 2) : seule adresse Sentry admise, région UE
 * (Francfort) — serveur comme site. */
export const SENTRY_EU_DSN_PATTERN = /^https:\/\/[a-f0-9]+@o\d+\.ingest\.de\.sentry\.io\/\d+$/;

/** Âge minimum pour utiliser Spotto (décision du fondateur, 2026-09-25) :
 * simple déclaration à l'inscription, aucune vérification d'âge. */
export const MINIMUM_AGE = 15;

/** Là où il faut être plus âgé (décision du fondateur, 30 décembre 2026 : 18
 * ans aux États-Unis au départ). La SEULE table des âges : le serveur la
 * vérifie à l'inscription, l'app la lit pour ses textes. Pays en deux lettres. */
export const MINIMUM_AGE_BY_COUNTRY: Readonly<Record<string, number>> = { US: 18 };

/** L'âge demandé à une personne dont on connaît ces pays : le plus élevé. */
export function minimumAgeFor(countries: readonly string[]): number {
  return Math.max(MINIMUM_AGE, ...countries.map((country) => MINIMUM_AGE_BY_COUNTRY[country] ?? MINIMUM_AGE));
}

/** Consentements enregistrés avec la version du texte accepté : les deux
 * documents, et la déclaration d'âge (« Je certifie avoir au moins 15 ans »). */
export type VersionedConsentType = LegalDocumentType | "age_declaration" | "analytics" | "analyse_video_ia" | "affiliate_links" | "piece_trends";

export const CONSENT_VERSIONS: Record<VersionedConsentType, string> = {
  ...LEGAL_DOCUMENT_VERSIONS,
  age_declaration: `${MINIMUM_AGE}-ans-2026-09-25`,
  // Texte de la case « statistiques d'usage » : celui de l'avocat du 30 décembre 2026, qui nomme PostHog.
  analytics: "statistiques-2026-12-30",
  // Texte de l'écran « Analyse automatique de la vidéo » (lot 4, temps 1 bis).
  // Texte complété le 2026-10-06 (durée de conservation chez Anthropic), avant
  // toute mise en ligne : aucun accord n'avait été donné sur la version du 10-05.
  // « analyse-video-ia-2026-11-15 » (lot « vidéo auto ») : un seul texte pour
  // les deux écrans d'accord, vidéo du téléphone (12 images au plus, la vidéo
  // ne quitte pas l'appareil) ET lien TikTok ou Instagram (vidéo publique
  // récupérée par le service vidéo de Spotto sans être gardée, 16 images au
  // plus). Texte à faire valider par le juriste avant d'allumer l'analyse des liens.
  analyse_video_ia: "analyse-video-ia-2026-11-15",
  // Texte de la question « Ouvrir avec un lien affilié » (30 décembre 2026, demandé
  // par l'avocat). Il remplace « Vos achats vous rapportent » (version sans « -b »),
  // jamais mis en ligne : aucun accord n'avait été donné sur l'ancien texte.
  affiliate_links: "liens-affilies-2026-12-30-b",
  // Texte de la case « pièces qui plaisent » : mot pour mot celui de l'avocat (30 décembre 2026, point 13).
  piece_trends: "pieces-qui-plaisent-2026-12-30",
};

/** Versions dont l'acceptation reste valable. Une mise à jour qui demande
 * seulement d'INFORMER (ex. lieu d'hébergement) garde les versions
 * précédentes dans la liste : personne n'a à accepter de nouveau. Une mise à
 * jour qui demande une nouvelle acceptation remet la liste à la seule
 * version en vigueur. Une nouvelle acceptation se fait toujours dans la
 * version en vigueur (CONSENT_VERSIONS). À faire valider par le juriste :
 * quels changements relèvent de l'un ou de l'autre. */
export const ACCEPTED_CONSENT_VERSIONS: Record<VersionedConsentType, readonly string[]> = {
  terms: ["projet-2026-09-25"],
  privacy_policy: ["projet-2026-09-25", "projet-2026-09-29", "projet-2026-09-30", "projet-2026-09-30-b", "projet-2026-10-05", "projet-2026-10-05-b", "projet-2026-10-06", "projet-2026-10-25", "projet-2026-10-27", "projet-2026-11-05"],
  age_declaration: [CONSENT_VERSIONS.age_declaration, "18-ans-2026-12-30"],
  // L'accord donné sur l'ancien texte (lot 2) reste valable : même but, mêmes
  // données, même destinataire (PostHog, nommé dans la politique acceptée avec
  // lui). Le nouveau texte le nomme dans la case ; personne n'a à répondre de nouveau.
  analytics: ["statistiques-2026-09-30", CONSENT_VERSIONS.analytics],
  // La version du 2026-10-06 (vidéo du téléphone seulement) reste valable pour
  // une vidéo du téléphone : personne n'a à accepter de nouveau. Elle ne vaut
  // PAS pour un lien (VIDEO_LINK_CONSENT_VERSIONS ci-dessous).
  analyse_video_ia: ["analyse-video-ia-2026-10-06", CONSENT_VERSIONS.analyse_video_ia],
  affiliate_links: [CONSENT_VERSIONS.affiliate_links],
  piece_trends: [CONSENT_VERSIONS.piece_trends],
};

/** Analyse d'un lien TikTok ou Instagram (lot « vidéo auto ») : seuls les
 * accords donnés sur un texte qui parle des liens comptent (le serveur
 * refuse l'analyse sinon, l'app redemande l'accord avec le texte commun). */
export const VIDEO_LINK_CONSENT_VERSIONS: readonly string[] = [CONSENT_VERSIONS.analyse_video_ia];

/** Anciennes versions qu'une app déjà installée peut encore envoyer (POST
 * /api/consents) : l'accord ou le refus est enregistré sous la version
 * ENVOYÉE, celle du texte que la personne a lu, et ne vaut que pour ce que
 * ce texte couvre (une vidéo du téléphone, pas un lien). Toute autre version
 * que celle en vigueur reste refusée. */
export const LEGACY_RECORDABLE_CONSENT_VERSIONS: Partial<Record<VersionedConsentType, readonly string[]>> = {
  // Un âge plus élevé dans certains pays : sa propre déclaration, enregistrée sous la version envoyée.
  age_declaration: ["18-ans-2026-12-30"],
  // Précision par écrit avec l'IA (lot 7B) : son propre texte d'accord, enregistré lui aussi sous la version envoyée.
  analyse_video_ia: ["analyse-video-ia-2026-10-06", "piece-nommee-ia-2026-12-01"],
  // Les apps installées montrent encore l'ancien texte des statistiques d'usage : enregistré sous sa version.
  analytics: ["statistiques-2026-09-30"],
};

/** Précision par écrit avec l'IA (retours du build 4, lot 7B) : version du
 * texte d'accord montré sous le champ « Quelle pièce ? » (TEXTE PROVISOIRE,
 * à faire valider par la juriste : le lot « textes juridiques » l'écrit dans
 * la politique ; s'il change, cette version change). Enregistrée sous le
 * type « analyse_video_ia » (même nature : une image envoyée à l'IA
 * d'Anthropic ; aucune migration), mais elle ne vaut QUE pour la précision
 * par écrit : elle n'est ni dans ACCEPTED_CONSENT_VERSIONS ni dans
 * VIDEO_LINK_CONSENT_VERSIONS, et les accords donnés pour l'analyse des
 * vidéos ne valent pas pour elle. Les deux choix restent SÉPARÉS, sans
 * migration : chaque lecture filtre la version avant de prendre la ligne la
 * plus récente (le serveur, lib/consents.ts ; GET /api/consents rend le
 * statut des vidéos sans ces lignes, et celui-ci dans `namedPiece`). Accepter
 * ou refuser l'un ne change jamais l'autre. */
export const NAMED_PIECE_CONSENT_VERSION = "piece-nommee-ia-2026-12-01";
export const NAMED_PIECE_CONSENT_VERSIONS: readonly string[] = [NAMED_PIECE_CONSENT_VERSION];

/** La déclaration d'âge que l'app envoie : celle de l'âge demandé dans ce pays
 * (« Je certifie avoir au moins 18 ans » aux États-Unis). */
export function ageDeclarationVersion(minimumAge: number): string {
  return minimumAge > MINIMUM_AGE ? "18-ans-2026-12-30" : CONSENT_VERSIONS.age_declaration;
}

/** Les textes d'accord qui permettent de noter une pièce (« piece_trends »,
 * migration 0076) : le serveur et la base les relisent à chaque ligne. L'accord
 * aux statistiques d'usage (« analytics ») ne vaut JAMAIS ici, ni l'inverse. */
export const USAGE_TRENDS_CONSENT_VERSIONS: readonly string[] = ACCEPTED_CONSENT_VERSIONS.piece_trends;

/** Précision par écrit avec l'IA (lot 7B) : champ facultatif du formulaire de
 * POST /api/searches/:id/run, envoyé par la nouvelle app SEULEMENT quand le
 * membre a écrit la pièce dans le champ, au lancement, avec l'accord donné
 * (jamais « Entourer une autre pièce », jamais un lien analysé, jamais un
 * ancien build). Délai : au-delà, la recherche part sur la zone du membre.
 * 30 décembre 2026 (demande du fondateur : voir quelle pièce sera cherchée) :
 * l'app demande d'abord la pièce écrite (POST `locatePath`, même formulaire,
 * réponse NamedPieceReply), passe la lumière dessus, puis lance la recherche
 * sur cette zone avec `shown` à la place de `value` : l'IA n'est pas rappelée. */
export const NAMED_PIECE_AI = { field: "pieceAi", value: "1", shown: "shown", locatePath: "/api/searches/named-piece", timeoutMs: 8_000, imageEdge: 512 } as const;

/** Réponse de POST /api/searches/named-piece : la zone de la pièce écrite
 * (proportions de l'image entière, dans la zone du membre), ou null (pas
 * reconnue avec assez de certitude, éteint, sans accord, plafond, trop lent) :
 * la recherche porte alors sur la zone du membre. Rien n'est enregistré. */
export interface NamedPieceReply {
  crop: CropRect | null;
}

/** Information à montrer une fois aux personnes connectées après une mise à
 * jour qui ne demande pas de nouvelle acceptation (un identifiant par
 * information, pour ne la montrer qu'une fois). */
export const POLICY_UPDATE_NOTICE = {
  // Version « projet-2026-11-05 » (voie C) : nouvel identifiant, donc montré
  // une fois à toute personne qui a accepté une version antérieure, même si
  // elle avait déjà vu l'information précédente. Remplace l'information du
  // 2026-09-30 (serveur en Europe, erreurs, statistiques), elle-même venue
  // après celle du 2026-09-29 : un seul message à la fois, le plus récent ; le
  // lien mène à la politique entière, qui contient les deux.
  id: "politique-2026-11-05-boutiques-et-mots",
  document: "privacy_policy" as LegalDocumentType,
  /** Versions dont le texte contient déjà cette information : la
   * personne qui en a accepté une ne voit pas le message. */
  alreadyCovered: ["projet-2026-11-05"] as readonly string[],
} as const;

export interface ConsentStatus {
  type: ConsentType;
  /** Date de l'accord, si le dernier choix est un accord ; sinon null. */
  grantedAt: string | null;
  /** Date du dernier choix (accord, refus ou retrait) ; null si jamais demandé. */
  decidedAt: string | null;
  /** Version du document acceptée (null : consentement antérieur au suivi des versions). */
  version: string | null;
  /** Vrai si la version acceptée est celle en vigueur. */
  isCurrent: boolean;
  /** Précision par écrit avec l'IA (lot 7B), champ facultatif sur le seul
   * « analyse_video_ia » : le dernier choix donné sur SON texte
   * (NAMED_PIECE_CONSENT_VERSIONS), à part du statut des vidéos ci-dessus.
   * Absent : serveur plus ancien (rien n'est alors demandé). */
  namedPiece?: { grantedAt: string | null; decidedAt: string | null; version: string | null };
  /** « Pièces qui plaisent », sur le seul « piece_trends » : la case peut-elle
   * être proposée à ce membre ? Faux ou absent (serveur plus ancien) : l'app ne
   * montre rien et ne demande rien ; un accord déjà donné reste retirable. */
  offered?: boolean;
}

export interface ConsentInput {
  type: ConsentType;
  /** false = refus ou retrait (consentements facultatifs seulement). Par défaut : accord. */
  granted?: boolean;
  /** Obligatoire (et égale à la version en vigueur, CONSENT_VERSIONS, ou à
   * une ancienne version encore acceptée d'une app installée,
   * LEGACY_RECORDABLE_CONSENT_VERSIONS) pour les consentements versionnés. */
  version?: string;
}

export interface RecordConsentsRequest {
  consents: ConsentInput[];
}

/** POST /api/consents : 204 d'habitude ; ceci quand un accord facultatif n'a
 * pas été enregistré, parce que la fonction est éteinte dans le pays du membre. */
export interface RecordConsentsResponse {
  notRecorded: ConsentType[];
}

/** « piece_received » (lot 5) : une personne vous a envoyé une pièce (in-app, jamais push).
 * « follow_request » et « follow_accepted » (compte privé, migration 0045),
 * « reply » et « mention » (commentaires, migration 0046), « tag » (identification
 * sur une publication, migration 0047) :
 * envoyés seulement à une app qui les demande (LEGACY_NOTIFICATION_TYPES, en fin de fichier). */
export type NotificationType =
  | "follow"
  | "like"
  | "comment"
  | "moderation"
  | "report_handled"
  | "piece_received"
  | "follow_request"
  | "follow_accepted"
  | "reply"
  | "mention"
  | "tag";
export const NOTIFICATION_TYPES = [
  "follow",
  "like",
  "comment",
  "moderation",
  "report_handled",
  "piece_received",
  "follow_request",
  "follow_accepted",
  "reply",
  "mention",
  "tag",
] as const satisfies readonly NotificationType[];

export interface AppNotification {
  id: string;
  type: NotificationType;
  /** Auteur de l'action ; null pour la modération (aucun administrateur n'est nommé). */
  actor: PostAuthor | null;
  createdAt: string;
  read: boolean;
  /** Publication concernée (« j'aime », commentaire), sinon null. */
  postId: string | null;
  /** « moderation » : la décision qui vous concerne et son motif ; sinon null. */
  moderation: ModerationNotice | null;
  /** « report_handled » : le type du contenu que vous aviez signalé (jamais la
   * décision prise) ; sinon null. */
  reportedType: ReportTargetType | null;
}

/** « piece » (lot 5) : une pièce reçue d'une autre personne. « message »
 * (lot messages) : un message reçu dans une conversation. « collection »
 * (lot modération des collections, migration 0034) : une collection qu'un
 * ami vous montre. */
export type ReportTargetType = "user" | "post" | "comment" | "piece" | "message" | "collection";
export const REPORT_TARGET_TYPES = ["user", "post", "comment", "piece", "message", "collection"] as const satisfies readonly ReportTargetType[];
export type ReportReason = "spam" | "inappropriate" | "harassment" | "other";
export const REPORT_REASONS = ["spam", "inappropriate", "harassment", "other"] as const satisfies readonly ReportReason[];
/** Motif d'une décision de la modération : ceux des signalements, plus le
 * motif neutre du retrait d'une image copiée (lot 5), jamais proposé dans
 * « Signaler ». */
export type ModerationReason = ReportReason | "image_rights";
export const MODERATION_REASONS = [...REPORT_REASONS, "image_rights"] as const satisfies readonly ModerationReason[];

// ---- Modération (lot 5, section 5.B) : visible des seuls administrateurs ----

/** Décisions possibles : classer sans suite, masquer un contenu, suspendre un
 * compte, et leurs annulations (rétablir, lever la suspension) ; retirer une
 * image copiée par Spotto (lot 5 : définitif, le fichier est effacé) ;
 * retirer la bio ou la photo d'un profil (lot modération des profils,
 * migration 0037 : définitif aussi). */
export type ModerationActionType = "dismiss" | "hide" | "suspend" | "restore" | "unsuspend" | "remove_image" | "remove_bio" | "remove_avatar";
export const MODERATION_ACTION_TYPES = [
  "dismiss",
  "hide",
  "suspend",
  "restore",
  "unsuspend",
  "remove_image",
  "remove_bio",
  "remove_avatar",
] as const satisfies readonly ModerationActionType[];
export const MODERATION_DECISIONS = ["dismiss", "hide", "suspend"] as const satisfies readonly ModerationActionType[];
export type ModerationDecision = (typeof MODERATION_DECISIONS)[number];
/** Longueur maximale de la note d'une décision (montrée à la personne concernée). */
export const MODERATION_NOTE_MAX_LENGTH = 500;

/** Ce que la personne concernée apprend d'une décision : jamais qui l'a prise. */
export interface ModerationNotice {
  action: ModerationActionType;
  /** « look » (migration 0077) : la page web d'un look, arrêtée ; elle se signale par e-mail, jamais dans l'app. */
  targetType: ReportTargetType | "look";
  reason: ModerationReason | null;
  note: string | null;
  /** Masqué tout seul après plusieurs signalements, avant notre vérification. Absent d'un ancien serveur. */
  automatic?: boolean;
}

export type ModerationStatus = "open" | "handled";

export interface ModerationAuthor extends PostAuthor {
  suspended: boolean;
}

/** Aperçu du contenu signalé ; « missing » : supprimé depuis par son auteur.
 * `imageRemoved` (lot 5) : image copiée retirée par la modération. */
export type ModerationPreview =
  | {
      kind: "post";
      author: ModerationAuthor;
      caption: string | null;
      imageUrl: string | null;
      imageRemoved: boolean;
      privacy: PrivacyLevel;
      createdAt: string;
      hidden: boolean;
      /** Toutes les photos (miniatures), la première comprise, quand il y en a au moins deux (migration 0047). */
      images?: string[];
    }
  | { kind: "comment"; author: ModerationAuthor; body: string; postId: string; createdAt: string; hidden: boolean }
  | {
      kind: "user";
      author: ModerationAuthor;
      bio: string | null;
      /** Lien en bio (migration 0049), en texte : « Retirer la bio » le retire aussi. Absent sans lien ou sans 0049. */
      linkUrl?: string;
    }
  | { kind: "piece"; author: ModerationAuthor; title: string; imageUrl: string | null; imageRemoved: boolean; createdAt: string; hidden: boolean }
  | {
      kind: "message";
      author: ModerationAuthor;
      text: string | null;
      /** Titre de l'envie jointe, sinon null. */
      wishTitle: string | null;
      createdAt: string;
      hidden: boolean;
      /** Le message signalé et quelques messages autour (jamais toute la conversation). */
      context: ModerationMessageContext[];
      /** Lot « messages, plus de confort » : supprimé par son auteur à cette date (son contenu n'est conservé que s'il avait été signalé avant). */
      deletedAt?: string | null;
      /** Ce message portait une publication. */
      sharedPost?: boolean;
      /** « Avis » : ce message porte l'image d'un essai, lisible par GET /api/admin/moderation/messages/:id/tryon-image. */
      tryonImage?: { messageId: string; width: number; height: number };
    }
  | {
      kind: "collection";
      author: ModerationAuthor;
      name: string;
      visibility: CollectionVisibility;
      itemCount: number;
      /** Les envies les plus récemment ajoutées (MODERATION_COLLECTION_PREVIEW_ITEMS
       * au plus), telles que les amis les voient : titre et copie de l'image. */
      items: ModerationCollectionItem[];
      createdAt: string;
      /** Masquée par la modération : les amis ne la voient plus. */
      hidden: boolean;
    }
  | { kind: "missing" };

/** Envies montrées dans l'aperçu d'une collection signalée. */
export const MODERATION_COLLECTION_PREVIEW_ITEMS = 6;

/** Une envie d'une collection signalée (vue de la modération). */
export interface ModerationCollectionItem {
  /** L'envie dans la collection (à donner pour retirer la copie de son image). */
  id: string;
  title: string;
  /** Copie faite par Spotto (miniature) ; null sans copie, ou après un retrait. */
  imageUrl: string | null;
  /** Copie retirée par la modération : les amis voient « Image indisponible ». */
  imageRemoved: boolean;
  /** Une copie est en place : « Retirer l'image » est proposé. */
  canRemoveImage: boolean;
}

/** Un message de l'extrait montré à la modération autour d'un message signalé. */
export interface ModerationMessageContext {
  authorUsername: string;
  text: string | null;
  wishTitle: string | null;
  createdAt: string;
  /** Le message signalé lui-même. */
  reported: boolean;
  hidden: boolean;
  /** Lot « messages, plus de confort » : supprimé par son auteur (jamais son contenu, sauf pour le message signalé lui-même). */
  deleted?: boolean;
  /** Ce message portait une publication. */
  sharedPost?: boolean;
}

/** Messages lus avant et après un message signalé (vue de la modération). */
export const MODERATION_MESSAGE_CONTEXT = 2;

export interface ModerationLogEntry {
  id: string;
  action: ModerationActionType;
  reason: ModerationReason | null;
  note: string | null;
  createdAt: string;
  /** Administrateur qui a pris la décision (visible des seuls administrateurs). */
  adminUsername: string | null;
  /** Chantier 3 : décision prise automatiquement (masquage après plusieurs
   * signalements de personnes différentes), sans administrateur. */
  automatic: boolean;
}

/** Les signalements d'un même contenu, regroupés. */
export interface ModerationItem {
  targetType: ReportTargetType;
  targetId: string;
  reportCount: number;
  reasons: Partial<Record<ReportReason, number>>;
  notes: string[];
  firstReportedAt: string;
  lastReportedAt: string;
  preview: ModerationPreview;
  /** Masquage en vigueur (à annuler pour rétablir), sinon null. */
  activeHideActionId: string | null;
  /** Chantier 3 : ce masquage est automatique (plusieurs signalements), en
   * attente de décision. « Masquer » le confirme ; « Classer sans suite » le
   * lève et rétablit le contenu. */
  activeHideAutomatic: boolean;
  /** Suspension en vigueur du compte concerné (à lever), sinon null. */
  activeSuspendActionId: string | null;
  /** Lot 5 : l'image est une copie faite par Spotto (publication « envie »,
   * pièce envoyée), encore en place — elle peut être retirée. */
  canRemoveImage: boolean;
  /** Lot modération des profils (migration 0037) : profil signalé dont la bio
   * peut être retirée (il en a une, ou un lien en bio avec 0049, que ce
   * retrait emporte aussi ; et la base a la migration). */
  canRemoveBio: boolean;
  /** Idem pour sa photo de profil. */
  canRemoveAvatar: boolean;
  history: ModerationLogEntry[];
}

export interface ModerationPage {
  items: ModerationItem[];
  nextCursor: string | null;
}

export interface ModerationActionRequest {
  targetType: ReportTargetType;
  targetId: string;
  action: ModerationDecision;
  reason?: ReportReason;
  note?: string;
}

export interface ModerationUndoRequest {
  note?: string;
}

/** Contenus dont l'image peut être une copie faite par Spotto (lot 5) ; lot
 * modération des collections : la copie de l'image d'une envie d'une
 * collection montrée aux amis. */
export const IMAGE_REMOVAL_TARGET_TYPES = ["post", "piece", "collection"] as const satisfies readonly ReportTargetType[];

/** Retirer l'image copiée d'une publication « envie », d'une pièce envoyée
 * (lot 5) ou d'une envie d'une collection : motif neutre fixé par le serveur,
 * note facultative. Le serveur efface d'abord le fichier ; s'il n'y parvient
 * pas, rien n'est changé. */
export interface RemoveImageRequest {
  targetType: (typeof IMAGE_REMOVAL_TARGET_TYPES)[number];
  /** Le contenu signalé (pour une collection : la collection). */
  targetId: string;
  /** Collection seulement (obligatoire) : l'envie de la collection dont la
   * copie est retirée (ModerationCollectionItem.id). */
  itemId?: string;
  note?: string;
}

/** Lot modération des profils (migration 0037 ; règle 1.2 d'Apple) : ce
 * qu'un administrateur peut retirer d'un profil. */
export const PROFILE_PARTS = ["bio", "avatar"] as const;
export type ProfilePart = (typeof PROFILE_PARTS)[number];

/** Retirer la bio ou la photo d'un profil : motif obligatoire (comme masquer
 * ou suspendre), note facultative montrée à la personne. Définitif. La photo
 * est gardée 30 jours dans un espace privé, puis effacée (migration 0069) ;
 * sans elle, le serveur efface d'abord le fichier ; s'il n'y parvient pas,
 * rien n'est changé. */
export interface RemoveProfilePartRequest {
  userId: string;
  part: ProfilePart;
  reason: ReportReason;
  note?: string;
}

/** Réponse à une décision de la modération (prise ou annulée). `filesPending` :
 * la décision est prise, mais une photo de cette personne n'a pas encore pu
 * quitter son adresse publique (ou y revenir) ; le serveur recommence seul. */
export interface ModerationDecisionResponse {
  actionId: string;
  filesPending?: true;
}

export interface CreateReportRequest {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  note?: string;
}

export interface BlockedUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  blockedAt: string;
}

// --- Lot « app iPhone prête » (chantier 4, point 11) : mise à jour obligatoire ---

/** En-tête par lequel l'app iPhone donne son numéro de build (CFBundleVersion)
 * à chaque appel du serveur. Le site ne l'envoie jamais. */
export const APP_BUILD_HEADER = "x-spotto-build";

// --- Lot « États-Unis » (30 décembre 2026) : ce qui dépend du pays ---

/** La région réglée sur l'appareil (« US »), quelle que soit la langue de l'app. */
export const APP_REGION_HEADER = "x-app-region";
/** Le pays de l'App Store du membre (« USA », donné par StoreKit) : app iPhone seulement. */
export const STORE_COUNTRY_HEADER = "x-store-country";

/** GET /api/country-rules : ce qui est ouvert là où est la personne, d'après ce
 * que son appareil envoie, et son compte si elle est connectée. Le serveur
 * refuse de toute façon. */
export interface CountryRules {
  minimumAge: number;
  /** Statistiques d'usage. Faux : l'app ne demande pas l'accord, ne montre pas le réglage et n'envoie rien. */
  usageStats: boolean;
}

/** Demander le retrait d'une image, sans compte (migration 0073) : une image
 * intime montrée sans accord, une image où l'on figure, ou une œuvre
 * reprise sans permission. */
export const REMOVAL_KINDS = ["intimate", "pictured", "copyright"] as const;
export type RemovalKind = (typeof REMOVAL_KINDS)[number];
export const REMOVAL_TEXT_MAX_LENGTH = 2000;
export const REMOVAL_NAME_MAX_LENGTH = 200;

/** POST /api/removal-requests. */
export interface CreateRemovalRequest {
  kind: RemovalKind;
  /** Où est l'image : un lien, un nom de compte, une description. */
  location: string;
  /** Droit d'auteur, obligatoire : l'œuvre d'origine. */
  work?: string;
  /** Écrit en toutes lettres : il vaut signature. */
  name: string;
  /** Pour répondre. */
  email: string;
  /** La déclaration de bonne foi, cochée. */
  statement: true;
}

export interface RemovalReceipt {
  /** « ABCD-2345-EFGH » : à garder pour suivre la demande. */
  reference: string;
  /** Au plus tard, 48 heures après l'envoi. */
  dueAt: string;
}

export type RemovalState = "open" | "removed" | "refused";

/** GET /api/removal-requests/:reference : jamais le contenu de la demande. */
export interface RemovalStatus extends RemovalReceipt {
  state: RemovalState;
  createdAt: string;
  handledAt: string | null;
  /** Rien n'a été retiré : pourquoi. */
  answer: string | null;
}

/** GET /api/admin/removals (administrateurs) : les ouvertes, la plus urgente d'abord, puis les dernières closes. */
export interface AdminRemoval extends RemovalStatus {
  id: string;
  kind: RemovalKind;
  language: AppLocale;
  /** Heures avant l'échéance, négatif si elle est passée ; null : close. */
  hoursLeft: number | null;
  /** Effacés un an après la réponse. */
  location: string | null;
  work: string | null;
  name: string | null;
  email: string | null;
  /** Contenus masqués, copies identiques comprises. */
  takenDown: number;
}

export interface AdminRemovalDecision {
  state: RemovalState;
  takenDown: number;
  /** Une photo n'a pas encore quitté son adresse publique ; le serveur recommence tout seul. */
  filesPending: boolean;
}

/** Code d'erreur (réponse 426) : ce build est sous le minimum réglé sur le serveur. */
export const UPDATE_REQUIRED_ERROR = "update_required";

/** Réponse 426 : l'adresse de Spotto sur l'App Store, quand elle est réglée. */
export interface UpdateRequiredErrorBody extends ApiErrorBody {
  storeUrl?: string | null;
}

/** GET /api/app/version (sans compte) : build minimal exigé de l'app iPhone
 * (null : aucun minimum, réglage par défaut) et adresse de la fiche App Store. */
export interface AppVersionInfo {
  ios: {
    minimumBuild: number | null;
    storeUrl: string | null;
  };
}

// ---- Messages privés (lot messages, migration 0032) ----
// Deux amis (chacun suit l'autre) s'écrivent directement. Sinon, UNE
// invitation : la personne l'accepte (la conversation s'ouvre), la refuse
// (elle disparaît pour elle ; pas de nouvelle invitation pendant 30 jours)
// ou bloque. Texte seul, et une envie jointe en option.

/** Longueur maximale d'un message (texte). */
export const MESSAGE_MAX_LENGTH = 1000;
/** Le compteur de caractères s'affiche à partir de cette longueur. */
export const MESSAGE_COUNTER_FROM = 900;
/** Après un refus, pas de nouvelle invitation à cette personne pendant ce délai. */
export const INVITATION_DECLINE_COOLDOWN_DAYS = 30;

/** GET /api/messages/status : la messagerie est-elle disponible sur le
 * serveur (migration 0032 appliquée), et combien de conversations ont un
 * message non lu (invitations comprises). `push` : les notifications sur le
 * téléphone sont allumées sur le serveur (PUSH_ENABLED et migration 0035) ;
 * absent chez un serveur plus ancien (lu comme faux). */
export interface MessagesStatus {
  enabled: boolean;
  unreadCount: number;
  push?: boolean;
  /** Lot « messages, plus de confort » (migration 0044) : aimer, répondre, supprimer, envoyer une publication. Absent chez un serveur plus ancien (lu comme faux). */
  actions?: boolean;
  /** Lot réactions (migration 0060) : les six réactions sont possibles. Absent chez un serveur plus ancien, ou faux sans 0060 : l'app ne propose que le cœur (« Aimer »). */
  reactions?: boolean;
  /** Le petit « + » (migration 0061) : les autres émojis de la grille sont possibles. Absent chez un serveur plus ancien, ou faux sans 0061 : l'app garde les six réactions, sans « + ». */
  reactionEmojis?: boolean;
  /** Lot « découverte » (migration 0051) : les notifications d'activité sur le téléphone sont possibles (PUSH_ENABLED et 0051), même sans la messagerie. Absent chez un serveur plus ancien (lu comme faux) : l'app cache leurs quatre interrupteurs. */
  activityPush?: boolean;
}

// ---- Notifications des nouveaux messages sur le téléphone (migration 0035) ----

/** Systèmes d'un appareil enregistré pour les notifications. */
export const PUSH_PLATFORMS = ["ios", "android"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

/** Forme d'un jeton de notification d'Expo : « ExponentPushToken[…] » ou
 * « ExpoPushToken[…] », lettres, chiffres, « - » et « _ » entre crochets. */
export const EXPO_PUSH_TOKEN_PATTERN = /^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]{8,128}\]$/;

export function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string" && EXPO_PUSH_TOKEN_PATTERN.test(value);
}

/** PUT /api/me/push-token : enregistrer (ou rafraîchir) l'appareil.
 * Lot alertes prix (migration 0036), une réponse par sorte, sur CET appareil :
 * - `messages` : reçoit-il les notifications des nouveaux messages ? false
 *   le garde pour les seules alertes. Absent : inchangé pour un appareil déjà
 *   enregistré, oui pour un nouveau (comme avant) ;
 * - `alerts` : reçoit-il les notifications des alertes prix et stock ?
 *   Absent : inchangé pour un appareil déjà enregistré, non pour un nouveau
 *   (jamais d'alerte sans la réponse « Activer » donnée pour elles).
 * Les deux à false : l'appareil est oublié. Un serveur sans 0036 ne sait pas
 * garder un appareil pour les seules alertes : `messages: false` l'oublie.
 * Lot « découverte » (migration 0051) : `likes`, `comments`, `follows` et
 * `mentions` (ACTIVITY_PUSH_KINDS), une réponse par sorte d'activité. Absent :
 * inchangé ; non pour un nouvel appareil. Un serveur sans 0051 les ignore.
 * Avec 0051, l'appareil n'est oublié que quand ses six réponses sont à false. */
export interface RegisterPushTokenRequest {
  token: string;
  platform: PushPlatform;
  messages?: boolean;
  alerts?: boolean;
  likes?: boolean;
  comments?: boolean;
  follows?: boolean;
  mentions?: boolean;
}

/** DELETE /api/me/push-token : oublier cet appareil (déconnexion, notifications coupées). */
export interface DeletePushTokenRequest {
  token: string;
}

/** Codes d'erreur propres aux messages. */
export const MESSAGES_ERRORS = {
  /** Migration 0032 absente (404) : l'app cache les messages. */
  unavailable: "messages_unavailable",
  /** Invitation déjà envoyée, en attente de réponse (409). */
  invitationPending: "invitation_pending",
  /** La personne n'accepte pas de message de vous (403). */
  notAccepting: "recipient_not_accepting",
} as const;

/** Une envie jointe à un message : l'image est la copie faite par Spotto
 * (jamais l'adresse du marchand), le lien est un lien web ordinaire. */
export interface MessageWishCard {
  title: string;
  imageUrl: string;
  imageThumbUrl: string;
  merchantName: string | null;
  merchantUrl: string | null;
  /** Lien affilié (mention obligatoire). */
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  productMatchId: string | null;
  priceMin: number | null;
  currency: string | null;
}

export interface ChatMessage {
  id: string;
  /** Envoyé par la personne qui lit. */
  mine: boolean;
  text: string | null;
  wish: MessageWishCard | null;
  createdAt: string;
  /** Lot « messages, plus de confort » : supprimé par la personne qui l'a écrit (ni texte ni carte). */
  deleted?: boolean;
  /** « J'aime » de chacun des deux membres (vrai pour toute réaction : gardé pour les apps plus anciennes). */
  liked?: MessageLikes;
  /** Lot réactions (migration 0060) : la réaction de chacun des deux membres, envoyée avec `liked`. */
  reactions?: MessageReactions;
  /** Le message auquel celui-ci répond ; null : aucun. */
  replyTo?: MessageQuote | null;
  /** La publication envoyée dans ce message ; null : aucune. */
  post?: MessagePostCard | null;
  /** « Avis » (migration 0064) : l'essai envoyé dans ce message, avec ses pièces ; absent sinon. `wish` porte alors la première pièce, pour les apps plus anciennes. */
  tryon?: MessageTryonCard;
}

/** Un essai envoyé à un ami pour avoir son avis : l'image, et les pièces
 * essayées. L'image n'a pas d'adresse : elle se lit par
 * GET /api/messages/:id/tryon-image, avec la connexion d'un des deux membres. */
export interface MessageTryonCard {
  /** null : l'image n'est plus gardée (30 jours passés) ; les pièces restent. */
  image: { width: number; height: number; expiresAt: string } | null;
  /** Une à cinq pièces, dans l'ordre de l'essai. */
  pieces: MessageWishCard[];
}

/** Lot « pièces échangées » : une pièce envoyée dans une conversation, dans un sens ou dans l'autre. `id` : son message. */
export interface ExchangedPiece {
  id: string;
  /** Envoyée par la personne qui lit. */
  mine: boolean;
  createdAt: string;
  wish: MessageWishCard;
}

/** Les pièces d'une conversation, de la plus récente à la plus ancienne ; la suite part de la date de la dernière. */
export interface ExchangedPiecesPage {
  other: PostAuthor;
  pieces: ExchangedPiece[];
  hasOlder: boolean;
}

/** État d'une conversation, vu par la personne qui la lit :
 * - open : conversation ouverte ;
 * - invitation_sent : vous avez invité, en attente de réponse ;
 * - invitation_received : on vous invite (section « Invitations ») ;
 * - new : aucune conversation visible pour vous (premier message à écrire). */
export type ConversationState = "open" | "invitation_sent" | "invitation_received" | "new";

/** Ce que la personne qui lit peut écrire :
 * - direct : envoyer librement ;
 * - invitation : le prochain message est une invitation (une seule) ;
 * - waiting : invitation envoyée, en attente de réponse ;
 * - answer : invitation reçue, à accepter, refuser ou bloquer ;
 * - not_allowed : la personne n'accepte pas de message de vous. */
export type ConversationSendMode = "direct" | "invitation" | "waiting" | "answer" | "not_allowed";

export interface ConversationLastMessage {
  text: string | null;
  hasWish: boolean;
  mine: boolean;
  /** Masqué par la modération, ou signalé par vous : son texte n'est pas montré. */
  hidden: boolean;
  createdAt: string;
  /** Lot « messages, plus de confort » : supprimé par la personne qui l'a écrit. */
  deleted?: boolean;
  /** Ce message porte une publication (jamais rien d'elle dans l'aperçu). */
  hasPost?: boolean;
}

export interface ConversationSummary {
  id: string;
  other: PostAuthor;
  state: Exclude<ConversationState, "new">;
  lastMessage: ConversationLastMessage | null;
  lastMessageAt: string;
  unread: boolean;
}

/** GET /api/conversations : conversations (ouvertes et invitations
 * envoyées), et invitations reçues (première page seulement). */
export interface ConversationsPage {
  conversations: ConversationSummary[];
  invitations: ConversationSummary[];
  nextCursor: string | null;
}

/** Confirmations de lecture d'une conversation (lot « messages vus »,
 * migration 0043), pour la personne qui la lit. Sous son dernier message,
 * l'app affiche « Vu » si `seenAt` n'est pas antérieur à ce message,
 * « Envoyé » sinon.
 * `seenAt` : la date de VOTRE dernier message, quand l'autre membre a ouvert
 * la conversation après lui (« Vu ») ; jamais l'heure de sa lecture, qui ne
 * sort pas du serveur. null (« Envoyé ») : pas encore lu, ou seulement par
 * une lecture qui n'est pas montrée (faite avant que la conversation soit
 * ouverte aux deux, avant que « Vu » existe pour lui, ou pendant que l'un
 * des deux réglages était éteint). */
export interface ConversationReadReceipts {
  seenAt: string | null;
}

/** Une conversation et ses messages (du plus ancien au plus récent). `id`
 * null : pas encore de conversation avec cette personne. */
export interface ConversationThread {
  id: string | null;
  other: PostAuthor;
  state: ConversationState;
  sendMode: ConversationSendMode;
  messages: ChatMessage[];
  /** Des messages plus anciens restent à charger. */
  hasOlder: boolean;
  /** Confirmations de lecture, à chaque lecture et relecture. null : rien à
   * montrer — migration 0043 absente, réglage éteint chez l'un des deux
   * membres, compte de l'autre membre suspendu, ou conversation qui n'est pas
   * ouverte aux deux (jamais pour une invitation : la personne qui invite
   * n'apprend pas si elle a été regardée). Absent chez un serveur plus ancien
   * (lu comme null). */
  readReceipts?: ConversationReadReceipts | null;
  /** Lot « messages, plus de confort » : les messages aimés ou supprimés depuis `changedSince` (relecture). */
  changed?: ChatMessage[];
  /** À renvoyer dans `changedSince` à la relecture suivante. */
  syncedAt?: string;
}

/** POST /api/messages : à une personne (la conversation est trouvée ou
 * créée par le serveur). Un texte, une carte (`wishId`, une de vos Envies,
 * `collectionItemId`, une envie d'une de ses collections, ou `matchId`, un
 * résultat d'une de vos recherches), ou les deux. Une seule carte à la fois. */
export interface SendMessageRequest {
  recipientId: string;
  text?: string;
  wishId?: string;
  /** Lot collections : une envie d'une collection de la personne à qui vous
   * écrivez (« En parler »), au lieu d'une de vos Envies. */
  collectionItemId?: string;
  /** « Envoyer à un ami » depuis l'écran Résultat : une proposition d'une de
   * vos recherches (product_matches), sans la garder dans vos Envies. */
  matchId?: string;
  /** Lot « messages, plus de confort » : une publication que vous pouvez voir, à la place d'une autre carte. */
  postId?: string;
  /** Le message de cette conversation auquel vous répondez. */
  replyToId?: string;
}

export interface SendMessageResponse {
  conversationId: string;
  message: ChatMessage;
  state: ConversationState;
  sendMode: ConversationSendMode;
  /** Confirmations de lecture juste après l'envoi (mêmes règles que pour
   * ConversationThread) ; absent chez un serveur plus ancien. */
  readReceipts?: ConversationReadReceipts | null;
}

// ---- Collections d'envies (lot collections, migration 0033) ----
// Un membre range ses envies dans des collections nommées. Une collection
// est privée par défaut ; « Mes amis » la montre aux membres qui le suivent
// et qu'il suit (les mêmes amis que pour les messages). Les amis voient le
// titre, la copie de l'image faite par Spotto, le prix et le lien vers la
// boutique — jamais l'image du marchand elle-même.

/** Longueur maximale du nom d'une collection. */
export const COLLECTION_NAME_MAX_LENGTH = 40;
/** Nombre maximal de collections par membre. */
export const COLLECTIONS_MAX = 50;
/** Nombre maximal d'envies dans une collection. */
export const COLLECTION_ITEMS_MAX = 100;

/** Nombre maximal d'envies par membre (lot « durcissement des alertes »,
 * revue de sécurité : chaque envie a son suivi de prix et de stock). Au-delà,
 * POST /api/wishlist et « Garder » une envie d'un ami répondent 409
 * « wishlist_full ». */
export const WISHLIST_ITEMS_MAX = 1000;

/** Qui voit une collection : vous seul, ou vos amis. */
export type CollectionVisibility = "private" | "friends";
export const COLLECTION_VISIBILITIES = ["private", "friends"] as const satisfies readonly CollectionVisibility[];
export const DEFAULT_COLLECTION_VISIBILITY: CollectionVisibility = "private";

/** GET /api/collections/status : les collections sont-elles disponibles sur
 * le serveur (migration 0033 appliquée) ? Sinon l'app les cache toutes. */
export interface CollectionsStatus {
  enabled: boolean;
  /** Lot modération des collections (migration 0034) : une collection d'un
   * ami peut être signalée. Faux (ou absent : ancien serveur) : l'app cache
   * « Signaler ». Le serveur l'envoie toujours. */
  reportable?: boolean;
  /** Publications enregistrées (migration 0048) : signet et liste « Publications
   * enregistrées ». Faux ou absent (ancien serveur) : l'app les cache. */
  savedPosts?: boolean;
}

/** Codes d'erreur propres aux collections. */
export const COLLECTIONS_ERRORS = {
  /** Migration 0033 absente (404) : l'app cache les collections. */
  unavailable: "collections_unavailable",
  /** Collection inexistante, d'un autre, ou pas visible pour vous (404). */
  notFound: "collection_not_found",
  /** 50 collections déjà (409). */
  limit: "collection_limit",
  /** 100 envies déjà dans la collection (409). */
  full: "collection_full",
  /** Masquée par la modération : elle ne peut pas être remontrée aux amis (409). */
  hidden: "collection_hidden",
} as const;

/** Une de vos collections. */
export interface CollectionSummary {
  id: string;
  name: string;
  visibility: CollectionVisibility;
  itemCount: number;
  createdAt: string;
  /** Lot modération des collections : masquée par la modération (vos amis ne
   * la voient plus ; « Mes amis » est refusé tant qu'elle l'est). Absent
   * (ancien serveur) : non. Le serveur l'envoie toujours. */
  hidden?: boolean;
}

export interface CollectionsList {
  collections: CollectionSummary[];
}

export interface CreateCollectionRequest {
  name: string;
}

/** Renommer et/ou changer la visibilité. */
export interface UpdateCollectionRequest {
  name?: string;
  visibility?: CollectionVisibility;
}

/** Les collections qui contiennent une envie (GET et PUT
 * /api/wishlist/:id/collections). */
export interface WishCollections {
  collectionIds: string[];
}

/** Une collection d'un ami, sur son profil. */
export interface SharedCollectionSummary {
  id: string;
  name: string;
  itemCount: number;
  /** Couverture : la copie Spotto de l'image de la première envie, ou null. */
  coverUrl: string | null;
}

export interface SharedCollectionsList {
  collections: SharedCollectionSummary[];
}

/** Une envie d'une collection d'un ami. L'image est toujours la copie faite
 * par Spotto ; null si la copie n'a pas pu être faite (« Image indisponible »). */
export interface SharedCollectionItem {
  id: string;
  title: string;
  imageUrl: string | null;
  imageThumbUrl: string | null;
  merchantName: string | null;
  /** Lien à ouvrir : affilié s'il existe, sinon le lien marchand ; null sans lien web. */
  merchantUrl: string | null;
  /** Lien affilié (mention obligatoire). */
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  productMatchId: string | null;
  priceMin: number | null;
  currency: string | null;
  addedAt: string;
}

/** GET /api/collections/:id/shared : une collection d'un ami, ses envies
 * (les plus récemment ajoutées d'abord). */
export interface SharedCollectionPage {
  collection: { id: string; name: string; itemCount: number; owner: PostAuthor };
  items: SharedCollectionItem[];
  nextCursor: string | null;
}

/** POST /api/collection-items/:id/keep : « Garder » une envie d'un ami. */
export interface KeepSharedItemResponse {
  item: WishlistItem;
  /** Déjà dans vos Envies : rien n'a été ajouté. */
  alreadyKept: boolean;
}

// ---- Alertes prix et stock (lot 2, migration 0036 ; nouvelle version, 0041) ----
// Une envie surveillée (la cloche) prévient son membre quand une recherche
// faite dans Spotto montre la même pièce (même lien de boutique) sous le prix
// qu'il a choisi, ou de retour en stock. Avec NIGHT_PRICE_CHECK_ENABLED (serveur,
// éteint par défaut), la page de la boutique est aussi relue la nuit. Un achat ne
// sert jamais aux alertes des autres. Une alerte ne dit jamais quelle
// recherche, quel signalement ni quel membre est à son origine.

/** « Épuisé » est construit côté serveur mais caché dans l'app (décision du
 * fondateur du 9 novembre 2026) : il ne part que sur une rupture établie
 * (Google l'annonce, ou trois membres l'ont signalée d'affilée). */
export const SOLD_OUT_ALERTS_VISIBLE = false;

/** Les trois sortes d'alertes. */
export const WISH_ALERT_KINDS = ["price_drop", "restock", "sold_out"] as const;
export type WishAlertKind = (typeof WISH_ALERT_KINDS)[number];

/** Dernier état de stock connu d'une pièce suivie. */
export const STOCK_STATES = ["unknown", "in_stock", "sold_out"] as const;
export type StockState = (typeof STOCK_STATES)[number];

/** États d'une alerte (wish_alert_events.status) : en attente, envoyée,
 * expirée (3 jours sans envoi), périmée (la baisse ou le stock a disparu
 * avant l'envoi), limitée (ancienne règle, avant 0041), désactivée
 * (interrupteur ou cloche coupés). */
export const WISH_ALERT_STATUSES = ["pending", "sent", "expired", "stale", "limited", "disabled"] as const;
export type WishAlertStatus = (typeof WISH_ALERT_STATUSES)[number];

/** Règles chiffrées des alertes (tenues par la base, migration 0041). */
export const WISH_ALERT_RULES = {
  /** Une alerte est due dès sa création (décision du fondateur : « à la
   * seconde près ») : envoyée juste après l'observation qui l'a créée, en
   * arrière-plan après la réponse ; sinon (pas d'appareil, notifications
   * coupées, limite du jour) au prochain passage d'envoi. */
  sendDelayHours: 0,
  /** Une alerte jamais envoyée expire le 3e jour après celui de sa création
   * (jours de Paris : seule la date est gardée). */
  expiryDays: 3,
  /** Au plus ce nombre d'alertes envoyées par personne et par jour (heure de Paris). */
  perPersonPerDay: 5,
  /** « Plus disponible » : signalements par membre et par jour (heure de Paris). */
  stockReportsPerDay: 20,
  /** Alertes et signalements effacés au bout de ce nombre de jours. */
  retentionDays: 30,
  /** « Plus disponible » : la rupture d'une pièce n'est établie pour les
   * membres d'un pays qu'une fois signalée par ce nombre de membres
   * différents d'affilée depuis ce pays (sans aucun « en stock » observé dans
   * ce pays entre deux signalements ; les membres qui n'aident pas les autres
   * ne comptent pas). Avant, seules les envies de l'auteur passent « épuisée ». */
  stockReportersToConfirm: 3,
  /** Réservation d'une alerte pendant son envoi (la seule heure précise
   * gardée, effacée dès la fin de l'envoi). */
  leaseMinutes: 15,
} as const;

// ---- Devises : LA table de l'app et du serveur ----
// Une seule table des écritures d'une devise, partagée par les alertes
// (alertCurrency), la mesure et le classement de Lens (services/lensMeasure.ts),
// Google Shopping (services/textSearch.ts), le tri des résultats
// (mobile lib/result-sort.ts) et « Boutique à l'étranger » (mobile
// lib/foreign-shop.ts). Jamais de copie ailleurs : une écriture ajoutée ici
// vaut partout à la fois.

/** Écritures d'une devise vues chez Google (Lens écrit souvent un symbole,
 * Google Shopping un code) → code ISO. Table FERMÉE : toute autre écriture
 * vaut « devise inconnue », donc aucune comparaison de prix. « $ » seul n'y
 * est pas : voir alertCurrency. */
export const ALERT_CURRENCY_MARKS: Readonly<Record<string, string>> = {
  "€": "EUR",
  "£": "GBP",
  US$: "USD",
  $US: "USD",
  $CA: "CAD",
  CA$: "CAD",
  $AU: "AUD",
  $MX: "MXN",
};

/** Devise d'un prix pour les alertes : le code ISO, ou null (devise inconnue
 * ou ambiguë : aucune comparaison). `country` : pays de la recherche. Un
 * « $ » seul n'est le dollar américain que pour une recherche aux États-Unis.
 * Les espaces sont retirées (une colonne char(3) renvoie « €  »). */
export function alertCurrency(raw: string | null | undefined, country: string | null): string | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text === "") return null;
  const mark = ALERT_CURRENCY_MARKS[text] ?? ALERT_CURRENCY_MARKS[text.toUpperCase()];
  if (mark) return mark;
  if (text === "$") return country === "us" ? "USD" : null;
  return /^[A-Z]{3}$/.test(text) ? text : null;
}

/** Devise de chaque pays de recherche connu (les quatre pays du domaine de
 * Google, serpapi.ts) ; un autre pays : devise inconnue ici. */
export const COUNTRY_CURRENCIES: Readonly<Record<string, string>> = { fr: "EUR", gb: "GBP", ch: "CHF", us: "USD" };

/** Pays pris en charge par les ALERTES : liste FERMÉE, celle dont la devise
 * (COUNTRY_CURRENCIES) et le domaine de Google (serveur, services/serpapi.ts)
 * sont connus. La recherche elle-même garde le pays de l'appareil, quel qu'il
 * soit (serveur lib/locale.ts) ; mais seul un prix observé dans l'un de ces
 * pays sert aux alertes (lib/wishObserve.ts), et seul l'un d'eux est gardé
 * comme pays du membre (lib/wishAlerts.ts). Revue de sécurité : une recherche
 * « en-NZ » pouvait figer le prix de référence des autres membres. */
export const SEARCH_COUNTRIES = ["fr", "gb", "ch", "us"] as const;
export type SearchCountry = (typeof SEARCH_COUNTRIES)[number];

/** Le prix est-il dans la devise du pays de la recherche ? null : la devise
 * de ce pays n'est pas connue ici. Sans devise lisible : non. */
export function isCountryCurrency(raw: string | null | undefined, country: string): boolean | null {
  const local = COUNTRY_CURRENCIES[country];
  if (!local) return null;
  return alertCurrency(raw, country) === local;
}

/** Devise du pays d'où notre serveur lit les pages des boutiques (Francfort). */
const READING_SERVER_CURRENCY = "EUR";

/** Un prix lu par notre serveur sur la page d'une boutique peut-il être montré
 * à un membre de ce pays ? Décision du fondateur du 31 décembre 2026 (« si la
 * pièce a un prix, il faut l'afficher ») : oui dans la devise du pays, et aussi
 * dans une autre, telle que la page l'écrit, jamais convertie. Une exception :
 * l'euro pour un pays qui ne l'a pas. Une boutique qui adapte ses prix au
 * visiteur montre l'euro à notre serveur, en Allemagne, et une autre devise au
 * membre : le prix serait faux. Pays ou devise inconnus ici : non. */
export function readPriceShown(raw: string | null | undefined, country: string): boolean {
  const local = COUNTRY_CURRENCIES[country];
  const currency = alertCurrency(raw, country);
  if (!local || currency === null) return false;
  return currency === local || currency !== READING_SERVER_CURRENCY;
}

/** GET /api/alerts/status : les alertes sont-elles disponibles (migrations
 * 0036 à 0041 appliquées) ? Faux : l'app cache la cloche, les réglages et
 * « Plus disponible ». `enabled` : l'interrupteur « Alertes prix et stock »
 * de la personne (coupé par défaut). `helpOthers` : « Aider les autres
 * membres » (allumé par défaut) : ses recherches et ses signalements « Plus
 * disponible » servent, sans son nom, aux alertes des autres membres ;
 * coupé, ils ne servent qu'à ses propres envies. `push` : les notifications
 * sur le téléphone sont allumées sur le serveur (PUSH_ENABLED et migration
 * 0035) ; faux : les alertes sont enregistrées mais ne partent pas encore. */
export interface WishAlertsStatus {
  available: boolean;
  enabled: boolean;
  helpOthers: boolean;
  push: boolean;
}

/** PUT /api/alerts/settings : les réglages des alertes (au moins un des deux). */
export interface UpdateWishAlertsSettingsRequest {
  enabled?: boolean;
  helpOthers?: boolean;
}

/** La cloche d'une envie. `trackable` : la pièce a une empreinte (lien de
 * boutique reconnu) ; sinon, ni cloche ni « Plus disponible ». `bought` : la
 * pièce est dans votre Vault (« Je l'ai achetée ») ; aucune alerte ne part
 * pour elle, la cloche est cachée. `stock` : le dernier état connu, en direct
 * (décision du fondateur : le savoir tout de suite est le but) ; jamais qui a
 * cherché ou signalé la pièce. `targetPrice` : « Prévenez-moi si le prix passe
 * sous… » (dans `targetCurrency`, la devise de votre pays ; pour une envie dont
 * le pays n'est pas encore connu, celle du pays de votre recherche, s'il est
 * pris en charge ; sinon null et pas de champ) ; `lastPrice` : le dernier prix
 * vu dans votre pays (`lastCurrency`), qui pré-remplit ce seuil et que la
 * fiche de l'envie affiche. */
export interface WishAlertState {
  wishlistItemId: string;
  trackable: boolean;
  bought: boolean;
  priceDrop: boolean;
  restock: boolean;
  soldOut: boolean;
  stock: StockState;
  targetPrice: number | null;
  targetCurrency: string | null;
  lastPrice: number | null;
  lastCurrency: string | null;
}

/** La cloche d'une proposition gardée d'une recherche relue (`wishlistAlerts`). */
export interface KeptMatchAlert extends WishAlertState {
  productMatchId: string;
}

/** GET /api/alerts/wishes : la cloche de chacune de vos envies suivies. */
export interface WishAlertStatesList {
  items: WishAlertState[];
}

/** Une nouveauté montrée en tête de vos Envies (lot « alertes visibles ») :
 * une alerte des 30 derniers jours, encore vraie aujourd'hui. `id` : celui de
 * l'alerte (l'app note sur l'appareil, par compte, celles déjà vues).
 * `seenOn` : le jour où le prix ou le stock a été vu (« AAAA-MM-JJ », heure de
 * Paris). Baisse de prix : `price` est le prix vu, `threshold` votre seuil
 * d'aujourd'hui (jamais un « ancien prix »), dans `currency` ; retour en stock : les trois à
 * null. `merchantName` : la boutique de l'Envie. */
export interface WishAlertNews {
  id: string;
  wishlistItemId: string;
  kind: "price_drop" | "restock";
  title: string;
  merchantName: string | null;
  price: number | null;
  threshold: number | null;
  currency: string | null;
  seenOn: string;
  /** Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : la proposition d'origine
   * de l'Envie (null : envie sans proposition), pour que la case de « Récemment spottées » montre sa baisse de prix.
   * Ajout compatible, sans migration ; absent d'un ancien serveur (aucune mention sur la case). */
  productMatchId?: string | null;
}

/** GET /api/alerts/news : vos nouveautés (vide sans les alertes sur le serveur). */
export interface WishAlertNewsList {
  items: WishAlertNews[];
}

/** Plus haut seuil accepté pour une baisse de prix. */
export const MAX_TARGET_PRICE = 99_999_999.99;

/** PUT /api/wishlist/:id/alerts. Tout à false : la cloche est retirée.
 * `enableAlerts` : allume aussi l'interrupteur général (première cloche,
 * après la feuille d'explication des notifications). `targetPrice` : le
 * seuil de la baisse de prix (absent : inchangé ; null : le dernier prix vu,
 * ou le premier qui sera vu). */
export interface UpdateWishAlertRequest {
  priceDrop: boolean;
  restock: boolean;
  soldOut?: boolean;
  enableAlerts?: boolean;
  targetPrice?: number | null;
}

export interface UpdateWishAlertResponse {
  state: WishAlertState;
  status: WishAlertsStatus;
}

/** POST /api/alerts/stock-reports : « Plus disponible », sur un résultat
 * d'une de vos recherches OU sur une de vos envies (exactement un des deux). */
export type StockReportRequest = { productMatchId: string; wishlistItemId?: never } | { wishlistItemId: string; productMatchId?: never };

/** Codes d'erreur propres aux alertes. */
export const WISH_ALERT_ERRORS = {
  /** Migrations des alertes absentes (404) : l'app cache tout. */
  unavailable: "alerts_unavailable",
  /** La pièce n'a pas d'empreinte (422) : ni cloche ni « Plus disponible ». */
  notTrackable: "alert_not_trackable",
  /** 20 signalements « Plus disponible » déjà aujourd'hui (429). */
  reportLimit: "stock_report_limit",
  /** La pièce est dans votre Vault (422) : pas de cloche, aucune alerte ne partirait. */
  bought: "alert_wish_bought",
} as const;

/** Données d'une notification d'alerte : `wishlistItemId` quand elle ne
 * concerne qu'une envie (toucher ouvre sa fiche, qui charge tout depuis le
 * serveur) ; rien du tout pour une notification groupée (toucher ouvre vos
 * Envies). Jamais un titre, une boutique, un prix ni une sorte d'alerte. Une
 * notification de message porte toujours `conversationId` : jamais confondue. */
export interface WishAlertPushData {
  wishlistItemId?: string;
}

const PUSH_DATA_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Les données d'une notification d'alerte, ou null si ce n'en est pas une
 * (une notification de message porte `conversationId`) ou si elles sont
 * illisibles. Données vides (ou absentes) : la notification groupée. */
export function parseWishAlertPushData(data: unknown): WishAlertPushData | null {
  if (data === null || data === undefined) return {};
  if (typeof data !== "object" || Array.isArray(data)) return null;
  const keys = Object.keys(data);
  if (keys.length === 0) return {};
  if (keys.length !== 1 || keys[0] !== "wishlistItemId") return null;
  const id = (data as Record<string, unknown>).wishlistItemId;
  return typeof id === "string" && PUSH_DATA_UUID.test(id) ? { wishlistItemId: id } : null;
}

// ---- Nom du produit (lot « nom et identifiants configurables ») ----
// Le nom et les identifiants qui en dépendent sont écrits à UN seul endroit :
// packages/shared-types/marque.json (voir MARQUE.md à la racine du dépôt).
// L'app (apps/mobile/src/constants/brand.ts), le serveur
// (apps/backend/src/lib/brand.ts) et la configuration Expo
// (apps/mobile/app.config.js) lisent ce fichier ; rien n'est recopié ici.

/** Nom du produit pour un nom de fichier (« Spotto » → « spotto ») :
 * minuscules, sans accent, tirets à la place de tout autre signe. */
export function brandFileSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? "app" : slug;
}

// ---------------------------------------------------------------------
// Liens de vidéos TikTok et Instagram (mission « liens vidéo »)
// ---------------------------------------------------------------------
// Reconnaître un lien partagé depuis TikTok ou Instagram, sans jamais rien
// télécharger : tout se lit dans l'adresse elle-même. Sert à l'app (lien reçu
// de l'extension de partage ou collé), au site (lien collé) et au serveur
// (mémoire collective : une vidéo = une plateforme et une clé).
//
// Un lien court TikTok (vm.tiktok.com/…, vt.tiktok.com/…, tiktok.com/t/…) ne
// contient pas l'identifiant de la vidéo : seul le serveur peut le résoudre,
// en suivant sa redirection (en-têtes seulement, jamais le contenu de la
// page). `parseVideoLink` le signale ; `normalizeVideoLink` rend alors null.

export const VIDEO_PLATFORMS = ["tiktok", "instagram"] as const;
export type VideoPlatform = (typeof VIDEO_PLATFORMS)[number];

/** Une vidéo reconnue. `videoKey` : l'identifiant numérique TikTok, ou le
 * code Instagram (majuscules et minuscules comptent). `canonicalUrl` :
 * l'adresse publique sans aucun paramètre de suivi. `creatorHandle` : le
 * pseudo sans « @ », seulement s'il figure dans l'adresse. */
export interface VideoLink {
  platform: VideoPlatform;
  videoKey: string;
  canonicalUrl: string;
  creatorHandle: string | null;
}

/** Ce qu'un texte partagé contient : une vidéo reconnue, ou un lien court
 * TikTok à faire résoudre par le serveur. */
export type ParsedVideoLink = { kind: "video"; link: VideoLink } | { kind: "tiktok_short"; shortUrl: string };

/** Hôtes des liens courts TikTok : les seuls que le serveur accepte de suivre. */
export const TIKTOK_SHORT_HOSTS = ["vm.tiktok.com", "vt.tiktok.com"] as const;
const TIKTOK_HOSTS: ReadonlySet<string> = new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com"]);
const INSTAGRAM_HOSTS: ReadonlySet<string> = new Set(["instagram.com", "www.instagram.com", "m.instagram.com", "instagr.am", "www.instagr.am"]);

/** Longueur maximale d'un texte examiné (un texte de partage fait quelques centaines de caractères). */
export const VIDEO_LINK_INPUT_MAX_LENGTH = 4096;

const TIKTOK_ID = /^\d{6,25}$/;
const TIKTOK_HANDLE = /^[a-z0-9._]{1,30}$/;
const TIKTOK_SHORT_CODE = /^[A-Za-z0-9_-]{4,40}$/;
const INSTAGRAM_CODE = /^[A-Za-z0-9_-]{5,64}$/;
const INSTAGRAM_HANDLE = /^[a-z0-9._]{1,30}$/;
/** Types de publication Instagram reconnus, et celui gardé dans l'adresse canonique. */
const INSTAGRAM_KINDS: Record<string, string> = { reel: "reel", reels: "reel", p: "p", tv: "tv" };

/** Adresses contenues dans un texte, dans l'ordre : « https://… », ou un hôte
 * TikTok ou Instagram écrit sans « https:// » (jamais au milieu d'un autre
 * nom de domaine, ni derrière un autre protocole comme « ftp:// »). La
 * ponctuation de fin de phrase est retirée. */
function urlCandidates(text: string): string[] {
  const found = text.match(/(?:https?:\/\/|(?<![A-Za-z0-9.@:\/-])(?:(?:www|m|vm|vt)\.)?(?:tiktok\.com|instagram\.com|instagr\.am)\/)[^\s<>"'`]+/gi) ?? [];
  return found.map((candidate) => (/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`).replace(/[.,;:!?)\]}»…]+$/u, ""));
}

function tiktokCanonical(kind: "video" | "photo", id: string, handle: string | null): string {
  return `https://www.tiktok.com/@${handle ?? ""}/${kind}/${id}`;
}

function parseTikTok(host: string, segments: string[]): ParsedVideoLink | null {
  if ((TIKTOK_SHORT_HOSTS as readonly string[]).includes(host)) {
    const code = segments[0];
    return segments.length === 1 && code !== undefined && TIKTOK_SHORT_CODE.test(code) ? { kind: "tiktok_short", shortUrl: `https://${host}/${code}/` } : null;
  }
  if (!TIKTOK_HOSTS.has(host)) return null;
  const [first, second, third] = segments;
  // tiktok.com/t/CODE : lien court, lui aussi.
  if (first === "t" && segments.length === 2 && second !== undefined && TIKTOK_SHORT_CODE.test(second)) {
    return { kind: "tiktok_short", shortUrl: `https://www.tiktok.com/t/${second}/` };
  }
  const video = (kind: "video" | "photo", id: string, handle: string | null): ParsedVideoLink => ({
    kind: "video",
    link: { platform: "tiktok", videoKey: id, canonicalUrl: tiktokCanonical(kind, id, handle), creatorHandle: handle },
  });
  // tiktok.com/@pseudo/video/ID (ou /photo/ID pour une publication d'images).
  if (first !== undefined && first.startsWith("@") && segments.length === 3 && (second === "video" || second === "photo") && third !== undefined && TIKTOK_ID.test(third)) {
    const handle = first.slice(1).toLowerCase();
    if (handle !== "" && !TIKTOK_HANDLE.test(handle)) return null;
    return video(second, third, handle === "" ? null : handle);
  }
  // m.tiktok.com/v/ID.html
  if (first === "v" && segments.length === 2 && second !== undefined) {
    const id = second.replace(/\.html$/i, "");
    return TIKTOK_ID.test(id) ? video("video", id, null) : null;
  }
  // Adresses du lecteur officiel : /player/v1/ID et /embed/v2/ID.
  if ((first === "player" && second === "v1") || (first === "embed" && second === "v2")) {
    return segments.length === 3 && third !== undefined && TIKTOK_ID.test(third) ? video("video", third, null) : null;
  }
  return null;
}

function parseInstagram(host: string, segments: string[]): ParsedVideoLink | null {
  if (!INSTAGRAM_HOSTS.has(host)) return null;
  // …/p/CODE/c/ID : le lien d'un commentaire ; c'est la publication qui s'ouvre.
  const comment = segments.indexOf("c", 2);
  if (comment >= 2) segments = segments.slice(0, comment);
  // instagram.com/reel/CODE/ ou, depuis 2024, instagram.com/pseudo/reel/CODE/.
  const withHandle = segments.length === 3;
  if (segments.length !== 2 && !withHandle) return null;
  const [kindSegment, code] = withHandle ? [segments[1]!, segments[2]!] : [segments[0]!, segments[1]!];
  const kind = INSTAGRAM_KINDS[kindSegment.toLowerCase()];
  if (kind === undefined || !INSTAGRAM_CODE.test(code)) return null;
  let handle: string | null = null;
  if (withHandle) {
    handle = segments[0]!.toLowerCase();
    // « share », « reels »… ne sont pas des pseudos : ces adresses ne sont pas reconnues.
    if (!INSTAGRAM_HANDLE.test(handle) || handle === "share" || handle in INSTAGRAM_KINDS) return null;
  }
  return { kind: "video", link: { platform: "instagram", videoKey: code, canonicalUrl: `https://www.instagram.com/${kind}/${code}/`, creatorHandle: handle } };
}

function parseVideoUrl(candidate: string): ParsedVideoLink | null {
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  // Un vrai lien web, sans identifiant ni port : « https://tiktok.com@ailleurs.example/ » n'est pas TikTok.
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username !== "" || url.password !== "" || url.port !== "") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  let segments: string[];
  try {
    segments = url.pathname.split("/").filter((segment) => segment !== "").map((segment) => decodeURIComponent(segment));
  } catch {
    return null;
  }
  return parseTikTok(host, segments) ?? parseInstagram(host, segments);
}

/** La première adresse TikTok ou Instagram d'un texte (une adresse seule, ou
 * un texte de partage qui en contient une) : une vidéo reconnue, un lien
 * court TikTok à résoudre, ou null. Les paramètres de suivi (igsh, _r,
 * utm_…) ne sont jamais gardés. */
export function parseVideoLink(input: string | null | undefined): ParsedVideoLink | null {
  if (typeof input !== "string" || input.length > VIDEO_LINK_INPUT_MAX_LENGTH) return null;
  for (const candidate of urlCandidates(input)) {
    const parsed = parseVideoUrl(candidate);
    if (parsed) return parsed;
  }
  return null;
}

/** La vidéo TikTok ou Instagram qu'un texte désigne, ou null (aucune adresse
 * reconnue, ou lien court TikTok : voir parseVideoLink). */
export function normalizeVideoLink(input: string | null | undefined): VideoLink | null {
  const parsed = parseVideoLink(input);
  return parsed?.kind === "video" ? parsed.link : null;
}

/** « TikTok » ou « Instagram », pour les textes. */
export function videoPlatformName(platform: VideoPlatform): string {
  return platform === "tiktok" ? "TikTok" : "Instagram";
}

// ---- Mémoire collective et lecteurs (mission « liens vidéo ») ----

/** D'où vient l'image d'un spot : le lecteur intégré (« Spotter ce moment »),
 * une capture partagée à l'app, la recherche d'image d'iOS, une photo choisie
 * dans l'app, ou le site. */
export const VIDEO_SPOT_SOURCES = ["tiktok_player", "instagram_player", "share", "visual_intelligence", "app", "web"] as const;
export type VideoSpotSource = (typeof VIDEO_SPOT_SOURCES)[number];

/** Pièces déjà repérées montrées pour une vidéo, au plus. */
export const VIDEO_PRODUCTS_LIMIT = 12;

/** Une pièce déjà repérée dans une vidéo, telle que tous les membres la
 * voient : jamais l'identité de qui l'a trouvée. `productKey` : la clé
 * « même page » (empreinte de l'adresse de la boutique nettoyée), à renvoyer
 * pour « C'est bien cette pièce ». */
export interface VideoProduct {
  productKey: string;
  productName: string;
  brand: string | null;
  imageUrl: string;
  priceMin: number | null;
  currency: string | null;
  merchantName: string | null;
  /** Lien à ouvrir : affilié s'il existe (mention obligatoire), sinon le lien de la boutique. */
  merchantUrl: string;
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  /** Nombre de « C'est bien cette pièce » de membres qui n'ont pas eux-mêmes
   * apporté cette pièce (comptes suspendus écartés). */
  confirmations: number;
  /** Nombre de membres distincts qui ont trouvé cette pièce dans cette vidéo
   * (2 au moins, migration 0039 ; 1 pour la première pièce d'une recherche
   * partie de notre lecteur, quand le serveur allume l'affichage dès le premier
   * membre). Jamais affiché par l'app. */
  appearances: number;
  /** La personne qui regarde a déjà confirmé cette pièce. */
  confirmedByMe: boolean;
}

/** Lecteurs laissés allumés par le serveur (ils ne peuvent que couper). */
export interface VideoPlayersStatus {
  tiktok: boolean;
  instagram: boolean;
  /** Build 9 : le coupe-circuit du script qui fait piloter la vidéo de la carte d'Instagram par nos commandes. ABSENT
   * (serveur plus ancien, ou réglage par défaut) = permis ; `false` = la carte d'Instagram telle quelle, sans script.
   * Il ne peut que couper : jamais d'autre valeur que `false`. */
  instagramControls?: false;
}

/** GET /api/video-links/status */
export interface VideoLinksStatus {
  players: VideoPlayersStatus;
  /** La mémoire collective est-elle en place (migration 0038) ? */
  memory: boolean;
}

/** Pourquoi un lien n'a pas donné de vidéo : lien court TikTok qui ne mène à
 * aucune vidéo, hôte refusé, trop de redirections, TikTok injoignable, ou
 * limite de débit (les deux derniers : à réessayer). */
export type VideoLinkIssue = "not_a_video" | "host_not_allowed" | "too_many_hops" | "unreachable" | "rate_limited";

/** GET /api/video-links/lookup?url= */
export interface VideoLookupResponse {
  /** La vidéo reconnue, ou null (aucun lien TikTok ou Instagram reconnu). */
  link: VideoLink | null;
  linkIssue: VideoLinkIssue | null;
  players: VideoPlayersStatus;
  memoryAvailable: boolean;
  /** Pièces déjà repérées par d'autres membres (vide si la vidéo est
   * inconnue), triées par confirmations, puis apparitions, puis récence
   * (affichage dès le premier membre : après les pièces confirmées, d'abord
   * les premières pièces des recherches parties de notre lecteur) — jamais
   * par commission. */
  products: VideoProduct[];
}

/** GET /api/video-links/instagram-embed?url= : le code d'intégration officiel. */
export interface InstagramEmbedResponse {
  html: string;
  creatorHandle: string | null;
}

/** POST /api/video-links/spots */
export interface VideoSpotRequest {
  url: string;
  searchId: string;
  source: VideoSpotSource;
  momentSeconds?: number | null;
}

/** POST /api/video-links/confirm */
export interface VideoConfirmRequest {
  url: string;
  productKey: string;
}

// ---- Build 9, lot « Instagram prévisible » : les pièces déjà trouvées depuis une vidéo ----
// Routes additives (GET /api/video-links/pieces, GET /api/video-links/piece,
// POST /api/video-links/attest), derrière l'interrupteur du serveur
// VIDEO_FOUND_PIECES_ENABLED (éteint par défaut : 404 « found_pieces_off »).
// Jamais aucun identifiant de membre, de spot, de recherche ni de résultat ;
// jamais la certitude du lien entre la pièce et la vidéo.

/** Une pièce trouvée depuis une vidéo par d'autres membres, sans leur nom. */
export interface VideoFoundPiece {
  /** Clé « même page » de la pièce (64 caractères hexadécimaux) : ouvre sa page. */
  productKey: string;
  productName: string;
  brand: string | null;
  imageUrl: string;
  priceMin: number | null;
  currency: string | null;
  merchantName: string | null;
  /** Lien à ouvrir : affilié s'il existe (mention obligatoire), sinon le lien de la boutique. */
  merchantUrl: string;
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  /** Membres distincts qui l'ont trouvée depuis cette vidéo. */
  finders: number;
  /** « C'est bien cette pièce » de membres qui ne l'ont pas apportée eux-mêmes. */
  confirmations: number;
}

/** GET /api/video-links/pieces?url= ; lien non reconnu : `link` null, liste vide. */
export interface VideoFoundPiecesResponse {
  link: VideoLink | null;
  pieces: VideoFoundPiece[];
}

/** Une boutique de la recherche précédente (prix relevés ce jour-là, jamais relus). */
export interface VideoPieceOffer {
  productName: string;
  brand: string | null;
  imageUrl: string;
  priceValue: number | null;
  currency: string | null;
  merchantName: string | null;
  merchantUrl: string;
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  inStock?: boolean | null;
  /** Mention des boutiques douteuses (OFFER_MARKS), comme sur l'écran Résultat ; absente : aucune. */
  mark?: OfferMark | null;
}

/** GET /api/video-links/piece?url=&key= : la pièce, et tous les résultats déjà trouvés pour elle. */
export interface VideoFoundPieceDetail {
  piece: VideoFoundPiece;
  /** « Cette pièce dans d'autres boutiques » de la recherche (origine « shopping » seulement, boutiques douteuses
   * relues), dans l'ordre de l'écran Résultat ; vide si la pièce n'est pas celle que la recherche a identifiée. */
  offers: VideoPieceOffer[];
  /** Jour de la recherche d'origine (AAAA-MM-JJ, heure de Paris) : « prix relevés le … ». */
  notedOn: string;
}

/** POST /api/video-links/attest : « C'est bien cette pièce » sur ses propres résultats. */
export interface VideoPieceAttestRequest {
  url: string;
  searchId: string;
}

export type VideoPieceAttestResponse = { attested: true } | { attested: false; reason: "not_needed" };

// ---- Build 11, croquis 46 « Déjà trouvée » (validé par le fondateur le 16 décembre 2026) ----
/** POST /api/video-links/keep : « Garder » une pièce déjà repérée dans cette vidéo (aucune nouvelle recherche). Le
 * serveur la relit dans la mémoire de la vidéo (son nom, son image, son prix, le lien de SA boutique, jamais un lien
 * affilié) : rien de la requête n'est rangé tel quel. Réponse : KeepSharedItemResponse (« Garder » une envie d'un ami). */
export interface VideoKeepRequest {
  url: string;
  productKey: string;
}

// ---- Build 11, croquis 52 « Les plus spottées cette semaine » (validé par le fondateur le 16 décembre 2026) ----
// GET /api/video-links/most-spotted, derrière l'interrupteur du serveur MOST_SPOTTED_ENABLED (ÉTEINT par défaut : 404
// « most_spotted_off », et l'app cache la section). Aucun nom, aucun identifiant de membre, de spot ni de recherche :
// seulement des pièces confirmées par plusieurs membres, et combien de membres.

/** Une pièce parmi les plus spottées de la semaine. */
export interface MostSpottedPiece {
  /** Clé « même page » (64 caractères hexadécimaux) : avec `videoUrl`, ouvre la page de la pièce (GET /api/video-links/piece). */
  productKey: string;
  productName: string;
  brand: string | null;
  imageUrl: string;
  priceMin: number | null;
  currency: string | null;
  merchantName: string | null;
  /** Lien à ouvrir : affilié s'il existe (mention obligatoire), sinon le lien de la boutique. */
  merchantUrl: string;
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  /** Membres distincts qui l'ont trouvée ou confirmée pendant la période (« 128 fois »). */
  members: number;
  /** L'adresse publique de la vidéo où elle a été le plus trouvée (sans paramètre de suivi). */
  videoUrl: string;
}

/** GET /api/video-links/most-spotted */
export interface MostSpottedResponse {
  /** La période comptée, en jours (7). */
  days: number;
  pieces: MostSpottedPiece[];
}

// ---- Essayage virtuel photo (lot « essayage virtuel », novembre 2026) ----
// Fonction éteinte par défaut (TRYON_ENABLED et feature_flags.tryon). TYPES
// SEULEMENT dans ce fichier : il est importé par l'app iPhone, et l'app
// construite depuis main ne doit contenir aucune trace de l'essayage (règle
// 2.5.19 d'Apple sur les fonctions cachées). Toute valeur utile à l'exécution
// (version du consentement, listes de motifs…) vit côté serveur ou dans les
// fichiers .web de l'app, jamais ici.

/** Statut d'âge pour l'essayage (réservé aux 18 ans et plus). */
export type TryonAgeGate = "unknown" | "adult" | "minor";

/** Essais restants. */
export interface TryonRemaining {
  /** Essais gratuits restants ce mois civil (fuseau Europe/Paris). */
  free: number;
  /** Essais offerts encore valables. */
  bonus: number;
  /** Début du prochain mois civil à Paris (ISO 8601). */
  nextReset: string;
  /** Essais par mois (lot quotas) : absent d'un serveur plus ancien ; null : aucune limite du mois. */
  monthlyLimit?: number | null;
}

/** Consentement à l'essayage : demandé tant que la version courante n'est pas acceptée. */
export interface TryonConsentState {
  required: boolean;
  version: string;
}

/** GET /api/tryon/status. Éteint : seulement { enabled: false }. */
export type TryonStatus =
  | { enabled: false }
  | {
      enabled: true;
      ageGate: TryonAgeGate;
      consent: TryonConsentState;
      remaining: TryonRemaining;
      /** « Avis » (migration 0064) : l'image d'un essai peut être envoyée à un ami. Absent ou faux : l'app ne propose que le partage de l'iPhone. */
      sharing?: boolean;
      /** Vidéo et direct (30 décembre 2026) : absents tant que le serveur ne les propose pas. */
      video?: TryonVideoStatus;
      live?: TryonLiveStatus;
      /** « Avis » dans le Fil (migration 0067) : l'essai peut être publié, par POST /api/tryon/posts. Absent ou faux : l'app ne le propose pas. */
      publishing?: boolean;
    };

/** POST /api/tryon/age-gate : date de naissance AAAA-MM-JJ (jamais gardée). */
export interface TryonAgeGateRequest {
  birthDate: string;
}

export interface TryonAgeGateResponse {
  ageGate: Exclude<TryonAgeGate, "unknown">;
}

/** Un consentement par façon d'essayer : « photo » (par défaut), « video » et
 * « live » (le direct). Ces deux-là vont à un autre prestataire, et leur texte
 * n'est pas le même : l'un ne vaut jamais pour l'autre. */
export type TryonConsentMode = "photo" | "video" | "live";

/** POST /api/tryon/consent : la version lue par le membre. DELETE : le mode
 * dans l'adresse (« ?mode=live »). */
export interface TryonConsentRequest {
  version: string;
  mode?: TryonConsentMode;
}

/** POST et DELETE /api/tryon/consent. */
export interface TryonConsentResponse {
  consent: TryonConsentState;
  /** Retrait de l'accord photo seulement : il reste une image d'essai publiée ou
   * envoyée. L'app demande s'il faut l'effacer aussi (DELETE /api/tryon/images). */
  imagesLeft?: boolean;
}

/** GET /api/tryon/consent : le consentement du membre, lisible même fonction
 * éteinte (Réglages du site : le retrait reste toujours possible). */
export interface TryonConsentReadResponse {
  consent: {
    /** Un consentement accepté et jamais retiré depuis (quelle que soit sa version). */
    given: boolean;
    /** Version du texte de consentement en vigueur sur le serveur. */
    version: string;
  };
  /** Ceux de la vidéo et du direct : chacun absent s'il n'y a rien à y accepter ni à y retirer. */
  video?: { given: boolean; version: string };
  live?: { given: boolean; version: string };
}

/** POST /api/tryon (multipart : photo, itemId, attestSelf). */
export interface TryonRunResponse {
  /** « data:image/jpeg;base64,… », avec le bandeau « Image générée par IA ». */
  image: string;
  remaining: TryonRemaining;
}

/** Motifs d'un signalement de résultat. */
export type TryonReportReason = "inappropriate" | "wrong_piece" | "poor_quality" | "other";

/** POST /api/tryon/report (aucune image). */
export interface TryonReportRequest {
  itemId: string;
  reason: TryonReportReason;
  comment?: string;
}

/** Codes d'erreur propres à l'essayage (champ « error » des réponses). */
export type TryonErrorCode =
  | "feature_disabled"
  | "tryon_age_required"
  | "tryon_minor"
  | "tryon_age_already_set"
  | "tryon_birth_date_invalid"
  | "tryon_consent_required"
  | "tryon_consent_outdated"
  | "tryon_attest_required"
  | "tryon_item_not_found"
  | "tryon_item_not_eligible"
  /** La pièce ne se porte pas sur le corps (chaussure, sac, bijou…) : refusée avant toute dépense. */
  | "tryon_item_not_wearable"
  | "tryon_photo_invalid"
  | "tryon_in_progress"
  | "tryon_quota_exhausted"
  | "tryon_budget_reached"
  | "tryon_busy"
  | "tryon_pose_not_detected"
  | "tryon_moderation_blocked"
  | "tryon_image_unreadable"
  | "tryon_provider_unavailable"
  | "tryon_timeout"
  | "tryon_rate_limited"
  /** « Avis » : envoi à un ami coupé (essayage éteint, ou base sans 0064). */
  | "tryon_share_unavailable"
  /** « Avis » : ces octets ne sont pas l'image d'un essai de ce membre dans les dernières 24 heures. */
  | "tryon_image_unknown"
  /** « Avis » : ni un ami, ni une conversation déjà ouverte. */
  | "tryon_friends_only";

// Essayage vidéo et direct (30 décembre 2026, migration 0063), éteints par
// défaut. TYPES SEULEMENT, comme tout ce bloc.

/** Essai vidéo : quota de la période en cours. */
export interface TryonVideoStatus {
  /** Compris dans la formule du membre (limite supérieure à 0). */
  available: boolean;
  limit: number;
  remaining: number;
  consent: TryonConsentState;
}

/** Essai en direct : mêmes champs, en SECONDES. */
export interface TryonLiveStatus {
  available: boolean;
  limit: number;
  remaining: number;
  consent: TryonConsentState;
}

/** POST /api/tryon/video (multipart : video, itemId, attestSelf). La vidéo se
 * prépare ensuite : relire GET /api/tryon/video/:eventId toutes les 3 à 5 s. */
export interface TryonVideoStartResponse {
  eventId: string;
}

/** GET /api/tryon/video/:eventId. Prête (« done ») : GET …/content la donne,
 * en entier (sans lecture par morceaux : à télécharger, puis à lire). */
export type TryonVideoJobResponse = { status: "pending" } | { status: "done" } | { status: "failed"; error: TryonErrorCode | TryonLiveErrorCode; message: string };

/** POST /api/tryon/live et POST /api/tryon/live/:eventId/piece. */
export interface TryonLivePieceRequest {
  itemId: string;
}
export interface TryonLiveStartRequest extends TryonLivePieceRequest {
  attestSelf: true;
}

/** L'image de la pièce (« data:image/jpeg;base64,… », ou à défaut son adresse
 * https) et la consigne, à donner telles quelles au direct. */
export interface TryonLivePieceResponse {
  garmentImage: string;
  prompt: string;
}

/** `token` : jeton d'une minute pour se connecter, valable pour un seul modèle
 * et `maxSeconds` au plus. À demander APRÈS l'accès à la caméra : un direct
 * accordé puis jamais commencé coûte sa durée entière au service. */
export interface TryonLiveStartResponse extends TryonLivePieceResponse {
  eventId: string;
  token: string;
  expiresAt: string;
  maxSeconds: number;
}

/** POST /api/tryon/live/:eventId/beat : dès la connexion, puis toutes les 5 s. */
export interface TryonLiveBeatResponse {
  elapsedSeconds: number;
  maxSeconds: number;
}

/** POST /api/tryon/live/:eventId/end. `remainingSeconds` null : illisible, relire le statut. */
export interface TryonLiveEndResponse {
  seconds: number;
  remainingSeconds: number | null;
}

/** Codes d'erreur de la vidéo et du direct, en plus de TryonErrorCode. */
export type TryonLiveErrorCode =
  /** Essai inexistant, ou celui de quelqu'un d'autre. */
  | "tryon_not_found"
  /** La formule du membre ne comprend pas ce type d'essai. */
  | "tryon_not_included"
  | "tryon_video_invalid"
  | "tryon_video_duration"
  | "tryon_video_failed"
  | "tryon_live_ended"
  /** Trois directs accordés et jamais commencés en un jour. */
  | "tryon_live_unreported";

// ---- Analyse automatique d'un lien vidéo (lot « vidéo auto », novembre 2026) ----
// Décision du fondateur (14 et 15 novembre 2026) : un lien TikTok ou Instagram
// et ce que le membre cherche suffisent. Le service vidéo (apps/video-worker,
// service à part chez Render) récupère la vidéo publique, sans la garder, et en
// extrait des images ; le serveur les donne à l'IA (étage 2 existant,
// askVideoMoments) et renvoie les moments trouvés. L'app enchaîne ensuite
// exactement comme pour une vidéo du téléphone (image du moment + cadre →
// recherche habituelle). La capture d'écran reste la roue de secours.

/** POST /api/video-links/analyze : le lien partagé et ce que le membre cherche ;
 * ou (lot « propositions », interrupteur VIDEO_PIECES_ENABLED) le lien seul,
 * en mode « pièces » : l'IA propose les pièces qu'elle voit (VIDEO_PIECES). */
export type VideoLinkAnalysisRequest =
  | {
      url: string;
      /** Quelques mots (VIDEO_AI.queryMinLength à SEARCH_QUERY_MAX_LENGTH caractères). */
      query: string;
    }
  | {
      url: string;
      /** Aucun texte du membre ne part : pas même un `query` vide (sinon 400 « invalid_query »). */
      mode: "pieces";
    };

/** Un moment trouvé par l'IA dans la vidéo du lien. */
export interface VideoLinkMoment {
  /** Instant du moment dans la vidéo, en secondes. */
  timeSeconds: number;
  /** Image entière du moment, « data:image/jpeg;base64,… » (1 280 px au plus sur le grand côté). */
  image: string;
  /** Cadre de la pièce dans cette image, en proportions 0–1. */
  box: CropRect;
}

/** Réponse de l'analyse : la vidéo reconnue et 1 à VIDEO_AI.moments moments, le meilleur d'abord. */
export interface VideoLinkAnalysisResponse {
  video: VideoLink;
  moments: VideoLinkMoment[];
  /** Mode « pièces » seulement (lot « propositions », champ additif) : le nom
   * de chaque pièce proposée par l'IA, dans l'ordre de `moments` (une image
   * par pièce, la plus visible d'abord), relu par pieceLabel. Absent quand le
   * membre a écrit. */
  labels?: string[];
}

/** GET /api/video-links/analyze/status : l'analyse d'un lien est-elle possible ?
 * `pieces` (lot « propositions », champ additif) : présent, et seulement à
 * `true`, quand l'analyse des liens ET l'interrupteur VIDEO_PIECES_ENABLED
 * sont allumés ; une app plus ancienne l'ignore. */
export interface VideoLinkAnalysisStatus {
  enabled: boolean;
  pieces?: true;
  /** Image du moment (retours du build 3, champ additif) : présent, et
   * seulement à `true`, quand l'interrupteur VIDEO_LINK_FRAME_ENABLED est
   * allumé et le service vidéo bien réglé (POST /api/video-links/frame
   * possible, TikTok seulement). Indépendant de `enabled` (l'analyse par l'IA). */
  frame?: true;
  /** Image du moment pour Instagram, interrupteur VIDEO_LINK_FRAME_INSTAGRAM_ENABLED
   * (lot 4a des retours du build 4, champ additif) : présent, et seulement à
   * `true`, quand `frame` l'est aussi et que cet interrupteur est allumé. */
  frameInstagram?: true;
  /** La pellicule (retours du build 5, lot « lecteur Instagram », champ additif) :
   * présent, et seulement à `true`, quand `frame` l'est aussi et que
   * l'interrupteur VIDEO_LINK_FILMSTRIP_ENABLED est allumé (POST
   * /api/video-links/filmstrip possible ; Instagram seulement avec
   * `frameInstagram`). Une app plus ancienne l'ignore. */
  filmstrip?: true;
  /** Le relais vers le lecteur de l'app (build 7, voie B, champ additif) :
   * présent, et seulement à `true`, quand l'interrupteur
   * VIDEO_LINK_MEDIA_ENABLED est allumé et le service vidéo bien réglé
   * (POST /api/video-links/media possible pour TikTok : vidéos et photos).
   * Indépendant de `enabled`, `frame` et `filmstrip`. Une app plus ancienne l'ignore. */
  media?: true;
  /** Le même relais pour les reels Instagram (/reel/ et /tv/, jamais /p/) :
   * présent, et seulement à `true`, quand l'interrupteur
   * VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED est allumé et le service vidéo bien
   * réglé (indépendant de `media`). */
  mediaInstagram?: true;
}

/** POST /api/video-links/frame (retours du build 3) : l'image nette d'un
 * moment exact d'une vidéo TikTok publique, tirée de la vidéo elle-même par
 * le service vidéo, sans IA. Instagram est refusé, sauf quand l'interrupteur
 * VIDEO_LINK_FRAME_INSTAGRAM_ENABLED est allumé. Rien n'est gardé. */
export interface VideoLinkFrameRequest {
  /** Lien de la vidéo TikTok (ou lien court TikTok), ou Instagram quand
   * l'interrupteur VIDEO_LINK_FRAME_INSTAGRAM_ENABLED est allumé ; comme pour l'analyse. */
  url: string;
  /** Instant affiché par le lecteur, en secondes (0 à 90, décimales permises). */
  atSeconds: number;
}

/** Réponse : UNE image, « data:image/jpeg;base64,… », 1 920 px au plus sur le grand côté
 * (1 280 px tant que la haute résolution du service vidéo est éteinte ; l'app accepte jusqu'à 2 000). */
export interface VideoLinkFrameResponse {
  image: string;
  width: number;
  height: number;
  /** Instant de l'image rendue dans la vidéo, en secondes (à 1 s au plus du
   * moment demandé, l'image nette la plus proche quand MOMENT_SHARP_SELECTION
   * est allumé sur le service vidéo). */
  timeSeconds: number;
}

/** POST /api/video-links/filmstrip (retours du build 5, lot « lecteur
 * Instagram ») : quand le lecteur ne peut pas lire la vidéo, quelques images
 * fixes réparties sur toute la vidéo, tirées par le service vidéo, sans IA ;
 * rien n'est gardé. Mêmes liens admis que l'image du moment. */
export interface VideoLinkFilmstripRequest {
  url: string;
}

/** Une image de la pellicule : « data:image/jpeg;base64,… », 1 280 px au plus. */
export interface VideoLinkFilmstripFrame {
  /** Instant de l'image dans la vidéo, en secondes. */
  timeSeconds: number;
  image: string;
  width: number;
  height: number;
}

/** Réponse : la durée de la vidéo et ses images, dans l'ordre du temps (2 à 16). */
export interface VideoLinkFilmstripResponse {
  durationSeconds: number;
  frames: VideoLinkFilmstripFrame[];
}

/** Codes d'erreur de l'image du moment (champ « error ») ; aucun code d'IA.
 * L'app retombe alors sur l'image prise sur l'appareil, ou le secours. */
export type VideoLinkFrameErrorCode =
  | "video_frame_disabled"
  | "invalid_moment"
  | "invalid_link"
  | "video_unavailable"
  | "video_private"
  | "video_too_long"
  | "video_busy"
  | "video_timeout"
  | "rate_limited"
  | "internal_error";

/** Codes d'erreur de la pellicule (retours du build 5) : ceux de l'image du
 * moment, et « video_filmstrip_disabled » (VIDEO_LINK_FILMSTRIP_ENABLED coupé). */
export type VideoLinkFilmstripErrorCode = Exclude<VideoLinkFrameErrorCode, "video_frame_disabled" | "invalid_moment"> | "video_filmstrip_disabled";

/** POST /api/video-links/media (build 7, voie B) : notre serveur va chercher
 * la vidéo (ou les photos) d'une publication publique et la relaie au
 * téléphone, sans rien garder (2 minutes en mémoire au plus). Liens admis :
 * TikTok (vidéo ou photos, lien court compris) avec `media`, reels
 * Instagram (/reel/, /tv/) avec `mediaInstagram` (voir VideoLinkAnalysisStatus). */
export interface VideoLinkMediaRequest {
  url: string;
}

/** Un fichier à lire tout de suite par GET /api/video-links/media/:mediaId,
 * avec le même en-tête d'autorisation que le POST. Le ticket `mediaId` ne
 * vaut que pour ce membre et 2 minutes ; il n'est jamais gardé ni journalisé. */
export interface VideoLinkMediaFile {
  mediaId: string;
  /** « video/mp4 », ou pour une photo « image/jpeg », « image/png », « image/webp ». */
  contentType: string;
  /** Taille exacte du fichier, en octets. */
  bytes: number;
  /** Dimensions en pixels ; null si inconnues. */
  width: number | null;
  height: number | null;
}

/** Réponse 200 : une vidéo (un seul MP4 avec le son) ou les photos d'une
 * publication de photos TikTok (dans l'ordre, sans la musique).
 * `creatorHandle` : le nom du compte, seulement s'il a une forme sûre ;
 * rien d'autre n'est repris de la publication. `canonicalUrl` (ajout,
 * relecture finale du build 7) : l'adresse canonique du lien admis (un lien
 * court TikTok résolu) — l'app range la publication sous cette clé. */
export type VideoLinkMediaResponse =
  | (VideoLinkMediaFile & {
      kind: "video";
      /** Durée en secondes ; null si inconnue. */
      durationSeconds: number | null;
      creatorHandle?: string;
      canonicalUrl?: string;
    })
  | {
      kind: "photos";
      photos: VideoLinkMediaFile[];
      creatorHandle?: string;
      canonicalUrl?: string;
    };

/** Codes d'erreur du relais (champ « error »). Chacun mène au lecteur
 * officiel de la plateforme, jamais à une impasse. « media_disabled » (503) :
 * interrupteur éteint pour cette plateforme ou service vidéo non réglé.
 * Un ticket inconnu, expiré ou d'un autre membre : 404 « video_not_found ». */
export type VideoLinkMediaErrorCode =
  | "media_disabled"
  | "invalid_link"
  | "video_private"
  | "video_not_found"
  | "video_unavailable"
  | "video_busy"
  | "rate_limited";

/** Codes d'erreur de l'analyse d'un lien (champ « error »). Toute erreur
 * « vidéo indisponible » ramène le membre à la capture d'écran. */
export type VideoLinkAnalysisErrorCode =
  | "video_analysis_disabled"
  | "video_ai_consent_required"
  | "invalid_query"
  | "invalid_link"
  | "video_unavailable"
  | "video_private"
  | "video_too_long"
  | "video_no_moment"
  | "video_busy"
  | "video_timeout"
  | "video_ai_user_limit"
  | "video_ai_global_limit";

/** Plan B en un geste (lot « recherche confiance ») : pourquoi la vidéo n'a
 * pas pu être récupérée, quand le service vidéo le sait (champ « cause » de
 * l'erreur, additif : une app plus ancienne l'ignore et garde son message).
 * - private_or_removed : vidéo privée, réservée à certains comptes ou
 *   supprimée (« video_private », et « video_unavailable » en 422) ;
 * - refused : TikTok ou Instagram a refusé la demande de notre service
 *   (connexion exigée, accès bloqué : « video_unavailable » en 502).
 * Dans les deux cas, la capture d'écran est le bon chemin : réessayer ne
 * changerait rien. */
export const VIDEO_LINK_FAILURE_CAUSES = ["private_or_removed", "refused"] as const;
export type VideoLinkFailureCause = (typeof VIDEO_LINK_FAILURE_CAUSES)[number];

// ---- Propositions de l'IA (Parcours 2, lot « propositions », 21 novembre 2026) ----
// Décision du fondateur : pour un lien TikTok ou Instagram, « Voir les
// propositions de l'IA » évite d'écrire (écrire reste possible). Le même
// appel à l'IA (mêmes images, même modèle, mêmes plafonds), en mode
// « pièces », sans aucun texte du membre, nomme jusqu'à 3 pièces visibles,
// chacune avec sa meilleure image et son cadre. Les noms ne sont gardés nulle
// part (ni base, ni journaux, ni statistiques, ni mémoire collective) et ne
// sont montrés qu'au membre qui a demandé.

/** Pièces proposées au plus, et bornes d'un nom (« Le manteau camel »). */
export const VIDEO_PIECES = { max: 3, labelMaxLength: 28, labelMaxWords: 5 } as const;

/** Mots qui désignent une personne (ou ce qui la montre : visage, cheveux,
 * tatouage), comparés sans majuscules ni accents, tels quels et sans leur s
 * ou x final : un nom qui en contient un est écarté (« Le sac des filles »,
 * "The woman's coat"). */
const PIECE_LABEL_PERSON_WORDS: ReadonlySet<string> = new Set([
  "fille",
  "femme",
  "homme",
  "garcon",
  "enfant",
  "bebe",
  "dame",
  "monsieur",
  "madame",
  "personne",
  "mannequin",
  "influenceuse",
  "influenceur",
  "visage",
  "cheveux",
  "tatouage",
  "girl",
  "woman",
  "women",
  "man",
  "men",
  "boy",
  "child",
  "children",
  "kid",
  "baby",
  "babies",
  "lady",
  "ladies",
  "person",
  "people",
  "model",
  "influencer",
  "face",
  "hair",
  "tattoo",
]);

/** Une lettre (toutes langues) d'abord, puis des lettres, espaces,
 * apostrophes (' ’) et traits d'union : ni chiffre, ni « @ », ni point,
 * donc ni lien ni pseudo. */
const PIECE_LABEL_SHAPE = /^\p{L}[\p{L} '’-]*$/u;

/** Un texte sans majuscules ni accents. */
function foldPieceText(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Nom d'une pièce proposée par l'IA, relu — par le serveur (filtre de la
 * réponse de l'IA) et par l'app (revérification de la réponse du serveur) :
 * en forme NFC, espaces réduits. null s'il est refusé : moins de 2 ou plus de
 * 28 caractères, plus de 5 mots (coupés aux espaces), un caractère autre que
 * des lettres, des espaces, des apostrophes ou des traits d'union (et une
 * lettre en premier), ou un mot qui désigne une personne (mots coupés aux
 * espaces, apostrophes et traits d'union). Une marque ou un mot lu dans la
 * vidéo ne se filtre pas à coup sûr : la consigne de l'IA les interdit, et
 * l'interrupteur VIDEO_PIECES_ENABLED reste coupé jusqu'à l'essai du fondateur. */
export function pieceLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const label = value.normalize("NFC").replace(/\s+/g, " ").trim();
  if (label.length < 2 || label.length > VIDEO_PIECES.labelMaxLength) return null;
  if (!PIECE_LABEL_SHAPE.test(label)) return null;
  if (label.split(" ").length > VIDEO_PIECES.labelMaxWords) return null;
  for (const word of label.split(/[ '’-]+/)) {
    if (word === "") continue;
    const folded = foldPieceText(word);
    if (PIECE_LABEL_PERSON_WORDS.has(folded) || PIECE_LABEL_PERSON_WORDS.has(folded.replace(/[sx]$/, ""))) return null;
  }
  return label;
}

/** Clé d'un nom pour repérer un doublon (« Le Sac noir » = « le sac noir ») :
 * sans majuscules ni accents, espaces réduits. */
export function pieceLabelKey(label: string): string {
  return foldPieceText(label.normalize("NFC").replace(/\s+/g, " ").trim());
}

// ---- Messages, plus de confort (lot messages confort, migration 0044) ----
// Dans une conversation : aimer un message (❤️), répondre à un message
// précis, supprimer un de ses messages, envoyer une publication du fil.
// Ces champs ne sont envoyés qu'à une app qui dit les comprendre
// (paramètre `v=2` des lectures et de l'envoi).

/** Niveau de vocabulaire que l'app annonce au serveur (paramètre `v`). « 3 » :
 * elle écrit « Image générée par IA » sur un essai publié (`Post.tryon`). */
export const CLIENT_LEVEL = "3";

/** Longueur maximale de l'extrait d'un message cité. */
export const MESSAGE_QUOTE_MAX_LENGTH = 80;

/** « J'aime » d'un message : le vôtre, et celui de l'autre membre. Depuis
 * les réactions (migration 0060), vrai pour n'importe quelle réaction : une
 * app plus ancienne montre un cœur à la place de l'émoji choisi. */
export interface MessageLikes {
  mine: boolean;
  theirs: boolean;
}

// ---- Réactions aux messages (lot réactions, migration 0060) ----
// Décision du fondateur du 14 décembre 2026 (build 11, demande d'une
// personne qui teste l'app : « on ne peut pas react aux msg ») : plusieurs
// émojis, comme sur Instagram. Une réaction par membre et par message ; en choisir une autre
// remplace la précédente. Le serveur et la base ne connaissent que ces clés,
// jamais les émojis eux-mêmes : l'app choisit le dessin.

/** Les réactions possibles, dans l'ordre de la palette. `heart` : le
 * « j'aime » d'avant (0044) ; tous les « j'aime » déjà donnés en sont. */
export const MESSAGE_REACTION_KINDS = ["heart", "laugh", "wow", "sad", "angry", "thumbs"] as const;
export type MessageReactionKind = (typeof MESSAGE_REACTION_KINDS)[number];
/** La réaction d'une demande qui n'en nomme aucune (app du build 10 et d'avant). */
export const DEFAULT_MESSAGE_REACTION: MessageReactionKind = "heart";

export function isMessageReactionKind(value: unknown): value is MessageReactionKind {
  return typeof value === "string" && (MESSAGE_REACTION_KINDS as readonly string[]).includes(value);
}

// ---- Le petit « + » (migration 0061) ----
// Retour du fondateur sur le build 15 (28 décembre 2026) : « je ne vois pas la
// possibilité de choisir d'autres smileys comme sur Instagram […] avec le
// petit (+) ». Les six réactions restent à portée du doigt ; le « + » ouvre
// cette grille. Les émojis sont ceux du téléphone (du texte) : ni image, ni
// bibliothèque. Une liste fermée : le serveur refuse tout autre texte.

/** L'émoji de chacune des six réactions. */
export const MESSAGE_REACTION_GLYPHS: Readonly<Record<MessageReactionKind, string>> = {
  heart: "❤️",
  laugh: "😂",
  wow: "😮",
  sad: "😢",
  angry: "😡",
  thumbs: "👍",
};

/** La grille du « + », par thème, dans l'ordre affiché (les six y sont aussi, à leur place). */
export const MESSAGE_REACTION_EMOJI_GROUPS = [
  { group: "faces", emojis: "😀 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😜 🤪 🤗 🤭 🤫 🤔 😐 😏 🙄 😌 😴 🥳 😎 🤓 🧐 🙁 😮 😲 😳 🥺 🥹 😢 😭 😱 😤 😡 🤯".split(" ") },
  { group: "hands", emojis: "👍 👎 👌 ✌️ 🤞 🫶 🙌 👏 🤝 🙏 💪 👋 🤙 👀".split(" ") },
  { group: "hearts", emojis: "❤️ 🧡 💛 💚 💙 💜 🤎 🖤 🤍 💔 💕 💖 💘 💋".split(" ") },
  { group: "style", emojis: "👗 👚 👕 👖 🧥 👔 👠 👡 👢 👞 👟 👜 👛 👝 🎒 🕶️ 👓 🧣 🧤 👒 🎩 💍 💎 ⌚ 💄".split(" ") },
  { group: "party", emojis: "✨ 🔥 🎉 🎁 🎂 🥂 ⭐ 🌟 💫 🌹 🌸 🌷 💐 🌈 ☀️ 🌙 ❄️ 🦋 💯 ✅".split(" ") },
] as const satisfies readonly { group: string; emojis: readonly string[] }[];
export type MessageReactionEmojiGroup = (typeof MESSAGE_REACTION_EMOJI_GROUPS)[number]["group"];

/** Un émoji de la grille qui n'est pas l'une des six réactions : lui-même est sa clé. */
export type MessageReactionEmoji = string & { readonly __emoji: true };
/** Une réaction : l'une des six (sa clé), ou un autre émoji de la grille. */
export type MessageReaction = MessageReactionKind | MessageReactionEmoji;

const SIX_GLYPHS = new Map<string, MessageReactionKind>(MESSAGE_REACTION_KINDS.map((kind) => [MESSAGE_REACTION_GLYPHS[kind], kind]));
const OTHER_EMOJIS: ReadonlySet<string> = new Set(MESSAGE_REACTION_EMOJI_GROUPS.flatMap(({ emojis }) => emojis).filter((emoji) => !SIX_GLYPHS.has(emoji)));

export function isMessageReactionEmoji(value: unknown): value is MessageReactionEmoji {
  return typeof value === "string" && OTHER_EMOJIS.has(value);
}

export function isMessageReaction(value: unknown): value is MessageReaction {
  return isMessageReactionKind(value) || isMessageReactionEmoji(value);
}

/** La réaction d'un émoji touché dans la grille (😂 est « laugh ») ; null : pas dans la grille. */
export function reactionOfEmoji(emoji: string): MessageReaction | null {
  return SIX_GLYPHS.get(emoji) ?? (isMessageReactionEmoji(emoji) ? emoji : null);
}

/** La réaction de chacun des deux membres sur un message ; null : aucune. */
export interface MessageReactions {
  mine: MessageReaction | null;
  theirs: MessageReaction | null;
}

/** Le message auquel un message répond, tel que la personne qui lit peut le
 * voir. `unavailable` : masqué, supprimé, signalé par elle, ou d'avant ce
 * qu'elle a effacé de sa vue (jamais d'extrait). `post` : une publication
 * envoyée (jamais rien d'elle ici). */
export interface MessageQuote {
  id: string;
  /** Écrit par la personne qui lit. */
  mine: boolean;
  kind: "text" | "wish" | "post" | "unavailable";
  /** MESSAGE_QUOTE_MAX_LENGTH caractères au plus : le début du texte, ou le titre de l'envie jointe. */
  excerpt: string | null;
}

/** Une publication envoyée dans un message, relue pour la personne qui
 * regarde à chaque affichage. `available: false` : supprimée, masquée,
 * signalée par elle, ou qu'elle n'a pas le droit de voir (rien d'autre n'est
 * transmis : ni auteur, ni légende, ni image). `tryon` : un essai publié ; sa
 * miniature est générée par IA, et l'app l'écrit. */
export type MessagePostCard =
  | { available: true; id: string; author: PostAuthor; thumbUrl: string | null; caption: string | null; tryon?: true }
  | { available: false };

/** PUT /api/messages/:id/reaction : aimer un message, ou ne plus l'aimer.
 * Réactions (migration 0060) :
 * - `liked: true` avec `kind` : votre réaction devient celle-ci (elle
 *   remplace la précédente) ;
 * - `liked: true` sans `kind` (app du build 10 et d'avant) : un cœur si vous
 *   n'aviez pas encore réagi, sinon votre réaction ne change pas ;
 * - `liked: false` : votre réaction est retirée, quelle qu'elle soit
 *   (`kind` est vérifié, puis ignoré).
 * `kind` : l'une des six clés, ou un émoji de la grille du « + » (0061).
 * Toute autre valeur : 400. Une autre réaction que le cœur sur un serveur
 * sans 0060, ou un émoji de la grille sans 0061 : 404
 * `message_reactions_unavailable`. */
export interface MessageReactionRequest {
  liked: boolean;
  kind?: MessageReaction;
}

/** Réponse : le message, tel que la personne qui lit le voit maintenant. */
export interface MessageReactionResponse {
  message: ChatMessage;
}

/** Codes d'erreur propres à ces actions. */
export const MESSAGE_ACTIONS_ERRORS = {
  /** Migration 0044 absente (404) : l'app cache ces actions. */
  unavailable: "message_actions_unavailable",
  /** Message inexistant, d'une autre conversation, ou qui n'est pas montré à la personne (404). */
  messageNotFound: "message_not_found",
  /** La conversation n'est pas ouverte aux deux membres (409). */
  notOpen: "conversation_not_open",
  /** Migration 0060 absente (404) : seul le cœur est possible ; l'app ne propose pas les autres réactions. */
  reactionsUnavailable: "message_reactions_unavailable",
} as const;

// ---- Quotas par membre (lot quotas, migration 0053) ----
// Un compte gratuit a une part de recherches par mois civil (du 1er à 0 h,
// heure de Paris), en plus de la part du jour ; un abonné n'en a pas (sauf
// garde-fou du serveur). Champs additifs : une app plus ancienne les ignore.

/** Code du refus « part du mois atteinte » (429), à côté de SEARCH_CAPACITY_ERRORS. */
export const SEARCH_MONTHLY_QUOTA_ERROR = "search_capacity_user_month";

/** Votre part du mois : `resetsOn`, le 1er du mois suivant (« AAAA-MM-JJ »,
 * date de Paris) ; `resetsAt`, son minuit à Paris (ISO 8601, UTC). */
export interface SearchMonthlyQuota {
  limit: number;
  used: number;
  remaining: number;
  resetsOn: string;
  resetsAt: string;
}

/** Lit la part du mois sans lui faire confiance : undefined si le serveur
 * ne l'envoie pas, null si vous n'en avez pas (ou si elle est illisible). */
export function parseSearchMonthlyQuota(value: unknown): SearchMonthlyQuota | null | undefined {
  if (value === undefined) return undefined;
  const [limit, used, remaining, resetsOn, resetsAt] = ["limit", "used", "remaining", "resetsOn", "resetsAt"].map((key) => fieldOf(value, key));
  if (!isCount(limit) || limit < 1 || !isCount(used) || !isCount(remaining) || !isCalendarDay(resetsOn) || !isInstant(resetsAt)) return null;
  return { limit, used, remaining, resetsOn, resetsAt };
}

/** Le compteur des recherches avec la part du mois, quand le serveur l'envoie. */
export function parseSearchCapacity(value: unknown): SearchCapacityStatus | null {
  const status = parseSearchCapacityStatus(value);
  if (!status) return null;
  const monthlyQuota = parseSearchMonthlyQuota(fieldOf(value, "monthlyQuota"));
  const withQuota = monthlyQuota === undefined ? status : { ...status, monthlyQuota };
  // Précision par écrit (lot 7A) : seulement un vrai true du serveur.
  const withWords = fieldOf(value, "wordsShop") === true ? { ...withQuota, wordsShop: true } : withQuota;
  // Précision par écrit avec l'IA (lot 7B) : seulement un vrai true du serveur.
  return fieldOf(value, "namedPieceAi") === true ? { ...withWords, namedPieceAi: true } : withWords;
}

/** Le corps d'un refus « part du mois atteinte » ; null pour tout autre corps.
 * `resumesOn` : le 1er du mois suivant, quand le serveur le donne. */
export function parseSearchMonthlyQuotaError(body: unknown): { resumesOn: string | null } | null {
  if (fieldOf(body, "error") !== SEARCH_MONTHLY_QUOTA_ERROR) return null;
  const resumesOn = fieldOf(body, "resumesOn");
  return { resumesOn: isCalendarDay(resumesOn) ? resumesOn : null };
}

// ---- Compte privé et demandes d'abonnement (lot « vie sociale », migration 0045) ----

/** Ce que le bouton d'abonnement montre : « Suivre », « Demandé » (demande en
 * attente auprès d'un compte privé) ou « Abonné(e) ». */
export type FollowState = "none" | "following" | "requested";
export const FOLLOW_STATES = ["none", "following", "requested"] as const satisfies readonly FollowState[];

/** Types de notification compris par les apps d'avant le lot « vie sociale ».
 * Une app qui n'envoie pas « v=2 » ne reçoit que ceux-là : elle afficherait
 * tout autre type comme un « j'aime ». */
export const LEGACY_NOTIFICATION_TYPES = ["follow", "like", "comment", "moderation", "report_handled", "piece_received"] as const satisfies readonly NotificationType[];

/** Paramètre d'adresse par lequel l'app dit qu'elle comprend le nouveau
 * vocabulaire (nouveaux types de notification, réponse de l'abonnement) ; sa
 * valeur est CLIENT_LEVEL (section « Messages, plus de confort »). */
export const CLIENT_LEVEL_PARAM = "v";

/** PUT /api/me/private-account. */
export interface UpdatePrivateAccountRequest {
  isPrivate: boolean;
}

/** POST /api/follows/:userId?v=2 : abonné(e) tout de suite (compte public),
 * ou demande envoyée (compte privé). */
export interface FollowResponse {
  state: Exclude<FollowState, "none">;
}

/** Une ligne d'une liste de membres (demandes reçues ; plus tard abonnés,
 * abonnements, « Aimé par »…). Jamais de date : la liste ne dit pas quand. */
export interface MemberRow extends PublicProfile {
  isPrivate: boolean;
  followState: FollowState;
  isMe: boolean;
}

/** Une page d'une liste de membres. Une page peut être plus courte que
 * prévu, ou vide, alors qu'il en reste : seul `nextCursor` dit s'il y a une suite. */
export interface MemberPage {
  members: MemberRow[];
  nextCursor: string | null;
}

/** Codes d'erreur du compte privé (champ « error »). */
export const PRIVATE_ACCOUNTS_UNAVAILABLE_ERROR = "private_accounts_unavailable";
export const PRIVATE_ACCOUNT_UPDATE_REQUIRED_ERROR = "private_account_update_required";
export const FOLLOW_REQUEST_LIMIT_ERROR = "follow_request_limit";

// ---- Listes des abonnés et des abonnements (lot « vie sociale », sans migration) ----

/** Lignes LUES par page d'une liste de membres (GET /api/users/:id/followers
 * et /following). Une page en montre parfois moins : voir MemberPage. */
export const MEMBER_LIST_PAGE_SIZE = 30;

/** 403 : les listes d'un compte privé ne s'ouvrent qu'à ses abonnés acceptés. */
export const PRIVATE_ACCOUNT_ERROR = "private_account";
/** 429 : trop de listes ouvertes en une heure. */
export const MEMBER_LIST_LIMIT_ERROR = "member_list_limit";

// ---- Liste « Aimé par » (lot « vie sociale », sans migration) ----

/** 429 : trop de « j'aime » posés ou retirés en une heure (POST /api/posts/:id/react). */
export const POST_REACT_LIMIT_ERROR = "post_react_limit";

// ---- Commentaires : réponses, « j'aime », mentions (lot « vie sociale », migration 0046) ----

/** Réglage « Qui peut me mentionner » (dans un commentaire, plus tard sur une
 * photo) : tout le monde, les comptes que je suis, ou personne. */
export type MentionsFrom = "everyone" | "following" | "nobody";
export const MENTIONS_FROM = ["everyone", "following", "nobody"] as const satisfies readonly MentionsFrom[];
/** Valeur de départ (migration 0046) : seuls les comptes que vous suivez. */
export const DEFAULT_MENTIONS_FROM: MentionsFrom = "following";

/** Mentions prises en compte dans un même texte ; les suivantes restent un simple texte. */
export const MENTION_MAX_PER_TEXT = 5;

/** Un « @pseudo » trouvé dans un texte : le pseudo en minuscules, et sa place
 * (de l'arobase à la fin du pseudo). */
export interface MentionSpan {
  handle: string;
  start: number;
  end: number;
}

// Un « @ » compte seulement en début de texte ou après un caractère qui n'est
// ni une lettre, ni un chiffre, ni « _ », « . » ou « @ » : une adresse e-mail
// n'est jamais une mention. Le pseudo fait 3 à 20 caractères (comme à
// l'inscription) et s'arrête là : un mot plus long n'est pas une mention.
const MENTION_PATTERN = /(^|[^a-z0-9_.@])@([a-z0-9_]{3,20})(?![a-z0-9_])/gi;

/** Tous les « @pseudo » d'un texte, dans l'ordre, doublons compris. */
export function findMentions(text: string): MentionSpan[] {
  const spans: MentionSpan[] = [];
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const start = (match.index ?? 0) + (match[1] ?? "").length;
    const handle = (match[2] ?? "").toLowerCase();
    spans.push({ handle, start, end: start + 1 + handle.length });
  }
  return spans;
}

/** Les pseudos mentionnés dans un texte : en minuscules, sans doublon, les
 * MENTION_MAX_PER_TEXT premiers seulement. */
export function extractMentions(text: string): string[] {
  const handles: string[] = [];
  for (const span of findMentions(text)) {
    if (handles.includes(span.handle)) continue;
    handles.push(span.handle);
    if (handles.length >= MENTION_MAX_PER_TEXT) break;
  }
  return handles;
}

/** Une mention acceptée : le pseudo tel qu'il est écrit, et le compte. */
export interface CommentMention {
  handle: string;
  userId: string;
}

/** POST /api/posts/:id/comments. `parentId` : le commentaire auquel on répond. */
export interface CreateCommentRequest {
  body: string;
  parentId?: string;
}

/** PUT /api/comments/:id/like. */
export interface LikeCommentRequest {
  liked: boolean;
}
export interface LikeCommentResponse {
  likeCount: number;
  viewerHasLiked: boolean;
}

/** PUT /api/me/mentions-from. */
export interface UpdateMentionsFromRequest {
  mentionsFrom: MentionsFrom;
}

/** 404 : réponses, « j'aime » des commentaires et réglage des mentions pas encore disponibles (migration 0046 absente). */
export const COMMENT_THREADS_UNAVAILABLE_ERROR = "comment_threads_unavailable";
/** 429 : trop de « j'aime » posés ou retirés sur des commentaires en une heure. */
export const COMMENT_LIKE_LIMIT_ERROR = "comment_like_limit";

// ---- Plusieurs photos, identifier des personnes (lot « vie sociale », migration 0047) ----

/** Photos d'une publication « Une photo », la première comprise. */
export const POST_PHOTOS_MAX = 5;
/** Membres identifiés sur une publication, au plus. */
export const PEOPLE_TAGS_MAX = 5;
/** Les photos 2 à 5 s'ajoutent dans les minutes qui suivent la publication, plus après. */
export const POST_MEDIA_WINDOW_MIN = 10;

/** Une photo d'une publication : la version d'affichage et sa miniature. */
export interface PostPhoto {
  url: string;
  thumbUrl: string;
}

/** GET /api/posts/status : la base sait-elle garder plusieurs photos et des identifications ? */
export interface PostExtrasStatus {
  carousel: boolean;
  peopleTags: boolean;
}

/** POST /api/posts/:id/media (201) : toutes les photos de la publication, la première comprise. */
export interface AddPostMediaResponse {
  media: PostPhoto[];
}

/** 404 : plusieurs photos et identifications pas encore disponibles (migration 0047 absente). */
export const POST_EXTRAS_UNAVAILABLE_ERROR = "post_extras_unavailable";
/** 409 : plus de 10 minutes après la publication, elle ne reçoit plus de photo. */
export const POST_MEDIA_CLOSED_ERROR = "post_media_closed";
/** 409 : la publication a déjà ses 5 photos. */
export const POST_MEDIA_FULL_ERROR = "post_media_full";
/** 409 : une autre photo de la même publication arrivait au même moment. */
export const POST_MEDIA_CONFLICT_ERROR = "post_media_conflict";
/** 429 : trop de photos ajoutées en une heure. */
export const POST_MEDIA_LIMIT_ERROR = "post_media_limit";
/** 404 : identification introuvable (ou pas la vôtre). */
export const PEOPLE_TAG_NOT_FOUND_ERROR = "people_tag_not_found";

// ---- Publications enregistrées (lot « vie sociale », migration 0048) ----

/** Publications enregistrées par membre, au plus. */
export const SAVED_POSTS_MAX = 1000;
/** Lignes LUES par page de GET /api/saved-posts. Une page en montre parfois
 * moins, ou aucune, alors qu'il en reste : seul `nextCursor` dit s'il y a une suite. */
export const SAVED_POSTS_PAGE_SIZE = 18;

/** PUT /api/posts/:id/save : enregistrer, ou ranger ailleurs. `collectionId` :
 * une de vos collections ; null : sans collection ; absent : la collection
 * actuelle reste si la publication est déjà enregistrée (sans collection sinon). */
export interface SavePostRequest {
  collectionId?: string | null;
}
export interface SavePostResponse {
  saved: true;
  collectionId: string | null;
}

/** GET /api/saved-posts?cursor=&collectionId= : vos publications enregistrées
 * que vous pouvez encore voir, les plus récemment enregistrées d'abord. */
export interface SavedPostsPage {
  posts: Post[];
  nextCursor: string | null;
}

/** 404 : publications enregistrées pas encore disponibles (migration 0048 absente). */
export const SAVED_POSTS_UNAVAILABLE_ERROR = "saved_posts_unavailable";
/** 409 : SAVED_POSTS_MAX publications enregistrées déjà. */
export const SAVED_POSTS_FULL_ERROR = "saved_posts_full";
/** 429 : trop de publications enregistrées en une heure. */
export const SAVE_POST_LIMIT_ERROR = "save_post_limit";

// ---- Épingles et lien en bio (lot « vie sociale », migration 0049) ----

/** Publications épinglées en haut d'un profil, au plus (des photos seulement). */
export const PINNED_POSTS_MAX = 3;
/** Longueur maximale d'un lien en bio, une fois mis en forme (la base la vérifie aussi). */
export const BIO_LINK_MAX_LENGTH = 200;

/** PUT /api/posts/:id/pin : épingler (true) ou retirer l'épingle (false). */
export interface PinPostRequest {
  pinned: boolean;
}
export interface PinPostResponse {
  pinnedAt: string | null;
}

/** GET /api/users/:userId/posts : la première page porte aussi `pinned` (au
 * plus PINNED_POSTS_MAX, les plus récemment épinglées d'abord, filtrées comme
 * la page) ; ces publications restent aussi à leur place dans `posts`. Absent
 * sans 0049, sur les pages suivantes, et pour qui n'est pas un abonné accepté
 * d'un compte privé (la page entière est alors vide). */
export interface UserPostsPage extends FeedPage {
  pinned?: Post[];
}

/** 404 : épingles pas encore disponibles (migration 0049 absente). */
export const PINS_UNAVAILABLE_ERROR = "pins_unavailable";
/** 400 : seule une publication « Une photo » s'épingle. */
export const PIN_NOT_ALLOWED_ERROR = "pin_not_allowed";
/** 409 : déjà PINNED_POSTS_MAX publications épinglées. */
export const PIN_LIMIT_ERROR = "pin_limit";
/** 404 : lien en bio pas encore disponible (migration 0049 absente) ; rien du profil n'est enregistré. */
export const PROFILE_LINK_UNAVAILABLE_ERROR = "profile_link_unavailable";
/** 400 : lien refusé (voir checkBioLink). */
export const LINK_INVALID_ERROR = "link_invalid";
/** 400 : lien de plus de BIO_LINK_MAX_LENGTH caractères. */
export const LINK_TOO_LONG_ERROR = "link_too_long";
/** 429 : trop de changements de lien en 24 heures. */
export const PROFILE_LINK_LIMIT_ERROR = "profile_link_limit";

export type BioLinkProblem = "too_long" | "invalid";
/** `url` : l'adresse à enregistrer, mise en forme (null : pas de lien). */
export type BioLinkCheck = { ok: true; url: string | null } | { ok: false; problem: BioLinkProblem };

// Espaces (y compris insécables) et caractères de contrôle, n'importe où :
// refusés, jamais nettoyés (un navigateur les retire en silence).
const BIO_LINK_FORBIDDEN = /[\s\u0000-\u001f\u007f-\u009f]/u;
const BIO_LINK_LABEL = /^[a-z0-9-]+$/;

/** Le lien en bio : LA règle, la même au serveur (seul juge) et dans l'app
 * (pour prévenir tout de suite). Après avoir retiré les espaces autour : vide
 * = pas de lien ; sinon une adresse qui commence par « https:// » suivi du nom
 * d'un site, 200 caractères au plus, sans espace ni caractère de contrôle,
 * sans nom ni mot de passe (« nom@site »), sans autre port que 443. Le nom du
 * site : des lettres sans accent, des chiffres, des points et des tirets
 * seulement, au moins un point, ni adresse IP, ni « localhost » (ni « .local ») ;
 * un nom de site internationalisé est refusé sous ses deux formes (caractères
 * non ASCII, ou partie « xn-- » une fois lu), car un sosie d'une marque connue
 * ne se distingue pas sur un écran de téléphone. Rendu tel que le lit le
 * parseur d'URL standard (WHATWG). */
export function checkBioLink(input: string): BioLinkCheck {
  const invalid: BioLinkCheck = { ok: false, problem: "invalid" };
  const value = input.trim();
  if (value === "") return { ok: true, url: null };
  if (value.length > BIO_LINK_MAX_LENGTH) return { ok: false, problem: "too_long" };
  if (BIO_LINK_FORBIDDEN.test(value) || !/^https:\/\/[^/\\]/i.test(value)) return invalid;
  // Le nom du site tel qu'il est écrit, avant toute conversion : ASCII visible, sans « @ ».
  const authority = value.slice("https://".length).split(/[/\\?#]/, 1)[0] ?? "";
  if (!/^[\x21-\x7e]+$/.test(authority) || authority.includes("@")) return invalid;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return invalid;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return invalid;
  const host = url.hostname;
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((label) => !BIO_LINK_LABEL.test(label) || label.startsWith("xn--"))) return invalid;
  // Une extension en lettres : ni adresse IP (127.0.0.1, 0x7f.1…), ni extension en chiffres.
  if (!/^[a-z]{2,63}$/.test(labels[labels.length - 1] ?? "")) return invalid;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return invalid;
  const stored = url.href;
  if (stored.length > BIO_LINK_MAX_LENGTH) return { ok: false, problem: "too_long" };
  if (!stored.startsWith("https://") || BIO_LINK_FORBIDDEN.test(stored)) return invalid;
  return { ok: true, url: stored };
}

// ---- Fil « Pour vous » et suggestions de comptes (lot « découverte », migration 0050) ----

/** « Pour vous » : les publications publiques des FOR_YOU_DAYS derniers jours. */
export const FOR_YOU_DAYS = 14;
/** Publications lues, les plus récentes d'abord, avant le classement (le même pour tous). */
export const FOR_YOU_CANDIDATES = 200;
/** Le classement est gardé en mémoire par le serveur, puis refait. */
export const FOR_YOU_CACHE_MS = 5 * 60_000;
/** Publications proposées à un membre, au plus (après ses propres exclusions). */
export const FOR_YOU_MAX = 60;
/** Publications d'un même auteur dans la liste d'un membre, au plus. */
export const FOR_YOU_PER_AUTHOR = 2;
/** Publications par page de GET /api/feed/for-you. */
export const FOR_YOU_PAGE_SIZE = 15;
/** Les seules positions acceptées (paramètre `offset`) : une page de la liste de FOR_YOU_MAX. */
export const FOR_YOU_OFFSETS = [0, 15, 30, 45] as const;
/** Un compte plus jeune que cela n'est proposé à personne qui ne le suit pas. */
export const FOR_YOU_MIN_ACCOUNT_AGE_HOURS = 24;
/** Comptes suggérés par GET /api/users/suggestions, au plus. */
export const SUGGESTIONS_MAX = 10;

/** GET /api/feed/for-you?offset= : une page de la liste du membre. Une page
 * peut être plus courte que FOR_YOU_PAGE_SIZE, ou vide, alors qu'il en reste
 * (une publication devenue invisible depuis le classement est retirée) : seul
 * `nextOffset` dit s'il y a une suite. Une publication peut revenir d'une page
 * à l'autre si le classement a été refait entre-temps : l'app retire les doublons. */
export interface ForYouPage {
  posts: Post[];
  nextOffset: number | null;
}

/** GET /api/users/suggestions : les comptes à découvrir (SUGGESTIONS_MAX au plus). */
export interface SuggestionsResponse {
  members: MemberRow[];
}

/** PUT /api/me/discoverable. */
export interface UpdateDiscoverableRequest {
  discoverable: boolean;
}

/** 404 : le réglage « Proposer mon compte aux autres membres » n'est pas encore disponible (migration 0050 absente). */
export const DISCOVERY_SETTING_UNAVAILABLE_ERROR = "discovery_setting_unavailable";
/** 429 : trop de pages de « Pour vous » lues en une heure. */
export const FOR_YOU_LIMIT_ERROR = "for_you_limit";

// ---- Notifications d'activité sur le téléphone (lot « découverte », migration 0051) ----
// Un « j'aime », un commentaire, un abonné, une mention : une notification sur
// l'iPhone, seulement pour les sortes que la personne a allumées sur cet
// appareil (toutes éteintes au départ). Elle dit qui a fait quoi, jamais le
// texte d'un commentaire, une légende ni une image.

/** Les quatre sortes d'activité, une réponse (un interrupteur) chacune sur
 * l'appareil : « j'aime » ; commentaires et réponses ; abonnés, demandes
 * d'abonnement et demandes acceptées ; mentions et identifications. */
export const ACTIVITY_PUSH_KINDS = ["likes", "comments", "follows", "mentions"] as const;
export type ActivityPushKind = (typeof ACTIVITY_PUSH_KINDS)[number];

/** Ce que porte une notification d'activité, et rien d'autre : la publication
 * (« j'aime », commentaire, réponse, mention, identification), le membre
 * (nouvel abonné, demande acceptée) ou la liste des demandes reçues. */
export type ActivityPushData = { postId: string } | { userId: string } | { screen: "requests" };

/** Les données d'une notification d'activité, ou null si ce n'en est pas une
 * ou si elles sont illisibles : une seule clé, un identifiant de la forme
 * d'un UUID, ou l'écran « requests » ; tout le reste n'ouvre rien. */
export function parseActivityPushData(data: unknown): ActivityPushData | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const entries = Object.entries(data);
  if (entries.length !== 1) return null;
  const [key, value] = entries[0]!;
  if (key === "screen") return value === "requests" ? { screen: "requests" } : null;
  if (typeof value !== "string" || !PUSH_DATA_UUID.test(value)) return null;
  if (key === "postId") return { postId: value };
  if (key === "userId") return { userId: value };
  return null;
}

// ---- La page look (lot « page look », migration facultative 0057) ----
// « Partager le look » crée un lien vers une page en lecture seule, visible
// sans compte, qui rejoue un résultat déjà payé et enregistré : la pièce, ses
// boutiques et leurs prix vus le jour de la recherche. Décisions du fondateur
// du 23 novembre 2026 : jamais le nom du membre, 30 jours au plus, rien
// compté chez le visiteur, page servie par une route du serveur sans compte
// (aucune porte de la base ouverte au public). Rien de personnel : ni la
// photo ou la capture du membre, ni le lien de la vidéo, ni ses mots, ni un
// identifiant interne (apps/backend/src/lib/lookPages.ts, liste fixe).

/** Le seul identifiant public d'une page : 16 octets aléatoires en base64url (22 signes). */
export const LOOK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;
/** Durée de vie d'une page, en jours (décision du fondateur n° 2). */
export const LOOK_LIFETIME_DAYS = 30;
/** Pages actives au plus par membre. */
export const LOOK_ACTIVE_MAX = 30;
/** Offres au plus sur une page : la pièce partagée, puis 9 boutiques. */
export const LOOK_OFFERS_MAX = 10;
/** D'où vient une offre de la page : la pièce partagée, ou « Cette pièce dans d'autres boutiques ». */
export const LOOK_SECTIONS = ["shared", "shopping"] as const;
export type LookSection = (typeof LOOK_SECTIONS)[number];

/** Une offre de la page, telle que le membre la voyait (même ordre, même mention, même stock). */
export interface LookOffer {
  /** Nom de la boutique, ou à défaut son nom de site. */
  shop: string;
  /** Lien à ouvrir (http ou https seulement). */
  url: string;
  /** Le lien est affilié (règle unique : il diffère du lien du marchand). */
  affiliate: boolean;
  /** Prix vu le jour de la recherche, dans sa propre devise (jamais converti). */
  price: number | null;
  currency: string | null;
  mark: OfferMark | null;
  /** Ce que Google disait le jour de la recherche ; null : inconnu. */
  inStock: boolean | null;
  section: LookSection;
}

/** Ce que la page montre, copié à la création (version 1). */
export interface LookContent {
  v: 1;
  /** Jour de la recherche (heure de Paris), « AAAA-MM-JJ » : jamais l'heure. */
  searchedOn: string;
  piece: { name: string; brand: string | null };
  /** La phrase du verdict que le membre voyait, ou null. */
  verdict: SearchVerdict | null;
  /** La pièce partagée d'abord, puis « Cette pièce dans d'autres boutiques ». */
  offers: LookOffer[];
}

/** Réponse de GET /api/looks/public/:token : la page, et rien d'autre. */
export interface PublicLook extends Omit<LookContent, "piece"> {
  piece: { name: string; brand: string | null; image: string | null };
  /** Dernier jour où la page est visible (heure de Paris), « AAAA-MM-JJ ». */
  expiresOn: string;
}

/** GET /api/looks/status. `enabled` : on peut créer une page (0057 et
 * LOOK_PAGES_ENABLED) ; `manage` : on peut lister et arrêter ses pages (0057). */
export interface LookPagesStatus {
  enabled: boolean;
  manage: boolean;
}

export interface CreateLookRequest {
  matchId: string;
}

/** 201 (nouvelle page) ou 200 (page encore active pour cette pièce : le même lien). */
export interface CreateLookResponse {
  id: string;
  url: string;
  expiresAt: string;
  created: boolean;
}

export interface SharedLookSummary {
  id: string;
  url: string;
  title: string;
  createdAt: string;
  expiresAt: string;
}

export interface SharedLooksList {
  looks: SharedLookSummary[];
}

export interface StopLookRequest {
  link: string;
  /** Le motif que lira l'auteur (migration 0077). Absent d'une ancienne app : « autre ». */
  reason?: ReportReason;
}

/** 404 : page inconnue, arrêtée, expirée, compte suspendu ou supprimé (une seule réponse). */
export const LOOK_NOT_FOUND_ERROR = "look_not_found";
/** 409 : recherche pas terminée, boutiques encore attendues, ou plus de 30 jours. */
export const LOOK_NOT_READY_ERROR = "look_not_ready";
/** 409 : déjà LOOK_ACTIVE_MAX pages actives. */
export const LOOK_LIMIT_ERROR = "look_limit";
/** 503 (création) ou 404 (liste, arrêt) : pages look indisponibles (0057 absente ou interrupteur coupé). */
export const LOOK_PAGES_UNAVAILABLE_ERROR = "look_pages_unavailable";

// ---- Effacer l'historique de ses recherches (lot « effacer l'historique », migration facultative 0059) ----

/** GET /api/searches/erase-status : `available` faux (base sans 0059, ou
 * serveur plus ancien : toute erreur 4xx) → l'app ne montre aucun bouton d'effacement. */
export interface HistoryEraseStatus {
  available: boolean;
}

/** Corps obligatoire de DELETE /api/searches (tout l'historique) : un appel
 * sans lui n'efface rien (400). */
export interface EraseAllSearchesRequest {
  scope: "all";
}

/** 503 : effacement indisponible (base sans 0059). */
export const HISTORY_ERASE_UNAVAILABLE_ERROR = "history_erase_unavailable";
/** 409 : la recherche est en cours (ou vient d'être préparée) : rien n'est effacé. */
export const SEARCH_RUNNING_ERROR = "search_running";

// ---- Étagères des amis (migration 0058) ----

/** Les étagères d'un membre ouvertes au visiteur (GET /api/users/:userId). */
export interface FriendShelvesOpen {
  wishes: boolean;
  vault: boolean;
}

/** Une envie d'un ami, en lecture seule : ce que le membre voit lui-même de
 * son envie (refonte), jamais l'image du marchand, la recherche d'origine, le
 * nom d'une collection privée ni les nouvelles d'alerte. Une envie rangée
 * dans une collection « Privée » n'est jamais sur l'étagère. L'image est la
 * copie faite par Spotto (les deux tailles ou aucune). */
export interface FriendWish {
  id: string;
  title: string;
  imageUrl: string | null;
  imageThumbUrl: string | null;
  merchantName: string | null;
  /** Lien à ouvrir : affilié s'il existe, sinon le lien marchand ; null sans lien web. */
  merchantUrl: string | null;
  /** Lien affilié (mention obligatoire). */
  isAffiliate: boolean;
  /** Le lien direct de la boutique, présent seulement quand `merchantUrl` est affilié : c'est lui qu'on partage hors de l'app. */
  directUrl?: string;
  priceMin: number | null;
  currency: string | null;
  /** Le nom des collections « Mes amis » (non masquées) où l'envie est
   * rangée, dans leur ordre de création. Absent d'un serveur plus ancien. */
  collections?: string[];
  /** Son alerte de prix, quand elle est allumée (absente : éteinte, alertes
   * indisponibles, ou serveur plus ancien), avec son seuil s'il y en a un. */
  priceAlert?: { targetPrice: number | null; targetCurrency: string | null };
}

/** GET /api/users/:userId/wishlist : les plus récentes d'abord. `nextCursor`
 * est un simple rang (aucune date). Page vide pour tout visiteur à qui
 * l'étagère n'est pas ouverte. */
export interface FriendWishPage {
  items: FriendWish[];
  nextCursor: string | null;
}

/** Une pièce du Vault d'un ami, en lecture seule : jamais la recherche
 * d'origine. L'image est celle que la pièce affiche (sa propre photo, ou
 * l'image du marchand). */
export interface FriendVaultPiece {
  id: string;
  title: string;
  category: VaultCategory;
  imageUrl: string | null;
  imageHdUrl: string | null;
  /** Date d'ajout au Vault (refonte). Absente d'un serveur plus ancien. */
  createdAt?: string;
  /** « Achat vérifié » (refonte). Absent d'un serveur plus ancien. */
  verified?: boolean;
}

/** GET /api/users/:userId/vault : comme FriendWishPage. */
export interface FriendVaultPage {
  items: FriendVaultPiece[];
  nextCursor: string | null;
}

/** PUT /api/me/friend-shelves : un réglage absent reste inchangé.
 * `informed: true` : seulement depuis l'information de l'app (« Compris » ou
 * « Éteindre ») ; note la date à laquelle le membre l'a vue. */
export interface UpdateFriendShelvesRequest {
  wishes?: boolean;
  vault?: boolean;
  informed?: true;
}

/** 404 : les étagères des amis ne sont pas encore disponibles (migration 0058 absente). */
export const FRIEND_SHELVES_UNAVAILABLE_ERROR = "friend_shelves_unavailable";

// ---- Recherche plus précise : une catégorie de la liste fermée (build 9) ----
// Essai Google Lens du 8 décembre 2026 : un mot de catégorie envoyé avec
// l'image (« sac ») fait remonter la bonne pièce. L'app déduit des mots qu'iOS
// joint à une capture UNE catégorie de cette liste fermée
// (apps/mobile/src/lib/capture-category.ts) et n'envoie qu'elle, jamais les
// mots ; le serveur la passe à Google Lens seulement si LENS_CATEGORY_ENABLED
// est allumé (apps/backend/src/services/lensCategories.ts, qui tient les mots
// envoyés, en français et en anglais). Ajouter une catégorie : ici, puis ses
// mots des deux côtés.

/** Les seules catégories qu'une app peut envoyer (champ facultatif du lancement). */
export const LENS_CATEGORY_IDS = [
  "bag",
  "shoes",
  "dress",
  "jacket",
  "coat",
  "trousers",
  "jeans",
  "skirt",
  "shorts",
  "shirt",
  "top",
  "tshirt",
  "sweater",
  "glasses",
  "hat",
  "cap",
  "jewelry",
  "watch",
  "belt",
  "scarf",
  "swimwear",
] as const;
export type LensCategory = (typeof LENS_CATEGORY_IDS)[number];

/** Nom du champ facultatif du formulaire de POST /api/searches/:id/run (absent : aucune catégorie, comme avant). */
export const LENS_CATEGORY_FIELD = "category";

/** Un identifiant de la liste fermée, exactement (casse comprise) ; tout le reste : non. */
export function isLensCategory(value: unknown): value is LensCategory {
  return typeof value === "string" && (LENS_CATEGORY_IDS as readonly string[]).includes(value);
}

/** GET /api/affiliation/status : devant quelles boutiques demander l'accord, une seule fois ?
 * Affiliation éteinte, sans programme actif, sans les migrations 0062, 0063, 0068 et 0071 (la question dit que la pièce s'ajoute
 * à Mes achats), ou choix déjà fait : `askFor` vide, l'app ne demande rien. */
export interface AffiliationStatus {
  /** Sites (sans « www. », sous-domaines compris) dont le lien affilié attend l'accord du membre, avec le nom du réseau qui
   * reçoit le clic : la question le dit. */
  askFor: { site: string; network: string }[];
  /** Les réseaux des boutiques partenaires en ce moment, pour Réglages ; vide dans les mêmes cas (sauf le choix déjà fait). */
  networks: string[];
  /** L'accord est donné : ses liens vers ces boutiques sont affiliés. */
  granted: boolean;
}

/** POST /api/affiliation/link { url, matchId? } : le lien à ouvrir juste après l'accord (le lien reçu, tel quel, s'il n'y a pas de programme). */
export interface AffiliationLinkResponse {
  url: string;
  isAffiliate: boolean;
}

/** Un achat signalé par une boutique partenaire, qui attend le membre (30 décembre 2026, migration 0068). */
export interface ReportedPurchase {
  id: string;
  /** true : c'est bien cette pièce, l'app l'ajoute sans rien demander ; false : elle demande d'abord. */
  sure: boolean;
  /** La proposition ouverte : l'app ne redemande jamais « Vous l'avez achetée ? » pour elle. */
  matchId: string;
  title: string;
  imageUrl: string;
  /** L'image de la boutique, bien plus nette ; null quand elle n'est pas connue. */
  imageHdUrl: string | null;
  merchantName: string | null;
}

/** GET /api/purchases/reported : aucun, si l'affiliation est éteinte ou sans les migrations 0068 et 0071. « ?from=shop » : le membre
 * revient d'une boutique partenaire, le serveur relit aussi les achats chez le réseau. */
export interface ReportedPurchases {
  purchases: ReportedPurchase[];
  /** Une relecture est en route : redemander une fois après ce temps. Absent : rien à attendre. */
  askAgainInMs?: number;
}

/** POST /api/purchases/reported/:id { answer: "yes" | "no" }. « yes » : la pièce de Mes achats ; « no » : null. */
export interface AnswerReportedPurchaseResponse {
  vaultItemId: string | null;
  alreadyInVault: boolean;
  /** La mention de la pièce : la vente est acceptée pour de bon, ou seulement signalée. Aucune des deux : le montant
   * signalé ne l'a pas payée. */
  verified: boolean;
  reported: boolean;
  /** La récompense vraiment donnée pour cette commande ; null : aucune (ou plus lisible). */
  bonus: { searches: number; photos: number } | null;
}

/** Les données de la notification « La boutique nous signale votre achat. » : ni la pièce, ni la boutique (un cadeau
 * reste secret). Une app plus ancienne ne les connaît pas : la notification ouvre l'app, rien de plus. */
export const PURCHASES_PUSH_DATA = { screen: "purchases" } as const;

export function isPurchasesPushData(data: unknown): boolean {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return false;
  const entries = Object.entries(data);
  return entries.length === 1 && entries[0]![0] === "screen" && entries[0]![1] === PURCHASES_PUSH_DATA.screen;
}

// ---- « Nous écrire » (31 décembre 2026, migration 0078) ----

export const SUPPORT_TOPICS = ["problem", "wrong_result", "subscription", "decision", "data", "idea"] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];
/** Le premier message ; une suite peut être plus courte (« Merci »). */
export const SUPPORT_TEXT_MIN_LENGTH = 10;
export const SUPPORT_TEXT_MAX_LENGTH = 2000;

/** Ce que l'app joint, montré au membre avant l'envoi, et qu'il peut retirer. Jamais une photo ni une recherche. */
export interface SupportDetails {
  /** « 1.0.3 (17) » */
  version: string | null;
  /** « iPhone 13, iOS 26.2 » */
  device: string | null;
  /** Les derniers écrans : « spotter > vault-item/… » */
  screen: string | null;
  /** « 503 search_paused » : le code, jamais la phrase. */
  errorCode: string | null;
  errorAt: string | null;
}

export interface SupportThread {
  id: string;
  topic: SupportTopic;
  closed: boolean;
  lastAt: string;
  /** Le début du dernier message. */
  excerpt: string;
  lastFromTeam: boolean;
  /** Une réponse pas encore ouverte. */
  unread: boolean;
}

/** GET /api/support. `open` faux : le formulaire est fermé, l'app propose l'e-mail. */
export interface SupportOverview {
  open: boolean;
  threads: SupportThread[];
}

export interface SupportMessage {
  id: string;
  fromTeam: boolean;
  body: string;
  at: string;
}

/** GET /api/support/:id ; l'ouvrir marque les réponses comme lues. */
export interface SupportConversation {
  id: string;
  topic: SupportTopic;
  closed: boolean;
  messages: SupportMessage[];
}

/** POST /api/support, et POST /api/support/:id/messages. */
export interface SupportReceipt {
  id: string;
}

/** Les données de la notification d'une réponse : ni le sujet, ni le texte. */
export const SUPPORT_PUSH_DATA = { screen: "support" } as const;

export function isSupportPushData(data: unknown): boolean {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return false;
  const entries = Object.entries(data);
  return entries.length === 1 && entries[0]![0] === "screen" && entries[0]![1] === SUPPORT_PUSH_DATA.screen;
}

// ---- Formules (30 décembre 2026, migration 0063) ----

export type MemberFormulaName = "gratuit" | "video" | "miroir";
/** Un compteur affiché : `limit` compte les bonus d'achat déjà reçus. */
export interface FormulaCounter {
  limit: number;
  remaining: number;
}

/** GET /api/membership : la formule du membre, ses compteurs et la date où ils repartent.
 * Serveur sans 0063 : 404, l'app ne montre rien de tout cela. */
export interface MembershipStatus {
  formula: MemberFormulaName;
  /** Fin de la période (ISO 8601, UTC) : les compteurs repartent, rien n'est reporté. */
  periodEnd: string;
  /** Le même jour, à Paris (« AAAA-MM-JJ »), à afficher. */
  resetsOn: string;
  /** L'abonnement se renouvelle-t-il à cette date ? null : inconnu, compte gratuit, ou formule offerte (voir `paidWithApple`). */
  willRenew: boolean | null;
  /** L'autre formule qui commence à cette date (baisse déjà choisie) ; null : la même, ou rien.
   * Absent, comme les deux champs suivants : serveur plus ancien. */
  nextFormula?: Exclude<MemberFormulaName, "gratuit"> | null;
  /** Vrai : Apple fait payer ce membre en ce moment (`willRenew` null : renouvellement pas encore connu, ou
   * formule plus haute offerte par-dessus). Faux : rien n'est prélevé (gratuite, ou offerte). */
  paidWithApple?: boolean;
  /** Le vrai plafond de recherches de la période, bonus reçus compris, quand aucun compteur n'est montré ; null sinon. */
  fairUseSearches?: number | null;
  /** null : aucun compteur de recherches à montrer (abonné, sans la migration 0073). */
  searches: FormulaCounter | null;
  /** null : essayage éteint, ou pas dans cette formule. `live` : des secondes. */
  photos: FormulaCounter | null;
  videos: FormulaCounter | null;
  live: FormulaCounter | null;
  /** Ce que rapporte chaque achat signalé par une boutique partenaire ; null : récompenses pas encore ouvertes. */
  purchaseBonus: { searches: number; photos: number } | null;
  /** Un abonnement se prend à SUBSCRIPTION_MINIMUM_AGE ans, partout. « unknown » : la date de naissance est demandée avant
   * l'achat (POST /api/membership/age). Absent : serveur plus ancien, qui ne la demande pas. */
  subscriptionAge?: TryonAgeGate;
  /** Les abonnements en vente ; vide : aucun. Les prix viennent toujours de l'App Store. */
  offers: MembershipOffer[];
  /** Ce qui baissera au renouvellement (`resetsOn`), jamais avant : à dire au membre d'ici là. Absent : rien ne baisse,
   * serveur plus ancien, ou base sans la migration 0074. */
  quotaDrops?: QuotaDrop[];
}

/** Un quota d'un abonné qui baisse à son renouvellement, bonus d'achat à part. `live` : des minutes de miroir. */
export interface QuotaDrop {
  kind: "searches" | "photos" | "videos" | "live";
  from: number;
  to: number;
}

/** L'âge pour prendre un abonnement, dans tous les pays (décision du fondateur, 30 décembre 2026). */
export const SUBSCRIPTION_MINIMUM_AGE = 18;

/** POST /api/membership/age : date de naissance AAAA-MM-JJ (jamais gardée, seul « majeur » ou « mineur » l'est). */
export interface SubscriptionAgeRequest {
  birthDate: string;
}

export interface SubscriptionAgeResponse {
  subscriptionAge: Exclude<TryonAgeGate, "unknown">;
}

export interface MembershipOffer {
  formula: Exclude<MemberFormulaName, "gratuit">;
  /** Le numéro du produit dans l'App Store. */
  productId: string;
  photos: number;
  videos: number;
  liveMinutes: number;
  /** Les recherches de chaque mois, dites avant l'achat. */
  fairUseSearches: number;
  /** Ce que dure au plus UNE séance de miroir, dit avant l'achat. Absent : pas de miroir dans cette formule, miroir éteint, ou
   * serveur plus ancien. */
  liveSessionSeconds?: number;
}

/** 422 : l'achat n'est pas un de nos abonnements, ou sa signature n'est pas celle d'Apple. */
export const APPLE_PURCHASE_INVALID_ERROR = "apple_purchase_invalid";
/** 409 : cet abonnement est déjà lié à un autre compte. */
export const APPLE_PURCHASE_OTHER_MEMBER_ERROR = "apple_purchase_other_member";

/** POST /api/membership/apple { transaction } : l'achat signé par Apple, tel que l'iPhone le donne. */
export interface AppleTransactionResponse {
  /** `applied` : la formule est à jour ; `not_active` : achat reconnu, déjà terminé ou remboursé. */
  result: "applied" | "not_active";
  formula: MemberFormulaName;
}
