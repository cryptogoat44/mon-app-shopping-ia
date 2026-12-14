-- 0060 (lot « réactions aux messages », 2026-12-14, build 11) : dans une
-- conversation, réagir à un message avec un émoji, comme sur Instagram, et
-- plus seulement l'aimer (❤️). Décision du fondateur du 14 décembre 2026,
-- après la demande d'une personne qui teste l'app (« on ne peut pas react
-- aux msg »). Aucune donnée personnelle de plus : seulement laquelle des six
-- réactions.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0060) :
--   alter table message_reactions drop constraint if exists message_reactions_kind_check;
--   alter table message_reactions drop column if exists kind;
-- Chaque réaction redevient un « j'aime » (❤️) : la réaction choisie est
-- perdue, la réaction elle-même reste (et l'autre membre la voit toujours).
--
-- Ce qu'elle ajoute :
-- 1. message_reactions.kind : la réaction, une clé parmi six (heart, laugh,
--    wow, sad, angry, thumbs), jamais l'émoji lui-même (l'app choisit le
--    dessin). « heart » par défaut : chaque « j'aime » déjà donné (0044) en
--    est un, et une app plus ancienne, qui n'envoie pas de réaction, aime
--    toujours avec un cœur.
-- 2. La règle message_reactions_kind_check : aucune autre clé n'entre dans la
--    base (le serveur vérifie aussi la liste, partagée avec l'app :
--    MESSAGE_REACTION_KINDS, packages/shared-types).
-- Toujours une seule réaction par membre et par message : la clé primaire de
-- 0044 (message_id, user_id) le garantit déjà ; en choisir une autre la
-- remplace (le serveur réécrit la ligne). Comme les « j'aime », une réaction
-- part avec le message, la conversation ou le compte, et ne prévient
-- personne (ni « non lu », ni aperçu, ni notification) : aucun déclencheur.
--
-- Facultative pour le serveur : sans elle, chacun peut toujours aimer un
-- message (❤️), une autre réaction répond « indisponible », et l'app ne
-- propose que « Aimer » (sonde du schéma, lib/messaging.ts). Un serveur plus
-- ancien fonctionne aussi sur une base qui l'a (il ne lit pas la colonne, et
-- montre un cœur pour toute réaction). À appliquer à la main par le
-- fondateur, APRÈS 0044 (vérifié ci-dessous), d'abord sur spotto-dev-2
-- (migrer-dev), puis sur spotto-prod. Rejouable sans effet (if not exists ;
-- la règle est retirée puis remise) ; ne supprime aucune donnée, et les
-- « j'aime » déjà là deviennent des cœurs, ce qu'ils étaient.
-- Aucune règle d'accès public : seul le serveur, avec sa clé secrète, lit et
-- écrit cette table (RLS active, aucune politique, comme 0044 l'a laissée).

do $$
begin
  if to_regclass('public.message_reactions') is null then
    raise exception '0060 demande la migration 0044 (« j''aime » des messages) : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- La réaction ----
alter table message_reactions add column if not exists kind text not null default 'heart';

-- ---- Six réactions, aucune autre ----
alter table message_reactions drop constraint if exists message_reactions_kind_check;
alter table message_reactions add constraint message_reactions_kind_check
  check (kind in ('heart', 'laugh', 'wow', 'sad', 'angry', 'thumbs'));

notify pgrst, 'reload schema';
