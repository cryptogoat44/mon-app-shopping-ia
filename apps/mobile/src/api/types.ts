import type { ComplementStatus, KeptMatchAlert, LuxuryResale, MatchFeedbackReason, MatchOrigin, OfferMark, SearchVerdict, ShopOffer, TextSearchStatus } from "@monapp/shared-types";
import type { CapacityFailReason } from "../lib/spot-capacity";

export interface Piece {
  id: string;
  name: string;
  reference: string | null;
  material: string | null;
  imageUrl: string;
  /** Image originale du marchand (haute définition) quand elle existe ;
   * à afficher en priorité, avec repli sur `imageUrl`. */
  imageHdUrl?: string | null;
  /** Couleur unie des bords de la vignette (« #rrggbb »), mesurée par le
   * serveur (lot « couleur des bords ») : fond de la tuile derrière une photo
   * qui ne la remplit pas (components/piece-tile.tsx). Absente ou null :
   * les bords prolongés de la photo. */
  edgeColor?: string | null;
  priceFrom: number | null;
  currency: string | null;
  merchantName: string | null;
  merchantUrl: string | null;
  /** Lien à ouvrir au clic (affilié si connu, sinon identique à
   * merchantUrl) — déjà résolu par le backend, aucun appel réseau
   * supplémentaire n'est nécessaire pour l'ouvrir. */
  affiliateUrl: string | null;
  /** true seulement pour une pièce issue d'une vraie recherche IA (id =
   * l'id réel d'un product_match côté serveur) — permet de distinguer
   * une pièce réelle d'une pièce de démonstration (catalogue mock). */
  real?: boolean;
  /** Motif choisi si la personne a signalé cette proposition comme
   * incohérente (résultats d'une recherche seulement), sinon null. */
  feedbackReason?: MatchFeedbackReason | null;
  /** Voie C (lot c) : d'où vient la proposition (résultats d'une recherche
   * seulement). Absente = « lens », la recherche visuelle. */
  origin?: MatchOrigin;
  /** Rang envoyé par le serveur (résultats d'une recherche seulement) : la
   * place reçue du fournisseur, avant tout rangement par les mentions. La
   * grande carte prise dans le complément en dépend (lib/price-first.ts). */
  rank?: number;
  /** Alertes prix et stock (lot 2) : le serveur reconnaît la pièce (même
   * boutique, même produit) ; seulement alors « Plus disponible ? ». */
  alertTrackable?: boolean;
  /** Boutiques douteuses (lot « recherche confiance ») : « Boutique connue »
   * ou « Prix inhabituellement bas », calculée par le serveur ; absente :
   * aucune mention (components/offer-mark.tsx). */
  offerMark?: OfferMark;
  /** « Cette pièce dans d'autres boutiques » seulement : le serveur range
   * l'offre en fin de section (prix inhabituellement bas, ou adresse
   * douteuse, sans mention). Jamais affiché : la grande carte prise dans
   * cette section ne la choisit pas (lib/price-first.ts). Absent : non. */
  demoted?: true;
  /** Page de liste d'une boutique, reconnue à coup sûr par le serveur
   * (30 décembre 2026), et non la page de la pièce : sans prix, rangée après
   * les vraies pages, jamais « Meilleure proposition » (lib/price-first.ts).
   * Jamais affiché. Absent : non. */
  listing?: true;
  /** Lien que le serveur a ouvert et reconnu mauvais (30 décembre 2026) : page
   * disparue, renvoyée ailleurs, d'une autre pièce ou de gros. Rangé à la fin
   * de sa section, jamais « Meilleure proposition » (lib/price-first.ts).
   * Jamais affiché. Absent : non. */
  badLink?: true;
  /** Stock affiché (lot « stock visible ») : ce que Google disait au moment
   * de la recherche — true « En stock », false « Épuisée » (components/stock-note.tsx).
   * Absent : inconnu, rien n'est affiché. */
  inStock?: boolean;
  /** Retours du build 5 : le prix (et le stock) que notre serveur a lus sur
   * la page de la boutique, pour une proposition que Google donnait sans prix
   * (lib/shop-offer.ts). Présent seul : écrit sur la carte, pas encore compté
   * dans l'ordre ; avec `priceReadOnSite` : `priceFrom` et `currency` en viennent. */
  shopOffer?: ShopOffer;
  /** `priceFrom` et `currency` viennent de `shopOffer` (« Prix lu sur le site »). */
  priceReadOnSite?: true;
  /** `inStock` vient de `shopOffer` (Google n'avait rien dit). */
  stockReadOnSite?: true;
  /** Retours du build 5 (interrupteur du serveur BRAND_SHOP_FIRST_ENABLED) :
   * l'offre vient de la boutique officielle de la marque de la pièce, et son
   * titre nomme la marque et le modèle — la grande carte en « Pertinence »
   * (lib/price-first.ts). Absent : non (ancien serveur, interrupteur éteint). */
  brandShop?: true;
}

