// Des membres inventés et tout ce qu'ils ont fait, pour « Données ». À poser
// dans une vraie base d'essai, locale et jetable (tests/baseReelle.ts).
import { SUPABASE } from "./fakeAdminBackend.js";

const id = (kind: string, n: number) => `${kind}000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const TOM = id("a1", 1);
export const NOUR = id("a1", 2);
export const LOU = id("a1", 3);
export const INES = id("a1", 4);
export const POST = id("b1", 1);
export const PRIVATE_POST = id("b1", 2);
export const SPAM_POST = id("b1", 3);
export const SEARCH = id("c1", 1);
export const PIECE = id("c2", 1);
export const WISH = id("c3", 1);
export const PURCHASE = id("c4", 1);
export const MESSAGE = id("d1", 1);
export const REPORT_POST = id("e1", 1);
export const REPORT_MESSAGE = id("e1", 2);
export const REPORT_TRYON = id("e2", 1);
export const REMOVAL = id("e3", 1);
export const SUBSCRIPTION = "9000000000001";

/** Ce que le site ne doit jamais montrer de lui-même. */
export const SECRETS = { typed: "jupe rouge de cérémonie", unreported: "Tu me donnes ton adresse ?", reported: "Achète ma contrefaçon, lien en bio", privateCaption: "Essayé chez moi, avis perso", email: "tom@boite-essai.example", asker: "ada@boite-essai.example", askerName: "Ada Exemple" };

const image = (bucket: string, member: string, name: string) => `'${SUPABASE}/storage/v1/object/public/${bucket}/${member}/${name}.png'`;
const ago = (time: string) => `now() - interval '${time}'`;

/** Les fichiers que le stockage doit savoir rendre. */
export const FILES = [`avatars/${TOM}/tom`, `post-media/${TOM}/veste`, `post-media/${TOM}/prive`, `post-media/${NOUR}/sac`, `vault-media/${TOM}/manteau`, `vault-media/${TOM}/bottes`, `vault-media/${TOM}/sac`, `vault-media/${TOM}/veste`].map((path) => `${path}.png`);

export const SEED = `
insert into auth.users (id, email) values ('${TOM}', '${SECRETS.email}'), ('${NOUR}', 'nour@boite-essai.example'), ('${LOU}', 'lou@boite-essai.example'), ('${INES}', 'ines@boite-essai.example') on conflict (id) do nothing;
update profiles set username = 'tom_vsn', display_name = 'Tom', bio = 'Vestes, surtout.', avatar_url = ${image("avatars", TOM, "tom")}, created_at = ${ago("40 days")} where id = '${TOM}';
update profiles set username = 'nour_b', display_name = 'Nour', created_at = ${ago("30 days")} where id = '${NOUR}';
update profiles set username = 'lou_essai', display_name = 'Lou', created_at = ${ago("20 days")} where id = '${LOU}';
update profiles set username = 'tomate_bio', display_name = 'Inès', created_at = ${ago("3 days")} where id = '${INES}';
insert into consents (user_id, type, granted_at, document_version) values ('${TOM}', 'terms', ${ago("40 days")}, '2026-11-20'), ('${TOM}', 'privacy_policy', ${ago("40 days")}, '2026-11-20'), ('${TOM}', 'age_declaration', ${ago("40 days")}, '2026-11-20');
insert into consents (user_id, type, granted_at, document_version, choice) values ('${TOM}', 'affiliate_links', ${ago("2 days")}, '2026-12-30', 'accepted');

insert into product_searches (id, user_id, source_url, source_platform, method, status, outcome, kept_count, shopping_calls, total_seconds, query, created_at)
  values ('${SEARCH}', '${TOM}', 'https://www.tiktok.com/@createur_essai/video/7000000000000000001', 'tiktok', 'oembed', 'completed', 'found', 3, 1, 9, null, ${ago("2 hours")}),
         ('${id("c1", 2)}', '${NOUR}', null, 'text', 'text', 'completed', 'empty_text', 0, 1, 4, '${SECRETS.typed}', ${ago("5 hours")}),
         ('${id("c1", 3)}', '${LOU}', null, 'photo', 'manual_screenshot', 'failed', 'failure', 0, 1, 25, null, ${ago("10 minutes")}),
         ('${id("c1", 4)}', '${TOM}', null, 'photo', 'manual_screenshot', 'completed', 'found', 1, 1, 11, null, ${ago("3 days")});
insert into product_searches (id, user_id, source_platform, method, status, outcome, kept_count, created_at)
  select ('c1000000-0000-4000-8000-' || lpad((100 + n)::text, 12, '0'))::uuid, '${NOUR}', 'instagram', 'oembed', 'completed', 'found', 2, now() - interval '4 days' - n * interval '1 hour' from generate_series(1, 60) n;
