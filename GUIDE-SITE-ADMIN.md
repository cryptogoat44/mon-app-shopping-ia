# Le site d'administration : l'installer, l'utiliser, le fermer

Ce guide se suit dans l'ordre, une action par étape. Rien n'est en ligne tant que vous n'êtes pas arrivé à l'étape 20.

Aucune adresse, aucun e-mail, aucun mot de passe ne s'écrit dans ce fichier ni ailleurs dans le projet : le dépôt est public. Ne les envoyez pas non plus dans une conversation.

## En deux minutes

Vous ouvrez une adresse. Trois portes se suivent :

1. **Cloudflare**, une entreprise dont garder les portes est le métier, vous reconnaît avec Face ID.
2. **Votre mot de passe**, celui d'un compte qui ne sert qu'à cela.
3. **Un code à 6 chiffres**, qui change toutes les 30 secondes.

La porte 1 seule montre quatre nombres, rien d'autre. Les trois portes ouvrent une session d'une heure, qui se ferme après 15 minutes sans rien faire.

ⓘ **À retenir.** Ce n'est pas la page qui protège : c'est le serveur. Il vérifie tout lui-même, à chaque demande. S'il ne peut pas vérifier, il refuse.

**Ce que l'étape 1 sait faire** : « Aujourd'hui » (signalements, recherche, état du service), « Sécurité » (journal, sessions, mode absence), les alertes et l'arrêt d'urgence. 

**Ce que l'étape 2 ajoute** : « Retours », pour lire les messages envoyés depuis l'app et y répondre. Elle s'allume à part, après tout le reste : « Ouvrir les messages des membres », plus bas.

**Ce que les étapes 3 et 4 ajoutent** : « Données », pour chercher un membre, lire ce qu'il a dans l'app, traiter un signalement et une demande de retrait. Elle s'ouvre à part elle aussi : « Ouvrir les données des membres », plus bas.

## Ce qu'il vous faut

| Quoi | Prix | Pourquoi |
|---|---|---|
| Une clé de sécurité (petit objet USB-C et sans contact) | 30 à 60 €, une fois | Rien ne s'ouvre sans elle si l'iPhone est perdu |
| Un compte Cloudflare | 0 € | La première porte et la page |
| Un compte Resend | 0 € | Vous écrire quand quelque chose se passe |
| Une imprimante, ou un stylo | | La fiche rouge |
| Votre Mac, avec Node.js | 0 € | Déjà installé si vous lancez l'app depuis le Mac |

⚠️ **Avant de commencer**, la version du serveur qui contient ce site doit être en service chez Render, et la copie du projet sur votre Mac à jour. Demandez à Claude de vous le confirmer.

⚠️ **Coût.** Si Cloudflare demande une carte bancaire ou un abonnement (environ 7 $ par mois), **arrêtez-vous** et dites-le à Claude avant d'accepter. Ces prix n'ont pas été vérifiés sur un vrai compte.

---

# Partie A · Vos affaires à vous

## 1. Achetez la clé de sécurité

Prenez une clé « FIDO2 » d'une marque connue (YubiKey, par exemple), avec USB-C et NFC (le sans-contact de l'iPhone). Elle vit avec vos clés de maison, **jamais avec le téléphone**.

**Comment vérifier** : posée en haut de l'iPhone, elle fait apparaître un message.

## 2. Créez la boîte e-mail réservée

Ouvrez une boîte neuve qui ne servira qu'à entrer. Son nom ne dit rien : ni le vôtre, ni celui de l'app.

⚠️ Ne l'ajoutez pas dans l'app Mail de l'iPhone. Qui tient cette boîte tient la première porte.

**Comment vérifier** : envoyez-lui un message depuis votre boîte de tous les jours, il arrive.

## 3. Protégez cette boîte avec la clé

