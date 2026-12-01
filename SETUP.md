# Installer et lancer Spotto

*Réécrit au lot « filets de sécurité » (point 24 de la feuille de route V1). L'ancienne version décrivait l'ancien projet. Surtout, elle affirmait que Render republie tout seul à chaque envoi sur `main`. **C'est faux** : rien ne part en ligne sans un clic. Pour mettre en ligne, voir [MISE-EN-LIGNE.md](MISE-EN-LIGNE.md).*

## Le projet

| Dossier | Ce que c'est |
|---|---|
| `apps/backend` | Le serveur (Fastify). Lui seul parle à Supabase, SerpApi et Anthropic. |
| `apps/mobile` | L'app (Expo) : elle sert à la fois l'iPhone et le site web. |
| `packages/shared-types` | Ce que le serveur et l'app partagent. |

Deux bases Supabase :
- **spotto-prod** (`selhqdqfrflsqivgxypf`) : la production, les vrais utilisateurs. Jamais pour développer ni pour les tests.
- **spotto-dev-2** (`sedfepcpmhilaxbrgdif`) : le développement et les tests.

## 1. Les outils (une fois)

- **Node.js 26** : la version exacte est dans `.node-version` (26.8.2). https://nodejs.org
- **pnpm 11.25.0** : `npm install -g pnpm@11.25.0`
- **Git**.
- **Google Chrome** : un test du serveur et les parcours à l'écran l'utilisent.
- Pour l'iPhone : Xcode et l'outil `eas`, voir [apps/mobile/BUILD-IPHONE.md](apps/mobile/BUILD-IPHONE.md).

## 2. Installer

```bash
git clone https://github.com/cryptogoat44/mon-app-shopping-ia.git
cd mon-app-shopping-ia
pnpm install --frozen-lockfile
```

## 3. Les réglages (variables d'environnement)

Les fichiers `.env` restent sur votre ordinateur : Git ne les envoie jamais. **Le dépôt est public** : n'y écrivez jamais une vraie clé, ni une adresse e-mail ou postale personnelle.

Le plus simple, pour travailler sur spotto-dev-2 : `pnpm --filter backend configurer-env-dev`. Cette commande remplit les deux fichiers `.env` ci-dessous. Elle demande la clé publique, en saisie masquée.

### Le serveur : `apps/backend/.env`

`cp apps/backend/.env.example apps/backend/.env`, puis remplissez. **Chaque variable est expliquée dans [apps/backend/.env.example](apps/backend/.env.example)**. Au démarrage, le serveur vérifie les obligatoires et s'arrête avec un message clair s'il en manque une.

