# Statistiques d'usage : mode d'emploi

Ce document explique, sans jargon, ce que Spotto mesure du parcours d'une
recherche, et comment le lire dans PostHog. Il sert à savoir **où les membres
abandonnent** et **combien de temps ils attendent** à chaque étape, pour
décider où rendre l'app plus fluide.

## En deux mots

- Les statistiques partent chez **PostHog, hébergé dans l'Union européenne**
  (Francfort). Même code pour l'app iPhone et pour le site.
- **Rien n'est mesuré sans l'accord « statistiques d'usage »** du membre
  (case facultative, décochée par défaut ; retrait possible à tout moment
  dans Réglages → Vos données). Les chiffres ne parlent donc que des membres
  qui ont accepté.
- Chaque événement porte seulement des **choix dans une liste fermée**, des
  **nombres** et des **oui/non**. Jamais un lien, un texte tapé, un nom ou
  une adresse de boutique, ni l'identifiant d'une recherche ou d'une pièce.
- Chaque événement porte aussi deux renseignements ajoutés par l'app :
  `environment` (`production` pour la vraie app, `development` pour les
  essais) et `platform` (l'appareil : `ios` pour l'app iPhone, `web` pour le
  site).

## ⚠️ À vérifier avant de lire les chiffres

- **La clé PostHog doit être réglée à la construction**, sinon rien n'est
  mesuré, sans aucun message d'erreur :
  - pour le **site** : la variable `EXPO_PUBLIC_POSTHOG_KEY` du service
    **mon-app-shopping-ia-web** chez Render (le site, pas spotto-api), puis
    un déploiement **en vidant le cache**, sinon l'ancienne valeur peut
    rester ;
  - pour l'**app iPhone** : la même variable dans les variables
    d'environnement d'EAS, pour « preview » et « production »
    (voir `apps/mobile/BUILD-IPHONE.md`).