insert into product_matches (id, search_id, rank, product_name, brand, image_url, merchant_url, merchant_name, price_min, currency, in_stock)
  values ('${PIECE}', '${SEARCH}', 1, 'Veste en laine à col montant', 'Sorvane', ${image("vault-media", TOM, "manteau")}, 'https://boutique-essai.example/veste', 'Sorvane', 189, 'EUR', true),
         ('${id("c2", 2)}', '${SEARCH}', 2, 'Veste courte zippée', 'Norelle', ${image("vault-media", TOM, "veste")}, 'https://boutique-essai.example/veste-2', 'Norelle', 129.9, 'EUR', null),
         ('${id("c2", 3)}', '${SEARCH}', 3, 'Bottes à talon', null, ${image("vault-media", TOM, "bottes")}, 'https://boutique-essai.example/bottes', 'Norelle', null, null, null),
         ('${id("c2", 4)}', '${id("c1", 4)}', 1, 'Sac porté épaule', 'Sorvane', ${image("vault-media", TOM, "sac")}, 'https://boutique-essai.example/sac', 'Sorvane', 240, 'EUR', null);
insert into match_feedback (user_id, match_id, reason) values ('${TOM}', '${id("c2", 2)}', 'wrong_price');
insert into wishlist_items (id, user_id, product_match_id, title, image_url, price_min, currency, merchant_name, merchant_url, created_at) values ('${WISH}', '${TOM}', '${PIECE}', 'Veste en laine à col montant', ${image("vault-media", TOM, "manteau")}, 189, 'EUR', 'Sorvane', 'https://boutique-essai.example/veste', ${ago("90 minutes")});
insert into vault_items (id, user_id, title, image_url, category, created_at) values ('${PURCHASE}', '${TOM}', 'Bottes à talon', ${image("vault-media", TOM, "bottes")}, 'shoes', ${ago("1 day")});
insert into posts (id, user_id, type, media_kind, caption, privacy, media_url, created_at)
  values ('${POST}', '${TOM}', 'lifestyle', 'photo', 'La veste trouvée hier, enfin reçue.', 'public', ${image("post-media", TOM, "veste")}, ${ago("20 hours")}),
         ('${PRIVATE_POST}', '${TOM}', 'lifestyle', 'photo', '${SECRETS.privateCaption}', 'private', ${image("post-media", TOM, "prive")}, ${ago("30 hours")}),
         ('${SPAM_POST}', '${NOUR}', 'lifestyle', 'photo', 'Mes sacs, prix cassés, écrivez-moi.', 'public', ${image("post-media", NOUR, "sac")}, ${ago("9 hours")});
insert into comments (post_id, user_id, body, created_at) values ('${POST}', '${NOUR}', 'Elle taille grand ?', ${ago("3 hours")}), ('${SPAM_POST}', '${TOM}', 'Ce sont de vrais sacs ?', ${ago("8 hours")});
insert into follows (follower_id, followee_id) values ('${TOM}', '${NOUR}'), ('${NOUR}', '${TOM}'), ('${LOU}', '${TOM}');
insert into conversations (id, user_low, user_high) values ('${id("d2", 1)}', '${TOM}', '${NOUR}');
insert into messages (id, conversation_id, sender_id, body, created_at) values ('${id("d1", 2)}', '${id("d2", 1)}', '${TOM}', '${SECRETS.unreported}', ${ago("8 hours")}), ('${MESSAGE}', '${id("d2", 1)}', '${NOUR}', '${SECRETS.reported}', ${ago("7 hours")});
insert into member_entitlements (user_id, entitlement, expires_at, source) values ('${TOM}', 'video', now() + interval '20 days', 'apple') on conflict do nothing;
insert into apple_transactions (transaction_id, original_transaction_id, user_id, entitlement, product_id, environment, started_at, ends_at, signed_at, will_renew, used_searches, used_photos, used_videos)
  values ('${SUBSCRIPTION}', '${SUBSCRIPTION}', '${TOM}', 'video', 'essai', 'Production', ${ago("10 days")}, now() + interval '20 days', now(), true, 34, 6, 1);
insert into tryon_events (user_id, item_id, month, status, mode, formula, cost_usd, finished_at, seconds, delivered_at) values ('${TOM}', '${WISH}', to_char(now(), 'YYYY-MM'), 'succeeded', 'video', 'video', 0.4, now(), 10, now());
insert into tryon_reports (id, user_id, item_id, reason, comment, created_at) values ('${REPORT_TRYON}', '${TOM}', '${WISH}', 'wrong_piece', 'Ce n''est pas la bonne couleur', ${ago("2 days")});
insert into reports (id, reporter_id, target_type, target_id, reason, note, created_at) values ('${REPORT_POST}', '${TOM}', 'post', '${SPAM_POST}', 'spam', 'Il vend en message privé', ${ago("6 hours")}), ('${REPORT_MESSAGE}', '${TOM}', 'message', '${MESSAGE}', 'inappropriate', null, ${ago("4 hours")});
insert into reports (reporter_id, target_type, target_id, reason, created_at) values ('${LOU}', 'post', '${SPAM_POST}', 'spam', ${ago("5 hours")});
insert into removal_requests (id, reference, kind, location, contact_name, contact_email, language, created_at, due_at) values ('${REMOVAL}', 'ABCD-EFGH-JKMN', 'pictured', 'La publication de nour_b avec les sacs', '${SECRETS.askerName}', '${SECRETS.asker}', 'fr', ${ago("20 hours")}, now() + interval '28 hours');
`;
