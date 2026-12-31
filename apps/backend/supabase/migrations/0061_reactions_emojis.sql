-- 0061 (lot « le petit + des réactions », 2026-12-28, build 16) : dans une
-- conversation, réagir à un message avec un autre émoji que les six
-- réactions, comme sur Instagram. Retour du fondateur sur le build 15 du 28
-- décembre 2026 (« je ne vois pas la possibilité de choisir d'autres smileys
-- […] avec le petit (+) »). Aucune donnée personnelle de plus : seulement
-- l'émoji choisi.
--
-- Retour en arrière (après avoir remis un serveur qui ne connaît pas 0061) :
--   alter table message_reactions drop constraint if exists message_reactions_emoji_check;
--   alter table message_reactions drop column if exists emoji;
-- Chaque émoji choisi avec le « + » redevient un cœur : l'émoji est perdu, la
-- réaction elle-même reste. Les six réactions (0060) ne changent pas.
--
-- Ce qu'elle ajoute :
-- 1. message_reactions.emoji : l'émoji choisi avec le « + », tel quel ; vide
--    pour les six réactions. `kind` (0060) ne change pas : à côté d'un émoji,
--    il vaut « heart », ce qu'en montrent un serveur ou une app plus anciens.
-- 2. La règle message_reactions_emoji_check : court (16 signes au plus),
--    jamais vide, sans lettre, chiffre, espace ni signe de page web. La liste
--    exacte est celle que partagent le serveur et l'app
--    (MESSAGE_REACTION_EMOJI_GROUPS, packages/shared-types) : elle peut
--    grandir sans nouvelle migration, et le serveur refuse tout le reste.
-- Toujours une seule réaction par membre et par message (clé primaire de
-- 0044) ; elle ne prévient personne : aucun déclencheur.
--
-- Facultative pour le serveur : sans elle, les six réactions fonctionnent
-- comme avant, un autre émoji répond « indisponible », et l'app ne montre pas
-- le « + » (sonde du schéma, lib/messaging.ts). Un serveur plus ancien
-- fonctionne aussi sur une base qui l'a (il ne lit pas la colonne). À
-- appliquer à la main par le fondateur, APRÈS 0060 (vérifié ci-dessous),
-- d'abord sur spotto-dev-2 (migrer-dev), puis sur spotto-prod. Rejouable sans
-- effet (if not exists ; la règle est retirée puis remise) ; ne supprime ni
-- ne modifie aucune donnée.
-- Aucune règle d'accès public : seul le serveur, avec sa clé secrète, lit et
-- écrit cette table (RLS active, aucune politique, comme 0044 l'a laissée).

do $$
begin
  if to_regclass('public.message_reactions') is null or not exists (
    select 1 from information_schema.columns where table_schema = 'public' and table_name = 'message_reactions' and column_name = 'kind'
  ) then
    raise exception '0061 demande la migration 0060 (les six réactions aux messages) : appliquez-la d''abord.';
  end if;
end;
$$;

-- ---- L'émoji choisi avec le « + » ----
alter table message_reactions add column if not exists emoji text;

-- ---- Un émoji, jamais un texte ----
alter table message_reactions drop constraint if exists message_reactions_emoji_check;
alter table message_reactions add constraint message_reactions_emoji_check
  check (emoji is null or (char_length(emoji) between 1 and 16 and emoji !~ '[A-Za-z0-9<>&[:space:]]'));

notify pgrst, 'reload schema';
