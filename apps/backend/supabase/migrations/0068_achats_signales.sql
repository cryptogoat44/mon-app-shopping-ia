-- 0068 (« L'achat s'ajoute tout seul », 30 décembre 2026, demande du
-- fondateur : « je veux que la pièce s'ajoute aux achats toute seule, dès que
-- le paiement est passé ») : quand une boutique partenaire signale un achat,
-- Spotto le relie à la pièce ouverte. C'est la seule preuve d'un vrai achat.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0068) :
--   drop function if exists reported_purchases_version();
--   drop function if exists purchase_withdraw(text, text[]);
--   drop function if exists purchase_answer(uuid, uuid, boolean, text, text, vault_category);
--   drop function if exists purchase_report(uuid, text, text, uuid, boolean, boolean);
--   drop function if exists reported_purchases_purge(integer);
--   drop table if exists reported_purchases;
-- Les pièces ajoutées restent dans Mes achats, avec leur mention.
--
-- Ce qu'elle ajoute :
-- 1. reported_purchases : un achat signalé, une ligne. Ni la boutique, ni le
--    numéro de la commande (une empreinte), ni le montant. `state` :
--    ready (c'est bien cette pièce : l'app l'ajoute à sa prochaine ouverture),
--    to_confirm (le montant ne correspond pas : l'app demande d'abord),
--    added (dans Mes achats), dismissed (« Non »), returned (refusé, annulé
--    ou retourné ensuite). `proves` : l'achat prouve celui de la pièce, donc
--    « Achat vérifié ». Effacée avec le compte ; gardée 13 mois.
-- 2. Quatre fonctions, pour le serveur seul :
--    purchase_report : note l'achat. Une pièce déjà dans Mes achats reçoit
--      « Achat vérifié » tout de suite ; sinon, RIEN n'est ajouté ici : une
--      pièce de Mes achats peut être visible des amis (un cadeau…), elle
--      n'entre donc que quand le membre ouvre l'app et le voit ;
--    purchase_answer : l'ajoute (une seule fois, même demandé deux fois) ou
--      l'écarte ;
--    purchase_withdraw : l'achat n'a pas tenu, « Achat vérifié » s'en va, la
--      pièce reste ;
--    reported_purchases_purge : le ménage.
--
-- Facultative pour le serveur : sans elle, rien ne s'ajoute tout seul (sonde du
-- schéma, lib/affiliation/purchases.ts). À appliquer APRÈS 0063 (vérifié
-- ci-dessous). D'abord sur spotto-dev-2 (migrer-dev), puis sur spotto-prod.
-- Rejouable sans effet ; ne supprime ni ne modifie aucune donnée existante.
-- Aucune règle d'accès public : seul le serveur lit et écrit (RLS active,
-- aucune politique).

do $$
begin
  if to_regclass('public.reward_refs') is null then
    raise exception '0068 demande la migration 0063 (formules et récompenses) : appliquez-la d''abord.';
  end if;
end;
$$;

create table if not exists reported_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  network text not null check (network ~ '^[a-z][a-z0-9_]{0,39}$'),
  order_ref text not null check (order_ref ~ '^[a-f0-9]{64}$'),
  -- Vides : la recherche, ou la pièce de Mes achats, a été effacée depuis.
  product_match_id uuid references product_matches(id) on delete set null,
  vault_item_id uuid references vault_items(id) on delete set null,
  proves boolean not null,
  state text not null check (state in ('ready', 'to_confirm', 'added', 'dismissed', 'returned')),
  reported_at timestamptz not null default now(),
  unique (network, order_ref)
);
create index if not exists reported_purchases_waiting_idx on reported_purchases (user_id, reported_at) where state in ('ready', 'to_confirm');
create index if not exists reported_purchases_item_idx on reported_purchases (vault_item_id) where vault_item_id is not null;
create index if not exists reported_purchases_match_idx on reported_purchases (product_match_id) where product_match_id is not null;
alter table reported_purchases enable row level security;
revoke all on table reported_purchases from public, anon, authenticated;
grant select, insert, update, delete on table reported_purchases to service_role;

-- La pièce doit venir d'une recherche de ce membre (vérifié ici aussi). Rend
-- l'état noté, ou rien : achat déjà connu, ou pièce d'un autre.
create or replace function purchase_report(p_user_id uuid, p_network text, p_order_ref text, p_match_id uuid, p_sure boolean, p_proves boolean)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_item uuid;
  v_state text;