Dans ses réglages de sécurité, ajoutez la clé (« clé d'accès » ou « clé de sécurité »), puis imprimez les codes de secours qu'elle propose.

**Comment vérifier** : dans une fenêtre privée, la boîte demande la clé.

## 4. Ajoutez la clé à vos autres comptes

Même geste pour GitHub, Render et Supabase, un compte à la fois. Le site ne vaut pas plus que ces trois-là : qui y entre peut changer le serveur.

**Comment vérifier** : chaque compte liste la clé dans ses réglages de sécurité.

---

# Partie B · Cloudflare, la première porte

Les noms de menus ci-dessous viennent de la documentation de Cloudflare. ⚠️ Ils peuvent avoir changé : si vous ne trouvez pas, envoyez une capture à Claude, **sans adresse ni e-mail visibles**.

## 5. Ouvrez le compte

Sur https://dash.cloudflare.com, avec la boîte réservée et un mot de passe neuf. Ajoutez la clé de sécurité à ce compte aussi.

**Comment vérifier** : vous vous déconnectez, puis vous rentrez avec la clé.

## 6. Mettez la page en ligne

Choisissez **un mot neutre**, sans rapport avec l'app ni avec vous. Il fera partie de l'adresse : `https://LE-MOT.….workers.dev`.

Dans le Terminal du Mac, placez-vous dans votre copie du projet, puis dans le dossier de la page :

```bash
cd apps/admin
```

Ouvrez l'accès à Cloudflare (une page s'ouvre, acceptez) :

```bash
npx wrangler@4.173.1 login
```

Envoyez la page, en remplaçant `LE-MOT` :

```bash
npx wrangler@4.173.1 deploy --name LE-MOT
```

Refermez l'accès, pour qu'aucune clé ne reste sur le Mac :

```bash
npx wrangler@4.173.1 logout
```

Si Cloudflare demande de choisir un « sous-domaine workers.dev », prenez là aussi un mot neutre.

**Comment vérifier** : la commande affiche l'adresse. Ouvrez-la : vous lisez « Entrée fermée. ». C'est normal, la porte n'est pas encore posée.

## 7. Donnez à la page l'adresse du serveur

Dans Cloudflare : **Workers & Pages** → votre mot → **Settings** → **Variables and Secrets** → **Add**.

| Nom | Valeur |
|---|---|
| `SERVER_URL` | L'adresse `https://…` de votre serveur, copiée depuis Render, sans rien après |
| `SENTRY_DSN` | La même valeur que `SENTRY_DSN` chez Render |

**Comment vérifier** : les deux noms sont dans la liste. Ils y restent à chaque nouvelle mise en ligne de la page.

## 8. Posez la porte

Toujours dans **Settings**, partie **Domains & Routes** : sur la ligne `workers.dev`, **Enable Cloudflare Access**. La ligne « Preview URLs » doit rester éteinte.

Cloudflare demande alors un « nom d'équipe » (Zero Trust) : encore un mot neutre.

**Comment vérifier** : dans une fenêtre privée, l'adresse n'affiche plus « Entrée fermée. » mais un écran de Cloudflare.

## 9. Une seule personne, une heure

Dans **Zero Trust** → **Access controls** → **Applications** → votre application :

- la règle (« policy ») : **Allow**, **Emails**, et **uniquement** l'e-mail de la boîte réservée ;
- la durée (« session duration ») : **1 hour**.

⚠️ Supprimez toute autre règle, surtout « Everyone » ou une règle qui laisse entrer tout le compte.

**Comment vérifier** : depuis une fenêtre privée, un autre e-mail est refusé.

## 10. Face ID

**Zero Trust** → **Integrations** → **Identity providers** → **Add an identity provider** → **Passkeys** → **Save**. Puis, dans votre application, **Login methods** : ne laissez que Passkeys, une fois l'iPhone, le Mac **et** la clé enregistrés.

⚠️ **Pas vérifié** : nous ne savons pas si l'offre gratuite le permet. Si « Passkeys » n'apparaît pas, laissez le code envoyé par e-mail (« One-time PIN ») et dites-le à Claude. La porte est alors plus faible : elle vaut ce que vaut la boîte réservée, d'où l'étape 3.

**Comment vérifier** : l'iPhone entre avec Face ID ; puis, dans une fenêtre privée du Mac, la clé suffit.

## 11. Notez deux valeurs

Elles iront chez Render. Ce ne sont pas des secrets, mais elles ne vont pas dans le dépôt.

- le nom d'équipe : ce qui précède `.cloudflareaccess.com` ;
- le numéro de l'application : **Application Audience (AUD) Tag**, 64 lettres et chiffres (dans les réglages de l'application, « Additional settings »).

**Comment vérifier** : le numéro fait bien 64 caractères.

---

# Partie C · Supabase, le compte

## 12. Passez la migration 0070

Suivez [MISE-EN-LIGNE.md](MISE-EN-LIGNE.md), section 1, avec le fichier `0070_site_administration.sql`, sur spotto-dev-2 d'abord, puis sur spotto-prod. S'il y a une migration 0069 « à appliquer », elle passe avant.