- **Les menus de PostHog changent souvent.** Les chemins donnés ci-dessous
  (en anglais, comme l'écran de PostHog) peuvent avoir bougé ou changé de
  nom : cherchez le mot le plus proche.
- Filtrez toujours sur **`environment` = `production`**, pour ne pas mélanger
  les essais avec les vrais membres.

## Le parcours, étape par étape

Dans l'ordre où un membre les vit. Les noms en `police fixe` sont ceux que
vous verrez dans PostHog.

### 1. Ouvrir l'app

- **`app_opened`** : l'app est ouverte. `context` = `launch` (lancement) ou
  `resume` (retour dans l'app après 30 minutes au moins).
- **`server_first_response`** (nouveau) : une fois par ouverture comptée, le
  temps de la **première réponse du serveur**. `wait_ms` = l'attente en
  millisecondes, `context` = `launch` ou `resume`, `ok` = oui si le serveur a
  bien répondu, non en cas d'échec (réseau, erreur) ou quand **l'app a cessé
  d'attendre** (par exemple au bout de 15 secondes pour le profil, ou de 10
  secondes pour relire une recherche au retour dans l'app) : `wait_ms` est
  alors la durée de cette attente, et le membre a attendu plus longtemps.
  Il montre combien de membres tombent sur le **serveur endormi** (offre
  gratuite de Render : jusqu'à environ une minute au réveil). Une requête
  annulée par le membre (« Annuler », écran quitté) ne compte pas.

### 2. Commencer une recherche

- **`journey_started`** (nouveau) : le parcours commence, une fois, dès que
  l'app accepte ce que le membre lui donne (lien reconnu, fichier lisible),
  avant toute analyse. Une entrée refusée (lien invalide, vidéo trop longue)
  ne l'envoie pas : les événements de refus d'avant restent la mesure
  (`video_rejected`, aide « capture d'écran d'abord »).
  - `entry` = d'où vient le parcours :

    | Valeur | Ce que le membre a fait |
    | --- | --- |
    | `link_paste` | collé (ou tapé) un lien TikTok ou Instagram dans le Spotter |
    | `link_share` | partagé un lien depuis TikTok ou Instagram (feuille de partage de l'iPhone) |
    | `link_kept` | rouvert une publication gardée dans « Mes vidéos » (rangée de l'accueil, ou « Une autre pièce de cette vidéo » sous les résultats ; app iPhone, build 7) |
    | `video_library` | choisi une vidéo dans sa photothèque (app iPhone) |
    | `video_file` | choisi un fichier vidéo (site) |
    | `video_latest` | lancé la dernière vidéo de sa galerie, proposée sur l'accueil (app iPhone) |
    | `video_share` | partagé une vidéo vers Spotto (feuille de partage) |
    | `photo_library` | choisi une photo ou une capture dans sa photothèque (app iPhone) |
    | `photo_file` | choisi une image (site) |
    | `photo_drop` | glissé-déposé ou collé une image sur la page (site) |
    | `photo_camera` | pris une photo avec l'appareil photo (app iPhone) |
    | `photo_share` | partagé une capture ou une photo vers Spotto (feuille de partage) |
    | `photo_visual_search` | envoyé une capture depuis la recherche d'image de l'iPhone |
    | `photo_kept` | touché « Retrouver cette pièce » : la photo d'une pièce gardée dont l'annonce n'est plus en ligne |

    Astuce : toutes les valeurs commencent par `link`, `video` ou `photo`.
    Dans PostHog, le filtre « `entry` contient `link` » prend donc tous les
    liens d'un coup.
  - `link_platform` = `tiktok`, `instagram`, ou `none` quand il n'y a pas de
    lien (vidéo ou photo).

### 3a. Depuis un lien TikTok ou Instagram

- **`player_opened`** : l'écran « vidéo partagée » s'ouvre. `link_platform`
  (nouveau) = `tiktok` ou `instagram`, comme dans tous les événements du
  lecteur (`player_…`) et de l'analyse d'un lien (`video_link_ai_…`).
- **`video_link_ai_started`** puis **`video_link_ai_result`** : l'IA cherche
  la pièce dans la vidéo. `outcome` = `found` (trouvée), `not_found`,
  `failed` ou `cancelled` (le membre a annulé). `reason` = la cause d'un
  échec. `wait_ms` (nouveau) = l'attente, du départ à l'issue (annulation
  comprise : le temps avant d'abandonner). `link_platform` (nouveau) =
  `tiktok` ou `instagram`.
- **Plan B** : quand la vidéo est privée, supprimée ou refusée par TikTok ou
  Instagram, l'app ne montre qu'un bouton, « Faire une capture d'écran ».
  - **Plan B montré** = `video_link_ai_result` avec `reason` = `private`
    (vidéo privée ou supprimée) ou `refused` (refusée par la plateforme).
    Pas d'événement à part : il ferait double emploi.
  - **`plan_b_screenshot_chosen`** (nouveau) : le membre a touché « Faire une
    capture d'écran ». `cause` = `private_or_removed` ou `refused` ;
    `link_platform` = `tiktok` ou `instagram`.
  - La capture ajoutée ensuite commence un **nouveau parcours**
    (`journey_started` avec une entrée `photo_…`).
- **`video_link_ai_moment_chosen`** : le membre a choisi un moment de la vidéo
  pour lancer la recherche.
- **`mode`** (nouveau, lot « propositions ») sur `video_link_ai_started`,
  `video_link_ai_result` et `video_link_ai_moment_chosen` : `words` quand le
  membre a écrit ce qu'il cherche, `pieces` quand il a touché « Voir les
  propositions de l'IA ». En mode `pieces`, `moments_count` compte les pièces
  proposées (une image chacune) et `rank` désigne la pièce lancée (1 = la
  première, déjà choisie). Une valeur absente vient des versions d'avant :
  elle veut dire `words`. Détail plus bas, « Les propositions de l'IA ».
- **La vidéo d'abord** (retours du build 2, app iPhone) : quand le lecteur
  officiel peut s'ouvrir, l'écran montre d'abord l'accord puis le lecteur,
  même analyse allumée.
  - **`player_unavailable`** : le lecteur n'a pas pu s'ouvrir, a échoué ou a
    été refusé (`reason`). `next` (nouveau) = ce qui suit : `ai` (la
    recherche automatique prend le relais) ou `screenshot` (l'écran de
    secours « Spottez cette vidéo »). Absent : une version d'avant.
    Analyse allumée mais déjà en échec pour ce lien (par exemple la limite
    du jour) : `screenshot`, car l'app montre alors l'écran de secours.
  - **`player_to_ai`** (nouveau) : le membre a touché « Trouver la pièce
    automatiquement » sous le lecteur. `from` = `player` ; `link_platform`
    = `tiktok` ou `instagram`. Jamais le lien, la vidéo ni l'image.
- **L'image du moment** (retours du build 3, app iPhone) : « Spotter ce
  moment » demande l'image nette du moment à notre serveur (TikTok, quand le
  serveur le permet) ; sinon, ou en cas d'échec, l'app prend un instantané de
  l'écran, refusé s'il est noir, blanc ou flou.
  - **`player_spot`** : `image_source` (nouveau) = `server` (l'image rendue
    par notre serveur) ou `snapshot` (l'instantané de l'écran). Absent : une
    version d'avant (toujours l'instantané).
  - **`player_unavailable`** : `reason` peut valoir `snapshot_blurry`
    (nouveau) : l'instantané était flou et le serveur n'a pas donné l'image.
  - **`player_frame_failed`** (nouveau) : l'image n'est pas venue du serveur
    (l'instantané prend le relais). `reason` = un code du service vidéo
    (`video_unavailable`, `video_private`, `video_too_long`, `video_busy`,
    `video_timeout`), `invalid_link`, `invalid_moment`, `rate_limited`
    (plafond horaire), `server` (autre erreur du serveur), `timeout` (plus de
    30 s), `network` (réseau), `disabled` (interrupteur coupé) ou `invalid`
    (réponse refusée par l'app) ; `link_platform` = `tiktok`. Pas de
    `platform`. Jamais le lien ni le moment.
  - Rien n'est mesuré sur la barre de lecture elle-même (ni glissé, ni son),
    sauf `adjusted` ci-dessous.
- **Le lecteur « une seule voie »** (retours du build 4, lot 4b, app iPhone) :
  la vidéo TikTok s'ouvre en pause, la grande barre et les pas « ‹ » « › »
  servent à viser, « Spotter ce moment » fige l'instant.
  - **`player_spot`** : `adjusted` (nouveau) = comment le membre a visé avant
    de spotter : `drag` (la barre), `step` (les pas « ‹ » « › »), `both` (les
    deux) ou `none` (ni l'un ni l'autre). Absent : une version d'avant. Jamais
    le temps de la vidéo.
  - **`player_prime`** (nouveau) : la vidéo ouverte en pause. `result` =
    `ready` (arrêtée sur sa première image), `timeout` (pas prête en 4 s : le
    voile se lève sur le lecteur tel quel) ou `autoplay_refused` (TikTok
    refuse la lecture automatique : le membre doit toucher la vidéo) ;
    `link_platform` = `tiktok`. Pas de `platform`.
  - **`player_moment`** (nouveau) : après « Spotter ce moment ». `action` =
    `cancel` (« Annuler »), `use_screen` (« Continuer avec l'image de
    l'écran », après 10 s d'attente) ou `blurry` (image floue : le membre
    reste sur le lecteur) ; `link_platform`. Pas de `platform`, jamais le
    temps de la vidéo.
  - `player_to_ai` n'est plus envoyé (« Trouver la pièce automatiquement »
    n'est plus proposé) ; il reste au catalogue pour les builds d'avant.
  - **`player_ig_video`** (nouveau, lot 4c « Instagram comme TikTok ») :
    `result` = `adopted` (la vidéo Instagram seule, avec nos commandes),
    `not_found` (pas de vidéo trouvée dans la page d'Instagram en 6 s),
    `not_adopted` (vidéo trouvée mais pas prise en main en 1,5 s) ou `lost`
    (vidéo disparue de la page, ou vue web arrêtée) — ces trois-là rendent la
    carte d'Instagram figée ; `link_platform` = `instagram`. Pas de
    `platform`, jamais l'adresse, le temps ni le nom du compte. À regarder
    après les essais : la part de `adopted` dit si le lecteur Instagram marche.
- **Le lecteur Instagram sans impasse** (retours du build 5, app iPhone) :
  - **`player_ig_video`** : `result` peut valoir `no_video` (nouveau) : la
    page d'Instagram ne contient aucune vidéo (« Regarder sur Instagram »,
    lecture réservée à son application) ; l'écran de secours le dit tout de
    suite, sans la carte figée.
  - **`player_unavailable`** : `reason` peut valoir `embed_not_playable`
    (nouveau : la même vidéo absente), `embed_refused` (Instagram refuse
    d'afficher la publication : compte privé, vidéo retirée, partage
    désactivé) ou `embed_busy` (Instagram ne répond pas pour le moment :
    « Réessayer » est proposé).
  - **`player_fallback`** : `choice` peut valoir `retry` (nouveau) : le
    membre a touché « Réessayer ».
  - **`player_moment`** : `action` peut valoir `frame_failed` (nouveau) :
    aucune image n'a pu être prise au premier essai, le membre reste sur le
    lecteur (au deuxième échec de suite : `player_unavailable` avec
    `snapshot_failed`, comme avant).
- **La pellicule** (retours du build 5, interrupteur du serveur
  `VIDEO_LINK_FILMSTRIP_ENABLED`, coupé par défaut ; app iPhone, Instagram) :
  quand le lecteur ne peut pas lire, des images fixes de la vidéo, tirées par
  notre serveur, défilent sous la barre.
  - **`player_unavailable`** : `next` peut valoir `filmstrip` (nouveau) : la
    pellicule prend le relais.
  - **`player_filmstrip`** (nouveau) : `result` = `shown` (les images sont
    arrivées) ou `failed` (pas d'images : l'écran « Spottez cette vidéo »
    suit) ; `link_platform` = `instagram`. Pas de `platform`, jamais
    l'adresse, un instant ni une image. La part de `shown` dit si Instagram
    laisse passer notre serveur.
  - **`player_spot`** : `image_source` peut valoir `filmstrip` (nouveau) :
    l'image choisie dans la pellicule.

### 3b. Depuis une vidéo du téléphone

- **`video_imported`** (ou **`video_rejected`** si elle est refusée).
- **`video_ai_frames_sent`** puis **`video_ai_result`** : l'IA cherche la
  pièce dans la vidéo. `wait_ms` (nouveau) = l'attente, du départ de
  l'analyse (images tirées sur le téléphone comprises) à son issue.
- **`video_ai_moment_tried`**, **`video_frame_chosen`** : un moment essayé,
  ou une image choisie à la main.

### 4. La recherche et ses résultats

- **`spot_started`** : la recherche est préparée (gratuit), au moment de
  « Lancer », juste avant `spot_launched`. Inchangé.
- **`spot_launched`** : la recherche part (bouton « Lancer », ou lancement
  automatique). `category_sent` (nouveau, build 9) = oui quand une catégorie
  de la liste fermée (« sac », « robe »…), déduite sur le téléphone des mots
  qu'iOS joint à une capture, est partie avec l'image ; non sinon. Jamais la
  catégorie elle-même. Toujours non tant que l'interrupteur de l'app
  (`CAPTURE_CATEGORY_SENT`) est éteint.
- **`spot_completed`** : envoyé quand la recherche « dans d'autres
  boutiques » est finie, jusqu'à 40 secondes après l'affichage des résultats
  (tout de suite quand elle arrive avec eux ou n'a pas lieu). Les résultats,
  eux, sont déjà à l'écran et cliquables : le membre a souvent ouvert une
  boutique ou gardé une pièce avant. Une recherche retrouvée après une
  réponse perdue (réseau coupé, retour sur TikTok) ne l'envoie pas. Il part
  seulement sous le compte qui a lancé la recherche, s'il avait donné son
  accord à ce moment-là : jamais sous un autre compte connecté entre-temps.
  `outcome` = `results` (des résultats), `none` ou `failed`. Nouveaux :
  `wait_ms` = l'attente, du lancement aux premiers résultats (même si
  l'événement part plus tard) ; `shops_wait_ms` = l'attente, du lancement à
  la fin de la recherche « dans d'autres boutiques » (absente quand l'app n'a
  pas reçu cette fin ; égale à `wait_ms` quand cette recherche n'a pas eu
  lieu : aucun résultat, ou IA coupée, `complement` = `skipped`).
- **`text_search_launched`** puis **`text_search_completed`** : « Que
  cherchez-vous ? ». `outcome` = `shown` (des résultats), `empty` (aucun),
  `shopping_failed` (la recherche en ligne a échoué) ou `failed` (panne du
  réseau ou du serveur, souvent immédiate sans réseau). `wait_ms` (nouveau)
  = l'attente jusqu'à l'issue.
- **`result_view_changed`** : le tri ou un filtre de l'écran Résultat a
  changé. `sort` = le tri choisi, `with_price_only` = « Avec prix seulement »
  allumé ou non, `change` = ce qui a changé : `sort` (le tri), `filter`
  (« Avec prix seulement », inchangé) ou, nouveau, `stock_filter` (« En stock
  seulement »). Nouveau aussi : `in_stock_only` = « En stock seulement »
  allumé ou non (absent dans les versions d'avant). Ce filtre n'est proposé
  que si une offre de l'écran dit son stock : il est donc rare au début.
- **`verdict_shown`** (nouveau) : la phrase de tête de l'écran Résultat
  (le verdict) est montrée. `level` = `identified` (« Pièce identifiée,
  d'après les titres des boutiques »), `close` (« Pièce probablement
  trouvée ») ou `lookalikes` (« Pas de pièce exacte trouvée »). Une fois par
  résultat affiché, et de nouveau si le niveau change quand les boutiques
  arrivent quelques secondes plus tard. Absent quand le serveur ne sait pas
  (migration 0055 pas encore appliquée, boutiques en échec) : il sera donc
  rare tant que 0055 n'est pas en production. Jamais la pièce, la marque,
  une boutique, un prix ni le nombre de boutiques.
  **Comment le lire.** Clics vers une boutique selon le niveau : dans
  PostHog, un entonnoir `verdict_shown` → `merchant_link_opened` (avec
  `context` = `result`), découpé par `level` (« Breakdown » sur `level` de la
  première étape) : la part des personnes qui ouvrent une boutique après
  chaque niveau. On attend plus de clics après `identified` qu'après
  `lookalikes`. Signalements « Ce n'est pas la bonne pièce » : ils ne
  passent pas par PostHog (ils sont dans la base, table `match_feedback`,
  raison `wrong_item`). Pour les lire selon le niveau, comptez-les sur les
  offres des boutiques dont le titre nommait la marque et le modèle
  (`product_matches.title_tier` = 0) et sur les autres : beaucoup de
  signalements sur les premières voudraient dire que « Pièce identifiée »
  se trompe, et qu'il faut durcir la règle avant tout le reste.

### 5. La boutique

- **`merchant_link_opened`** : le membre ouvre une boutique. Nouveau sur
  l'écran Résultat : `mark` = la mention de l'offre —
  `official_shop` (« Boutique officielle de la marque »), `known_shop`
  (« Boutique connue »), `unusual_price` (« Prix inhabituellement bas ») ou
  `none` (aucune mention). Pas de `mark` ailleurs (Envies, Vault,
  publications…), ni sur les cartes « Pièces déjà repérées » de l'écran
  « vidéo partagée », ni depuis les versions de l'app d'avant ce lot. Pour
  savoir si les boutiques officielles sont davantage choisies : répartition
  de `merchant_link_opened` par `mark`, avec `context` = `result` ou
  `similar` **et le filtre `mark` is set** (« est renseignée »). Sans ce
  filtre, une case vide (« None » ou « (empty) ») s'ajoute à côté de `none` :
  ce sont les clics sans mention connue, à ne pas compter avec « aucune
  mention ».

### 6. Enregistrer

- **`wishlist_item_added`** : « Garder » sur l'écran Résultat (la pièce va
  dans les Envies).
- **`vault_item_added`** : une pièce entre dans le Vault. `source` =
  `spotter` pour « Je l'ai achetée » (sur l'écran Résultat ou sur une
  envie), `photo` pour une pièce ajoutée à la main dans le Vault. Rien quand
  la pièce y était déjà.

Ces deux gestes de l'écran Résultat étaient déjà comptés : rien n'a été
ajouté.

### Le guide de la première recherche

- **`first_search_guide`** (nouveau) : `action` = `shown` (le guide s'affiche,
  une seule fois par appareil), `skipped` (« Passer ») ou `finished` (la
  dernière étape, « C'est parti », qui ferme le guide — lot « simplicité » ;
  avant le build 5, elle ouvrait le choix d'une photo). `step` = l'étape (1, 2 ou
  3) où le membre passe ou termine.

## Créer les deux entonnoirs dans PostHog

Un entonnoir montre, étape après étape, combien de membres continuent et où
ils s'arrêtent.

1. Dans PostHog : **Product analytics** → **New insight** → **Funnels**.
2. Ajoutez les étapes dans l'ordre (**Add step**), avec un filtre sur une
   étape par son petit entonnoir (**+ filter**).
3. Réglages :
   - **Aggregating by** : **Unique users** (par personne) ;
   - **Conversion window limit** : **1 hour** (une heure) ;
   - filtre de l'ensemble : `environment` = `production`.

**Entonnoir « depuis un lien de vidéo »**

1. `journey_started` avec `entry` contient `link`
2. `video_link_ai_result` avec `outcome` = `found`
3. `spot_launched`
4. `merchant_link_opened`
5. `wishlist_item_added`

L'étape 2 ne compte que le chemin de l'**analyse par l'IA**, et seulement
quand cette analyse est allumée sur le serveur (réglage
`VIDEO_LINK_ANALYSIS_ENABLED` chez Render, coupé par défaut : coupée,
personne ne passe l'étape 2). Les membres qui continuent autrement
s'arrêtent à l'étape 1 dans cet entonnoir : « Spotter ce moment » dans le
lecteur officiel (`player_spot`, app iPhone) ou une capture d'écran. Pour
les voir, faites aussi l'entonnoir **sans l'IA** :

1. `journey_started` avec `entry` contient `link`
2. `spot_launched`
3. `merchant_link_opened`
4. `wishlist_item_added`

Et lisez la réussite de l'IA à part : **Trends** sur `video_link_ai_result`,
**Breakdown** par `outcome`. Une boutique ouverte depuis « Pièces déjà
repérées », sous la vidéo, saute la recherche (pas de `spot_launched`) : elle
n'avance dans aucun de ces entonnoirs.

**Entonnoir « depuis une photo »**

1. `journey_started` avec `entry` contient `photo`
2. `spot_launched`
3. `merchant_link_opened`
4. `wishlist_item_added`

**Pourquoi `spot_completed` n'est dans aucun entonnoir** : il part quand la
recherche « dans d'autres boutiques » est finie, souvent après le clic vers
une boutique ou « Garder », car les résultats sont déjà à l'écran. Un
entonnoir compte les étapes dans l'ordre : il compterait ces membres, les
plus rapides, comme arrêtés. Lisez « avec résultats » à part : **Trends** sur
`spot_completed`, **Breakdown** par `outcome`.

Pour comparer, utilisez **Breakdown** (répartition) : par `link_platform`
(TikTok ou Instagram) pour le premier, par `entry` pour le second, ou par
`platform` pour comparer l'app iPhone (`ios`) et le site (`web`). Le même
modèle marche pour les vidéos du téléphone (`entry` contient `video`, puis
`video_ai_result` avec `outcome` = `found`), avec la même limite : une image
choisie à la main (`video_frame_chosen`) ne passe pas par
`video_ai_result` ; faites aussi l'entonnoir sans cette étape.

## Les propositions de l'IA (lien vidéo) : `mode`

Lot « propositions » : sur l'écran d'un lien TikTok ou Instagram, le membre
peut toucher « Voir les propositions de l'IA » au lieu d'écrire. Visible
seulement si le réglage `VIDEO_PIECES_ENABLED` est allumé chez Render (coupé
par défaut) **et** l'analyse des liens aussi. Les trois événements de
l'analyse d'un lien disent alors `mode` = `pieces`.

- **L'entonnoir « depuis un lien de vidéo »** (plus haut) reste valable dans
  les deux modes : son étape 2 compte aussi les propositions reçues.
- **Comparer les deux modes** : **Breakdown** par `mode` sur
  `video_link_ai_result` (avec `outcome` = `found`), ou sur
  `video_link_ai_moment_chosen`.
- **« Aucune pièce proposée »** : `video_link_ai_result` avec `mode` =
  `pieces` et `outcome` = `not_found`. Pas d'événement à part.
- **Quelle pièce est lancée** : `rank` de `video_link_ai_moment_chosen` avec
  `mode` = `pieces` (1 = la première, déjà choisie à l'écran).

**Entonnoir « essais manqués »** : la pièce cherchée n'était pas dans les
propositions, et le membre l'a décrite ensuite (une seconde analyse par
l'IA). Mêmes réglages que les entonnoirs plus haut (**Unique users**,
**1 hour**, `environment` = `production`) :

1. `video_link_ai_result` avec `mode` = `pieces` et `outcome` = `found`
2. `video_link_ai_started` avec `mode` = `words`

La part qui passe l'étape 2 = la part des essais manqués. Chacun coûte une
analyse de plus (deux sur les 10 du jour du membre). Un membre qui revient au
champ sans rien relancer s'arrête à l'étape 1.

Jamais un nom proposé ni le texte du champ : seulement `words` ou `pieces`.

## Lire les temps d'attente

Les temps sont en **millisecondes**, arrondis à 100 ms : `12300` veut dire
**12,3 secondes**. Au-delà de 10 minutes, la valeur reste à `600000`.

1. **New insight** → **Trends**, événement `spot_completed` (ou
   `text_search_completed`, `video_link_ai_result`, `video_ai_result`).
2. Filtrez sur l'issue, pour ne pas mélanger les vraies attentes avec les
   annulations, les échecs rapides (vidéo privée…) et les recherches sans
   résultat :
   - `spot_completed` : `outcome` = `results` ; pour `shops_wait_ms`, en
     plus `complement` **is not** `skipped` (IA coupée : aucune recherche
     dans d'autres boutiques, la valeur vaut alors `wait_ms`) ;
   - `text_search_completed` : `outcome` = `shown` ;
   - `video_link_ai_result` et `video_ai_result` : `outcome` = `found`.
3. À la place de **Total count**, choisissez **Property value** → `wait_ms`
   (ou `shops_wait_ms`), puis **Median** (médiane), puis ajoutez la même
   série avec **90th percentile** (90e centile).
4. Lecture :
   - la **médiane** : la moitié des membres attendent moins que ce temps ;
   - le **90e centile** : 9 membres sur 10 attendent moins ; le dixième,
     celui qui attend le plus, attend davantage. C'est souvent là que des
     membres abandonnent.

## Le chronomètre du serveur : `search_chrono` (build 9)

Pour chaque recherche, le serveur chronomètre chaque étape (ce que dit la
ligne « Chrono recherche » de son journal, que vous n'avez pas à lire).
L'app reçoit ces durées et les envoie en **un seul** événement
`search_chrono` par recherche, au même moment que `spot_completed`.

- Une propriété par étape, en millisecondes arrondies à 100 ms : par
  exemple `lens_ms` (Google Lens), `launch_ms` (tout le lancement, de
  l'arrivée de la photo à la réponse), `shops_ms` (la recherche dans
  d'autres boutiques), `shops_ready_ms` (de la réponse du lancement aux
  boutiques prêtes). Une étape qui n'a pas eu lieu (Lens servi par le
  cache…) est absente.
- `lens_from` (`call` ou `cache`), `lens` (l'issue de Lens), `shops_mode`
  (où les boutiques ont été cherchées : `launch`, `app` ou `early`) et
  `shops` (leur issue ; `pending` : leurs durées ne sont pas revenues,
  seulement celles du lancement).

Pour une médiane : **New insight** → **Trends**, événement `search_chrono`,
**Property value** → l'étape (par exemple `lens_ms`), puis **Median**, et
la même série en **90th percentile**. Pour comparer des recherches qui ont
trouvé quelque chose, filtrez sur `lens` = `found` ; pour les étapes des
boutiques, ventilez par `shops_mode`.

## Le serveur endormi : `server_first_response`

À partir de **9 secondes**, le serveur dormait presque sûrement.

1. **New insight** → **Trends**.
2. Série A : `server_first_response`, **Total count**.
3. Série B : `server_first_response` avec le filtre `wait_ms` **greater
   than** `8900` (c'est-à-dire 9 secondes ou plus, puisque les temps sont
   arrondis à 100 ms : ainsi une relecture abandonnée au bout de 10 secondes
   entre aussi, même mesurée un peu sous `10000`, sauf si l'app a d'abord dû
   renouveler la connexion du membre pendant plus d'environ 1 seconde : voir
   plus bas).
4. **Formula** : `B / A * 100` = la part (en %) des ouvertures qui sont
   tombées sur le serveur endormi.

Répartition utile : par `context` (lancement ou retour dans l'app). La part
de `ok` = non montre les ouvertures où le serveur n'a pas répondu à temps :
erreur, panne du réseau, ou l'app qui a cessé d'attendre (15 secondes pour
le profil ; 10 secondes pour relire une recherche au retour dans l'app, avec
`wait_ms` autour de `10000`, ou nettement moins quand l'app a d'abord
renouvelé la connexion du membre, car seul le temps après ce renouvellement
est mesuré : ces ouvertures peuvent alors manquer à la série B et
n'apparaître que dans la part de `ok` = non ; souvent le serveur endormi).
Pour celles-là, `wait_ms` est la durée de l'attente de l'app : le membre a
attendu plus longtemps.

## Après la boutique : « Vous l'avez achetée ? » et l'alerte de prix

Nouveau (Parcours 3), avec le même accord « statistiques d'usage ». Sur le
site, comme le reste, rien n'est mesuré sans `EXPO_PUBLIC_POSTHOG_KEY` au
moment de la construction (voir « À vérifier avant de lire les chiffres »).

### Les événements

- **`shop_returned`** : le membre revient de la boutique, depuis l'écran
  Résultat ou la fiche d'une Envie. Envoyé à **chaque retour repéré**, que la
  question soit posée ou non, même après moins de 30 secondes.
  - `context` = `result` (grande carte, ou carte de la recherche visuelle),
    `similar` (« Cette pièce dans d'autres boutiques », résultats pour vos
    mots), `wishlist` (fiche d'une Envie) ou `price_alert` (fiche ouverte
    par une alerte).
  - `away_ms` = le temps passé dans la boutique, du clic au retour, en
    millisecondes (arrondi à 100 ms ; `600000` au-delà de 10 minutes).
  - Repéré sur l'app iPhone quand le membre ferme la fenêtre de la boutique ;
    sur le site, quand il revient sur l'onglet de Spotto après que la
    boutique s'est ouverte dans un autre onglet. Une boutique ouverte dans une
    fenêtre à part, une ouverture bloquée par le navigateur, la grille des
    Envies, le Vault, les publications et les messages ne l'envoient pas.
- **`purchase_question`** : la question « Vous l'avez achetée ? ».
  `action` = `shown` (montrée, une fois), puis une seule réponse : `yes`
  (« Oui, je l'ai achetée »), `no` (« Non, pas encore ») ou `later`
  (« Plus tard », le fond ou le geste de retour). `context` : comme
  `shop_returned`. La question n'est posée qu'après au moins 30 secondes
  dans la boutique, une fois par pièce et par jour, 2 fois par jour au plus,
  et jamais pour une pièce déjà dans le Vault.
- **`price_watch_changed`** : l'alerte de baisse de prix d'une pièce.
  `origin` = `save` (allumée par « Garder »), `undo` (« Couper l'alerte »),
  `question` (allumée depuis la question : « Garder » ou « Activer
  l'alerte ») ou `page` (le prix choisi dans la page, sous la pièce ;
  « Ne plus me prévenir » envoie `undo`). Une cloche réglée à la main ne
  l'envoie pas.
- **`price_drop_shown`** : la grille des Envies montre au moins une
  « Baisse de prix ». Une fois au plus tant que l'app reste ouverte ;
  `count` = combien.
- Inchangés : « Oui » envoie le même `vault_item_added` (`source` =
  `spotter`) que « Je l'ai achetée » (rien quand la pièce y était déjà) ;
  « Garder » depuis la question envoie le même `wishlist_item_added`
  (`context` = `result`) ; « Partager… » ouvre seulement la fiche de la
  pièce : `post_published` (`type` = `purchase`) ne part qu'avec « Partager
  dans mon fil ».

### Entonnoir « Retour de boutique »

Mêmes réglages que les entonnoirs plus haut (**Unique users**, **1 hour**,
`environment` = `production`) :

1. `merchant_link_opened`
2. `shop_returned`
3. `purchase_question` avec `action` = `shown`
4. `purchase_question` avec `action` = `yes`
5. `vault_item_added`
6. `post_published` avec `type` = `purchase`

À savoir pour le lire :
- entre les étapes 2 et 3, la chute est normale : retours de moins de
  30 secondes, pièce déjà demandée aujourd'hui, 2 questions déjà posées, pièce
  déjà dans le Vault ;
- l'étape 1 compte aussi les clics d'où rien n'est guetté (grille des Envies,
  Vault, publications…). Pour ne garder que l'écran Résultat, filtrez
  l'étape 1 sur `context` = `result` ou `similar` (la grille des Envies a,
  elle aussi, `context` = `wishlist`) ;
- l'étape 6 peut venir plus tard que l'heure de l'entonnoir : un membre
  publie souvent son achat après l'avoir reçu.

### Entonnoir « Alerte »

1. `wishlist_item_added`
2. `price_watch_changed` avec `origin` = `save`

Une pièce qui ne peut pas être suivie (boutique ou produit non reconnus,
prix dans une autre devise) s'arrête à l'étape 1 : c'est attendu. **Part des
alertes coupées** : **Trends** sur `price_watch_changed`, **Breakdown** par
`origin` ; la part de `undo` sur `save` + `question` dit combien de membres
ne veulent pas de l'alerte allumée d'office.

Puis, pour savoir si la baisse fait revenir à la boutique :

1. `price_drop_shown`
2. `merchant_link_opened` avec `context` = `wishlist`

`price_drop_shown` ne part qu'une fois par ouverture de l'app : l'entonnoir
compte des personnes, pas chaque baisse.

### Lire `away_ms` (pour régler les 30 secondes)

1. **New insight** → **Trends**, événement `shop_returned`.
2. À la place de **Total count** : **Property value** → `away_ms` →
   **Median**, puis la même série avec **90th percentile**.
3. **Part des retours sous 30 secondes** : série A, `shop_returned`, **Total
   count** ; série B, `shop_returned` avec le filtre `away_ms` **less than**
   `30000` ; **Formula** : `B / A * 100`.

Si la plupart des retours durent moins de 30 secondes, la question est
rarement posée ; si la médiane est bien au-dessus, les 30 secondes laissent
passer la plupart des vraies visites. Changer ce seuil est un changement de
code (`MIN_AWAY_MS`, `apps/mobile/src/lib/purchase-question.ts`).

## Les nouveautés des Envies (lot « alertes visibles »)

Le bandeau « 2 nouveautés » en tête des Envies (onglet Envies du Profil)
montre les baisses de prix et les retours en stock des 30 derniers jours,
encore vrais.

- **`news_banner_shown`** : le bandeau affiche des nouveautés pas encore vues
  sur cet appareil ; `count` = combien. Une fois par nouveauté : affichée,
  elle est notée « vue » sur l'appareil.
- **`news_line_opened`** : une ligne du bandeau touchée (l'Envie s'ouvre) ;
  `kind` = `price_drop` (baisse de prix) ou `restock` (retour en stock).
  Ni la pièce, ni la boutique, ni le prix, ni le jour.
- Ouverte depuis le bandeau, la fiche de l'Envie compte le clic vers la
  boutique avec `context` = `wishlist`, comme une fiche ouverte depuis la
  liste (jamais `price_alert`, réservé à une fiche ouverte par une
  notification) : la confidentialité promet que, pour les nouveautés, les
  statistiques comptent seulement leur nombre et la sorte ouverte.

**Part des membres qui ouvrent une nouveauté** : entonnoir (**Unique
users**, **1 day**) `news_banner_shown` → `news_line_opened`. Le clic vers
la boutique qui suit ne se distingue pas d'un clic depuis la liste des
Envies.

## Seconde main de luxe (lot « seconde main de luxe »)

Sous une pièce qui semble venir d'une maison de luxe, l'écran Résultat
propose « Seconde main de luxe » : une feuille avec un bouton par site de
revente de la liste du fondateur (`apps/backend/src/listes/secondeMainDeLuxe.ts`).

- **`luxury_resale_shown`** : l'entrée est montrée ; une fois par résultat
  affiché, et quand elle apparaît avec les boutiques arrivées ensuite.
  `sites_count` = combien de sites dans la feuille.
- **`luxury_resale_opened`** : la feuille est ouverte ; `sites_count` aussi.
- **`luxury_resale_site_opened`** : un bouton de site touché, et l'adresse
  ouverte ; `position` = sa place dans la feuille (1 à 5, dans l'ordre
  alphabétique affiché), `sites_count` aussi. Rien n'est envoyé si
  l'adresse est refusée.
- Jamais la maison, les mots de la recherche, la pièce, une boutique, un
  prix ni le nom d'un site.

**Entonnoir** (**Unique users**, **1 day**) : `luxury_resale_shown` →
`luxury_resale_opened` → `luxury_resale_site_opened`. La première étape dit
combien de membres voient l'entrée, la deuxième combien l'ouvrent, la
troisième combien partent vers un site de revente.

**Traduire `position` en site** : avec la liste **en vigueur ce jour-là**
(l'historique du fichier `secondeMainDeLuxe.ts`, rangée par ordre
alphabétique des noms). Aujourd'hui, un seul site : `position` = 1 est
Vestiaire Collective.

Ces clics ne sont **pas** dans `merchant_link_opened`, ni dans les clics
enregistrés par le serveur (`trackProductMatchClick`) : un site de revente
n'est pas une offre trouvée. Le serveur, lui, n'enregistre rien de cette
entrée.

## La page look (lot « page look »)

« Partager le look » crée un lien vers une page visible sans compte.
Décision du fondateur (23 novembre 2026) : **rien n'est compté chez le
visiteur** — ni vue, ni clic, ni inscription commencée, et rien n'est déposé
sur son appareil. Le serveur ne compte pas non plus les lectures d'une page.
Seuls les membres qui ont accepté les statistiques envoient :

- **`look_shared`** : un lien partagé depuis la grande carte ; `method` =
  `native` (feuille de partage du téléphone ou du navigateur) ou `copy`
  (lien copié, navigateur sans partage) ; `reused` = oui quand la page
  existait déjà pour cette pièce (même lien). Fermer la feuille de partage
  sur iPhone sans choisir d'app n'est pas compté. Une page créée à l'instant
  mais pas encore partagée (sur le site, « touchez Partager le look » après
  l'attente ; ou feuille fermée puis rouverte) garde `reused` = non à son
  premier partage réussi.
- **`look_stopped`** : une page arrêtée depuis Réglages → Vos données →
  « Pages look partagées » (`from` = `settings`). Une page arrêtée par la
  modération ou expirée n'est pas comptée.
- **`look_signup`** : envoyé juste après `signup_completed` quand
  l'inscription est partie de « Trouver la mienne » **dans la même session
  de l'onglet** (drapeau gardé en mémoire seulement, jamais sur l'appareil ni
  dans l'adresse). Il **sous-compte** : lien de confirmation de l'e-mail
  ouvert dans un autre onglet ou sur un autre appareil, onglet fermé entre
  les deux, ou inscrit qui refuse les statistiques — tous ceux-là ne sont pas
  comptés.

Jamais la pièce, la boutique, le prix, le lien ni un identifiant.

**Lire « pages créées → inscriptions venues d'une page »** : dans PostHog,
un graphique **Trends** avec deux séries, `look_shared` (filtre `reused` =
false, pour ne compter qu'une fois chaque page) et `look_signup`, par
semaine. Le rapport des deux donne un ordre de grandeur (au plus bas, voir
ci-dessus), pas une conversion exacte : un `look_signup` n'est relié à
aucune page en particulier. **Les vues ne sont pas comptées** : on ne sait
pas combien de personnes ouvrent un lien (décision n° 3, rien n'est
enregistré sur des inconnus).

## « Envoyer à un ami » : `from` (retours du build 2)

**`piece_sent_to_friend`** est envoyé quand une proposition de l'écran
Résultat part dans une conversation. `from` dit d'où elle est partie. Depuis
les retours du build 2 (24 novembre 2026), « Envoyer à un ami » n'est plus
que sur la grande carte de la pièce choisie : la nouvelle version n'envoie
plus que `from` = `big_card`. Les valeurs `section` (carte d'une grille) et
`price_list` (ligne de la liste triée par prix) peuvent encore arriver des
builds déjà installés, jusqu'à leur mise à jour : ne comparez pas ces
origines d'une semaine à l'autre. Jamais la pièce, le texte ni la personne.

« Plus disponible ? » n'envoie aucune statistique, avant comme après.

## La galerie de photos d'une pièce (retours du build 4)

**`piece_gallery_swiped`** est envoyé quand, sur la grande carte d'un
résultat, le membre passe à une autre photo de la pièce (balayage, flèche du
site ou VoiceOver) : une fois au plus par pièce montrée en grand. Aucune
propriété : ni la pièce, ni la boutique, ni le prix, ni l'adresse d'une
photo, ni leur nombre. La galerie n'existe que si le serveur a allumé
`MERCHANT_GALLERY_ENABLED` et que la boutique montre au moins une autre
photo utilisable : aucun chiffre avant cela.

## « Mes vidéos » : les publications gardées sur le téléphone (build 7)

Les vidéos et photos importées de TikTok ou d'Instagram restent jusqu'à
30 jours sur l'iPhone (jamais sur nos serveurs). Quatre événements, app
iPhone seulement :

- **`library_kept`** : une publication vient d'être gardée ; `kind` dit sa
  sorte (`video` : une vidéo, `photo` : une seule photo, `photos` : plusieurs
  éléments) et `link_platform` sa plateforme (`tiktok`, `instagram`).
- **`library_not_kept`** : téléchargée, elle sert pour la recherche mais
  n'est pas gardée ; `reason` : `too_big` (plus de 100 Mo, ou plus que les
  400 Mo de « Mes vidéos ») ou `low_space` (le téléphone aurait moins de
  2 Go libres).
- **`library_reopened`** : rouverte depuis les résultats (`from` = `result`,
  « Une autre pièce de cette vidéo ») ou depuis la rangée de l'accueil
  (`from` = `list`), avec `kind`.
- **`library_removed`** : retirée ; `how` : `one` (appui long), `all`
  (Réglages), `history` (historique effacé, ou dernière recherche de la
  publication supprimée), `expired` (30 jours passés), `space` (pour faire
  de la place).

Jamais le lien, le pseudo du créateur, l'adresse d'un fichier, un
identifiant de recherche, la pièce ni le nombre de publications gardées.
Rapport utile : `library_reopened` divisé par `library_kept` (combien de
publications gardées servent vraiment une seconde fois).

## Le lecteur de Spotto (build 7)

Dans l'app iPhone, une publication TikTok ou Instagram s'ouvre dans le
lecteur de Spotto (la vidéo ou les photos copiées sur le téléphone) ; sinon
le lecteur officiel du build 6 prend le relais tout seul. Trois événements :

- **`viewer_opened`** : la publication est affichée (première image peinte) ;
  `link_platform` (`tiktok`, `instagram`), `media` (`video` : une ou des
  vidéos, `photos`, `mixed` : photos et vidéo mêlées) et `from` (`phone` : lue
  par le téléphone chez Instagram, `server` : relayée par notre serveur,
  `kept` : rouverte depuis « Mes vidéos »), et `ready_ms` (nouveau) = le
  temps d'ouverture, en millisecondes arrondies à 100 ms : de l'ouverture du
  lien par l'écran (ou du toucher de « Lecture » de l'accord, pour ne pas
  compter le temps de lire cet écran) à la première image peinte, obtention et
  téléchargement compris ; pour `from` = `kept`, il n'y a pas de
  téléchargement (seule la lecture du fichier sur le téléphone).
- **`viewer_fallback`** : le lecteur officiel a pris le relais ;
  `link_platform` et `reason` (`no_media` : rien à obtenir, `unreachable` :
  injoignable, `too_large` : trop lourde, `unreadable` : aucun fichier lisible
  (vidéo, photo, ou aucun élément d'une publication), `timeout` : délai
  dépassé — notre serveur (relais) sans réponse en 22 s ; ou le
  téléchargement pas au-delà de la moitié en 12 s, 20 s au plus au-delà
  (comptés depuis le début du téléchargement pour une publication relayée,
  depuis l'ouverture pour Instagram lu par le téléphone) ; ou 35 s en tout,
  build 8). Une annulation (écran quitté) n'est jamais comptée.
- **`viewer_frame`** : l'image cherchée, prise sur le téléphone : `result` =
  `ok` (du premier coup), `retried` (par le secours), `failed`.

Jamais le lien, le pseudo, l'adresse d'un fichier ni un instant de la vidéo.
Rapport utile : `viewer_fallback` divisé par (`viewer_opened` +
`viewer_fallback`), par plateforme et par raison. Temps d'ouverture :
`viewer_opened`, **Property value** → `ready_ms`, **Median**, ventilé par
`from` (le reproche du build 6 : une préparation trop longue).

## La capture de la recherche d'image de l'iPhone (build 9)

Dans l'app iPhone (iOS 26 et suivants), le membre fait une capture, entoure
la pièce du doigt, puis choisit Spotto. **`visual_capture_opened`** est
envoyé une fois, quand le Spotter prend la capture (en général à l'ouverture
de l'app) :

- `outcome` = ce que l'app en a fait :

  | Valeur | Ce qui s'est passé |
  | --- | --- |
  | `searched` | iOS a envoyé une partie de l'écran (ce que le membre a entouré) : la recherche est partie seule |
  | `circle_screen` | iOS a envoyé tout l'écran (proportions exactes de l'écran : personne n'a entouré) : « Entourez la pièce » s'ouvre, toute l'image choisie, avec la phrase « iOS a envoyé tout l'écran… » |
  | `circle_whole` | toute l'image choisie, sans cette phrase (variantes éteintes : « capture large », départ automatique coupé ; ne doit pas apparaître) |
  | `circle_unknown` | taille de l'image illisible : « Entourez la pièce », rien de choisi |
  | `blocked` | limite de recherches atteinte ou Spotter en pause : « Entourez la pièce » avec l'avis |
  | `missing` | capture introuvable (effacée entre-temps) : « Cette capture n'est plus disponible… » |
  | `unreadable` | capture ou image illisible |

- `shape` = ce qu'iOS a envoyé, d'après les proportions de l'image :
  `full_screen` (celles de l'écran, à 2 % près), `part` (tout le reste : une
  zone entourée, même grande — le membre n'entoure jamais deux fois),
  `unknown`.
- `width_pct`, `height_pct` = la taille d'origine de l'image reçue, en
  pourcentage de la largeur et de la hauteur de l'écran (en pixels), arrondie
  à 5 (100 et 95 : presque tout l'écran).
- `calls` = combien d'appels d'iOS à Spotto pendant les 2 dernières minutes
  (chacun à moins de 2 minutes du précédent), comptés quand le membre a
  touché la ligne de Spotto (plafonné à 20). Ce n'est pas forcément une seule
  recherche d'image : deux recherches à moins de 2 minutes d'écart
  s'additionnent. Un nombre plus grand que 1 veut souvent dire qu'iOS a
  proposé plusieurs images (par exemple l'écran entier, puis la zone
  entourée) : Spotto ouvre exactement celle de la ligne touchée.
- `since_call_ms` = du dernier appel d'iOS à la prise par le Spotter
  (arrondi à 100 ms, 10 minutes au plus).
- `labels_count` = combien de mots iOS a joints (le nombre seulement, plafonné
  à 20). Les mots eux-mêmes ne partent jamais : ni dans cette statistique, ni
  au serveur ; ils ne s'affichent que sur le téléphone (appui long, plus bas).
  Build 9 (recherche précise, interrupteur éteint) : l'app peut en déduire
  une catégorie d'une liste fermée, seule envoyée avec l'image ; voir
  `category_sent` de `spot_launched`.

`width_pct`, `height_pct`, `calls`, `since_call_ms` et `labels_count` manquent
pour `missing`, `unreadable`, et quand le petit fichier de la capture est
absent. Jamais l'image, un mot d'iOS, un nom de fichier ni une taille en
pixels. Rapport utile : `visual_capture_opened`, ventilé par `shape` puis par
`outcome` (combien de captures iOS envoie en entier, et combien de fois le
membre doit alors entourer la pièce) ; les valeurs de `width_pct` et
`height_pct` serviront à régler la règle de taille (lot 7b). Sur le téléphone
seulement (rien n'est envoyé), un appui long sur « Votre pièce » montre la
même chose en pixels, avec le rang de l'appel d'iOS dont vient l'image
ouverte : « Reçu d'iOS : 1 260 × 2 574 px · écran 1 260 × 2 736 · appel 1
sur 2 », puis les mots d'iOS (5 au plus) : « Mots d'iOS : bag, handbag » ou
« Mots d'iOS : aucun ».

## Le lecteur officiel de TikTok, piloté par Spotto (build 9)

Derrière l'interrupteur `OFFICIAL_TIKTOK_SPOT` (éteint tant que le build 9
n'est pas assemblé) : dans l'app iPhone, une vidéo ou des photos TikTok
s'ouvrent dans le lecteur officiel de TikTok, entouré de l'écran de Spotto.
Trois événements :

- **`player_error`** : le lecteur de TikTok a signalé une erreur ;
  `link_platform` (`tiktok`) et `code`, son code officiel : `1001` (publication
  introuvable : « Cette publication TikTok n'est plus disponible ici. »),
  `2001` (serveurs de TikTok : « TikTok ne répond pas pour le moment. »,
  « Réessayer »), `3001` (lecture : un rechargement, puis l'écran d'avant),
  `3002` (lecture automatique refusée, souvent le mode Économie d'énergie :
  « Touchez Lecture pour lancer la vidéo. »).
- **`player_capture`** : l'image posée sur le lecteur en pause, prise sur le
  téléphone ; mêmes propriétés que pour toute image du lecteur officiel
  (partie « L'image du lecteur officiel (build 9) », plus bas) : cet écran
  envoie `link_platform`, `method` (`snapshot` : l'instantané de la vue,
  aujourd'hui) et `outcome` (`ok`, `blank` : noire ou blanche, `blurry` :
  floue, `failed` : autre échec). Cet événement porte le nom d'un ancien
  événement retiré au premier build, avec d'autres propriétés : ne lisez que
  les valeurs à partir du build 9.
- **`player_zoom`** : l'image en pause a été agrandie ×2 ; `gesture` =
  `double_tap` (deux touchers) ou `pinch` (pincement).

Jamais l'adresse, l'identifiant de la vidéo, l'instant, le compte ni
l'image. Rapport utile : `player_capture`, ventilé par `outcome` (la part
d'images refusées dit si l'instantané voit la vidéo sur l'iPhone) ; et
`player_error` par `code`.

## Instagram : savoir avant d'afficher (build 9, lot « Instagram prévisible »)

Derrière l'interrupteur `INSTAGRAM_ELSEWHERE_CARD` (éteint tant que le build 9
n'est pas assemblé). Dans l'app iPhone, pour un lien Instagram, le téléphone
lit la page d'intégration de la publication et n'en garde que quelques
oui/non ; depuis le build 17, un « non » est relu (jusqu'à trois fois), puis
vérifié derrière la carte. Deux événements :

- **`ig_playability`** : ce que la PREMIÈRE lecture a dit (les relectures ne
  sont pas comptées). Ce n'est donc pas le nombre de cartes « À voir dans
  Instagram » montrées : une première lecture « non » peut être démentie.
  - `verdict` = `playable` (la publication se lira), ou la raison :
    `music_locked` (pas de fichier, musique du catalogue d'Instagram — règle à
    confirmer par la sonde), `copyright_blocked` (signalée pour droit
    d'auteur), `no_video_url` (pas de fichier, autre cause),
    `not_embeddable` (page d'intégration introuvable : compte privé,
    publication retirée, partage coupé) ; ou un cas passager, qui ne conclut
    rien : `login_wall` (Instagram a montré sa page de connexion),
    `unreachable` (réseau, ou page trop lourde), `timeout` (8 s),
    `page_changed` (la page ne contient plus le bloc attendu : Instagram l'a
    changée). Sans l'accord donné au lecteur d'Instagram, le téléphone ne lit
    rien et rien n'est compté.
  - `source` = `precheck` (la lecture du téléphone) ; `oembed` (la réponse de
    notre serveur) est prévu pour le lot du lecteur Instagram.
  - `kind` = `video`, `photos`, `mixed`, ou `unknown` (pas de verdict lisible).
  - `late` = `yes` quand le verdict est arrivé après l'attente de 1,5 s
    (depuis le build 17, il compte quand même, sauf si la vidéo est déjà là).
- **`ig_not_playable_action`** : sur la carte « À voir dans Instagram »,
  `action` = `open_instagram` (« Ouvrir dans Instagram »), `open_piece` (une
  pièce déjà trouvée touchée), `screenshot_steps` (« Ou revenir avec une
  capture d'écran, en 3 gestes » déplié), `back` (« ‹ Retour »).

Jamais le lien, le code de la publication, le compte, la musique, la pièce ni
une adresse. Rapports utiles : la **part non lisible** = (`music_locked` +
`copyright_blocked` + `no_video_url` + `not_embeddable`) ÷ tous les
`ig_playability`, détaillée par `verdict` ; l'**alarme** : `page_changed` ou
`login_wall` au-dessus de 10 % sur une journée (Instagram a changé sa page, ou
nous limite) ; et, sur la carte, `open_piece` ÷ cartes montrées (les pièces
déjà trouvées servent-elles ?).

## L'image du lecteur officiel (build 9)

Quand la personne met en pause une vidéo dans le lecteur officiel de TikTok
ou d'Instagram, l'app prend une image de ce qui est à l'écran, sur le
téléphone, sans rien télécharger. Trois façons, dans cet ordre (décision du
8 décembre : « redessin puis script ») : l'iPhone redessine le lecteur ; à
défaut, un petit script de l'app copie l'image de la vidéo dans un canevas,
le temps d'une photo de l'écran ; en dernier, la personne fait elle-même une
capture d'écran (le guide).

- **`player_capture`** : une façon essayée, une fois par essai (une pause
  peut donc en compter deux).
  - `link_platform` = `tiktok` ou `instagram` ;
  - `method` = `redraw` (le redessin), `canvas` (le script, puis la photo de
    l'écran) ou `snapshot` (la photo de l'écran seule : les photos d'un
    diaporama ou d'un carrousel) ;
  - `outcome` = `ok` (image gardée), `blank` (image noire ou blanche : la
    vidéo n'y était pas), `blurry` (fond flou de TikTok : la vidéo n'y était
    pas), `failed` (rien rendu) ou `timeout` (pas de réponse à temps) ;
  - `ms` = durée de l'essai, contrôles compris (arrondie à 100 ms).

Rapport utile : `player_capture` ventilé par `method` puis par `outcome`.
Beaucoup de `redraw` + `blank` ou `blurry` veut dire que le redessin ne voit
plus la vidéo (par exemple après une mise à jour d'iOS) : c'est alors le
script qui prend le relais (`canvas`). Des `canvas` en échec à leur tour
veulent dire que les membres passent par la capture d'écran. La moyenne de
`ms` pour `outcome` = `ok` dit si l'image arrive vite (objectif : moins
d'une demi-seconde). Jamais l'image, son adresse, l'instant de la vidéo, la
publication ni le compte.

## Les limites

- **Un parcours n'a pas d'identifiant à lui** : les entonnoirs se font par
  personne, dans une fenêtre d'une heure. Deux recherches dans la même heure
  se confondent ; un membre qui revient le lendemain recommence un
  entonnoir.
- **Rien n'est mesuré sans l'accord « statistiques »** : les chiffres ne
  comptent que les membres qui l'ont donné.
- **`platform` est toujours l'appareil** (`ios`, `web`), même dans les
  événements d'avant qui avaient une `platform` TikTok ou Instagram : PostHog
  ne reçoit que celle de l'appareil. Dans `player_opened`,
  `player_unavailable`, `player_fallback`, `player_consent`, `player_spot`,
  `player_to_ai`,
  `video_link_ai_started` et `video_link_ai_moment_chosen`, l'ancienne
  propriété `platform` montre donc l'appareil : pour TikTok ou Instagram,
  utilisez `link_platform` (nouveau), comme dans `journey_started`,
  `video_link_ai_result` et `plan_b_screenshot_chosen`.
- **Les temps sont mesurés sur le téléphone ou l'ordinateur du membre** :
  ils comprennent son réseau (un mauvais réseau allonge l'attente).
- **`server_first_response`** suit les requêtes faites avec le compte du
  membre ; au lancement, la toute première est souvent la lecture de son
  accord aux statistiques. Une requête annulée par le membre ne compte pas :
  c'est la suivante qui compte. Une requête que l'app cesse d'attendre
  compte, avec `ok` = non. Une déconnexion ou un changement de compte efface la
  mesure qui attend : jamais la durée d'un compte sous un autre, ni celle
  d'un compte qui n'a pas donné son accord.
- **Les nouveaux chiffres ne commencent qu'avec la version** de l'app et du
  site qui les contient : rien avant.

## Ce qui ne part jamais

Ni lien, ni texte tapé (description, « Que cherchez-vous ? »), ni nom d'une
pièce proposée par l'IA, ni nom ou
adresse de boutique, ni identifiant de recherche ou de pièce, ni image, ni
nom de fichier, ni e-mail, ni nom d'utilisateur. Le catalogue fermé de l'app
(`apps/mobile/src/lib/analytics-events.ts`) retire tout le reste avant
l'envoi.
