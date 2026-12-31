# Spotto : l'app iPhone et le site

Ce dossier contient l'app iPhone de Spotto et son site, écrits avec Expo (React Native) à partir du même code. Le serveur est
dans [apps/backend](../backend).

Le dépôt utilise **pnpm**, avec des versions figées : jamais `npm install` ici, qui créerait un second fichier de versions.

Les commandes, à lancer à la racine du dépôt :

| Commande | Ce qu'elle fait |
| --- | --- |
| `pnpm install --frozen-lockfile` | Installe tout, aux versions figées |
| `pnpm mobile:start` | Lance l'app : touche « w » pour le site dans le navigateur |
| `pnpm --filter mobile test` | Les tests de l'app |

Les guides :

- [SETUP.md](../../SETUP.md) : installer le projet et le lancer sur un ordinateur ;
- [BUILD-IPHONE.md](BUILD-IPHONE.md) : les builds de l'app iPhone, leurs réglages et les corrections après la sortie ;
- [app-store/CONTROLE-BUILD.md](app-store/CONTROLE-BUILD.md) : la liste de contrôle à refaire avant chaque build envoyé à Apple.
