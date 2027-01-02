# Mettre en ligne le build 17, pas à pas

*Écrit le 1er janvier 2027, pour le fondateur. Une étape à la fois : ne passez à la suivante que si « C'est bon si » est vrai. En cas de doute, arrêtez-vous et donnez le message à Claude.*

L'ordre : **GitHub, le serveur, le site, Apple, l'app, la copie, la base, les photos.** Le nouveau serveur marche avec la base d'aujourd'hui ; l'ancien serveur, lui, ne saurait pas lire la nouvelle base. D'où la base presque à la fin.

Rien ne s'allume tout seul : essayage, abonnements, affiliation, statistiques et site d'administration restent éteints.

## 1. GitHub

À écrire à Claude : « Fusionne le build 17 ».

C'est bon si : Claude répond que `main` est à jour et donne les 7 caractères de la version.

## 2. Le serveur (Render, 5 minutes)

1. Ouvrez https://spotto-api.onrender.com/health et notez la `version` : c'est celle à laquelle revenir.
2. https://dashboard.render.com → **spotto-api** → **Manual Deploy** → **Deploy latest commit**.
3. Onglet **Events** : attendez « Deploy live ».

C'est bon si : la page `/health` affiche les 7 caractères donnés par Claude.

Sinon : **Events** → la mise en ligne d'avant → **Rollback**. À cette étape, le retour est sans risque : la base n'a pas changé.

## 3. Le site (Render, 5 minutes)

Même chose avec **mon-app-shopping-ia-web**.

C'est bon si : le site s'ouvre, et une recherche avec une photo donne des résultats.

## 4. Apple : la tranche d'âge (5 minutes, une seule fois)

developer.apple.com → **Certificates, Identifiers & Profiles** → **Identifiers** → Spotto (pas l'extension de partage) → **Capabilities** → cochez **Declared Age Range** (nom à vérifier à l'écran) → **Save**.

C'est bon si : la case reste cochée quand vous rouvrez la page. Le détail : `apps/mobile/app-store/CONTROLE-BUILD.md`, partie A.

## 5. L'app (Mac, puis TestFlight)

Sur le Mac, une commande à la fois :

```bash
cd ~/Desktop/Spotto
```

```bash
git clone https://github.com/cryptogoat44/mon-app-shopping-ia.git spotto-testflight17
```

```bash
cd spotto-testflight17
```

```bash
pnpm install
```

```bash
cd apps/mobile
```

```bash
eas build --profile preview --platform ios --auto-submit
```

Si Expo demande de mettre à jour le profil d'Apple (à cause de la tranche d'âge), répondez oui.

C'est bon si : le build 17 s'ouvre sur votre iPhone et qu'une recherche marche.

## 6. La copie de secours (Mac, 5 minutes)

⚠️ **La base n'a aucune sauvegarde.** Cette copie est votre seul retour possible. Faites-la juste avant l'étape 7, le même jour.

```bash
cd ~/Desktop/Spotto/spotto-testflight17
```

```bash
bash apps/backend/scripts/copie-de-secours.sh
```

L'outil demande la ligne « Session pooler » (Supabase, projet **spotto-prod**, bouton **Connect**), puis le mot de passe de la base. Le mot de passe se tape dans le Terminal, jamais dans la conversation avec Claude.

C'est bon si : « COPIE FAITE ET RELUE » s'affiche, avec votre nombre de comptes.

## 7. La base (Supabase, 10 minutes)

Ce fichier est déjà passé sur la base d'essai (spotto-dev-2) le 31 décembre 2026 : 13 lignes sur 13 à `true`. S'il change d'ici là, il y repasse d'abord.

1. Sur le Mac, copiez tout le fichier d'un coup :

```bash
pbcopy < apps/backend/supabase/mise-en-ligne/prod-4-build-17-production.sql
```

2. Supabase → **spotto-prod** → **SQL Editor** → **New query** → collez → **Run**. Supabase prévient d'une « destructive operation » : c'est attendu pour ce fichier, confirmez.
3. La vérification, de la même façon, dans une nouvelle requête :

```bash
pbcopy < apps/backend/supabase/mise-en-ligne/prod-4-build-17-verification.sql
```

C'est bon si : 13 lignes, toutes avec `tout_est_bon` = `true`.

Sinon, deux cas :

- **Un message rouge au point 2** : rien n'a changé (tout passe, ou rien ne passe). Copiez-le à Claude, sans rien relancer.
- **Une ligne à `false` au point 3** : ⚠️ la base, elle, a changé. Ne relancez rien, ne remettez pas l'ancien serveur, copiez le tableau à Claude.

⚠️ Si l'éditeur refuse le fichier parce qu'il est trop gros (228 Ko, jamais essayé à cette taille), dites-le : Claude donnera l'autre chemin, par le Terminal, comme le 15 novembre.

Ce qui change aussitôt : 250 recherches par mois pour un compte gratuit, et des adresses de photos qui expirent. ⚠️ Chez Render, les plafonds `SERPAPI_DAILY_CAP` (25) et `SERPAPI_MONTHLY_CAP` (225) valent pour tous les membres ensemble, et restent tant que l'offre gratuite de SerpApi est utilisée. Ils montent avec l'offre payante, **avant** d'ouvrir l'app au public.

## 8. Le lendemain : fermer les photos

Un jour plus tard au moins, avec Claude : `apps/backend/scripts/fermer-photos.ts`, d'abord à blanc, puis pour de vrai. ⚠️ Ensuite, plus de retour à un serveur d'avant le build 17 sans rouvrir les photos.

## Revenir en arrière

| Où vous en êtes | Le retour |
|---|---|
| Étapes 2 à 6 | Render → **Rollback** sur le serveur et le site. Aucune donnée perdue. |
| Étape 7, dès que le premier fichier est passé (même si une ligne affiche `false`) | Ne remettez pas l'ancien serveur. Claude prépare la correction. |
| Données abîmées | La copie de l'étape 6, avec Claude : tout ce qui a été fait depuis est perdu. |
