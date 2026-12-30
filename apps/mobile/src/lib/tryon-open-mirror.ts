// Le direct du miroir encore ouvert, noté sur ce téléphone : s'il s'arrête net (app fermée, iPhone éteint), sa fin est redite à
// la prochaine ouverture du miroir (lib/tryon-mirror.ts, recover). Son numéro et le compte à qui il est, rien d'autre : ni le
// jeton, ni la pièce, ni l'heure. Un autre compte connecté ne la dit pas à sa place, et l'efface ; elle quitte aussi le
// téléphone à la déconnexion et à la suppression du compte (lib/auth-context.tsx) : le serveur ferme alors le direct seul.
// Fichier léger, sans rien du miroir : la session le lit à l'ouverture de l'app (tests/essayage-video-miroir.test.ts).
// Logique pure, testée ; le stockage est passé en paramètre.

export const OPEN_MIRROR_KEY = "spotto.miroir-ouvert";

export interface MemoStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Ce que le moteur du miroir en attend (MirrorDeps, lib/tryon-mirror.ts). */
export interface OpenMirror {
  read: () => Promise<string | null>;
  write: (eventId: string) => Promise<void>;
  clear: (eventId: string) => Promise<void>;
}

function parse(raw: string | null): { owner: unknown; eventId: unknown } | null {
  if (!raw) return null;
  try {
    const { owner, eventId } = JSON.parse(raw) as Record<string, unknown>;
    return { owner, eventId };
  } catch {
    return null;
  }
}

export function openMirror(storage: MemoStorage, owner: string | null): OpenMirror {
  async function read(): Promise<string | null> {
    const kept = parse(await storage.getItem(OPEN_MIRROR_KEY));
    return owner && kept?.owner === owner && typeof kept.eventId === "string" ? kept.eventId : null;
  }
  return {
    read,
    write: async (eventId) => {
      if (owner) await storage.setItem(OPEN_MIRROR_KEY, JSON.stringify({ owner, eventId }));
    },
    // Un autre direct a pu être noté depuis : le sien reste.
    clear: async (eventId) => {
      if ((await read()) === eventId) await storage.removeItem(OPEN_MIRROR_KEY);
    },
  };
}

/** La note de tout autre compte que `owner` quitte le téléphone ; `null` : la note, quel que soit son compte. */
export async function keepOpenMirrorOf(storage: MemoStorage, owner: string | null): Promise<void> {
  const raw = await storage.getItem(OPEN_MIRROR_KEY);
  if (raw !== null && (owner === null || parse(raw)?.owner !== owner)) await storage.removeItem(OPEN_MIRROR_KEY);
}