export type SpotStatus = "success" | "failed";

/** "no_match" : l'analyse a eu lieu mais n'a rien trouvé (proposer de
 * recadrer). "technical" : panne réseau ou du service (proposer de
 * réessayer). "needs_photo" : aucune image exploitable, il faut importer une
 * capture. "rate_limited" : trop d'identifications en peu de temps (429).
 * "capacity_day", "capacity_month", "capacity_user" : plafond des recherches
 * atteint — du jour ou du mois pour tout le service, ou part de la
 * personne pour la journée (429, lot 4 quater) ; "capacity_user_month" : part
 * du mois de la personne (lot quotas, 0053). "running" : recherche relue
 * encore en cours côté serveur, jamais « rien trouvé » (lot recherche coupée).
 * "paused" : recherche en pause, le fournisseur est en panne (disjoncteur,
 * 503 « search_paused », lot garde-fous) ; rien n'a été compté. "offline" (build 11, erreurs) : le téléphone n'avait
 * pas de réseau avant le lancement — rien n'est parti, la photo est gardée (jamais « le service n'a pas répondu »).
 * "suspended" : compte suspendu par la modération (403 « account_suspended ») ; un nouvel essai serait refusé. */
export type SpotFailReason = "no_match" | "technical" | "offline" | "needs_photo" | "rate_limited" | "running" | "paused" | "suspended" | CapacityFailReason;

