# Être prévenu quand quelque chose casse

Lot garde-fous (points 6 et 15 de la feuille de route V1). Le code envoie les
alertes ; **où les recevoir se règle chez Sentry et chez un service de
surveillance**, par le fondateur.

## Ce que le serveur envoie

Chaque alerte écrit une ligne `Alerte` dans le journal de Render et, si
`SENTRY_DSN` est réglé, un avertissement à Sentry avec le tag `alerte` :

| Tag `alerte` | Quand | Combien de fois |
| --- | --- | --- |
| `cle_refusee` | SerpApi refuse la clé du serveur : toutes les recherches échouent. Que faire : MISE-EN-LIGNE.md, « Carnet d'incidents » | dès le premier refus, puis une par heure au plus |
| `disjoncteur` | la recherche par image se met en pause (6 recherches mauvaises sur les 10 dernières) | une par heure au plus |
| `plafond_recherches` | plafond du jour ou du mois atteint : Spotter fermé à tous (`plafond` = `day` ou `month`) ; ou, abonnements allumés, les comptes gratuits arrêtés par la réserve des abonnés, 70 % du plafond atteints (`plafond` = `reserve_day` ou `reserve_month` : seuls les abonnés cherchent encore ; réglage `SUBSCRIBER_RESERVE_PERCENT`) ; ou un seul abonné arrêté jusqu'à minuit, au même seuil, après avoir pris à lui seul le tiers des appels du jour (`plafond` = `tiers_day` : un robot, ou `SERPAPI_DAILY_CAP` trop bas ; les autres abonnés cherchent encore) | une par jour (le jour), une par cycle (le mois), pour chacune |
| `seuil_recherches` | avertissement, avant la fermeture : le compteur du mois atteint 80 % du plafond (180 sur 225, `plafond` = `month`) ou celui du jour (20 sur 25, `plafond` = `day`) ; Spotter reste ouvert, rien n'est refusé. Seuil réglable par `SERPAPI_WARN_PERCENT` (entier de 50 à 99 ; une valeur invalide est ignorée, 80 retenu, avec un avertissement dans le journal). Mesuré sur les plafonds totaux, sans la réserve des abonnés | une par cycle (le mois), une par jour (le jour) |
| `plafond_ia` | 300 analyses de l'IA dans la journée | une par jour |
| `echecs_repetes` | 5 échecs en 15 minutes de l'IA (vidéo, voie C), de Google Shopping ou du service vidéo (`source` = `service_video` : service injoignable ou trop lent, bloqué par TikTok ou Instagram, secret différent des deux côtés, pour l'analyse des liens comme pour l'image du moment `POST /api/video-links/frame` ; pour couper l'analyse des liens : `VIDEO_LINK_ANALYSIS_ENABLED`, l'image du moment : `VIDEO_LINK_FRAME_ENABLED`) | une par heure au plus |
| `fichier_masque` | après 3 essais (un quart d'heure environ), le stockage refuse encore de déplacer une photo : masquée mais encore à son adresse publique (`etape` = `masquage`), rétablie mais pas revenue (`retour`), ou à effacer mais encore là (`effacement`). Le serveur recommence tout seul ; regarder Supabase → Storage | une par jour au plus, par étape |
| `abonnement_age` | un abonnement a été payé chez Apple par un membre qui n'a pas prouvé ses 18 ans (`age` = `inconnu` : ancienne app, ou achat fait depuis l'App Store ; `mineur` : il a déclaré une date de moins de 18 ans). L'achat est inscrit et la formule ouverte : jamais un paiement perdu. Que faire : voir « Abonnement sans âge vérifié » plus bas | une par jour au plus, par cas |
| `retrait_demande` | quelqu'un, avec ou sans compte, demande le retrait d'une image (`motif` = `intimate` : image intime montrée sans accord ; `pictured` : « je suis sur cette image » ; `copyright` : droit d'auteur). **48 heures pour retirer l'image et ses copies identiques.** Que faire : voir « Demande de retrait » plus bas | une par demande |
| `retrait_delai` | une demande de retrait attend toujours une réponse : il reste moins de 24 heures (`etape` = `24h`), moins de 6 heures (`6h`), ou le délai est passé (`depasse`) | une par étape et par demande |
| `signalement` | un nouveau signalement attend la modération | une par contenu signalé (les signalements suivants du même contenu se regroupent) |
| `masquage_auto` | un contenu signalé par 3 personnes différentes vient d'être masqué (ou une photo dès le premier signalement « inapproprié », si `MODERATION_HIDE_FIRST_REPORT` est allumé) | une par contenu |

Une alerte passée par la mémoire du serveur (toutes sauf `signalement` et
`masquage_auto`) n'est pas répétée pendant la période indiquée dans la
dernière colonne. Après un redémarrage (mise en veille de l'offre gratuite de
Render, déploiement), elle peut réapparaître dans le journal, une fois par
redémarrage ; dans Sentry, elle rejoint le même problème (même empreinte) : la
règle « nouveau problème » vous prévient au plus une fois par période de la
dernière colonne (heure, jour ou cycle). Un problème marqué résolu qui revient
ne vous prévient pas avec cette règle.

Jamais de compte, d'adresse ni de contenu : le type, et des valeurs comme
« post » ou « spam ». Rien sur la personne qui signale. Les deux dernières
lignes portent aussi le tag `moderation` (chantier 3) : une règle déjà créée
sur ce tag continue de marcher.

## Abonnement sans âge vérifié

L'alerte ne dit jamais qui : la requête suivante, dans Supabase → SQL Editor, donne
les abonnements en cours dont le membre n'est pas « majeur » (elle lit seulement) :

```sql
select a.user_id, t.age_status, a.product_id, a.started_at, a.ends_at
from apple_transactions a
left join tryon_profiles t on t.user_id = a.user_id
where a.ends_at > now() and a.revoked_at is null and a.user_id is not null
  and t.age_status is distinct from 'adult'
order by a.started_at desc;
```

`age_status` vide : l'âge sera demandé avant le prochain achat ; rien à faire.
`minor` : l'essayage est déjà fermé à ce membre. Seul Apple rembourse : le membre
(ou son parent) le demande sur reportaproblem.apple.com, et la formule s'arrête
toute seule quand Apple l'annonce au serveur.

## Demande de retrait

Sans la migration 0073, le formulaire répond qu'il n'est pas ouvert, et rien n'arrive.
Avec elle, les demandes se lisent sur `GET /api/admin/removals` (compte administrateur),
la plus urgente d'abord, avec les heures qui restent. Trois réponses, sur
`POST /api/admin/removals/:id/decision` :

- `{"decision":"remove","targetType":"post","targetId":"…"}` : masque ce contenu et
  **toutes les copies identiques** du fichier, chez tous les membres. `targetType` :
  `post`, `piece`, `message`, `collection`, ou `user` pour une photo de profil. Se
  relance sur une demande déjà close, s'il reste un autre contenu à retirer.
- `{"decision":"done"}` : l'image était déjà partie, ou retirée autrement.
- `{"decision":"refuse","answer":"…"}` : rien n'est retiré, et pourquoi. La personne lit
  cette phrase avec son numéro de suivi.

Le serveur n'écrit **aucun e-mail** : répondez à la personne depuis votre boîte. Une
copie recadrée, filtrée ou enregistrée à nouveau n'est pas « identique » : elle se
cherche à l'œil. Un an après la réponse, le nom, l'adresse et la description s'effacent
tout seuls ; le numéro, les dates et la décision restent.

## Essayage virtuel (éteint par défaut)

Ses alertes ne partent ni à Sentry ni par e-mail (aucun service d'e-mail n'est
branché) : chacune est enregistrée **une seule fois par période** dans la table
`tryon_alerts` de la base, et écrit une ligne d'avertissement
`Alerte de l'essayage virtuel` dans le journal de Render :

| Champ `alerte` | Quand | Combien de fois |
| --- | --- | --- |
| `essayage_budget_80` | la dépense FASHN du mois atteint 80 % du budget (`TRYON_ALERT_THRESHOLD`) | une par mois |
| `essayage_budget_100` | le budget du mois ne permet plus un essai de plus : les essais sont refusés jusqu'au mois suivant | une par mois |
| `essayage_low_credits` | le solde de crédits FASHN est sous `TRYON_MIN_FASHN_CREDITS` (ou épuisé) : les essais sont refusés | une par jour |

`pnpm --filter backend tryon:report` les liste avec la dépense du mois. Le jour
où un e-mail est branché, il part d'un seul endroit : `notifyTryonAlert`
(`src/lib/tryon/alerts.ts`).

## Comment elles vous arrivent aujourd'hui

- **Toujours** : une ligne `Alerte` dans le journal de Render (service
  `spotto-api`, onglet **Logs**). Personne n'est prévenu : il faut aller lire.
- **Par e-mail** : seulement si `SENTRY_DSN` est rempli sur Render **et** si la
  règle ci-dessous existe dans Sentry. C'est Sentry qui envoie l'e-mail ; le
  serveur n'en envoie aucun lui-même (aucun service d'e-mail n'est branché).
- **Avec une notification sur votre iPhone** : si, en plus, l'expéditeur de ces
  e-mails est un « VIP » dans l'app Mail (étapes 3 et 4 ci-dessous).

## À régler dans Sentry (une fois)

1. Sur Render, service `spotto-api`, vérifier que `SENTRY_ENVIRONMENT` vaut
   `production`.
2. Dans Sentry : **Alerts** → **Create Alert** → **Issues** →
   « A new issue is created », filtre « The event's tags match `alerte` is set »,
   action : vous prévenir **par e-mail**.
3. Recevoir un premier e-mail : dans l'écran de la règle, le bouton d'essai
   (« Send Test Notification », à vérifier). Rien n'arrive en quelques minutes :
   regardez dans les courriers indésirables.
4. Sur l'iPhone, dans l'app **Mail** (la boîte qui reçoit ces e-mails doit y
   être) : ouvrez cet e-mail, touchez le nom de l'expéditeur, puis **Ajouter aux
   VIP**. Ensuite, dans les réglages de l'iPhone, notifications de **Mail**,
   **VIP** : allumez les alertes et le son (les noms peuvent changer d'une version
   d'iOS à l'autre). Chaque alerte fait alors une notification, même si les autres
   e-mails sont silencieux.

⚠️ **N'installez pas d'application qui porte le nom de Sentry.** Au 30 décembre
2026, nous n'en avons trouvé aucune d'officielle pour téléphone. Et ne touchez
pas un lien dans un e-mail d'alerte inattendu : ouvrez Sentry vous-même, dans le
navigateur.

## La sonde extérieure

`https://spotto-api.onrender.com/health/deep` répond 200 quand le serveur et la
base répondent, 503 sinon. `/health` (sans la base) reste celle de Render.

Ne pas la faire interroger automatiquement toutes les quelques minutes tant
que le service est sur l'offre gratuite de Render : garder éveillé un service
gratuit par des appels automatiques y est considéré comme un abus. Ouvrez-la
à la main quand vous voulez vérifier (le premier appel peut prendre une
minute si le service dormait), ou, au plus, faites-la interroger rarement
(une ou deux fois par jour). Une surveillance fréquente (Sentry « Uptime »,
UptimeRobot) n'a sa place qu'avec une offre payante de Render.
