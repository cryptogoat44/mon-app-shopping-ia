// Lecteur officiel TikTok, iPhone : le son sort de la vidéo elle-même. Logique pure, testée. Aucun appel réseau.
//
// Retours du fondateur sur le build 14 (27 et 28 décembre 2026) : à la reprise, un grésillement et un décalage ; et le
// bouton du son « ne coupe pas le son ». Ses enregistrements des 13 et 14 décembre n'ont aucun de ces défauts. Entre les
// deux, le lecteur de TikTok a changé (fichier 483.e7ad9e29ea.js, daté du 15 décembre) : dès que le son s'ouvre, il fait
// passer celui de la vidéo par le moteur sonore du navigateur (Web Audio) pour égaliser le volume. Or sur iPhone,
// d'après le code de WebKit (version de développement, pas forcément celle de son téléphone) :
// - le son pris par Web Audio l'est avant le réglage « muet » de la vidéo : la couper ne coupe plus rien ;
// - Web Audio demande à l'iPhone de tout petits paquets de son (128 échantillons), et la pause faite par le téléphone
//   arrête aussi ce moteur, qui doit redémarrer à chaque reprise.
//
// Ce script retire Web Audio au seul cadre du lecteur de TikTok, avant son premier script. TikTok prévoit ce cas
// (navigateur sans Web Audio) : il garde le son normal de la vidéo, sans égaliser le volume. Le script ne lit rien de la
// page, n'y change rien d'autre, ne lui parle pas et ne parle pas à l'app. Partout ailleurs (notre page hôte, un autre
// cadre, Instagram), il ne fait rien.
import { TIKTOK_ORIGIN } from "./player-link";

export const TIKTOK_SOUND_SCRIPT = `(function () {
  try {
    if (window.top === window || location.origin !== "${TIKTOK_ORIGIN}") return;
    ["AudioContext", "webkitAudioContext"].forEach(function (name) {
      Object.defineProperty(window, name, { value: undefined, configurable: true, writable: true });
    });
  } catch (error) {}
})();
true;`;
