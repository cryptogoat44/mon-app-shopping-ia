import { SEARCH_FAILURE_MESSAGES } from "@monapp/shared-types";
import type { ExportData } from "../src/lib/exportData.js";
import { EXPORT_APPENDIX_ID } from "../src/lib/exportHtml.js";
import type { ExportLookups } from "../src/lib/exportLookups.js";

// Outils des tests du fichier lisible de l'export. Données en mémoire
// (tests/exportHtml.test.ts) : formes réelles (devise complétée par des
// espaces, longues adresses signées de TikTok, recherche jamais lancée,
// recherche par photo sans adresse), valeurs inventées.

export const decodeHtml = (text: string): string =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** Texte visible avant la version technique (JSON) : sans l'en-tête, sans
 * balises ni attributs (nos adresses de stockage contiennent l'identifiant
 * de la personne), espaces insécables d'Intl ramenées à des espaces. */
export function visibleText(page: string): string {
  const start = page.indexOf("<body>");
  const end = page.indexOf(`<section id="${EXPORT_APPENDIX_ID}"`);
  const body = page.slice(Math.max(start, 0), end < 0 ? page.length : end);
  return decodeHtml(body.replace(/<[^>]*>/g, " "))
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\s+/g, " ");
}

/** Le contenu d'une section du fichier (balises comprises). */
export function sectionHtml(page: string, id: string): string {
  const start = page.indexOf(`<section id="${id}">`);
  return start < 0 ? "" : page.slice(start, page.indexOf("</section>", start));
}

export const STORAGE = "https://projet.supabase.co";
export const SELF = "0a000000-0000-4000-8000-000000000001";
export const FRIEND = "0a000000-0000-4000-8000-000000000002";
export const BLOCKER = "0a000000-0000-4000-8000-000000000003"; // a bloqué la personne
export const BLOCKED = "0a000000-0000-4000-8000-000000000004"; // bloqué par la personne
const S_TIKTOK = "5e000000-0000-4000-8000-000000000001";
const S_PHOTO = "5e000000-0000-4000-8000-000000000002";
const S_PENDING = "5e000000-0000-4000-8000-000000000003";
const OWN_POST = "90000000-0000-4000-8000-000000000001";
const FRIEND_POST = "90000000-0000-4000-8000-000000000002";
const BLOCKER_POST = "90000000-0000-4000-8000-000000000003";
const DECISION = "de000000-0000-4000-8000-000000000001";
const LINK = "11000000-0000-4000-8000-000000000001";
const RECEIVED = "4e000000-0000-4000-8000-000000000001";
const TRIED_ITEM = "11000000-0000-4000-8000-0000000000e1";
export const CONVERSATION = "c0000000-0000-4000-8000-0000000000c1";
const CONVERSATION_BLOCKER = "c0000000-0000-4000-8000-0000000000c2";
export const HIDDEN_REPLY = "Reponse masquee";
export const COLLECTION_FRIENDS = "c0000000-0000-4000-8000-0000000000d1";
const COLLECTION_PRIVATE = "c0000000-0000-4000-8000-0000000000d2";
export const GOOGLE_THUMB = "https://encrypted-tbn2.gstatic.com/images?q=tbn:ANd9GcQexemple";
export const TIKTOK_THUMB = `https://p16-common-sign.tiktokcdn-eu.com/tos-alisg-p-0037/abc~tplv-tiktokx-origin.image?dr=14575&x-expires=1760400000&x-signature=${"a".repeat(180)}`;
export const TIKTOK_VIDEO = "https://www.tiktok.com/@createur/video/7550000000000000000?is_from_webapp=1&sender_device=pc&web_id=7550000000000000001";
export const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
export const own = (bucket: string, file: string) => `${STORAGE}/storage/v1/object/public/${bucket}/${SELF}/${file}`;