⚠️ Une migration change la base. Faites-la avec Claude, une étape à la fois.

**Comment vérifier** : le fichier `verifications/0070-verification.sql` ne rend que des `true`.

## 13. Créez le compte d'administration

Dans spotto-prod : **Authentication** → **Users** → **Add user** → **Create new user**. E-mail : la boîte réservée. Mot de passe : une phrase neuve de 16 caractères au moins, rangée dans l'app Mots de passe. Cochez « Auto Confirm User ».

⚠️ Ce n'est **pas** votre compte de tous les jours, et ne le devient jamais : dès l'étape 17, l'app le refuse partout.

**Comment vérifier** : il est dans la liste. Copiez son numéro (« User UID »).

## 14. Inscrivez-le comme administrateur

**Table Editor** → `admins` → **Insert row** → collez ce numéro dans `user_id` → **Save**.

**Comment vérifier** : une ligne de plus dans `admins`. Votre compte de tous les jours y reste, pour la modération dans l'app.

---

# Partie D · Les alertes et la fiche rouge

## 15. Resend, pour vous écrire

Ouvrez un compte sur https://resend.com **avec votre boîte de tous les jours**, celle où vous voulez recevoir les alertes. Sans nom de domaine à vous, Resend n'écrit qu'à l'adresse de ce compte : c'est exactement ce qu'il faut. Puis **API Keys** → **Create API Key**, permission « Sending access ».

⚠️ Cette clé est **un secret** : elle va chez Render et nulle part ailleurs.

**Comment vérifier** : la clé commence par `re_`. Elle ne s'affiche qu'une fois.

## 16. Imprimez la fiche rouge

C'est la feuille pour le jour où l'iPhone est perdu. Son adresse ferme tout, depuis n'importe quel téléphone. Dans le Terminal, dossier `apps/backend`, avec l'adresse de votre serveur :

```bash
npx tsx scripts/fiche-rouge.ts https://ADRESSE-DU-SERVEUR
```

Imprimez-la (ou recopiez-la à la main), gardez de côté la valeur `ADMIN_STOP_HASH`, puis fermez la fenêtre du Terminal.

⚠️ Ni photo, ni copie sur l'iPhone, ni envoi par message. Rangez-la avec vos papiers. Quelqu'un qui la trouverait pourrait fermer votre site, rien de plus.

**Comment vérifier** : relisez l'adresse de la feuille, lettre par lettre.

---

# Partie E · Render, puis l'ouverture

## 17. Remplissez les réglages

Chez Render : votre serveur → **Environment**. Ajoutez ces lignes, puis **Save**. Le serveur redémarre seul, en quelques minutes.

| Nom | Valeur |
|---|---|
| `ADMIN_ORIGIN` | L'adresse du site, `https://…workers.dev`, sans rien après |
| `ADMIN_GATE_TEAM` | Le nom d'équipe (étape 11) |
| `ADMIN_GATE_AUD` | Les 64 caractères (étape 11) |
| `ADMIN_GATE_EMAIL` | L'e-mail de la boîte réservée |
| `ADMIN_ACCOUNT_ID` | Le numéro du compte (étape 13) |
| `ADMIN_ALERT_EMAIL` | Votre boîte de tous les jours, celle du compte Resend |
| `ADMIN_ALERT_WORD` | Un mot à vous : il figure dans chaque vraie alerte. Un e-mail sans ce mot est un faux |
| `RESEND_API_KEY` | La clé de l'étape 15 |
| `ADMIN_STOP_HASH` | La valeur de l'étape 16 |
| `SUPABASE_ANON_KEY` | Si elle n'y est pas déjà : Supabase, **Project Settings** → **API Keys**, la clé « publishable » ou « anon » |

**Comment vérifier** : l'app marche comme avant. Le site, lui, est encore éteint.

## 18. Ouvrez la page d'installation, deux heures au plus

Toujours chez Render, ajoutez `ADMIN_ENROLL_UNTIL` avec une heure dans **moins de deux heures**, à l'heure de Paris, écrite ainsi :

```
2027-01-12 18:30
```

**Comment vérifier** : sur l'iPhone, l'adresse du site affiche « Installation des codes ».

## 19. Installez les codes, deux fois

Sur l'iPhone, dans cette page :

