// Le miroir de l'essayage (direct, iPhone) : ce que l'app attend du service qui pose la pièce sur soi, et rien de plus. Le
// moteur du miroir (lib/tryon-mirror.ts) et ses écrans ne connaissent que ceci : un autre service se branche en écrivant un
// autre fichier comme lib/tryon-mirror-decart.ts, sans toucher au reste.
// Des types, et une erreur : rien n'est chargé en lisant ce fichier.

/** Une pièce telle que le serveur la donne : son image et sa consigne, toujours envoyées ensemble. */
export interface MirrorGarment {
  image: string;
  prompt: string;
}

/** La caméra allumée, sans le son. `feed` : l'adresse de son image, pour la vue du direct. */
export interface MirrorCamera {
  feed: string;
  stop: () => void;
}

/** Le direct ouvert. */
export interface MirrorLink {
  /** Une autre pièce, sans nouvelle session ; rejette si le service la refuse, et la pièce d'avant reste. */
  show: (garment: MirrorGarment) => Promise<void>;
  /** Coupe tout de suite, pour de bon. Sans effet si c'est déjà fait. */
  close: () => void;
}

/** `ended` : le service a terminé la session ; `lost` : la connexion est tombée. Jamais rouvert tout seul. */
export type MirrorLoss = "ended" | "lost";

export interface MirrorCall {
  /** Valable une minute, une fois. Jamais gardé, jamais écrit dans un journal. */
  token: string;
  first: MirrorGarment;
  /** L'image modifiée arrive : l'adresse à montrer. */
  onFeed: (feed: string) => void;
  /** Une seule fois ; jamais après `close`. */
  onLoss: (loss: MirrorLoss) => void;
}

/** L'accès à la caméra est refusé à l'app : le chemin vers les réglages de l'iPhone est à montrer. */
export class MirrorCameraDenied extends Error {
  constructor() {
    super("mirror_camera_denied");
    this.name = "MirrorCameraDenied";
  }
}

export interface MirrorProvider {
  /** Demande l'accès s'il le faut, puis allume la caméra de devant. Rien ne part, rien ne se décompte. */
  openCamera: () => Promise<MirrorCamera>;
  /** Ouvre la session, UNE fois : ni nouvel essai, ni reconnexion qui en rouvrirait une. Abandonnée (`signal`), elle est
   * coupée dès qu'elle s'ouvre. */
  connect: (camera: MirrorCamera, call: MirrorCall, signal: AbortSignal) => Promise<MirrorLink>;
  /** L'écran est quitté : rend ce que le moteur avait pris. */
  leave: () => void;
}
