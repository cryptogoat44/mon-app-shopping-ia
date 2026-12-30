-- 0064 (« Avis », 30 décembre 2026, décision du fondateur : « pour les avis je
-- veux que ce soit opérationnel dès maintenant ») : envoyer l'image d'un essai
-- à un ami Spotto, dans la conversation, avec les pièces essayées.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0064) :
--   drop table if exists tryon_shares;
--   alter table tryon_events drop constraint if exists tryon_events_result_sha256_check;
--   drop index if exists tryon_events_result_idx;
--   alter table tryon_events drop column if exists result_sha256;
-- Les messages restent, avec la première pièce essayée en carte ; les images
-- envoyées ne sont plus montrées. ATTENTION : leurs fichiers, dans le dossier
-- « essais-envoyes » du stockage privé « screenshots », ne sont alors plus
-- effacés par personne : videz ce dossier dans Supabase (Storage).
--
-- Ce qu'elle ajoute :
-- 1. tryon_events.result_sha256 : l'empreinte (SHA-256) de l'image rendue au
--    membre par un essai réussi. Une empreinte ne permet pas de retrouver
--    l'image ; elle permet de reconnaître la même image, à l'octet près,
--    quand le membre l'envoie. Le serveur n'accepte dans un message QUE
--    l'image exacte d'un essai réussi de ce membre dans les dernières
--    24 heures : aucune photo libre n'entre dans la messagerie par là.
--    Vidée au passage des purges, une fois ces 24 heures passées.
-- 2. tryon_shares : une image d'essai envoyée dans un message. Une ligne par
--    message (elle part avec lui), l'expéditeur et la personne qui reçoit
--    (elle part avec le compte de l'un ou de l'autre), le nom du fichier dans
--    le stockage PRIVÉ (jamais une adresse), ses dimensions, les pièces
--    essayées, et l'expiration : 30 jours au plus. L'image elle-même n'est
--    jamais dans la base.
--    `pieces` : une à cinq pièces, dans l'ordre (l'essayage photo en envoie
--    une ; le miroir en enverra plusieurs), écrites comme la carte d'une
--    envie dans un message, avec le lien DIRECT de la boutique (jamais un
--    lien affilié). La première est aussi la carte du message (colonnes
--    wish_* de 0032) : une app plus ancienne la montre comme avant, et la
--    page « Pièces échangées », les aperçus et l'export ne changent pas.
--    C'est pourquoi la règle messages_content_check de 0044 n'est pas
--    touchée : un message qui porte un essai porte toujours une pièce.
--
-- Facultative pour le serveur : sans elle, l'app ne propose que le partage de
-- l'iPhone (sonde du schéma, lib/tryon/shares.ts). Rien n'apparaît non plus
-- tant que l'essayage est éteint. À appliquer APRÈS 0042 et 0044 (vérifié
-- ci-dessous) ; elle ne dépend pas de 0063. D'abord sur spotto-dev-2
-- (migrer-dev), puis sur spotto-prod. Rejouable sans effet (if not exists) ;
-- ne supprime ni ne modifie aucune donnée existante.
-- Aucune règle d'accès public : seul le serveur, avec sa clé secrète, lit et
-- écrit cette table (RLS active, aucune politique). Aucun déclencheur : la
-- suppression d'un compte ne fait que des suppressions en cascade.

do $$
begin
  if to_regclass('public.tryon_events') is null then
    raise exception '0064 demande la migration 0042 (essayage virtuel) : appliquez-la d''abord.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'deleted_at'
  ) then
    raise exception '0064 demande la migration 0044 (messages, plus de confort) : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- L'empreinte de l'image d'un essai réussi ----
alter table tryon_events add column if not exists result_sha256 text;
alter table tryon_events drop constraint if exists tryon_events_result_sha256_check;
alter table tryon_events add constraint tryon_events_result_sha256_check
  check (result_sha256 is null or result_sha256 ~ '^[0-9a-f]{64}$');
-- Retrouver l'essai d'une image, et vider les empreintes passées.
create index if not exists tryon_events_result_idx on tryon_events (user_id, result_sha256) where result_sha256 is not null;

-- ---- Les images d'essai envoyées dans un message ----
create table if not exists tryon_shares (
  message_id uuid primary key references messages(id) on delete cascade,
  sender_id uuid not null references profiles(id) on delete cascade,
  recipient_id uuid not null references profiles(id) on delete cascade,
  image_path text not null unique check (image_path ~ '^essais-envoyes/[0-9a-f-]{36}\.jpg$'),
  image_width integer not null check (image_width between 1 and 10000),
  image_height integer not null check (image_height between 1 and 10000),
  pieces jsonb not null check (
    case when jsonb_typeof(pieces) = 'array' then jsonb_array_length(pieces) between 1 and 5 else false end
    and octet_length(pieces::text) <= 40000
  ),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  check (sender_id <> recipient_id),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
-- Suppression d'un compte (ses envois, et ce qu'il a reçu), export des données.
create index if not exists tryon_shares_sender_idx on tryon_shares (sender_id);
create index if not exists tryon_shares_recipient_idx on tryon_shares (recipient_id);
alter table tryon_shares enable row level security;
revoke all on table tryon_shares from public, anon, authenticated;
grant select, insert, update, delete on table tryon_shares to service_role;

notify pgrst, 'reload schema';