export function fixture(): ExportData {
  return {
    exportedAt: "2026-10-12T23:19:27.659Z",
    account: { email: "personne@example.com" },
    profile: {
      id: SELF,
      username: "camille",
      display_name: "Camille",
      avatar_url: own("avatars", "avatar.jpg"),
      bio: "Mode et voyages",
      locale: "fr",
      default_privacy: "followers",
      created_at: "2026-09-01T08:00:00+00:00",
      updated_at: "2026-10-01T08:00:00+00:00",
      piece_sends_from: "following",
      messages_from: "everyone",
      // Lien en bio (migration 0049).
      link_url: "https://camille.example.com/lookbook?saison=hiver",
      // Fil « Pour vous » (migration 0050) : réglage éteint.
      discoverable: false,
      // Étagères des amis (migration 0058) : Envies montrées, Vault non ; information vue.
      wishes_shown_to_friends: true,
      vault_shown_to_friends: false,
      friend_shelves_informed_at: "2026-11-25T09:30:00+00:00",
    },
    productSearches: [
      {
        id: S_TIKTOK,
        user_id: SELF,
        source_url: TIKTOK_VIDEO,
        source_platform: "tiktok",
        method: "oembed",
        thumbnail_url: TIKTOK_THUMB,
        screenshot_url: null,
        status: "completed",
        error_message: null,
        created_at: "2026-09-09T23:10:16.24329+00:00",
        query: "sac cabas",
      },
      {
        id: S_PHOTO,
        user_id: SELF,
        source_url: null,
        source_platform: "photo",
        method: "manual_screenshot",
        thumbnail_url: null,
        screenshot_url: null,
        status: "failed",
        error_message: SEARCH_FAILURE_MESSAGES.noMatch,
        created_at: "2026-09-10T10:00:00+00:00",
        query: null,
      },
      {
        id: S_PENDING,
        user_id: SELF,
        source_url: "https://www.tiktok.com/@createur/video/7550000000000000002",
        source_platform: "tiktok",
        method: "oembed",
        thumbnail_url: null,
        screenshot_url: null,
        status: "pending",
        error_message: null,
        created_at: "2026-09-11T10:00:00+00:00",
        query: null,
      },
    ],
    productMatches: [
      match("m1", 1, { product_name: "Sac cabas", price_min: 49.99, price_max: 79.99, currency: "EUR", merchant_name: "Boutique" }),
      match("m2", 2, { product_name: "Sac seau", price_min: 60, price_max: 60, currency: "$  " }),
      match("m3", 3, { product_name: "Sac rond", price_min: 25, price_max: null, currency: "€  " }),
      match("m4", 4, { product_name: "Sac plat", price_min: 30, price_max: 30, currency: "$US" }),
      match("m5", 5, { product_name: "Sac banane", price_min: null, price_max: null, currency: "EUR", confidence_score: 0.873 }),
    ],
    vaultItems: [
      {
        id: "va000000-0000-4000-8000-000000000001",
        user_id: SELF,
        product_match_id: null,
        affiliate_conversion_id: null,
        title: "Montre",
        image_url: own("vault-media", "montre.jpg"),
        category: "watches",
        verified: false,
        created_at: "2026-09-12T10:00:00+00:00",
      },
    ],
    wishlistItems: [
      {
        id: "wi000000-0000-4000-8000-000000000001",
        user_id: SELF,
        product_match_id: null,
        title: "Envie dangereuse",
        image_url: GOOGLE_THUMB,
        reference: null,
        price_min: 120,
        currency: "EUR",
        merchant_name: "Marchand",
        merchant_url: "javascript:alert(1)",
        created_at: "2026-09-13T10:00:00+00:00",
      },
    ],
    posts: [
      {
        id: OWN_POST,
        user_id: SELF,
        type: "lifestyle",
        vault_item_id: null,
        caption: "<script>alert(1)</script>",
        media_kind: "photo",
        media_url: own("post-media", "photo.jpg"),
        mux_playback_id: null,
        privacy: "public",
        created_at: "2026-09-14T10:00:00+00:00",
        media_thumb_url: own("post-media", "photo-mini.jpg"),
        hidden_at: null,
        wishlist_item_id: null,
        // Épinglée sur le profil (migration 0049).
        pinned_at: "2026-10-05T10:00:00+00:00",
      },
      {
        id: "90000000-0000-4000-8000-000000000009",
        user_id: SELF,
        type: "wish",
        vault_item_id: null,
        caption: null,
        media_kind: "photo",
        // Ancienne publication « envie » : image d'un autre site (jamais affichée).
        media_url: GOOGLE_THUMB,
        mux_playback_id: null,
        privacy: "followers",
        created_at: "2026-09-15T10:00:00+00:00",
        media_thumb_url: null,
        hidden_at: null,
        wishlist_item_id: "wi000000-0000-4000-8000-000000000001",
      },
    ],
    postTaggedPieces: [],
    reactionsGiven: [
      { post_id: FRIEND_POST, created_at: "2026-09-16T10:00:00+00:00" },
      { post_id: BLOCKER_POST, created_at: "2026-09-16T11:00:00+00:00" },
    ],
    followers: [],
    following: [{ followee_id: FRIEND, created_at: "2026-09-02T10:00:00+00:00" }],
    blockedAccounts: [{ blocked_id: BLOCKED, created_at: "2026-09-03T10:00:00+00:00" }],
    reportsSubmitted: [
      {
        id: "re000000-0000-4000-8000-000000000001",
        reporter_id: SELF,
        target_type: "post",
        target_id: "90000000-0000-4000-8000-000000000077",
        reason: "harassment",
        note: "\"><img src=x onerror=alert(1)>",
        created_at: "2026-09-20T10:00:00+00:00",
        handled_at: "2026-09-21T10:00:00+00:00",
        moderation_action_id: DECISION,
      },
    ],
    comments: [
      {
        id: "c0000000-0000-4000-8000-000000000001",
        post_id: FRIEND_POST,
        user_id: SELF,
        body: "</pre><script>alert(2)</script>",
        hidden_at: null,
        created_at: "2026-09-17T10:00:00+00:00",
      },
    ],
    notifications: [
      notification("n1", { type: "report_handled", actor_id: null, moderation_action_id: DECISION }),
      notification("n2", { type: "follow", actor_id: FRIEND }),
      notification("n3", { type: "piece_received", actor_id: BLOCKER, piece_send_id: RECEIVED }),
    ],
    affiliateClicks: [
      { id: "ac000000-0000-4000-8000-000000000001", affiliate_link_id: LINK, user_id: SELF, clicked_at: "2026-09-18T10:00:00+00:00", user_agent: CHROME_MAC, context: "result" },
    ],
    affiliateConversions: [],
    consents: [
      {
        id: "co000000-0000-4000-8000-000000000001",
        user_id: SELF,
        type: "terms",
        granted_at: "2026-09-01T08:00:00+00:00",
        revoked_at: null,
        created_at: "2026-09-01T08:00:00+00:00",
        document_version: "projet-2026-09-25",
      },
    ],
    dataExportRequests: [],
    piecesSent: [],
    piecesReceived: [
      {
        id: RECEIVED,
        sender_id: BLOCKER,
        recipient_id: SELF,
        title: "Pièce reçue",
        image_url: `${STORAGE}/storage/v1/object/public/post-media/${BLOCKER}/copie.jpg`,
        image_thumb_url: `${STORAGE}/storage/v1/object/public/post-media/${BLOCKER}/copie-mini.jpg`,
        merchant_name: null,
        merchant_url: null,
        product_match_id: null,
        price_min: null,
        currency: null,
        hidden_at: null,
        created_at: "2026-09-19T10:00:00+00:00",
      },
    ],
    adminRole: null,
    suspension: null,
    moderationDecisionsAboutMe: [],
    moderationDecisionsTaken: [],
    // Bouton « Résultat incohérent » : la pièce m2 signalée (prix faux).
    resultFeedback: [
      {
        id: "rf000000-0000-4000-8000-000000000001",
        user_id: SELF,
        match_id: "m2000000-0000-4000-8000-000000000001",
        reason: "wrong_price",
        created_at: "2026-10-15T20:00:00+00:00",
        updated_at: "2026-10-15T20:00:00+00:00",
      },
    ],
    // Lot messages : une conversation ouverte avec un ami, une invitation
    // refusée d'un compte qui a bloqué la personne (jamais nommé).
    conversations: [
      {
        conversation_id: CONVERSATION,
        other_user_id: FRIEND,
        other_username: "alexis",
        invitation: "none",
        invitation_at: null,
        unread: false,
        last_read_at: "2026-10-20T09:00:00+00:00",
        cleared_at: null,
        last_message_at: "2026-10-20T08:30:00+00:00",
        created_at: "2026-10-20T08:00:00+00:00",
      },
      {
        conversation_id: CONVERSATION_BLOCKER,
        other_user_id: BLOCKER,
        other_username: null,
        invitation: "declined",
        invitation_at: "2026-10-21T10:00:00+00:00",
        unread: false,
        last_read_at: null,
        cleared_at: "2026-10-21T09:00:00+00:00",
        last_message_at: "2026-10-21T09:00:00+00:00",
        created_at: "2026-10-21T09:00:00+00:00",
      },
    ],
    messages: [
      message("01", CONVERSATION, SELF, "2026-10-20T08:00:00+00:00", {
        body: "Regarde ce sac",
        wish_title: "Sac cabas",
        wish_image_url: own("post-media", "message.jpg"),
        wish_image_thumb_url: own("post-media", "message-mini.jpg"),
        wish_merchant_name: "Boutique",
        wish_merchant_url: "https://boutique.example/sac",
        wish_price_min: "89.00",
        wish_currency: "EUR",
      }),
      // Masqué par la modération après le signalement de la personne : la
      // décision ne s'écrit jamais dans le fichier lisible.
      message("02", CONVERSATION, FRIEND, "2026-10-20T08:30:00+00:00", { body: HIDDEN_REPLY, hidden_at: "2026-10-22T10:00:00+00:00" }),
      message("03", CONVERSATION_BLOCKER, BLOCKER, "2026-10-21T09:00:00+00:00", { body: "Bonjour, une question" }),
    ],
    // Lot collections : une collection montrée aux amis (une envie, avec la
    // copie de son image), une collection privée vide.
    collections: [
      {
        id: COLLECTION_FRIENDS,
        name: "Cadeaux pour Noel",
        visibility: "friends",
        visibility_changed_at: "2026-10-05T10:00:00+00:00",
        created_at: "2026-10-01T10:00:00+00:00",
        updated_at: "2026-10-05T10:00:00+00:00",
      },
      {
        id: COLLECTION_PRIVATE,
        name: "Plus tard",
        visibility: "private",
        visibility_changed_at: null,
        created_at: "2026-10-02T10:00:00+00:00",
        updated_at: "2026-10-02T10:00:00+00:00",
      },
    ],
    collectionItems: [
      {
        id: "c1000000-0000-4000-8000-000000000001",
        collection_id: COLLECTION_FRIENDS,
        wishlist_item_id: "wi000000-0000-4000-8000-000000000001",
        created_at: "2026-10-05T10:00:00+00:00",
        wishlist_item_title: "Envie dangereuse",
        friends_image_url: own("post-media", "collection.jpg"),
        friends_image_thumb_url: own("post-media", "collection-mini.jpg"),
      },
    ],
    // Lot notifications : un iPhone prévenu des nouveaux messages (jamais son jeton) ;
    // ce qu'il reçoit (0036), et les quatre sortes d'activité (0051).
    pushDevices: [
      {
        platform: "ios",
        notify_messages: true,
        notify_alerts: false,
        notify_likes: true,
        notify_comments: false,
        notify_follows: false,
        notify_mentions: true,
        created_at: "2026-10-03T09:00:00+00:00",
        updated_at: "2026-10-06T09:00:00+00:00",
      },
    ],
    // Lot alertes prix et stock : une cloche, le suivi de l'envie (au jour
    // près), une alerte envoyée, un signalement « Plus disponible ».
    wishWatches: [
      {
        wishlist_item_id: "wi000000-0000-4000-8000-000000000001",
        wishlist_item_title: "Envie dangereuse",
        notify_price_drop: true,
        notify_restock: true,
        notify_sold_out: false,
        created_at: "2026-10-07T09:00:00+00:00",
        updated_at: "2026-10-07T09:00:00+00:00",
      },
    ],
    wishTracking: [
      {
        wishlist_item_id: "wi000000-0000-4000-8000-000000000001",
        wishlist_item_title: "Envie dangereuse",
        ref_price: 99.9,
        ref_currency: "EUR",
        ref_set_on: "2026-10-08",
        last_price: 99.9,
        last_currency: "EUR",
        last_seen_on: "2026-10-08",
        stock_state: "in_stock",
        stock_on: "2026-10-08",
      },
    ],
    wishAlertEvents: [
      {
        id: "ae000000-0000-4000-8000-000000000001",
        wishlist_item_id: "wi000000-0000-4000-8000-000000000001",
        wishlist_item_title: "Envie dangereuse",
        kind: "price_drop",
        old_price: 120,
        new_price: 99.9,
        currency: "EUR",
        status: "sent",
        created_on: "2026-10-08",
      },
    ],
    stockReports: [{ id: "5c000000-0000-4000-8000-000000000001", match_key_hash: "a".repeat(64), created_on: "2026-10-09" }],
    // Essayage virtuel (migration 0042) : jamais d'image, jamais la date de naissance.
    tryonProfile: {
      age_status: "adult",
      age_checked_at: "2026-10-05T09:00:00+00:00",
      consent_version: "2026-12-v4",
      consent_accepted_at: "2026-10-05T09:01:00+00:00",
      consent_withdrawn_at: null,
    },
    tryonEvents: [
      {
        id: "7e000000-0000-4000-8000-000000000001",
        item_id: TRIED_ITEM,
        status: "succeeded",
        credits_used: 1,
        quota_source: "free",
        bonus_grant_id: null,
        error_code: null,
        duration_ms: 8200,
        month: "2026-10",
        created_at: "2026-10-06T18:00:00+00:00",
        finished_at: "2026-10-06T18:00:08+00:00",
      },
      {
        id: "7e000000-0000-4000-8000-000000000002",
        item_id: TRIED_ITEM,
        status: "failed",
        credits_used: 0,
        quota_source: null,
        bonus_grant_id: null,
        error_code: "pose_not_detected",
        duration_ms: 9100,
        month: "2026-10",
        created_at: "2026-10-07T18:00:00+00:00",
        finished_at: "2026-10-07T18:00:09+00:00",
      },
    ],
    tryonBonusGrants: [
      { id: "7b000000-0000-4000-8000-000000000001", order_ref: "CMD-2026-0042", quantity: 5, remaining: 4, expires_at: "2027-10-06T18:00:00+00:00", created_at: "2026-10-06T17:00:00+00:00" },
    ],
    tryonReports: [{ id: "7c000000-0000-4000-8000-000000000001", item_id: TRIED_ITEM, reason: "wrong_piece", comment: "Ce n'est pas la bonne veste.", created_at: "2026-10-06T18:05:00+00:00" }],
    // Mémoire des vidéos (migrations 0038 et 0039).
    videoSpots: [
      {
        canonical_url: "https://www.instagram.com/reel/C8abcDEF123/",
        source: "instagram_player",
        moment_seconds: 75,
        created_at: "2026-10-10T08:30:00+00:00",
        search_id: "5e000000-0000-4000-8000-000000000001",
      },
    ],
    videoConfirmations: [{ canonical_url: "https://www.tiktok.com/@/video/7412345678901234567", product: "Veste <b>reperee</b>", created_at: "2026-10-10T09:00:00+00:00" }],
    // Messages, plus de confort (migration 0044) : un « j'aime » sur un message
    // de l'ami ; lot réactions (migration 0060) : un rire.
    messageReactions: [{ message_id: "d0200000-0000-4000-8000-000000000001", conversation_id: CONVERSATION, other_user_id: FRIEND, kind: "laugh", created_at: "2026-10-20T08:40:00+00:00" }],
    // Compte privé (migration 0045) : une demande envoyée, une reçue.
    followRequestsSent: [{ target_id: FRIEND, created_at: "2026-10-11T09:00:00+00:00" }],
    followRequestsReceived: [{ requester_id: FRIEND, created_at: "2026-10-12T09:00:00+00:00" }],
    // Commentaires, suite (migration 0046) : un commentaire aimé, une mention reçue, une écrite.
    commentReactionsGiven: [{ comment_id: "c0000000-0000-4000-8000-000000000002", created_at: "2026-10-13T09:00:00+00:00" }],
    mentionsReceived: [{ comment_id: "c0000000-0000-4000-8000-000000000002", author_id: FRIEND, handle: "camille", created_at: "2026-10-13T10:00:00+00:00" }],
    mentionsMade: [{ comment_id: "c0000000-0000-4000-8000-000000000001", user_id: FRIEND, handle: "alexis", created_at: "2026-10-13T11:00:00+00:00" }],
    // Plusieurs photos, identifications (migration 0047) : deux photos de plus,
    // une personne identifiée, deux identifications reçues (dont une sur une
    // publication que la personne ne peut plus voir).
    postMedia: [
      { id: "0d000000-0000-4000-8000-000000000002", post_id: OWN_POST, position: 2, media_url: own("post-media", "photo-3.jpg"), media_thumb_url: own("post-media", "photo-3-mini.jpg"), created_at: "2026-09-14T10:01:00+00:00" },
      { id: "0d000000-0000-4000-8000-000000000001", post_id: OWN_POST, position: 1, media_url: own("post-media", "photo-2.jpg"), media_thumb_url: own("post-media", "photo-2-mini.jpg"), created_at: "2026-09-14T10:00:30+00:00" },
    ],
    peopleTagsMade: [{ post_id: OWN_POST, user_id: FRIEND, created_at: "2026-10-14T09:00:00+00:00" }],
    peopleTagsReceived: [
      { post_id: FRIEND_POST, author_id: FRIEND, created_at: "2026-10-14T10:00:00+00:00", post_available: true },
      { post_id: "0e000000-0000-4000-8000-000000000001", author_id: FRIEND, created_at: "2026-10-14T11:00:00+00:00", post_available: false },
    ],
    // Publications enregistrées (migration 0048) : une de l'ami rangée dans une
    // collection, une que la personne ne peut plus voir (sans auteur), et une
    // du compte qui l'a bloquée (jamais nommé : indisponible, sans auteur).
    savedPosts: [
      { post_id: FRIEND_POST, collection_id: COLLECTION_FRIENDS, collection_name: "Cadeaux pour Noel", author_id: FRIEND, post_available: true, created_at: "2026-10-15T09:00:00+00:00" },
      { post_id: "0e000000-0000-4000-8000-000000000002", collection_id: null, collection_name: null, author_id: null, post_available: false, created_at: "2026-10-15T10:00:00+00:00" },
      { post_id: BLOCKER_POST, collection_id: null, collection_name: null, author_id: null, post_available: false, created_at: "2026-10-15T11:00:00+00:00" },
    ],
    // Pages look partagées (migration 0057) : une page, avec sa copie d'image.
    sharedLooks: [
      {
        id: "0f000000-0000-4000-8000-000000000001",
        url: "https://mon-app-shopping-ia-web.onrender.com/look?l=AbCdEfGhIjKlMnOpQrStUv",
        content: {
          v: 1,
          searchedOn: "2026-11-20",
          piece: { name: "Robe portefeuille en lin", brand: "Exemplor" },
          verdict: null,
          offers: [
            { shop: "Zara", url: "https://www.zara.com/robe", affiliate: false, price: 49.95, currency: "EUR", mark: "official_shop", inStock: true, section: "shared" },
            { shop: "Zalando", url: "https://www.zalando.fr/robe", affiliate: false, price: 59, currency: "EUR", mark: "known_shop", inStock: null, section: "shopping" },
          ],
        },
        image_url: own("post-media", "look-0f000000-0000-4000-8000-0000000000aa.jpg"),
        created_at: "2026-11-20T10:00:00+00:00",
        expires_at: "2026-12-20T10:00:00+00:00",
      },
    ],
    // Quotas par membre (migration 0053) : un abonnement et les compteurs du mois.
    memberEntitlements: [{ entitlement: "miroir", expires_at: "2026-12-06T18:00:00+00:00", source: "revenuecat", updated_at: "2026-11-06T18:00:00+00:00" }],
    // « Avis » (migration 0064) : un essai envoyé à un ami, jamais l'image.
    tryonShares: [
      {
        message_id: "7d000000-0000-4000-8000-000000000001",
        recipient_id: FRIEND,
        pieces: [{ title: "Veste en daim camel", imageUrl: "https://stockage.example/post-media/veste.jpg", imageThumbUrl: "https://stockage.example/post-media/veste-mini.jpg", merchantName: "Maison Rivière", merchantUrl: "https://maison-riviere.example/veste", productMatchId: null, priceMin: 240, currency: "EUR" }],
        created_at: "2026-10-06T18:10:00+00:00",
        expires_at: "2026-11-05T18:10:00+00:00",
      },
    ],
    // « Avis dans le Fil » (migration 0067) : un essai publié, et deux réponses à ceux d'un ami.
    tryonPosts: [
      {
        post_id: OWN_POST,
        pieces: ["Trench en coton", "Manteau en laine"].map((title) => ({ title, imageUrl: "https://stockage.example/post-media/piece.jpg", imageThumbUrl: "https://stockage.example/post-media/piece-mini.jpg", merchantName: "Maison Rivière", merchantUrl: "https://maison-riviere.example/piece", productMatchId: null, priceMin: 310, currency: "EUR" })),
        vote: "which",
        created_at: "2026-10-07T18:10:00+00:00",
      },
    ],
    tryonVotes: [
      { post_id: FRIEND_POST, vote: "which", choice: 1, created_at: "2026-10-08T18:10:00+00:00", updated_at: "2026-10-09T18:10:00+00:00" },
      { post_id: BLOCKER_POST, vote: "yes_no", choice: 1, created_at: "2026-10-07T18:10:00+00:00", updated_at: "2026-10-07T18:10:00+00:00" },
    ],
    monthlyQuota: { month: "2026-11", searches_counted: 37, tryon_free_used: 2, tryon_bonus_remaining: 4 },
    // Les trois formules (migration 0063) : une période payée, un bonus d'achat, deux périodes, deux mois de référence.
    applePeriods: [
      {
        entitlement: "miroir",
        started_at: "2026-12-06T18:00:00+00:00",
        ends_at: "2027-01-06T18:00:00+00:00",
        revoked_at: null,
        will_renew: true,
        renews_as: "video",
        renewal_signed_at: "2026-12-06T18:00:11+00:00",
        used_searches: 0,
        used_photos: 0,
        used_videos: 0,
        used_live_seconds: 0,
        product_id: "spotto.miroir.mensuel",
        environment: "Production",
        signed_at: "2026-12-06T18:00:10+00:00",
        updated_at: "2026-12-06T18:00:12+00:00",
      },
    ],
    purchaseBonuses: [{ id: "0f100000-0000-4000-8000-000000000001", network: "reseau_essai", order_ref: "CMD-2026-118", searches: 100, photos: 5, granted_at: "2026-12-03T10:00:00+00:00" }],
    memberUsage: [
      {
        period_start: "2026-11-14T23:00:00+00:00",
        period_end: "2026-12-06T18:00:00+00:00",
        formula: "gratuit",
        searches: 41,
        search_calls: 97,
        photos: 3,
        videos: 0,
        live_seconds: 0,
        tryon_cost_usd: 0.225,
        updated_at: "2026-12-05T20:00:00+00:00",
      },
      {
        period_start: "2026-12-06T18:00:00+00:00",
        period_end: "2027-01-06T18:00:00+00:00",
        formula: "miroir",
        searches: 312,
        search_calls: 640,
        photos: 12,
        videos: 7,
        live_seconds: 754,
        tryon_cost_usd: 9.4312,
        updated_at: "2026-12-29T20:00:00+00:00",
      },
    ],
    rewardRefs: [
      { month: "2026-11", created_at: "2026-11-20T08:00:00+00:00" },
      { month: "2026-12", created_at: "2026-12-02T08:00:00+00:00" },
    ],
    reportedPurchases: [
      { id: "0f200000-0000-4000-8000-000000000001", network: "reseau_essai", order_ref: "e".repeat(64), product_match_id: null, vault_item_id: null, proves: true, state: "added", reported_at: "2026-12-03T10:05:00+00:00" },
    ],
    moderatedPhotos: [
      { id: "0f300000-0000-4000-8000-000000000001", url: "https://projet.supabase.co/storage/v1/object/public/post-media/u/a.jpg", reason: "removed", state: "held", purge_after: "2027-01-20T09:00:00+00:00", created_at: "2026-12-21T09:00:00+00:00", temporary_link: "https://projet.supabase.co/storage/v1/object/sign/quarantaine/u/post-media__a.jpg?token=essai" },
    ],
    supportThreads: [
      { id: "0f400000-0000-4000-8000-000000000001", number: 214, topic: "problem", language: "fr", state: "answered", created_at: "2026-12-30T14:22:00+00:00", last_at: "2026-12-31T08:00:10+00:00", waiting_since: null, closed_at: null, due_at: null, app_version: "1.0.3 (17)", device: "iPhone 13, iOS 26.2", screen: "spotter > spot/result", error_code: "503 search_paused", error_at: "2026-12-30T14:21:00+00:00" },
    ],
    supportMessages: [
      { id: "0f500000-0000-4000-8000-000000000001", thread_id: "0f400000-0000-4000-8000-000000000001", from_team: false, body: "La recherche tourne\net rien ne vient.", at: "2026-12-30T14:22:00+00:00", read_at: null },
      { id: "0f500000-0000-4000-8000-000000000002", thread_id: "0f400000-0000-4000-8000-000000000001", from_team: true, body: "Bonjour, tout est revenu.", at: "2026-12-31T08:00:10+00:00", read_at: "2026-12-31T09:00:00+00:00" },
    ],
    memberCountry: [{ country: "FR", seen_on: "2026-12-30" }],
    tryonProviderJobs: [{ job: "essai-numero-1", provider: "fashn", created_at: "2026-12-30T10:00:00+00:00" }],
    usageEvents: [
      { kind: "clic_boutique", day: "2026-12-30", piece_name: "Robe portefeuille en lin", brand: "Sézane", category: "Robes", price: 140, currency: "EUR", country: "FR", source: null },
      { kind: "achat", day: "2026-12-29", piece_name: null, brand: null, category: null, price: null, currency: null, country: null, source: "reseau" },
    ],
  };
}