begin
  if p_user_id is null or p_match_id is null or p_sure is null or p_proves is null then
    raise exception 'purchase_report : paramètres invalides';
  end if;
  if not exists (select 1 from product_matches m join product_searches s on s.id = m.search_id where m.id = p_match_id and s.user_id = p_user_id) then
    return null;
  end if;
  select v.id into v_item from vault_items v where v.user_id = p_user_id and v.product_match_id = p_match_id order by v.created_at limit 1;
  insert into reported_purchases (user_id, network, order_ref, product_match_id, vault_item_id, proves, state)
    values (p_user_id, p_network, p_order_ref, p_match_id, v_item, p_proves, case when v_item is not null then 'added' when p_sure then 'ready' else 'to_confirm' end)
    on conflict (network, order_ref) do nothing
    returning state into v_state;
  if v_state = 'added' and p_proves then
    update vault_items set verified = true where id = v_item;
  end if;
  return v_state;
end;
$$;

-- « Oui » (ou l'ajout tout seul d'un achat sûr) range la pièce ; « Non »
-- l'écarte. Rend une ligne : la pièce, et si elle y était déjà ; rien si cet
-- achat n'attend plus de réponse. La ligne est verrouillée : deux appareils en
-- même temps n'en ajoutent qu'une.
create or replace function purchase_answer(p_user_id uuid, p_id uuid, p_yes boolean, p_title text, p_image_url text, p_category vault_category)
returns table (vault_item_id uuid, already boolean)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_row reported_purchases%rowtype;
  v_item uuid;
begin
  select * into v_row from reported_purchases r where r.id = p_id and r.user_id = p_user_id for update;
  if not found then return; end if;
  if v_row.state = 'added' and p_yes and v_row.vault_item_id is not null then
    return query select v_row.vault_item_id, true;
    return;
  end if;
  if v_row.state not in ('ready', 'to_confirm') then return; end if;
  if not p_yes then
    update reported_purchases set state = 'dismissed' where id = p_id;
    return;
  end if;
  if v_row.product_match_id is null then return; end if;
  select v.id into v_item from vault_items v where v.user_id = p_user_id and v.product_match_id = v_row.product_match_id order by v.created_at limit 1;
  already := v_item is not null;
  if v_item is null then
    insert into vault_items as v (user_id, product_match_id, title, image_url, category, verified)
      values (p_user_id, v_row.product_match_id, p_title, p_image_url, p_category, v_row.proves)
      returning v.id into v_item;
  elsif v_row.proves then
    update vault_items set verified = true where id = v_item;
  end if;
  update reported_purchases set state = 'added', vault_item_id = v_item where id = p_id;
  vault_item_id := v_item;
  return next;
end;
$$;

-- Refusés, annulés ou retournés : plus de « Achat vérifié », sauf si un autre
-- achat signalé le prouve encore. Rend le nombre d'achats retirés.
create or replace function purchase_withdraw(p_network text, p_order_refs text[])
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_items uuid[];
  v_count integer;
begin
  with retires as (
    update reported_purchases set state = 'returned'
      where network = p_network and order_ref = any (p_order_refs) and state <> 'returned'
      returning vault_item_id
  )
  select count(*), array_agg(vault_item_id) filter (where vault_item_id is not null) into v_count, v_items from retires;
  update vault_items v set verified = false
    where v.id = any (coalesce(v_items, '{}'))
      and not exists (select 1 from reported_purchases r where r.vault_item_id = v.id and r.state = 'added' and r.proves);
  return v_count;
end;
$$;

create or replace function reported_purchases_purge(p_months integer)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_count integer;
begin
  if p_months is null or p_months < 1 then
    raise exception 'reported_purchases_purge : durée invalide';
  end if;
  delete from reported_purchases where reported_at < clock_timestamp() - make_interval(months => p_months);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- La sonde du serveur.
create or replace function reported_purchases_version()
returns integer
language sql
immutable
set search_path = public
as $$ select 1; $$;

revoke all on function reported_purchases_version() from public, anon, authenticated;
grant execute on function reported_purchases_version() to service_role;
revoke all on function purchase_report(uuid, text, text, uuid, boolean, boolean) from public, anon, authenticated;
revoke all on function purchase_answer(uuid, uuid, boolean, text, text, vault_category) from public, anon, authenticated;
revoke all on function purchase_withdraw(text, text[]) from public, anon, authenticated;
revoke all on function reported_purchases_purge(integer) from public, anon, authenticated;
grant execute on function purchase_report(uuid, text, text, uuid, boolean, boolean) to service_role;
grant execute on function purchase_answer(uuid, uuid, boolean, text, text, vault_category) to service_role;
grant execute on function purchase_withdraw(text, text[]) to service_role;
grant execute on function reported_purchases_purge(integer) to service_role;

notify pgrst, 'reload schema';