1. le mot de passe de l'étape 13, sans code (il n'y en a pas encore) → **Commencer** ;
2. **Préparer une application de codes** ;
3. **Ajouter à mon application** : choisissez l'app Mots de passe ;
4. recopiez à la main les lettres affichées sur une feuille : c'est la seconde copie ;
5. tapez le code affiché → **Confirmer**.

La page montre alors `ADMIN_FACTOR_IDS` et `ADMIN_PASSWORD_MARK`. Recopiez-les chez Render. Ce ne sont pas des secrets.

⚠️ La feuille des lettres vaut un iPhone : rangez-la avec la clé de sécurité, jamais avec la fiche rouge. Et enregistrez l'adresse du site en favori **maintenant** : entrez toujours par lui, jamais par un lien reçu.

**Comment vérifier** : sur le Mac, l'app Mots de passe affiche le même code que l'iPhone.

## 20. Allumez

Chez Render : **videz** `ADMIN_ENROLL_UNTIL`, puis `ADMIN_SITE_ENABLED` = `true`.

**Comment vérifier** : le site affiche « Aujourd'hui », avec les quatre nombres.

## 21. Première entrée

Touchez « Ouvrir ma session », tapez le mot de passe et un code, puis regardez :

- [ ] un e-mail « session ouverte » arrive dans votre boîte de tous les jours, **avec votre mot** ;
- [ ] « Sécurité » indique « Page et serveur à jour. » ;
- [ ] le journal montre « Session ouverte » ;
- [ ] tapez une fois un faux code : le site dit qu'il reste quatre essais ;
- [ ] « Fermer toutes mes sessions » vous met dehors ;
- [ ] pendant tout ce temps, l'app marche normalement.

⚠️ Si « Lecture seule » s'affiche, aucune alerte n'est partie : vérifiez `RESEND_API_KEY` et `ADMIN_ALERT_EMAIL`.

## 22. Répétition « iPhone perdu »

À faire une fois, un jour calme. **Tant qu'elle n'est pas faite, considérez que la fiche rouge ne marche pas.**

1. Posez l'iPhone dans une autre pièce.
2. Avec un autre téléphone, ouvrez l'adresse de la fiche rouge et touchez « Tout fermer ». Vous lisez « Tout est fermé ».
3. Sur le Mac, le site dit « arrêté par votre fiche rouge ». Une alerte est arrivée.
4. Ouvrez l'app sur l'autre téléphone : elle marche.
5. Rouvrez, avec le Mac et la clé de sécurité : « Rouvrir après un arrêt », plus bas.
6. Vérifiez que vous entrez **sans l'iPhone** : la clé ouvre la première porte, le Mac donne le code.
7. L'adresse est restée dans l'historique de l'autre téléphone : refaites l'étape 16, remplacez `ADMIN_STOP_HASH`, et déchirez l'ancienne feuille.

---

# Plus tard

## Rouvrir après un arrêt

1. Si l'iPhone est vraiment perdu : retirez-le d'abord de vos comptes (Apple, Cloudflare), puis suivez « Changer d'iPhone ».
2. Supabase, spotto-prod : **Table Editor** → `admin_state` → la seule ligne → `site_open` = **true** → **Save**.
3. Le mode absence s'éteint avec. Traitez les signalements dans l'app, puis relisez le journal.

**Comment vérifier** : le journal montre « Arrêt d'urgence », puis « Site rouvert ».

ⓘ Le site ne sait pas se rouvrir lui-même : un voleur s'en servirait le premier.

## Changer de mot de passe

1. Refaites l'étape 18 : le site se ferme pendant ce temps.
2. Entrez avec le mot de passe actuel **et** un code.
3. « Changer le mot de passe ».
4. Recopiez la nouvelle valeur `ADMIN_PASSWORD_MARK` chez Render, puis videz `ADMIN_ENROLL_UNTIL`.

⚠️ Ne le changez jamais depuis Supabase : le serveur croirait à un vol et fermerait tout.

## Changer d'iPhone

Comme « Changer de mot de passe », mais à la page d'installation : « En ajouter une autre », confirmez, puis « Retirer celle-ci » pour l'ancienne. Sans l'ancien iPhone, le code vient du Mac, ou des lettres de la feuille. Recopiez `ADMIN_FACTOR_IDS`. Enregistrez aussi le nouvel iPhone chez Cloudflare (étape 10).

## Partir en vacances

« Sécurité » → « Mode absence ». Jusqu'à votre retour, une publication, un commentaire, une pièce ou une collection se masque dès le premier signalement au lieu de trois.