function message(id: string, conversationId: string, senderId: string, createdAt: string, fields: Record<string, unknown>): Record<string, unknown> {
  return {
    id: `d${id}00000-0000-4000-8000-000000000001`,
    conversation_id: conversationId,
    sender_id: senderId,
    body: null,
    wish_title: null,
    wish_image_url: null,
    wish_image_thumb_url: null,
    wish_merchant_name: null,
    wish_merchant_url: null,
    wish_product_match_id: null,
    wish_price_min: null,
    wish_currency: null,
    hidden_at: null,
    created_at: createdAt,
    ...fields,
  };
}

function match(id: string, rank: number, fields: Record<string, unknown>): Record<string, unknown> {
  return {
    id: `${id}000000-0000-4000-8000-000000000001`,
    search_id: S_TIKTOK,
    rank,
    brand: null,
    image_url: GOOGLE_THUMB,
    confidence_score: null,
    merchant_name: "Boutique",
    merchant_url: "https://boutique.example/produit/1?utm_source=google&utm_medium=lens",
    created_at: "2026-09-09T23:10:30+00:00",
    image_hd_url: null,
    ...fields,
  };
}

function notification(id: string, fields: Record<string, unknown>): Record<string, unknown> {
  return {
    id: `${id}000000-0000-4000-8000-000000000001`,
    user_id: SELF,
    post_id: null,
    read_at: null,
    created_at: "2026-09-22T10:00:00+00:00",
    comment_id: null,
    moderation_action_id: null,
    hidden_at: null,
    piece_send_id: null,
    ...fields,
  };
}

export function lookups(): ExportLookups {
  return {
    blockedMe: new Set([BLOCKER]),
    // Même si le nom d'un compte qui a bloqué la personne arrivait jusqu'ici,
    // le fichier ne doit pas l'écrire.
    people: new Map([
      [FRIEND, { username: "alexis", displayName: "Alexis Martin" }],
      [BLOCKER, { username: "bloqueur", displayName: "Nom Secret" }],
    ]),
    blockedByMe: new Map([[BLOCKED, { username: "importun", displayName: "Importun" }]]),
    postAuthors: new Map([
      [FRIEND_POST, FRIEND],
      [BLOCKER_POST, BLOCKER],
    ]),
    clickedPieces: new Map([[LINK, { productName: "Sac cabas", merchantName: "Boutique" }]]),
  };
}

