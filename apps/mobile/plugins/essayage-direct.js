// Essayage virtuel, modes « Vidéo » et « Miroir » (30 décembre 2026) : ce que l'app construite doit avoir pour eux, et
// qu'aucun module d'Expo ne pose : le texte du micro, dans Info.plist. L'app ne demande jamais le micro et n'enregistre aucun
// son, mais la bibliothèque WebRTC et le module de la caméra contiennent les appels qui le feraient : Apple refuse alors l'envoi
// d'une app sans ce texte (ITMS-90683), même jamais montré. Le texte le dit tel quel.
//
// Rien n'est ajouté au lancement de l'app (AppDelegate.swift) : LiveKit se prépare au premier miroir, par notre module local
// (modules/mirror-picture, `prepare`), et non chez tous les membres à chaque ouverture.
//
// ⚠️ Dans app.json, AVANT « expo-image-picker » et « expo-camera » : tous deux retirent le texte du micro
// (`microphonePermission: false`), et les modules s'exécutent dans l'ordre inverse de leur déclaration. Celui-ci a ainsi le
// dernier mot. Vérifié sans Xcode par tests/essayage-direct-config.test.ts.
const { withInfoPlist } = require("expo/config-plugins");

/** Info.plist avec le texte du micro. */
function poserTexteMicro(infoPlist, texte) {
  if (typeof texte !== "string" || !texte.trim()) throw new Error("plugins/essayage-direct.js : le texte du micro (« microphonePermission ») est absent d'app.json.");
  return { ...infoPlist, NSMicrophoneUsageDescription: texte };
}

module.exports = function withEssayageDirect(config, { microphonePermission } = {}) {
  return withInfoPlist(config, (etape) => {
    etape.modResults = poserTexteMicro(etape.modResults, microphonePermission);
    return etape;
  });
};
module.exports.poserTexteMicro = poserTexteMicro;