⚠️ La promesse de 24 heures continue de courir, et un message ou un profil signalé ne se masque pas.

## Recevoir aussi une notification sur l'iPhone

Chez Render : `ADMIN_ALERT_MEMBER_ID` = le numéro de **votre compte de tous les jours** (Supabase, **Authentication** → **Users**), puis `ADMIN_ALERT_PUSH_ENABLED` = `true`. La notification ne part qu'à vous.

## Remettre la page en ligne

Quand Claude a changé la page : les commandes de l'étape 6, **avec le même mot**. Oublier `--name` crée une seconde page, fermée et vide : sans danger, à supprimer.

**Comment vérifier** : « Sécurité » indique « Page et serveur à jour. »

## Ouvrir les messages des membres

« Nous écrire » dans l'app et « Retours » dans le site vont ensemble. Tant que rien n'est allumé, l'app propose l'e-mail, comme avant.

Dans cet ordre :

1. Le site d'administration marche déjà (étape 21).
2. La politique de confidentialité dit que ces messages existent, qui les lit et combien de temps ils sont gardés.
3. La migration `0078_retours.sql` : [MISE-EN-LIGNE.md](MISE-EN-LIGNE.md), section 1. Sa vérification ne rend que des `true`.
4. La page remise en ligne (« Remettre la page en ligne »).
5. L'app qui contient l'écran « Nous écrire » est disponible.
6. Render, **spotto-api** : `SUPPORT_FORM_ENABLED` = `true`.

**Comment vérifier** : écrivez-vous un message depuis l'app, avec un compte d'essai. Il arrive dans « Retours », « À répondre 1 ». Répondez : la réponse part dix secondes après, et s'affiche dans l'app.

Ce qu'il faut savoir :

- Le but est de répondre **sous 3 jours** ; l'app ne le promet à personne. Une demande sur ses données a **un mois**, c'est la loi. L'e-mail de 8 h vous dit ce qui attend, celui de 19 h ce qui expire avant le lendemain matin.
- Une réponse s'annule pendant dix secondes. Après, elle est partie.
- Un code est demandé quand la réponse contient une adresse, un e-mail ou un numéro, et à partir de la sixième réponse dans la même heure.
- « Ne plus recevoir ses messages » dure 30 jours. Une demande sur ses données passe toujours.
- Tout s'efface 12 mois après le dernier échange ; la version, l'iPhone, l'écran et l'erreur, au bout de 30 jours.
- ⚠️ Ne copiez jamais le message d'un membre dans une conversation avec Claude : « Copier pour Claude » donne ce qu'il faut, sans son pseudo ni son texte.

Pour fermer : `SUPPORT_FORM_ENABLED` = `false`. Vous pouvez toujours lire et répondre à ce qui est déjà arrivé.

## Ouvrir les données des membres

« Données » reste fermée tant que la migration `0079_consultations.sql` n'est pas appliquée : le site dit « Pas encore en service ». C'est elle, l'interrupteur.

⚠️ **Dans cet ordre, sans rien sauter.** Ouvrir avant que la politique de confidentialité le dise serait lire les données des membres sans les avoir prévenus.

1. Le site d'administration marche déjà (étape 21), et « Retours » aussi.
2. La politique de confidentialité dit que l'équipe peut consulter un compte, dans quels cas, que chaque ouverture est notée, et pendant combien de temps. Elle nomme Cloudflare. Les membres déjà inscrits sont prévenus du changement.
3. L'écran Modération **de l'app** ne montre plus les messages voisins d'un message signalé, ou la politique continue de le dire.
4. La page remise en ligne (« Remettre la page en ligne »).
5. La migration `0079_consultations.sql` : [MISE-EN-LIGNE.md](MISE-EN-LIGNE.md), section 1. Sa vérification ne rend que des `true`.

**Comment vérifier** : « Données », cherchez votre propre compte, ouvrez-le. « Sécurité », « Journal », « Consultations » : la ligne y est.

Ce qu'il faut savoir :

