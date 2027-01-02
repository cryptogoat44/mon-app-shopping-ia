-- 0071 (« Signalé, puis accepté », 30 décembre 2026, consignes du fondateur
-- après la relecture juridique) : un achat signalé n'est pas encore un achat
-- accepté. Tant que la boutique n'a pas répondu, la pièce porte « Achat signalé
-- par la boutique » ; « Achat vérifié » n'arrive qu'à son acceptation. Et une
-- pièce ajoutée toute seule n'est vue que du membre, tant qu'il ne l'a pas
-- montrée.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0071 ;
-- sans 0071, ce serveur-ci ne note aucun achat) :
--   drop function if exists purchase_accept(text, text[]);
--   puis rejouer 0068 (elle remet ses fonctions), puis :
--   drop function if exists purchase_marks(uuid[]);
--   alter table vault_items drop column if exists friends_see;
--   alter table vault_items drop column if exists reported;
--   alter table reported_purchases drop column if exists accepted;
-- ⚠️ Sans `friends_see`, les pièces ajoutées toutes seules deviennent visibles
-- des amis : les effacer d'abord, ou garder la colonne.
--
-- Ce qu'elle ajoute :
-- 1. reported_purchases.accepted : la boutique a accepté la vente pour de bon.
-- 2. vault_items.reported : « Achat signalé par la boutique » ; jamais en même
--    temps que `verified` (« Achat vérifié »).
-- 3. vault_items.friends_see : vide, une pièce ajoutée à la main (elle suit
--    « Montrer mes achats à mes amis », comme avant) ; false, ajoutée toute
--    seule et pas encore montrée ; true, montrée par le membre (elle suit alors
--    le même réglage).
-- 4. purchase_accept, pour le serveur seul : la boutique a accepté ces ventes.
--    Un membre qui a retiré son accord n'a plus de référence (reward_refs) :
--    pour lui, rien ne change.
-- 5. purchase_marks : les deux mentions, recalculées à un seul endroit.
--
-- Facultative pour le serveur : sans elle, rien ne s'ajoute tout seul (sonde
-- reported_purchases_version = 2, lib/affiliation/purchases.ts). À appliquer
-- APRÈS 0068 (vérifié ci-dessous). D'abord sur spotto-dev-2 (migrer-dev), puis
-- sur spotto-prod. Rejouable sans effet. Elle ne touche que les pièces dont un
-- achat a déjà été signalé (aucune en production : 0068 n'y a jamais servi) :
-- pas encore accepté, « Achat vérifié » devient « signalé ».

do $$
begin
  if to_regclass('public.reported_purchases') is null then
    raise exception '0071 demande la migration 0068 (achats signalés) : appliquez-la d''abord.';
  end if;
end;
$$;

alter table reported_purchases add column if not exists accepted boolean not null default false;
alter table vault_items add column if not exists reported boolean not null default false;
alter table vault_items add column if not exists friends_see boolean;

-- « Vérifié » : un achat accepté la prouve. « Signalé » : un achat la prouve,
-- aucun n'est encore accepté. Sinon, aucune mention.
create or replace function purchase_marks(p_items uuid[])
returns void
language sql
set search_path = public
as $$
  update vault_items v set verified = m.accepted, reported = m.proved and not m.accepted
  from (
    select i.id, count(r.id) > 0 as proved, coalesce(bool_or(r.accepted), false) as accepted
    from unnest(p_items) as i(id)
    left join reported_purchases r on r.vault_item_id = i.id and r.state = 'added' and r.proves
    group by i.id
  ) m
  where v.id = m.id and (v.verified, v.reported) is distinct from (m.accepted, m.proved and not m.accepted);
$$;

-- Comme 0068, avec les deux mentions.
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
    perform purchase_marks(array[v_item]);
  end if;
  return v_state;
end;
$$;

-- Comme 0068 ; la pièce ajoutée ici n'est vue que du membre (friends_see =
-- false). Déjà ajoutée à la main : elle garde ses règles.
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
    insert into vault_items as v (user_id, product_match_id, title, image_url, category, friends_see)
      values (p_user_id, v_row.product_match_id, p_title, p_image_url, p_category, false)
      returning v.id into v_item;
  end if;
  update reported_purchases set state = 'added', vault_item_id = v_item where id = p_id;
  if v_row.proves then
    perform purchase_marks(array[v_item]);
  end if;
  vault_item_id := v_item;
  return next;
end;
$$;

-- La boutique a accepté ces ventes, même des semaines après. Rend combien ne
-- l'étaient pas encore. Refusée ou retournée avant : elle le reste.
create or replace function purchase_accept(p_network text, p_order_refs text[])
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_items uuid[];
  v_count integer;
begin
  with acceptes as (
    update reported_purchases p set accepted = true
      where p.network = p_network and p.order_ref = any (p_order_refs) and not p.accepted and p.state in ('ready', 'to_confirm', 'added')
        and exists (select 1 from reward_refs f where f.user_id = p.user_id)
      returning p.vault_item_id
  )
  select count(*), array_agg(vault_item_id) filter (where vault_item_id is not null) into v_count, v_items from acceptes;
  perform purchase_marks(coalesce(v_items, '{}'));
  return v_count;
end;
$$;

-- Comme 0068 : l'achat n'a pas tenu, sa mention s'en va (sauf si un autre achat
-- la prouve), la pièce reste.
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
  perform purchase_marks(coalesce(v_items, '{}'));
  return v_count;
end;
$$;

-- Les pièces dont l'achat a été signalé avant 0071 : pas encore accepté.
do $$
begin
  perform purchase_marks(array(select distinct vault_item_id from reported_purchases where vault_item_id is not null and state = 'added' and proves));
end;
$$;

-- La sonde du serveur.
create or replace function reported_purchases_version()
returns integer
language sql
immutable
set search_path = public
as $$ select 2; $$;

revoke all on function purchase_marks(uuid[]) from public, anon, authenticated;
revoke all on function purchase_accept(text, text[]) from public, anon, authenticated;
grant execute on function purchase_marks(uuid[]) to service_role;
grant execute on function purchase_accept(text, text[]) to service_role;

notify pgrst, 'reload schema';
