# App iPhone : builds, réglages et corrections après la sortie

Lot « app iPhone prête pour son premier build publié » (chantier 4). Les
commandes `eas …` se tapent sur le Mac, dans le dossier `apps/mobile`.

## 1. Une seule fois : relier le projet à Expo (EAS)

**Fait le 17 novembre 2026.** Le projet a été créé sur expo.dev par le
fondateur (nom du projet `spotto`, compte propriétaire `spotto-dev`). Son
identifiant, le compte propriétaire et l'adresse des mises à jour à distance
(`updates.url`) sont écrits dans `app.json` ; les canaux sont dans `eas.json`.
Ce ne sont pas des secrets. Il n'y a donc plus besoin de `eas init` ni de
`eas update:configure`.

Sur le Mac, il reste à installer l'outil et à se connecter, une fois :
`npm install -g eas-cli`, puis `eas login` (compte `spotto-dev`).

## 2. Les réglages à saisir chez Expo

Aucune adresse ni clé n'est écrite dans `eas.json` : elles viennent des
« variables d'environnement » d'Expo, comme le recommande Expo, car ce sont
les seules que lisent aussi les mises à jour à distance (`eas update`).

Où : expo.dev → projet Spotto → **Environment variables** → **Add variable**.
Pour chacune : le nom, la valeur, la visibilité, et les environnements cochés.

| Nom | Valeur | Visibilité | Environnements |
| --- | --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | `https://selhqdqfrflsqivgxypf.supabase.co` (spotto-prod ; à vérifier dans Supabase → Project Settings) | Plain text | preview, production |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | clé **publique** de spotto-prod : Supabase → Project Settings → API Keys → « Publishable key » (`sb_publishable_…`). **Jamais** la « Secret key ». | Plain text | preview, production |
| `EXPO_PUBLIC_API_URL` | `https://spotto-api.onrender.com` | Plain text | preview, production |
| `EXPO_PUBLIC_WEB_URL` | `https://mon-app-shopping-ia-web.onrender.com` (ou le futur nom de domaine) | Plain text | preview, production |
| `EXPO_PUBLIC_SENTRY_DSN` | `https://c46ffc0abf2f3dc09449cf8764fde463@o4512173730299904.ingest.de.sentry.io/4512173801996368` | Plain text | preview, production |
| `EXPO_PUBLIC_POSTHOG_KEY` | `phc_moDi25bk7iMpzHCLhp4LZYWa5n4CgL9RUMeTjkUTg53c` | Plain text | preview, production |
| `EXPO_PUBLIC_TURNSTILE_SITE_KEY` | clé **publique** (« Site Key ») du widget anti-robots Cloudflare Turnstile, la même que sur Render pour le site (`ANTI-ROBOTS.md`). **Jamais** la « Secret Key ». | Plain text | preview, production |
| `EXPO_PUBLIC_ENVIRONMENT` | `beta` | Plain text | preview seulement |
| `EXPO_PUBLIC_ENVIRONMENT` | `production` | Plain text | production seulement |
| `EXPO_PUBLIC_PUBLISHER_NAME`, `_STATUS`, `_ADDRESS`, `_EMAIL`, `_PHONE` | l'identité de l'éditeur, comme sur Render (pages légales et « Nous contacter ») | Plain text | preview, production |
| `SENTRY_AUTH_TOKEN` | le jeton Sentry (section 3) | **Secret** | preview, production |

Les valeurs Sentry, PostHog et des adresses sont celles qui figuraient jusqu'ici
dans `eas.json` : les comparer avec celles du site sur Render.

En ligne de commande, la même chose, par exemple :
`eas env:set --name EXPO_PUBLIC_API_URL --value https://spotto-api.onrender.com --environment preview --environment production --visibility plaintext`

**Une seule base pour Apple : spotto-prod.** Les builds `preview` (TestFlight)
et `production` (App Store) visent tous les deux spotto-prod, jamais une autre
base. La base de test (spotto-dev-2) ne sert qu'au profil `development`
(section 4) et aux tests.

**Filet de sécurité.** Au début de chaque build `preview` ou `production`, un
contrôle (`scripts/verifier-build.js`) arrête le build en une minute, avec un
message en français :