- **Chaque lecture s'inscrit au journal avant de s'afficher.** Si le journal ne répond pas, rien ne s'ouvre. Il garde la date, ce qui a été ouvert et le compte concerné ; jamais un pseudo, un mot cherché ni un contenu.
- **Un motif et un code** sont demandés pour : une adresse e-mail, une recherche par e-mail, les essayages d'un membre, une publication « pour lui seul ».
- **Un message signalé** demande un code. Vous lisez ce message, et lui seul, jamais ceux d'à côté. Aucun autre message privé ne s'ouvre.
- **Masquer, retirer, annuler** demandent un code ; il vaut dix minutes. **Suspendre** en demande un à chaque fois.
- 30 fiches par heure, 100 par jour. Au-delà, le site attend : c'est ce qui limite les dégâts si quelqu'un entrait à votre place.
- « Pièces qui plaisent » ne montre qu'un nombre : les membres ont dit oui à des tendances sans lien avec un compte.
- ⚠️ Ne copiez jamais ce que vous lisez ici dans une conversation avec Claude.

Pour fermer : les lignes `drop function` en tête de la migration. Rien n'est perdu.

## Tout éteindre

Render : `ADMIN_SITE_ENABLED` = `false`. Les adresses du site n'existent plus. L'app continue, la fiche rouge aussi.

---

# Si un message s'affiche

| Le site dit | Ce que c'est | Quoi faire |
|---|---|---|
| « Entrée fermée. » | La porte de Cloudflare n'est pas posée | Étape 8 |
| « Cette entrée n'est pas reconnue » | Nom d'équipe, numéro ou e-mail mal recopié | Étape 17, comparez avec l'étape 11 |
| « Cette page n'est pas à l'adresse réglée » | `ADMIN_ORIGIN` | Exactement l'adresse, sans `/` ni rien après |
| « Il manque des réglages » | La page donne les noms | Étape 17 |
| « Pas encore en service » | La migration 0070 manque | Étape 12 |
| « Pas encore en service », dans « Retours » seulement | La migration 0078 manque | « Ouvrir les messages des membres » |
| « Pas encore en service », dans « Données » seulement | La migration 0079 manque | « Ouvrir les données des membres » |
| « Lecture seule » | Aucune alerte n'a pu partir à votre entrée : rien d'un membre ne s'ouvre | Vérifiez Resend, puis entrez de nouveau |
| « Le site est éteint chez Render » | Normal avant l'étape 20 | |
| « Votre entrée a plus d'une heure » | Normal | « Entrer de nouveau » |
| « Cinq codes refusés » | Fermé 30 minutes | Attendez. Ce n'était pas vous ? La fiche rouge |
| « Vérification impossible » | Supabase ou Cloudflare ne répond pas | Réessayez dans quelques minutes |
| « Le serveur ne répond pas » | Render dort ou est en panne | Attendez 10 minutes, puis ouvrez Render |
| « Votre session est fermée » juste après une mise en ligne du serveur | Normal : elle vit dans sa mémoire | Entrez de nouveau |

⚠️ **Une alerte sans que ce soit vous ?** La fiche rouge d'abord, les questions ensuite.

# Ce qui n'a pas été vérifié sur un vrai compte

Le serveur, la base et la page ont été essayés ensemble, sur l'ordinateur de Claude, avec de faux comptes. Restent à voir pour de vrai, pendant l'installation :

- Face ID dans l'offre gratuite de Cloudflare, et si une carte bancaire est demandée ;
- la porte devant une adresse `workers.dev`, et les noms exacts des menus ;
- le laissez-passer de Cloudflare qui arrive intact jusqu'à Render ;
- le code à 6 chiffres et le changement de mot de passe sur le vrai Supabase ;
- l'envoi des alertes par Resend, et la notification sur l'iPhone ;
- la page dans Safari, sur votre iPhone ;
- les photos des membres, lues dans le vrai stockage de Supabase, et celles qu'une décision en retire ;
- les alertes de Sentry reçues par e-mail quand le serveur est muet.

# Données personnelles

Le journal garde l'appareil et le pays de **vos** entrées, douze mois, puis s'efface seul. Il ne contient ni e-mail, ni pseudo, ni texte de membre. ⚠️ À dire à l'avocat : Cloudflare et Resend deviennent des prestataires. À l'étape 1, aucune donnée de membre ne passe par eux, seulement des nombres et vos propres alertes. **Avec « Retours », les messages des membres et vos réponses traversent Cloudflare** (la page y est servie ; rien n'y est gardé) : la politique de confidentialité doit nommer Cloudflare avant d'allumer `SUPPORT_FORM_ENABLED`. Resend, lui, ne reçoit toujours que des nombres.

**Avec « Données », ce que vous ouvrez traverse aussi Cloudflare**, sans y rester. Ajoutez cette consultation au registre des données, et faites valider par l'avocat les phrases de la politique avant d'appliquer la migration 0079.
