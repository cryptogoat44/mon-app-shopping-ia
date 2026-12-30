// Essayage virtuel, modes « Vidéo » et « Miroir » (30 décembre 2026) : ce que l'app construite doit avoir pour eux, et
// qu'aucun module d'Expo ne pose. Le plugin de LiveKit pour Expo ferait la première partie ; il n'est pas installé.
//
// 1. AppDelegate.swift : `LivekitReactNative.setup()`, avant React Native (README de @livekit/react-native 2.11.1). Relu dans
//    ios/LivekitReactNative.m : il choisit l'encodeur vidéo en plusieurs tailles, dont le miroir a besoin, et prépare l'objet
//    qui traiterait le son. Il n'ouvre ni caméra ni micro, et ne touche pas à la session audio de l'iPhone : les lecteurs
//    TikTok et Instagram gardent leurs réglages. Le module lui-même ne se crée qu'au premier miroir (src/lib/tryon-live-engine.ts).
// 2. Info.plist : le texte du micro. L'app ne le demande jamais et n'enregistre aucun son, mais la bibliothèque WebRTC et le
//    module de la caméra contiennent les appels qui le feraient : Apple refuse alors l'envoi d'une app sans ce texte
//    (ITMS-90683), même jamais montré. Le texte le dit tel quel.
//
// ⚠️ Dans app.json, AVANT « expo-image-picker » et « expo-camera » : tous deux retirent le texte du micro
// (`microphonePermission: false`), et les modules s'exécutent dans l'ordre inverse de leur déclaration. Celui-ci a ainsi le
// dernier mot. Vérifié sans Xcode par tests/essayage-direct-config.test.ts.
const { withAppDelegate, withInfoPlist } = require("expo/config-plugins");

const IMPORT = "import livekit_react_native";
const SETUP = "LivekitReactNative.setup()";
const APRES_IMPORT = /^import ReactAppDependencyProvider[ \t]*$/m;
const AVANT_REACT = /^([ \t]*)let delegate = ReactNativeDelegate\(\)[ \t]*$/m;

/** AppDelegate.swift où LiveKit est préparé avant React Native. Déjà fait : inchangé (prebuild relancé). */
function preparerAppDelegate(contenu) {
  if (contenu.includes(SETUP)) return contenu;
  if (!APRES_IMPORT.test(contenu) || !AVANT_REACT.test(contenu)) {
    throw new Error("plugins/essayage-direct.js : AppDelegate.swift n'a plus la forme attendue ; le miroir ne peut pas être préparé.");
  }
  return contenu
    .replace(APRES_IMPORT, `import ReactAppDependencyProvider\n${IMPORT}`)
    .replace(AVANT_REACT, `$1// Le miroir de l'essayage : plugins/essayage-direct.js.\n$1${SETUP}\n\n$1let delegate = ReactNativeDelegate()`);
}

/** Info.plist avec le texte du micro. */
function poserTexteMicro(infoPlist, texte) {
  if (typeof texte !== "string" || !texte.trim()) throw new Error("plugins/essayage-direct.js : le texte du micro (« microphonePermission ») est absent d'app.json.");
  return { ...infoPlist, NSMicrophoneUsageDescription: texte };
}

module.exports = function withEssayageDirect(config, { microphonePermission } = {}) {
  config = withAppDelegate(config, (etape) => {
    etape.modResults.contents = preparerAppDelegate(etape.modResults.contents);
    return etape;
  });
  return withInfoPlist(config, (etape) => {
    etape.modResults = poserTexteMicro(etape.modResults, microphonePermission);
    return etape;
  });
};
module.exports.preparerAppDelegate = preparerAppDelegate;
module.exports.poserTexteMicro = poserTexteMicro;