- si une adresse ou la clé publique manque ;
- si `EXPO_PUBLIC_SUPABASE_URL` n'est pas exactement l'adresse de spotto-prod :
  le message dit si c'est la base de test (spotto-dev-2), l'ancien projet
  Supabase ou une autre base ;
- si `EXPO_PUBLIC_SUPABASE_ANON_KEY` est une ancienne clé « anon » (longue, qui
  commence par `eyJ`) d'un autre projet que spotto-prod ;
- si une clé **secrète** a été collée à la place de la clé publique (Supabase
  ou widget anti-robots) ;
- si le jeton Sentry manque ;
- pour un build `production` (App Store) seulement, s'il resterait un **texte
  provisoire** à l'écran, ce qu'Apple refuse (règle 2.1 : « placeholder
  text […] should be scrubbed before submission ») :
  - un des cinq réglages de l'éditeur `EXPO_PUBLIC_PUBLISHER_NAME`, `_STATUS`,
    `_ADDRESS`, `_EMAIL`, `_PHONE` manque (ou contient encore un texte entre
    crochets) : les pages légales afficheraient « [À compléter : …] » ;
  - un passage entre crochets « [À compléter », « [À vérifier », « [À décider »
    (ou en anglais « [To be completed », « [To be verified », « [To be
    decided ») reste dans les textes légaux, `apps/mobile/src/legal`. Le
    message donne la liste des fichiers concernés et le nombre de passages.

  Pour un build `preview` (TestFlight), ces deux constats ne sont que des
  avertissements : le build continue, pour que vous puissiez essayer l'app
  avant que les textes soient validés. **Aujourd'hui, les textes légaux
  contiennent encore de tels passages : un build `production` sera donc
  arrêté tant que votre avocat ne les a pas validés et que les crochets
  n'ont pas été retirés.** C'est voulu.

Limite : une clé `sb_publishable_…` ne dit pas à quel projet elle appartient,
le contrôle ne peut donc pas la vérifier. Copiez-la bien depuis **spotto-prod**
(Supabase → spotto-prod → Project Settings → API Keys) ; avec la clé d'une
autre base, personne ne pourrait se connecter dans le build.

Autre limite : le contrôle lit les textes légaux, pas le reste de l'app. Le
bandeau « Projet — à faire valider par un professionnel » des pages légales
(affiché tant que leur version commence par « projet- ») et les pages du site
en ligne restent à vérifier à la main (`app-store/CONTROLE-BUILD.md`).

Le contrôle n'affiche jamais une valeur, seulement le nom du réglage ou du
fichier. Sans
`EXPO_PUBLIC_TURNSTILE_SITE_KEY`, il prévient seulement : ce build n'aurait pas
la protection anti-robots (`ANTI-ROBOTS.md`).

## 3. Le jeton Sentry (plantages lisibles)

Sentry → Settings → Developer Settings → **Organization Tokens** → Create New
Token (nom : « EAS Spotto »). Le jeton commence par `sntrys_`. Le saisir chez
Expo sous `SENTRY_AUTH_TOKEN`, visibilité **Secret**, environnements preview et
production. Chaque build envoie alors à Sentry les fichiers qui rendent les
plantages lisibles (sourcemaps et dSYM). L'organisation Sentry vient de ce
jeton : le message « Missing config for organization » d'Expo est normal.

Pour un tout premier build d'essai sans ce jeton : créer plutôt
`SENTRY_DISABLE_AUTO_UPLOAD` = `true` dans l'environnement **preview** (et le
retirer ensuite). Jamais en production.

## 4. Essayer l'app sur votre iPhone (profil « development »)

1. `eas device:create`, ouvrir le lien sur l'iPhone et installer le profil.
2. Sur l'iPhone : Réglages → Confidentialité et sécurité → **Mode développeur**.
3. `eas build --profile development --platform ios`, puis installer le build
   depuis le lien ou le QR code.
4. Sur le Mac : `pnpm --filter mobile start` ; ouvrir Spotto sur l'iPhone
   (même Wi-Fi). Le code vient du Mac et de son fichier `apps/mobile/.env`.

Simulateur du Mac : `eas build --profile development-simulator --platform ios`.

## 5. TestFlight et App Store

- TestFlight : `eas build --profile preview --platform ios`, puis
  `eas submit --profile preview --platform ios`.
- App Store : la même chose avec `--profile production`.

Le numéro de build augmente tout seul à chaque build (réglé chez EAS).

Avant chaque envoi à Apple : la liste de contrôle, la fiche, les notes de
validation et les réponses « App Privacy » sont dans
[app-store/](app-store/README.md).

## 6. Corriger l'app après sa sortie

- **Correction du code de l'app, à distance** (`expo-updates`), sans repasser
  par Apple : `eas update --channel production --environment production --message "…"`.
  Les iPhone la reçoivent au lancement suivant. Pour que Sentry lise aussi ses
  plantages : `npx sentry-expo-upload-sourcemaps dist` juste après.

  **À n'utiliser que pour corriger, jamais pour ajouter.** La règle 2.5.2
  d'Apple dit : « Apps should be self-contained in their bundles, and may not
  read or write data outside the designated container area, nor may they
  download, install, or execute code which introduces or changes features or
  functionality of the app, including other apps. » (une app ne télécharge
  pas de code qui ajoute ou change ses fonctions). Une mise à jour à distance
  est justement du code téléchargé après la validation. La lecture prudente,
  à suivre tant que vous n'avez pas décidé autre chose avec votre avocat :

  | Permis par une mise à jour à distance | Jamais par une mise à jour à distance : nouveau build, revu par Apple |
  | --- | --- |
  | une panne, un plantage, un calcul faux | une fonction nouvelle, un nouvel écran, un nouvel onglet |
  | une faute dans un texte, une traduction, un libellé | une fonction coupée qu'on rallume : basculer une constante figée (`apps/mobile/src/lib/spot-flags.ts`, l'alerte « Épuisé »), remettre le lecteur |
  | un défaut d'affichage ou d'accessibilité | un changement de ce à quoi sert l'app, de son modèle économique, ou des données qu'elle collecte |
  | un réglage de sécurité | un nouveau prestataire, une nouvelle autorisation (impossible de toute façon : c'est du natif) |

  Deux conséquences pratiques :
  - **les interrupteurs du serveur** (`PUSH_ENABLED`, `VOIE_C_ENABLED`,
    `VOIE_C_AI_ENABLED`, `ANTHROPIC_PHOTO_ENABLED` ; celui des liens n'existe
    plus : la voie « couverture » a été retirée du code le 12 novembre 2026,
    archivée sur la branche `archive/couverture-oembed`)
    suivent la même prudence, au titre de la règle 2.5.19 (aucune fonction
    cachée, dormante ou non décrite) : ce qui est allumé le jour de l'envoi
    est décrit comme allumé dans les notes pour Apple ; allumer plus tard une
    fonction qu'Apple a vue coupée passe par une nouvelle version et de
    nouvelles notes (`app-store/NOTES-VALIDATION.md`) ;
  - **en cas de doute, faites un nouveau build.** Un refus d'Apple coûte
    quelques jours ; une app retirée pour avoir changé après sa validation
    coûte bien plus.

  Cette règle d'usage est une décision qui vous appartient (rapport d'audit,
  partie 2, décision 5 : réserver les mises à jour à distance aux corrections,
  ou retirer `expo-updates` de la première version). Le contrat de licence du
  programme développeur d'Apple, qui encadre aussi ce point, n'a pas été lu :
  à voir avec votre avocat à l'inscription.
- **Changement natif** (nouveau module, nouvelle autorisation, `app.json`) : un
  nouveau build, en augmentant `version` dans `app.json` (1.0.0 → 1.0.1) ; les
  mises à jour à distance ne visent que les builds de la même version.
- **Obliger une mise à jour** : chez Render → spotto-api → Environment,
  `APP_MIN_IOS_BUILD` = le plus petit numéro de build encore accepté (voir
  App Store Connect ou EAS → Builds), et `APP_STORE_URL` = l'adresse de la fiche
  (`https://apps.apple.com/…`). Les iPhone plus anciens affichent « Mettez à
  jour Spotto ». Pour arrêter : supprimer `APP_MIN_IOS_BUILD`. Ne jamais
  dépasser le build disponible sur l'App Store.

## 7. « Partager vers Spotto »

Si iOS ne rouvre pas Spotto après un partage, le partage n'est plus perdu :
il s'ouvre quand on ouvre Spotto à la main (dans les 24 heures).

Plan B si Apple refuse l'extension : retirer de `app.json` les deux entrées
`expo-share-intent` et `./plugins/extension-partage.js`, puis refaire un build
(à vérifier par ce build).

## 8. Notifications des nouveaux messages (coupées par défaut)

Spotto peut prévenir un membre sur son iPhone quand quelqu'un lui écrit
(« Nouveau message de @pseudo », jamais le texte du message). Tout est prêt
dans le code, mais **coupé** : tant que `PUSH_ENABLED` ne vaut pas `true` chez
Render, rien n'est envoyé et l'app ne demande jamais l'autorisation. Les
notifications passent par le service d'Expo, gratuit et sans clé à saisir.

Pour les allumer, dans cet ordre :

1. **Le projet relié à Expo** (section 1, `eas init`) : sans l'identifiant du
   projet dans `app.json`, l'app ne propose pas les notifications.
2. **La clé de notifications d'Apple, chez EAS.** Au prochain
   `eas build --profile preview --platform ios`, EAS propose de configurer les
   notifications (« Would you like to set up Push Notifications for your
   project? », libellé à vérifier) : répondre **oui**. EAS crée alors la clé
   de notifications d'Apple (« Apple Push Notifications service key ») dans
   votre compte Apple Developer et la garde pour vous. Autre chemin :
   `eas credentials` → iOS → le profil → « Push Notifications: Manage your
   Apple Push Notifications Key » → « Set up a new key » (libellés à
   vérifier). Pour contrôler : expo.dev → projet Spotto → **Credentials** →
   iOS : une clé de notifications y figure (à vérifier).
3. **Un nouveau build iPhone** (le module des notifications est natif) : une
   mise à jour à distance ne suffit pas. Si un build est déjà sur l'App Store
   ou TestFlight, augmenter d'abord `version` dans `app.json` (section 6). Un
   ancien build qui reçoit le nouveau code n'a simplement pas les
   notifications : rien ne plante.
4. **La migration 0035** : d'abord sur spotto-dev-2 (`pnpm --filter backend
   migrer-dev supabase/migrations/0035_notifications_telephone.sql --verifier
   supabase/verifications/0035-verification.sql`), puis sur spotto-prod, dans
   l'éditeur SQL de Supabase ; vérifier avec
   `supabase/verifications/0035-verification.sql` (une ligne, tout à `true`),
   puis noter la date dans `apps/backend/supabase/REGISTRE-MIGRATIONS.md`.
5. **L'interrupteur** : Render → spotto-api → Environment → ajouter
   `PUSH_ENABLED` = `true` (exactement, en minuscules), puis enregistrer
   (le serveur redémarre). Pour couper : supprimer la variable.
   `EXPO_ACCESS_TOKEN` ne sert que si la « sécurité renforcée des
   notifications » est activée dans le compte Expo (à vérifier) ; sinon, ne
   rien ajouter.

Ensuite, sur un iPhone avec le nouveau build : ouvrir une conversation où
l'on a reçu un message (ou en envoyer un) ; la feuille « Être prévenu de vos
nouveaux messages ? » s'affiche une fois, puis la fenêtre d'iOS. Le réglage
est aussi dans Réglages → « Notifications de messages ». Un message envoyé
depuis un autre compte fait arriver la notification ; la toucher ouvre la
conversation.

Avant d'allumer : faire relire le paragraphe « Expo » de la politique de
confidentialité (« [À vérifier] ») et revoir les réponses « App Privacy »
d'Apple (`app-store/CONFIDENTIALITE-APPLE.md`).

**Notifications d'activité** (lot « découverte », migration 0051 : un
« j'aime », un commentaire, un abonné, une mention). Les mêmes étapes 1, 2, 3
et 5 servent : le même build, la même clé d'Apple, le même `PUSH_ENABLED`. En
plus, la migration 0051 : d'abord sur spotto-dev-2 (`pnpm --filter backend
migrer-dev supabase/migrations/0051_notifications_activite.sql --verifier
supabase/verifications/0051-verification.sql`), puis sur spotto-prod ;
vérifier avec `supabase/verifications/0051-verification.sql` (une ligne,
tout à `true`), puis noter la date dans le registre. Sans 0051, rien ne
change : les quatre interrupteurs restent cachés et rien ne part. Le module
`expo-notifications` est déjà dans `package.json` : Expo applique son réglage
iOS de lui-même à la construction, rien à ajouter dans `app.json` (à
vérifier sur le premier build : la question des notifications d'EAS, étape 2).
Ensuite, sur un iPhone avec le nouveau build : Réglages → « Notifications
d'activité » montre quatre interrupteurs éteints ; en allumer un (la fenêtre
d'iOS s'ouvre si elle n'a encore jamais été montrée), puis, depuis un autre
compte, aimer une publication, la commenter, s'abonner ou mentionner : la
notification arrive (« @pseudo a aimé votre publication ») ; la toucher ouvre
la publication, le profil ou la liste des demandes. L'onglet Activité
propose aussi, une seule fois, de les activer toutes.

## 9. Lecteur intégré TikTok / Instagram : de retour, avec quatre interrupteurs

Mission « liens vidéo » (novembre 2026) : un lien TikTok ou Instagram, partagé
ou collé, ouvre la vidéo dans son **lecteur officiel**, et « Spotter ce
moment » en prend l'image. **Dans l'app**, cette image est uniquement
l'instantané de ce que la vue montre (`WKWebView.takeSnapshot`, module natif
local `apps/mobile/modules/spotto-player-snapshot`) : ni enregistrement de
l'écran, ni PDF, ni fichier de la plateforme téléchargé par l'iPhone. Si
l'instantané sort noir sur un vrai iPhone, on s'arrête là : aucune autre
méthode dans l'app sans décision du fondateur. L'instantané est effacé du
téléphone dès que la recherche est partie.

**Retours du build 3** (26 novembre 2026, sans changer le module natif) :
- **l'image du serveur** : pour une vidéo TikTok, quand l'interrupteur du
  serveur `VIDEO_LINK_FRAME_ENABLED` est allumé chez Render (coupé par
  défaut) et que le lecteur a donné son temps, l'app envoie à notre serveur
  l'adresse publique de la vidéo et le moment ; le service vidéo récupère la
  vidéo publique chez TikTok et en rend une seule image de ce moment, sans les
  pictogrammes de TikTok, sans IA et sans rien garder. Elle passe avant
  l'instantané, alors effacé. Jamais pour Instagram ;
- **l'instantané contrôlé**, en secours (et seule voie pour Instagram) : une
  image que l'app juge noire ou blanche est effacée et refusée, et pour
  TikTok seulement une image floue aussi (seuil de netteté encore à calibrer
  sur l'iPhone, avec des vidéos TikTok, `BLUR_LIMITS`, `blurCheckApplies`,
  `apps/mobile/src/lib/player-state.ts`) ; l'app passe alors à l'analyse, ou
  à l'écran de secours (après un refus pour flou, le lecteur reste proposé :
  `playerStaysOffered`, `apps/mobile/src/lib/player-decision.ts`) ;
- **l'accord** : plus d'écran à part, le premier appui sur Lecture vaut
  accord (rien n'est chargé chez TikTok ou Meta avant), retenu par
  plateforme et retirable dans Réglages (`PLAYER_CONSENT_BY_PLAY_BUTTON`,
  `apps/mobile/src/lib/spot-flags.ts` : à `false`, l'ancien écran revient,
  par un nouveau build).

Quatre interrupteurs indépendants :

- **deux options du build**, une par plateforme : `EXPO_PUBLIC_FEATURE_TIKTOK_PLAYER`
  et `EXPO_PUBLIC_FEATURE_INSTAGRAM_PLAYER` (réglages du build chez Expo).
  Allumées par défaut ; seule la valeur exacte `false` coupe un lecteur. Les
  deux à `false` : le module natif n'est même pas relié à l'app (le plugin
  `plugins/lecteur-integre.js` l'exclut du Podfile) ;
- **deux interrupteurs du serveur** (réponse de `/api/video-links/lookup`) :
  ils ne peuvent que **couper** un lecteur présent dans le build (l'écran
  « Spottez cette vidéo » prend sa place, ou l'analyse automatique si elle est
  allumée, voir ci-dessous), jamais en allumer un absent.

Un lecteur coupé, un accord refusé ou une vidéo qui ne se lit pas mènent à
l'écran de secours « Spottez cette vidéo » (capture d'écran, puis « Recherche
d'image » d'iOS 26 ou Partager → l'app), ou à l'analyse automatique si elle
est allumée (voir « La vidéo d'abord » ci-dessous). L'accord préalable (traceurs des
lecteurs) est demandé avant le premier lecteur (premier appui sur Lecture), et se retire dans Réglages.

**La vidéo d'abord** (retours du build 2, 24 novembre 2026, sans nouveau
build) : sur l'app iPhone, quand le lecteur peut s'ouvrir, il passe AVANT
l'analyse automatique du lien, même quand celle-ci est allumée
(`VIDEO_LINK_ANALYSIS_ENABLED`) ; « Trouver la pièce automatiquement » reste
un bouton sous « Spotter ce moment ». Analyse allumée, un lecteur coupé,
refusé (« Non merci, chercher automatiquement ») ou en échec mène à
l'analyse au lieu de l'écran de secours (sauf si l'analyse de ce lien vient
déjà d'échouer, par exemple la limite du jour : l'écran de secours). Une image noire, blanche ou
illisible prise par « Spotter ce moment » est refusée par un contrôle fait
dans l'app (en JS, il marche donc aussi avec les builds 1 et 2) : l'app passe
alors à l'analyse, ou à l'écran de secours. **Si l'image sort noire sur votre
iPhone** : mettez `TIKTOK_PLAYER_ENABLED=false` (ou
`INSTAGRAM_PLAYER_ENABLED=false`) chez Render ; les liens de cette plateforme
repartent vers la recherche automatique si l'analyse est allumée (sinon
vers l'écran de secours « Spottez cette vidéo »), sans nouveau build.

**Décision à confirmer avant tout envoi à Apple** (règles 5.2.2 et 5.2.3) :
la mission remet le lecteur et la prise d'image, actifs par défaut ; l'image du
moment par le service vidéo (`VIDEO_LINK_FRAME_ENABLED`) relève en plus de la
règle 5.2.3 (`app-store/NOTES-VALIDATION.md`, partie 1, point 12). Pour
envoyer un build sans eux : les deux variables à `false` chez Expo, puis un
nouveau build (le module est natif : une mise à jour à distance ne suffit
pas). Revoir alors les notes pour Apple et les réponses « App Privacy »
(`app-store/`).

## 10. L'icône de l'iPhone : à regarder sur le Mac avant un build

Depuis le 23 décembre 2026, l'icône est le logo validé « Le sillage » : le
« S » file sur une soie, et la soie se plisse derrière lui. Il existe en deux
versions : **ivoire avec un « S » noir** quand l'iPhone est en mode clair,
**noire avec un « S » ivoire** quand il est en mode sombre. L'iPhone la lit
dans `apps/mobile/assets/marque/Spotto.icon`, un dossier au format d'Apple
(« Icon Composer ») : `icon.json` et quatre dessins dans `Assets`, le « S » et
la soie, de jour et de nuit. Ce format ne peut pas être essayé sans Xcode :
regardez-le une fois sur le Mac avant le prochain build.

1. Dans le Finder, double-cliquez sur `Spotto.icon` : l'app Icon Composer
   s'ouvre (elle vient avec Xcode 26).
2. À gauche, deux calques : « S » au-dessus, « Fond » en dessous.
3. En bas, choisissez l'apparence claire (« Default ») : l'aperçu doit
   ressembler à `apps/mobile/assets/images/icon.png`, sans reflet ni effet de
   verre (désactivés exprès).
4. Choisissez l'apparence sombre (« Dark ») : le fond doit devenir noir et le
   « S » ivoire. C'est le point le plus important à regarder.
5. Choisissez l'apparence teintée (« Mono » ou « Tinted ») : le « S » doit rester
   bien lisible.
6. Fermez sans enregistrer.

⚠️ Si l'icône reste ivoire en apparence sombre, ou s'il manque le « S » ou
les plis de la soie : ne lancez pas le build, dites-le à Claude. Le dessin est bon, seule
l'écriture de `icon.json` serait à corriger.

Après le build, sur l'iPhone : touchez longuement l'écran d'accueil, puis
Modifier → Personnaliser → « Auto » (ou « Automatique »). L'icône suit alors
le mode clair ou sombre de l'iPhone. Sans ce réglage, elle garde l'apparence
choisie là ; elle ne suit jamais la couleur du fond d'écran.

Pour refaire toutes les images du logo (après un changement du dessin
seulement) : `pnpm --filter backend images-marque`. Pour changer la soie
elle-même, il faut d'abord la refaire : `apps/backend/scripts/soie-marque.py`
explique comment.
