# Clé volée : la remplacer

*Pour le fondateur. État au 30 décembre 2026. À imprimer et à garder avec vos codes de secours. Les mentions « à vérifier » signalent un nom de bouton que Claude n'a pas pu contrôler.*

Une **clé** est un mot de passe entre deux services : le serveur s'en sert pour parler à la base, au moteur de recherche, à l'IA. Qui a la clé peut faire la même chose que le serveur.

**Considérez une clé comme volée** si elle est passée, même une minute, dans un message, un e-mail, une capture d'écran, une conversation avec une IA ou un fichier envoyé sur GitHub ; si un ordinateur ou un compte où elle se trouve est perdu ou piraté ; ou si une facture monte sans raison. Effacer le message ne suffit pas.

> ⓘ **À retenir**
> - **Une clé par usage.** On remplace celle qui a fuité, sans toucher aux autres.
> - **La nouvelle d'abord, l'ancienne ensuite.** Supprimer l'ancienne en premier arrête l'app pour tout le monde.
> - **Une exception** : si quelqu'un se sert de la clé de la base **en ce moment** (des données changent ou disparaissent), supprimez-la tout de suite. L'app s'arrête quelques minutes ; c'est le bon choix.
> - Une clé se copie directement d'un site à l'autre. Jamais dans un message, une note, un fichier ou la conversation.

## Les cinq gestes, toujours dans cet ordre

1. **Créer** une nouvelle clé, chez le service qui la donne (tableau ci-dessous).
2. **La coller** dans Render → le service concerné → **Environment**, à la place de l'ancienne valeur, puis enregistrer **et redéployer**. Une variable ne compte qu'après un nouveau déploiement.
3. **Vérifier** : <https://spotto-api.onrender.com/health/deep> répond « ok », et le geste de la dernière colonne marche dans l'app.
4. **Supprimer l'ancienne** chez le service. Tant que ce n'est pas fait, le voleur s'en sert encore. ⚠️ C'est définitif : relisez le nom de la clé avant de cliquer.
5. **Regarder ce qui a été fait avec** : la consommation du service, et ses dernières factures. Puis prévenez Claude, en donnant **le nom** de la clé et l'heure, jamais la clé.

## Quelle clé, où, comment vérifier

| Clé (nom dans Render) | Où la remplacer | Ce que le voleur peut faire | Vérifier que la nouvelle marche |
|---|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` de **spotto-api** | Supabase → spotto-prod → **Project Settings** → **API Keys** → **Secret keys** | **Lire et modifier toute la base.** Le plus grave | Se connecter dans l'app et ouvrir le Fil |
| `SUPABASE_SERVICE_ROLE_KEY` de la **copie des photos** | Au même endroit : la clé `copie_photos` | La même chose : cette clé ouvre aussi toute la base | Render → la tâche → **Trigger Run** |
| `PHOTO_BACKUP_S3_ACCESS_KEY_ID` et `PHOTO_BACKUP_S3_SECRET_ACCESS_KEY` | Cloudflare → R2 → **Manage API tokens** (à vérifier) | Lire ou effacer la copie des photos | Render → la tâche → **Trigger Run** |
| Clé d'API de Render (sur le Mac, pas dans Render) | Render → **Account Settings** → **API Keys** (à vérifier), puis sur le Mac `pnpm --filter backend configurer-render` | Changer le serveur **et lire toutes ses clés** : remplacez ensuite tout ce tableau | `pnpm --filter backend render-bride` répond |
| `SERPAPI_KEY` | serpapi.com, page de votre clé (à vérifier) | Dépenser vos recherches | Une recherche dans l'app (elle coûte un crédit) |
| `ANTHROPIC_API_KEY` | La console d'Anthropic, clés d'API | Dépenser votre crédit d'IA | Une fonction de l'IA dans l'app, si elle est allumée |
| `FASHN_API_KEY`, `DECART_API_KEY` | Le compte FASHN ou Decart, clés d'API | Dépenser votre crédit d'essayage | Un essayage, s'il est allumé |
| `AWIN_API_TOKEN` | Votre compte Awin, accès à l'API (à vérifier) | Lire vos ventes et vos commissions | Le journal du serveur, le lendemain |
| `EXPO_ACCESS_TOKEN` | expo.dev → **Access tokens** (à vérifier) | Agir sur votre compte Expo, selon les droits de la clé | Recevoir une notification |
| `VIDEO_WORKER_SECRET` | Aucun service : un nouveau mot de passe long, tiré au hasard, **le même** dans spotto-api et dans le service vidéo | Se servir du service vidéo, seulement s'il peut l'atteindre | Ouvrir un lien vidéo dans l'app |

`SENTRY_DSN`, `SUPABASE_URL` et la clé publique de Supabase (`sb_publishable_…`) ne sont pas des secrets : rien à remplacer.

Les clés de **spotto-dev-2** (les secrets de GitHub et le fichier `.env` du Mac) n'ouvrent que la base d'essai. Elles se remplacent de la même façon.

## La clé de la base : trois précisions

1. **Au nouveau format** (`sb_secret_…`), chaque clé se supprime seule, et vous pouvez en avoir plusieurs. Personne n'est déconnecté.
2. **À l'ancien format** (`eyJ…`, « service_role »), elle est commune à tout le projet et ne se supprime pas seule. N'essayez pas seul : prévenez Claude avant de désactiver les anciennes clés, car d'autres services peuvent encore s'en servir et les membres peuvent devoir se reconnecter.
3. Les liens de boutique déjà ouverts ne diront plus de quelle pièce il s'agit : l'app posera sa question « Vous l'avez achetée ? », comme avant. Rien d'autre ne change.

⚠️ **Des données ont pu être lues ?** Si la clé de la base a fuité, des données de membres ont peut-être été vues. La loi (RGPD, article 33) demande de prévenir la CNIL **dans les 72 heures** après l'avoir appris, sauf si le risque pour les personnes est improbable. Notez l'heure, gardez les preuves, et appelez votre avocat le jour même.

## Si c'est un compte entier qui est piraté

Render, Supabase, GitHub, Apple, Expo ou votre boîte e-mail : la clé ne suffit pas, changez d'abord le compte.

1. Le **mot de passe** du compte, puis « déconnecter tous les appareils ».
2. La **double vérification** : retirez tout appareil que vous ne reconnaissez pas.
3. Ensuite seulement, **toutes** les clés que ce compte montrait. Pour Render, c'est tout le tableau ci-dessus, en commençant par la base.
