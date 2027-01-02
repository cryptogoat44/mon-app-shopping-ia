-- Affiliation : quelles boutiques rejoindre en premier ? Lecture seule, à coller
-- dans Supabase (SQL Editor). Rien n'est écrit, aucun nom de membre n'est lu.
--
-- Une ligne par site, les 60 premiers, sur les 90 derniers jours :
--   site : l'adresse de la boutique, sans « www. » ;
--   propositions : combien de fois elle est sortie dans une recherche ;
--   ouvertures : combien de fois un membre est allé la voir. Depuis le
--     30 décembre 2026, un clic n'est gardé qu'avec l'accord du membre et pour
--     une boutique qui a déjà un programme : ailleurs, ce nombre baisse puis
--     reste à 0. Se fier aux deux autres ;
--   envies : combien de fois une de ses pièces est gardée en ce moment.
-- Les premières lignes sont celles dont un programme rapporterait le plus.
-- Les liens Google (offre ouverte par Google, sans adresse de boutique) sont ôtés.
with propositions as (
  select id, regexp_replace(lower(substring(merchant_url from '^https?://([^/:?#]+)')), '^www\.', '') as site
    from product_matches where created_at > now() - interval '90 days'
), ouvertures as (
  select p.site, count(*) as n
    from affiliate_clicks c
    join affiliate_links l on l.id = c.affiliate_link_id
    join propositions p on p.id = l.product_match_id
   where c.clicked_at > now() - interval '90 days'
   group by 1
), envies as (
  select regexp_replace(lower(substring(merchant_url from '^https?://([^/:?#]+)')), '^www\.', '') as site, count(*) as n
    from wishlist_items where merchant_url is not null group by 1
)
select p.site, count(*) as propositions, coalesce(max(o.n), 0) as ouvertures, coalesce(max(e.n), 0) as envies
  from propositions p
  left join ouvertures o on o.site = p.site
  left join envies e on e.site = p.site
 where p.site is not null and p.site !~ '(^|\.)google\.[a-z.]+$'
 group by p.site
 order by envies desc, propositions desc, ouvertures desc, p.site
 limit 60;
