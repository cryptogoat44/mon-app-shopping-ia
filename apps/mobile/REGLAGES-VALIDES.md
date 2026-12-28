# Réglages validés sur iPhone (build 10)

Ces réglages ont été essayés un par un sur l'iPhone du fondateur, les 13 et 14 décembre 2026, et confirmés.
Ils doivent tous être présents dans le build 10, tels quels.

**Garde-fou :** le test `tests/reglages-valides.test.ts` échoue si l'un d'eux change. Un échec de ce test ne se
« corrige » pas en modifiant le test : il faut d'abord l'accord du fondateur.

## Vidéos TikTok

| Ce qui a été validé | Réglage | Commit |
| --- | --- | --- |
| La pause : l'image s'arrête à l'instant du toucher, sans vidéos suggérées | vue figée posée par l'iPhone, image de l'écran | 836462f et suivants |
| La pause dès que le doigt se pose (bouton et toucher sur la vidéo) | `usePressAtOnce` ; le lever du doigt du même geste n'agit jamais une seconde fois (relecture du build 10) | 3c8c57e |
| La reprise au premier toucher sur une vidéo en pause | `tapAtOnce` | 3c8c57e |
| La reprise repart exactement de l'image arrêtée, sans recul | aucun saut avant `play` | a27665e |
| L'image arrêtée s'efface dès que la vidéo repart | 30 ms après « lecture », fondu de 70 ms | 496a2b6 |
| Le son revient sans coupure à la reprise | coupé sous l'image arrêtée, rendu 150 ms après « lecture » | c7fa0dd, 496a2b6 |
| Le son de TikTok sort de la vidéo elle-même, comme les 13 et 14 décembre : le bouton du son le coupe vraiment, sans grésillement à la reprise | Web Audio retiré au cadre de TikTok (`lib/tiktok-sound-script.ts`), depuis que TikTok y fait passer le son (son lecteur du 15 décembre) ; confirmé par le fondateur sur son iPhone le 28 décembre 2026 | build 15 |
| La boucle : la vidéo repart de 0 sans arrêt | saut à 0 à 0,3 s de la fin | 710086c |
| L'image de TikTok en pause est grossie de 5 % (zone tracée rapportée) | facteur 1,05 | 836462f |

## Photos TikTok

| Ce qui a été validé | Réglage | Commit |
| --- | --- | --- |
| Plus de photos coupées en deux : l'image n'est gardée qu'au repos | 0,7 s après l'annonce ; deux prises identiques à 0,15 s d'écart | cc83d5e |
| La musique par défaut part toute seule à l'ouverture | aucune pause ni coupure du son à l'ouverture | 3bdd9e2 |
| Les points : le plus gros au milieu, taille décroissante, glissement | diamètres 10 / 7,5 / 6,5 / 5,5 / 4,5 puis 4 ; 260 ms | f4d485c |
| Doigt tenu au bout des points : les photos défilent | 350 ms puis une photo toutes les 200 ms | 1fa3e36 |

## Instagram (photos et vidéos)

| Ce qui a été validé | Réglage | Commit |
| --- | --- | --- |
| Photos instantanées et qui défilent sous le doigt | copie immédiate, parcours en coulisse (70 ms par photo, après 0,7 s) | 690811e, 40ba123, 458fb7f |
| Plus de blanc entre les photos ni à l'ouverture | fond du lecteur #1E1C1A, attente de la photo d'arrivée | 99e3119, 2bbcbfd |
| Pas de cadre sombre à la pause d'une vidéo | le fond du lecteur n'est jamais pris pour une image | 9b75485 |
| La boucle des vidéos | relance au bout | 710086c |
| Ouverture sans sursaut, deuxième photo d'une publication de deux photos | marges dès la première image ; cases côte à côte | 82d6916 |
| Pas de son sur les photos Instagram | décision du 14 décembre : la carte officielle d'Instagram ne le fournit pas | — |

## L'écran du lecteur (toutes les plateformes)

| Ce qui a été validé | Réglage | Commit |
| --- | --- | --- |
| Quand on entoure, le cadre rétrécit d'un seul mouvement fluide | glissement sur le fil de l'affichage | faa13f6 |
| Ouverture par un partage : l'accueil de Spotto ne se montre pas | caché pendant la lecture du partage (2,5 s au plus), au démarrage de l'app comme quand un partage arrive pendant que le lecteur est ouvert (relecture du build 10) | 3443c15, 82d6916 |
| « Préparation de la vidéo… » là dès l'arrivée (plus de bande qui apparaît) | ligne et texte sans délai | 3c8c57e |
| Plus de fond plus large que le cadre pendant la préparation (le « flash » de 6,0 s) | la couche de tracé ne dessine rien tant qu'elle n'est pas mesurée (`placeholder={false}`) | 4fe5ffc |
| Le zoom reste tenu au lever des doigts, pour entourer avec précision | agrandissement en 240 ms ; retour à ×1 (deux touchers) au ressort 260 / 26 / 1 | 918d939 |