export interface SpotResult {
  /** Identifiant de la recherche côté serveur — null si elle n'a pas pu
   * être créée (limite atteinte, réseau...). Permet à l'écran Résultat de
   * la relire après un rechargement de page. */
  searchId: string | null;
  /** Texte « Que cherchez-vous ? » utilisé, s'il y en avait un. */
  query?: string | null;
  /** Lien d'origine de la recherche (null pour une photo importée) — permet
   * de recadrer un résultat rouvert depuis « Récemment spottées ». */
  sourceUrl?: string | null;
  status: SpotStatus;
  /** Une entrée par pièce détectée dans l'image. Vide si status === "failed". */
  pieces: Piece[];
  similarPieces: Piece[];
  failReason?: SpotFailReason;
  /** Plafond du mois atteint : jour de la reprise (« AAAA-MM-JJ »). */
  resumesOn?: string | null;
  /** Propositions remontées selon les mots tapés sous la photo (petit lot 2). */
  sortedByWords?: boolean;
  /** Réponse du lancement (et sa mémoire de la session) : la recherche visuelle est dans l'ordre de ressemblance ; la
   * mention « Classés par ressemblance » n'est écrite qu'alors (lib/ranking-note.ts). */
  rankedByLikeness?: true;
  /** Voie C (lot c) : absent quand elle n'a pas tourné sur cette recherche.
   * `pieces` ne garde alors que les propositions de la recherche visuelle. */
  complement?: SpotComplement;
  /** Résultat relu sur le serveur seulement : propositions déjà gardées
   * (Envies) ou achetées (Vault) par la personne (lib/owned-marks.ts). */
  owned?: { kept: string[]; bought: string[]; alerts?: KeptMatchAlert[] };
  /** Date de la recherche (réponse du serveur) : la page look ne se crée que
   * pour une recherche de moins de 30 jours (lib/look-page.ts). Absente :
   * bouton « Partager le look » caché. */
  createdAt?: string;
  /** Le verdict (lot « verdict ») : la phrase de tête, décidée par le serveur
   * d'après les titres des boutiques (lib/verdict.ts). Absent : rien
   * d'affiché (ancien serveur, base sans 0055, boutiques attendues ou en échec). */
  verdict?: SearchVerdict;
  /** Seconde main de luxe (lot « seconde main de luxe ») : la maison et les
   * liens vers la recherche des sites de revente, décidés par le serveur
   * (lib/luxury-resale.ts). Absent : aucune entrée (dans le doute, ancien serveur). */
  luxuryResale?: LuxuryResale;
  /** Couleur des bords (lot « couleur des bords ») : le serveur vient de
   * mettre en file la mesure d'au moins une vignette ; l'écran relit la
   * recherche (lib/spot-result.ts, hdRereadDue). Absent : rien à attendre. */
  edgeColorsPending?: true;
  /** Précision par écrit (lot 7A) — réponse du lancement seulement : les
   * identifiants des propositions de la recherche visuelle qui nomment la
   * pièce écrite sous la photo (lib/price-first.ts, pieceMatchesWords :
   * jamais repliées dans « Sans prix »). */
  wordsMatchedIds?: string[];
  /** Même lot : les mots nomment une pièce, et aucune proposition ne la
   * nomme (lib/words-outcome.ts : la ligne honnête). */
  wordsUnmatched?: true;
  /** Build 11 (décision du fondateur du 15 décembre 2026, « talons ») —
   * réponse du lancement seulement : les mots n'ont rien changé (aucune pièce
   * reconnue, aucune proposition remontée, pas de zone resserrée par l'IA) ;
   * lib/words-outcome.ts : une ligne courte au lieu du silence. Absent d'un
   * ancien serveur : rien d'affiché, comme avant. */
  wordsIgnored?: true;
  /** Lot 7B — réponse du lancement seulement : l'IA a repéré la pièce écrite,
   * et la recherche visuelle a porté sur elle (components/words-outcome.tsx :
   * « L'IA a repéré « … » dans votre zone »). Absent : pas d'IA. */
  pieceFoundByAi?: true;
  /** Retours du build 5 : le serveur lit le prix sur la page des boutiques
   * (MERCHANT_PAGE_FACTS_ENABLED) — l'app peut demander le prix des cartes
   * affichées sans prix (lib/shop-offer.ts). Absent : elle ne demande rien. */
  shopOffers?: true;
}

/** Complément des propositions de la recherche visuelle (voie C, lot c) :
 * deux sections sous elles, jamais à leur place. */
export interface SpotComplement {
  /** La même pièce dans d'autres boutiques (requête tirée des titres). */
  shopping: Piece[];
  /** Recherche lancée avec les mots de la personne (« Que cherchez-vous ? »). */
  words: Piece[];
  status: ComplementStatus | null;
  /** Requête de la section « shopping » : réponse du lancement seulement,
   * jamais enregistrée — null pour une recherche relue. */
  query: string | null;
  /** Proposer « Que cherchez-vous ? » sous les résultats (ou après « rien
   * trouvé ») : décidé et gardé par le serveur, donc aussi après un rechargement. */
  suggestText: boolean;
  /** Issue de la recherche par les mots ; null tant qu'elle n'a pas été lancée. */
  textStatus: TextSearchStatus | null;
  /** Boutiques ensuite (2026-11-08) : la recherche dans d'autres boutiques
   * n'est pas encore faite — l'écran montre la ligne « Recherche dans
   * d'autres boutiques… » et attend son issue (lib/spot-shops.ts). */
  pending?: boolean;
  /** Boutiques arrivées après le premier affichage du résultat : elles
   * s'ajoutent en dessous, sans changer la grande carte ni la disposition
   * des propositions de la recherche visuelle (lib/price-first.ts). */
  late?: boolean;
  /** Précision par écrit (lot 7A) : la recherche dans d'autres boutiques est
   * partie avec les mots du membre ; ses propositions sont dans `words`
   * (components/words-outcome.tsx les montre en tête). */
  fromWords?: true;
}

export interface WishlistItem extends Piece {
  addedAt: string;
  /** Pièce identifiée d'origine (suivi du clic marchand), si elle existe. */
  productMatchId: string | null;
}