| Variable | Obligatoire | Rôle |
|---|---|---|
| `SUPABASE_URL` | oui | Adresse du projet Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | oui | Clé **secrète** de Supabase (serveur seulement, jamais dans l'app) |
| `SERPAPI_KEY` | oui | Clé SerpApi (recherche par image). Chaque vraie recherche coûte un crédit. |
| `SUPABASE_ANON_KEY` | pour les tests | Clé publique, utilisée par les tests seulement |
| `PORT` | non (3000) | Port local du serveur |
| `SERPAPI_DAILY_CAP`, `SERPAPI_MONTHLY_CAP`, `SERPAPI_RENEWAL_DAY`, `SERPAPI_USER_DAILY_CAP`, `SERPAPI_WARN_PERCENT` | non | Plafonds des recherches (25 par jour, 225 par cycle, renouvellement le 3, 8 par personne et par jour) et seuil d'alerte (80 %) |
| `ANTHROPIC_API_KEY` | non | IA (analyse des vidéos, voie C) ; absente, ces fonctions se coupent |
| `VOIE_C_ENABLED`, `VOIE_C_AI_ENABLED`, `ANTHROPIC_PHOTO_ENABLED` | non | Interrupteurs de la voie C, coupés sauf valeur exacte `true` |
| `VIDEO_LINK_ANALYSIS_ENABLED` | non (`false`) | Analyse automatique d'un lien TikTok ou Instagram, COUPÉE : seule la valeur exacte `true` l'allume. Il faut aussi les deux variables suivantes et `ANTHROPIC_API_KEY`. Un réglage invalide la laisse coupée, avec un avertissement dans le journal. |
| `VIDEO_LINK_FRAME_ENABLED` | non (`false`) | Image du moment (retours du build 3), COUPÉE : seule la valeur exacte `true` l'allume. Allumée : pour une vidéo **TikTok** mise en pause dans le lecteur de l'app, « Spotter ce moment » demande à notre service vidéo l'image exacte de ce moment, tirée de la vidéo publique elle-même (nette, sans les pictogrammes de TikTok), au lieu de la photo de l'écran. Aucune IA, aucun appel payant ; ni la vidéo ni l'image ne sont gardées. Indépendante de `VIDEO_LINK_ANALYSIS_ENABLED`. Il faut aussi les deux variables suivantes (`VIDEO_WORKER_URL`, `VIDEO_WORKER_SECRET`), pas `ANTHROPIC_API_KEY`, et le service vidéo à jour : mettez-le en ligne (le service vidéo privé de Render) AVANT de mettre `true`. Un service vidéo plus ancien ne sait pas rendre l'image d'un moment : sa réponse est refusée et l'app garde la photo de l'écran. Instagram : voir la ligne suivante. À régler à la main dans Render, seulement après la relecture du nouveau texte de la politique de confidentialité. **Pour l'essayer** : mettez `true` dans Render, ouvrez une vidéo TikTok dans l'app, mettez-la en pause, touchez « Spotter ce moment » : l'image doit être nette, sans les pictogrammes de TikTok. Le journal de Render note « Image du moment d'une vidéo » (avec la durée d'attente, `workerMs`). S'il note au démarrage « Image du moment coupée : réglages du service vidéo invalides », corrigez les variables nommées dans `problems`. Remise à `false`, l'app revient à la photo de l'écran dès qu'elle relit l'état du serveur, sans nouvelle version (côté app : lot « lecteur »). |
| `VIDEO_LINK_FRAME_INSTAGRAM_ENABLED` | non (`false`) | Image du moment pour une vidéo **Instagram** (retours du build 4, lot « lecteur »), COUPÉE : seule la valeur exacte `true` l'allume, et seulement avec `VIDEO_LINK_FRAME_ENABLED` allumé. Allumée : « Spotter ce moment » fait pour une vidéo Instagram ce que la ligne précédente fait pour TikTok. Mêmes plafonds (30 images par heure et par membre, plafond commun du serveur, 3 analyses à la fois), aucune IA, aucun appel payant ; ni la vidéo ni l'image ne sont gardées. À régler à la main dans Render, seulement après la mise à jour des textes juridiques (lot « textes juridiques ») et l'essai sur iPhone du lot 4c. Remise à `false`, l'app revient à la photo de l'écran pour Instagram. |
| `VIDEO_WORKER_URL`, `VIDEO_WORKER_SECRET` | avec l'analyse des liens | Adresse du service vidéo séparé (`apps/video-worker`, service privé de Render, par exemple `http://spotto-video:10000` ; http seulement sur le réseau privé, https ailleurs) et secret **partagé** avec lui (la même valeur des deux côtés, 32 caractères au moins ; serveur seulement, jamais dans l'app) |
| `VIDEO_PIECES_ENABLED` | non (`false`) | Propositions de l'IA sur l'écran d'un lien (« Voir les propositions de l'IA », lot « propositions »), COUPÉES : seule la valeur exacte `true` les allume, et seulement avec l'analyse des liens allumée et prête. Même appel à l'IA, sans les mots du membre (une analyse sur ses 10 du jour). À régler à la main dans Render ; remis à `false`, le bouton disparaît sans nouvelle version de l'app. |
| `LOOK_PAGES_ENABLED` | non (`false`) | Page look (« Partager le look », lot « page look »), COUPÉE : seule la valeur exacte `true` permet de créer des pages, et seulement avec la migration 0057. Remise à `false`, plus aucune création ; les pages déjà créées restent lisibles jusqu'à leur expiration (30 jours). À régler à la main dans Render. Arrêt d'urgence de toutes les pages : en tête de la migration 0057. |
| `MERCHANT_IMAGE_UPGRADE_ENABLED` | non (`false`) | Grande image lue sur la page publique de la boutique (retours des builds 2 et 3, `lib/merchantImage.ts`), ÉTEINTE : seule la valeur exacte `true` l'allume. Allumée : pour une pièce gardée dans les Envies ou ajoutée au Vault qui n'a qu'une petite image (souvent celles de Google Shopping), le serveur lit une fois la page de la boutique (6 s, 512 Ko au plus, rien du membre n'est envoyé), vérifie l'image annoncée (vraie photo, 400 px au moins de côté, pas une bannière) et range son adresse si la pièce n'en avait pas. Les pièces sont mises dans une file quand vous gardez ou achetez une pièce, quand vous ouvrez sa fiche, et quand vous ouvrez la liste de vos Envies ou de votre Vault ; le serveur lit une page à la fois, 12 par minute au plus, et une fois par jour au plus pour une même pièce ; quand il est occupé, la pièce attend son tour au lieu d'être laissée de côté (100 pièces en attente au plus ; au-delà, elle sera mise en file à la prochaine ouverture). Gratuit, jamais un échec ni une attente visible. **Pour l'essayer** : mettez `true` dans Render, puis ouvrez la liste de vos Envies, attendez une minute, rouvrez-la : les envies venues de « Cette pièce dans d'autres boutiques » doivent devenir plus nettes sans ouvrir chaque fiche (une vingtaine d'envies demande deux minutes environ). Regardez si l'image est plus nette et toujours la bonne pièce. Le journal de Render note « Grande image de la boutique : trouvée et rangée » à chaque image rangée. Si les images sont bonnes, laissez `true` ; sinon remettez `false` (plus rien n'est lu ; une image déjà rangée reste pour sa pièce : la retirer demande une requête dans la base). |
| `MERCHANT_IMAGE_RESULTS_ENABLED` | non (`false`) | La même lecture de la page publique de la boutique, pour les RÉSULTATS d'une recherche (retours du build 3, décision du fondateur, `lib/merchantImage.ts`), ÉTEINTE : seule la valeur exacte `true` l'allume, et elle est indépendante de `MERCHANT_IMAGE_UPGRADE_ENABLED`. **À n'allumer qu'après la mise à jour de la politique de confidentialité** (FR et EN), qui ne parle aujourd'hui que des pièces gardées ou achetées. Allumée : juste après le rangement des sections « Cette pièce dans d'autres boutiques » et « Que cherchez-vous ? », pour leurs 8 premières cartes dans l'ordre affiché par défaut (tri « Pertinence », sans filtre : l'ordre déjà affiché par l'app, aucune règle d'ordre nouvelle, aucune boutique favorisée ; avec un tri par prix ou un filtre, l'app montre d'autres cartes en premier), quand elles n'ont pas de grande image (jamais les propositions de Google Lens, qui ont déjà leur image, ni une page de Google), le serveur lit la page de la boutique comme ci-dessus : 3 pages à la fois, une seule à la fois par boutique, 6 s par page, 16 s au plus par section (le reste est abandonné), 30 pages par minute au plus pour tout le serveur (au-delà, abandonnées). Tout se passe après la réponse : la recherche n'est jamais ralentie ; l'app relit la recherche pour afficher les images nettes (lot « vitrine »). Gratuit. **Pour l'essayer** (serveur d'essai d'abord) : mettez `true`, faites une recherche avec « Cette pièce dans d'autres boutiques », avec le tri « Pertinence » et sans filtre : les 8 premières cartes doivent devenir nettes en moins de 20 secondes, et le journal de Render noter « Grande image des résultats : trouvée et rangée ». Remettre `false` arrête tout aussitôt (les images déjà rangées restent avec leurs résultats). |
| `MERCHANT_GALLERY_ENABLED` | non (`false`) | Galerie de photos d'une pièce (retours du build 4, point 7, `lib/merchantGallery.ts`, route `GET /api/product-matches/:id/photos`), ÉTEINTE : seule la valeur exacte `true` l'allume ; indépendante des deux précédentes. **À n'allumer qu'après la mise à jour de la politique de confidentialité** (FR et EN) **et l'écran de la galerie dans l'app** (lot 9b) : sans lui, rien ne change pour les membres. Éteinte : la route répond « aucune photo » sans rien lire ; l'app reste exactement celle du build 4. Allumée : quand un membre regarde en grand une pièce de SES résultats, l'app demande ses autres photos ; le serveur lit alors la page publique de la boutique comme ci-dessus (6 s, 512 Ko au plus, jamais une page de Google, rien du membre n'est envoyé), y relève toutes les photos du produit (balises `og:image` et liste « image » des données produit), et ne rend au téléphone que celles du site de la boutique (même nom de site, ou un sous-domaine direct comme « images.boutique.com ») ou de l'hébergeur de la grande image déjà affichée : jamais une image chez un tiers. 6 photos au plus, la photo déjà affichée en premier. Le serveur ne télécharge aucune de ces photos et n'en copie aucune : c'est le téléphone qui les affichera, depuis le site de la boutique. Une mémoire de 24 h par page (jusqu'à 12 adresses d'images relevées par page, avant le tri ci-dessus ; 2 000 pages au plus, quelques Mo au plus, effacée au redémarrage, sans lien avec un compte), 30 pages lues par minute au plus pour tout le serveur, une seule lecture à la fois par page, 60 demandes par heure et par membre ; au-delà, ou si la page est illisible, « aucune photo », jamais une erreur. La lecture déjà faite par les deux interrupteurs précédents (résultats d'une recherche, pièces gardées dans les Envies ou ajoutées au Vault) remplit aussi cette mémoire, sans rien lire de plus ; une page déjà en cours de lecture pour sa grande image n'est pas redemandée à la boutique. Gratuit (aucune IA, aucun crédit de recherche). **Pour l'essayer** (serveur d'essai d'abord, avec l'app du lot 9b) : mettez `true`, faites une recherche, regardez la grande carte : si la boutique montre plusieurs photos, des points apparaissent et l'on peut balayer ; le journal de Render note « Galerie d'une pièce : photos trouvées, gardées, refusées par le garde-fou » (des nombres seulement). Remettre `false` arrête tout aussitôt (plus aucune page lue ; l'app revient à une seule photo). |
| `EDGE_COLOR_ENABLED` | non (`false`) | Couleur des bords des photos des pièces (retours du build 3, lot « couleur des bords », `lib/edgeColor.ts`), ÉTEINTE : seule la valeur exacte `true` l'allume. **À n'allumer qu'après la mise à jour de la politique de confidentialité** (FR et EN). Allumée : après la réponse, le serveur télécharge la petite image (vignette) des 12 premières propositions d'une recherche, et celles des Envies et du Vault qui montrent encore l'image du résultat (jamais une photo à vous, jamais chez un réseau social), comme un robot d'aperçu (rien du membre n'est envoyé) ; il mesure si les bords de la photo sont d'une couleur unie et ne garde, en mémoire du serveur, qu'une empreinte de l'adresse de la petite image (pas l'adresse elle-même) avec cette couleur (par exemple « #f2f1ee ») ou la mention « non mesurable », 7 jours au plus (1 jour pour « non mesurable »), sans lien avec un compte ni une recherche ; l'image elle-même est oubliée aussitôt (rien dans la base ; un redémarrage efface tout). Une petite image qui renvoie vers un réseau social n'est jamais suivie. L'app ne s'en sert que pour la grande image (grande carte d'un résultat, fiche d'une envie ou d'une pièce du Vault) : une photo qui ne remplit pas sa tuile y paraît entière sur cette couleur unie ; bords non uniformes, ou couleur pas encore connue quand la photo paraît : entière dans le passe-partout du fond neutre de la carte (plus aucune copie floue). Les vignettes des listes remplissent toujours leur case et ne s'en servent pas. 2 images à la fois, 4 s et 1 Mo au plus chacune, 30 par minute pour tout le serveur, une tentative par image et par jour. Gratuit. **Pour l'essayer** (serveur d'essai d'abord) : mettez `true`, faites une recherche, attendez une vingtaine de secondes, puis rouvrez-la depuis l'historique (la couleur n'est prise qu'au premier affichage d'une photo : arrivée après, elle ne change pas une image déjà montrée) : une grande image sur fond blanc, gris ou ivoire qui ne remplit pas sa carte paraît entière sur un fond uni exactement de la couleur de la photo ; le journal de Render note « Couleur des bords : mesurée », « non uniforme » ou « échec » (compteurs seulement). Remettre `false` arrête tout aussitôt (plus rien n'est téléchargé ni envoyé). |
| `WORDS_SHOP_SEARCH_ENABLED` | non (`false`) | Précision par écrit (retours du build 4, lot 7A, `lib/aiSwitches.ts`), ÉTEINTE : seule la valeur exacte `true` l'allume. **À n'allumer qu'après la mise à jour de la note sous le champ et de la politique de confidentialité** (FR et EN). Allumée : quand le membre a écrit la pièce sous la photo (« pantalon rose ») et qu'aucune proposition de la recherche visuelle ne la nomme, la recherche « Cette pièce dans d'autres boutiques », qui part de toute façon, part avec SES MOTS (vers Google Shopping, par SerpApi, sans nom ni e-mail) au lieu de la requête écrite par l'IA : jamais un appel de plus. L'IA écrit sa requête comme avant ; si elle n'en écrit pas (ou échoue, ou sa limite est atteinte), rien ne part, comme avant ; si sa recherche serait servie gratuitement (cache, ou même recherche déjà en cours), c'est elle qui est servie. Seulement quand cette recherche allait vraiment être payée, elle part avec les mots à sa place. Les mots ne sont ni enregistrés, ni mis en cache, ni journalisés ; les pièces trouvées sont rangées avec l'origine « vos mots ». Les apps déjà installées n'envoient jamais ces mots. **Pour l'essayer** (serveur d'essai d'abord) : mettez `true`, entourez toute une personne, écrivez « pantalon rose » : en tête des résultats, « Aucune proposition ne correspond… », puis, quelques secondes plus tard, des pantalons roses sous « Trouvé avec vos mots ». Remettre `false` : la requête de l'IA, comme avant. |
| `NAMED_PIECE_AI_ENABLED` | non (`false`) | Précision par écrit AVEC L'IA (retours du build 4, lot 7B, `lib/namedPieceAi.ts`), ÉTEINTE : seule la valeur exacte `true` l'allume, et seulement avec `ANTHROPIC_PHOTO_ENABLED=true` (et `ANTHROPIC_API_KEY`). **À n'allumer qu'après la validation du texte d'accord et de la politique de confidentialité** (FR et EN) : allumer `ANTHROPIC_PHOTO_ENABLED` lève, pour ce cas précis, la règle « pas de photo d'un membre envoyée à l'IA ». Allumée : quand le membre a écrit la pièce sous la photo (« pantalon rose ») et accepté la phrase d'accord sous le champ, la zone entourée (recadrée, réduite à 512 px) et ses mots partent à Anthropic (Claude Sonnet 5.5, ≈ 0,2 centime l'appel), qui rend le cadre de la pièce ; la recherche visuelle porte sur ce cadre (toujours UN crédit). Échec, refus, réponse peu sûre, plafond (10 par membre, 300 en tout, par jour, compteurs en mémoire) ou plus de 8 s : la recherche part sur la zone du membre, sans message. Rien n'est gardé (ni image, ni mots, ni cadre). Les apps déjà installées ne la déclenchent jamais. **Pour l'essayer** : les deux à `true`, entourez toute une personne, écrivez « pantalon rose », touchez « Accepter » : « L'IA a repéré « pantalon rose » dans votre zone. » en tête des résultats, et des pantalons. Remettre l'un des deux à `false` : comme avant. |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT` | non | Suivi des erreurs et alertes (`production` sur Render) |
| `APP_MIN_IOS_BUILD`, `APP_STORE_URL` | non | Mise à jour obligatoire de l'app iPhone |
| ~~`LINK_PREVIEW_ENABLED`~~, ~~`META_OEMBED_ACCESS_TOKEN`~~ | plus lues | La voie « couverture » (image d'un lien demandée à TikTok ou à Meta) a été retirée du code le 12 novembre 2026 (archivée sur la branche `archive/couverture-oembed`). Ces deux variables ne servent plus à rien : si elles existent encore chez Render, elles peuvent être supprimées. |
| `RENDER_GIT_COMMIT` | jamais à la main | Remplie par Render : la version donnée par /health |
| `TRYON_ENABLED` | non (`false`) | Essayage virtuel photo, ÉTEINT : seule la valeur exacte `true` l'allume, et il faut aussi le drapeau `tryon` de la base (`pnpm --filter backend tryon:flag`). À n'allumer qu'après l'accord de l'avocat. |
| `TRYON_PROVIDER`, `FASHN_API_BASE_URL` | non (`fake`, `https://api.fashn.ai/v1`) | Fournisseur de l'essayage : `fake` (faux essai, sans réseau ; refusé en production) ou `fashn` ; adresse de l'API de FASHN (https) |
| `FASHN_API_KEY` | avec `TRYON_PROVIDER=fashn` | Clé **secrète** de FASHN (serveur seulement, jamais dans l'app ni le site). Lue seulement quand l'essayage est allumé. |
| `TRYON_FREE_PER_MONTH`, `TRYON_BONUS_PER_PURCHASE`, `TRYON_BONUS_VALIDITY_DAYS`, `TRYON_REQUIRE_BUY_LINK` | non | Règles de l'essayage : 5 essais gratuits par mois civil, 5 offerts par achat confirmé valables 365 jours, lien d'achat exigé |
| `TRYON_MONTHLY_BUDGET_USD`, `TRYON_ALERT_THRESHOLD`, `TRYON_PRICE_PER_CREDIT_USD`, `TRYON_MIN_FASHN_CREDITS`, `TRYON_TIMEZONE` | non | Budget de l'essayage (100 $ par mois, alerte à 80 %, 0,075 $ le crédit, 20 crédits FASHN au moins, mois de Paris). Une valeur invalide laisse l'essayage éteint. |

Pour la copie hebdomadaire des photos seulement (tâche planifiée de Render) : `PHOTO_BACKUP_S3_ENDPOINT`, `PHOTO_BACKUP_S3_REGION`, `PHOTO_BACKUP_S3_BUCKET`, `PHOTO_BACKUP_S3_ACCESS_KEY_ID`, `PHOTO_BACKUP_S3_SECRET_ACCESS_KEY` (voir [apps/backend/supabase/SAUVEGARDE-PHOTOS.md](apps/backend/supabase/SAUVEGARDE-PHOTOS.md)).

Pour les outils du Mac seulement : `DEV_DATABASE_URL` (migrations sur spotto-dev-2, enregistrée par `pnpm --filter backend configurer-base-dev`) et le fichier `apps/backend/.render-api-key` (commande `render-bride`).

### L'app et le site : `apps/mobile/.env`

`cp apps/mobile/.env.example apps/mobile/.env`, puis remplissez :
- `EXPO_PUBLIC_SUPABASE_URL` et `EXPO_PUBLIC_SUPABASE_ANON_KEY` : l'adresse et la clé **publique** (« publishable ») du même projet Supabase que le serveur ;
- `EXPO_PUBLIC_API_URL` : `http://localhost:3000`. Sur un téléphone, mettez l'adresse IP locale du Mac à la place de `localhost` ;
- facultatives : `EXPO_PUBLIC_WEB_URL`, `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_POSTHOG_KEY`, `EXPO_PUBLIC_ENVIRONMENT`, `EXPO_PUBLIC_TURNSTILE_SITE_KEY` (protection anti-robots, voir apps/mobile/ANTI-ROBOTS.md), et l'identité de l'éditeur `EXPO_PUBLIC_PUBLISHER_NAME`, `_STATUS`, `_ADDRESS`, `_EMAIL`, `_PHONE` (jamais dans le dépôt).

### Les valeurs de production

Elles ne sont que chez les services : chez Render pour le serveur et le site (service → **Environment**), chez Expo pour les builds iPhone (voir BUILD-IPHONE.md, section 2).

## 4. Lancer

Deux terminaux, à la racine du projet :

```bash
pnpm backend:dev     # le serveur, sur http://localhost:3000
pnpm mobile:start    # l'app : touche « w » pour le site dans le navigateur
```

Pour l'app sur votre iPhone, il faut un build de développement : voir BUILD-IPHONE.md, section 4.

## 5. Les tests

| Commande | Ce qu'elle vérifie |
|---|---|
| `pnpm --filter backend test:hors-base` | Les tests du serveur qui n'ont besoin ni de la base ni d'une clé (comme sur GitHub) |
| `pnpm --filter backend test:ci` | Tous les tests du serveur, sur spotto-dev-2 (Mac seulement : ils créent et effacent des comptes de test) |
| `pnpm --filter backend typecheck` | Les types du serveur |
| `pnpm --filter mobile test` | Les tests de l'app |
| `pnpm --filter backend migrer-dev supabase/migrations/00XX_….sql` | Applique une migration sur spotto-dev-2, jamais ailleurs |

À chaque envoi sur GitHub, trois vérifications tournent (onglet **Actions**) : « Types, tests de l'app, compilation », « Tests serveur hors base », et « Tests serveur (spotto-dev-2) ». Cette dernière reste rouge tant que ses deux secrets manquent. Juste avant le lancement : GitHub → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, pour `SPOTTO_DEV_SERVICE_ROLE_KEY` et `SPOTTO_DEV_PUBLISHABLE_KEY` (les clés de spotto-dev-2, jamais celles de la production).

## 6. Où trouver chaque mode d'emploi

| Fichier | Pour quoi |
|---|---|
| [MISE-EN-LIGNE.md](MISE-EN-LIGNE.md) | Mettre en ligne, vérifier la version, revenir en arrière, carnet d'incidents |
| [apps/backend/supabase/REGISTRE-MIGRATIONS.md](apps/backend/supabase/REGISTRE-MIGRATIONS.md) | Chaque migration et son état en production |
| [apps/backend/.env.example](apps/backend/.env.example) | Chaque réglage du serveur, expliqué |
| [apps/backend/ALERTES.md](apps/backend/ALERTES.md) | Les alertes envoyées à Sentry, où les recevoir, la sonde extérieure |
| [apps/mobile/BUILD-IPHONE.md](apps/mobile/BUILD-IPHONE.md) | Builds iPhone, réglages chez Expo, TestFlight, corrections après la sortie |
| [apps/backend/supabase/emails/REGLAGES-SUPABASE.md](apps/backend/supabase/emails/REGLAGES-SUPABASE.md) | E-mails de connexion et réglages de Supabase |
| [apps/mobile/EN-TETES-SITE.md](apps/mobile/EN-TETES-SITE.md) | En-têtes de sécurité du site, à coller dans Render |
| [apps/backend/supabase/SAUVEGARDE-PHOTOS.md](apps/backend/supabase/SAUVEGARDE-PHOTOS.md) | La copie hebdomadaire des photos, et leur restauration |
| `apps/backend/supabase/mise-en-ligne/` | Les fichiers SQL de mise en production déjà utilisés (lot 5, voie C) |
| [apps/backend/tests/fixtures/serpapi/LISEZ-MOI.md](apps/backend/tests/fixtures/serpapi/LISEZ-MOI.md) | Les réponses SerpApi enregistrées, rejouées par les tests |
| `docs/` (sur votre Mac seulement) | Scripts de retour en arrière, nommer un administrateur, notes. Jamais envoyé sur GitHub : à sauvegarder en privé. |
