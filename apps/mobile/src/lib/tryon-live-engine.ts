// Le moteur du miroir (essayage en direct, iPhone) : WebRTC par LiveKit, et le SDK de Decart. Chargé au premier miroir
// seulement, jamais à l'ouverture de l'app ; jamais sur le site.
// ⚠️ LE SON. Les lecteurs TikTok et Instagram tiennent à la session audio de l'iPhone telle qu'elle est : rien ici ne doit la
// toucher, ni prendre le micro. Relu dans les sources des modules installés :
// - `registerGlobals` de LiveKit règle tout seul la session audio au démarrage de son moteur : `autoConfigureAudioSession: false` ;
// - le moteur audio de WebRTC est verrouillé avant toute connexion (`setEngineAvailability`, ni entrée ni sortie) : même un
//   son reçu ne le démarrerait pas ;
// - à l'appelant : `getUserMedia({ audio: false, … })`, et ne jamais appeler AudioSession (startAudioSession, configureAudio,
//   setAppleAudioConfiguration, selectAudioOutput).
// Ne jamais importer « @livekit/react-native », « @livekit/react-native-webrtc », « livekit-client » ni « @decartai/sdk »
// ailleurs qu'ici ou en type (tests/essayage-video-miroir.test.ts) : leur simple lecture crée le module natif.
// LA PRÉPARATION. LiveKit se prépare avant que son module natif se crée (encodeur vidéo en plusieurs tailles) : son mode
// d'emploi le fait au lancement de l'app, notre module local le fait ici, au premier miroir (modules/mirror-picture). Un build
// sans lui garde l'encodeur ordinaire : le miroir marche quand même.
// LE RESTE DE L'APP. Ce que LiveKit pose dans l'espace commun est rendu ou retiré (lib/tryon-mirror-globals.ts), et ses
// journaux sont éteints : ils écriraient l'adresse de la session, jeton compris.
import { requireOptionalNativeModule } from "expo";
import { guardGlobals, type GlobalsGuard } from "./tryon-mirror-globals";

export type LiveKit = typeof import("@livekit/react-native");
export type LiveWebRTC = typeof import("@livekit/react-native-webrtc");
export type LiveDecart = typeof import("@decartai/sdk");

export interface LiveEngine {
  webrtc: LiveWebRTC;
  decart: LiveDecart;
}

let engine: Promise<LiveEngine> | null = null;
let globals: GlobalsGuard | null = null;

async function open(): Promise<LiveEngine> {
  await requireOptionalNativeModule<{ prepare?: () => Promise<void> }>("MirrorPicture")?.prepare?.().catch(() => {});
  globals = guardGlobals();
  const livekit = await import("@livekit/react-native");
  livekit.setLogLevel("silent");
  livekit.registerGlobals({ autoConfigureAudioSession: false });
  globals.settle();
  await livekit.AudioDeviceModule.setEngineAvailability(livekit.AudioEngineAvailability.none);
  const [webrtc, decart] = await Promise.all([import("@livekit/react-native-webrtc"), import("@decartai/sdk")]);
  return { webrtc, decart };
}

/** Le moteur, prêt et muet. Un échec se redemande. */
export function openLiveEngine(): Promise<LiveEngine> {
  globals?.takeOut();
  engine ??= open().catch((error: unknown) => {
    engine = null;
    throw error;
  });
  return engine;
}

/** Le miroir est quitté : ce qu'il avait ajouté à l'espace commun s'en va avec lui ; openLiveEngine le remet. */
export function leaveLiveEngine(): void {
  globals?.putAway();
}
