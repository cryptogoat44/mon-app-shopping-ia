import { MirrorCameraDenied, type MirrorCamera, type MirrorLoss, type MirrorProvider } from "./mirror-link";
import { leaveLiveEngine, openLiveEngine, type LiveEngine } from "./tryon-live-engine";

// Le miroir par Decart : le seul fichier qui connaît son SDK (relu en entier, version 0.3.0). Ce qui protège le membre et la
// dépense :
// - UNE session par jeton. Le SDK recompose tout seul un appel refusé, puis une session tombée, et chaque recomposition en
//   paierait une autre : `retries: 0`, le jeton donné une seule fois (la deuxième demande est refusée, ce qui arrête le SDK
//   net), et la session coupée au premier signe de « reconnecting ». Une coupure de réseau d'un instant est rattrapée par
//   LiveKit DANS la même session, sans passer par là ;
// - aucun son : la caméra seule est ouverte, et sans son envoyé le SDK n'en reçoit pas ;
// - rien n'est mesuré ni écrit : `telemetry: false`, journal muet (il porterait l'adresse de la session, jeton compris) ;
// - la qualité conseillée par Decart pour un téléphone : la taille et la cadence du modèle (720p, 30 images), en VP8. LiveKit
//   baisse de lui-même le débit quand le réseau faiblit, et la caméra sa cadence quand l'iPhone chauffe.
// ⚠️ L'image n'est pas retournée en route : l'écran la montre comme un miroir (`mirror` de la vue, components/
// tryon-mirror-live.tsx), et une photo gardée est à l'endroit, pour qu'une inscription sur le vêtement se lise.

const MODEL = "lucy-vton-3.6";

type Stream = Awaited<ReturnType<LiveEngine["webrtc"]["mediaDevices"]["getUserMedia"]>>;
/** Le flux derrière chaque caméra ouverte ici. */
const streams = new WeakMap<MirrorCamera, Stream>();

/** Le refus que le SDK sait ne pas devoir retenter (`permanentErrorCodes`). */
const USED_TOKEN = { code: "TOKEN_EXPIRED", message: "used" };

export const decartMirror: MirrorProvider = {
  async openCamera() {
    const { webrtc, decart } = await openLiveEngine();
    const { width, height } = decart.models.realtime(MODEL);
    const stream = await webrtc.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width, height, frameRate: 30 } }).catch((error: { name?: string }) => {
      throw error?.name === "SecurityError" ? new MirrorCameraDenied() : new Error("mirror_camera");
    });
    let on = true;
    const camera: MirrorCamera = {
      feed: stream.toURL(),
      stop() {
        if (!on) return;
        on = false;
        stream.getTracks().forEach((track) => track.stop());
        stream.release();
      },
    };
    streams.set(camera, stream);
    return camera;
  },

  async connect(camera, { token, first, onFeed, onLoss }, signal) {
    const stream = streams.get(camera);
    if (!stream || signal.aborted) throw new Error("mirror_closed");
    const { decart } = await openLiveEngine();
    let given = false;
    let over = false;
    let fed = false;
    let close = () => {};
    const lose = (loss: MirrorLoss) => {
      if (over) return;
      over = true;
      close();
      onLoss(loss);
    };
    const client = await decart
      .createDecartClient({
        apiKeyProvider: async () => {
          if (given) throw USED_TOKEN;
          given = true;
          return token;
        },
        telemetry: false,
        logger: decart.noopLogger,
      })
      .realtime.connect(stream, {
        model: decart.models.realtime(MODEL),
        retries: 0,
        capacityRetryBudgetMs: 0,
        preferredVideoCodec: "vp8",
        initialState: { image: first.image, prompt: { text: first.prompt, enhance: true } },
        onRemoteStream: (remote) => {
          fed = true;
          if (!over && !signal.aborted) onFeed((remote as Stream).toURL());
        },
        onConnectionChange: (state) => {
          if (state === "reconnecting" || state === "disconnected") lose("lost");
        },
      });
    close = () => client.disconnect();
    // Abandonné ou tombé pendant la connexion : la session qui vient de s'ouvrir est coupée aussitôt.
    if (signal.aborted || over) {
      over = true;
      close();
      throw new Error("mirror_closed");
    }
    client.on("sessionEnded", () => lose("ended"));
    // La première pièce refusée : aucune image ne viendra.
    client.on("error", () => {
      if (!fed) lose("lost");
    });
    return {
      show: ({ image, prompt }) => client.set({ image, prompt, enhance: true }),
      close() {
        if (over) return;
        over = true;
        close();
      },
    };
  },

  leave: leaveLiveEngine,
};
