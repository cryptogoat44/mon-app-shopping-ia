// Le direct du miroir encore ouvert, noté sur ce téléphone : s'il s'arrête net (app fermée, iPhone éteint), sa fin est redite à
// la prochaine ouverture du miroir (lib/tryon-mirror.ts, recover). Son numéro et le compte à qui il est, rien d'autre : ni le
// jeton, ni la pièce, ni l'heure. Un autre compte connecté ne la dit pas à sa place.
// Logique pure, testée ; le stockage est passé en paramètre.
import type { MirrorDeps } from "./tryon-mirror";

export const OPEN_MIRROR_KEY = "spotto.miroir-ouvert";

export interface MemoStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export function mirrorMemo(storage: MemoStorage, owner: string | null): MirrorDeps["memo"] {
  async function read(): Promise<string | null> {
    const raw = await storage.getItem(OPEN_MIRROR_KEY);
    if (!raw || !owner) return null;
    try {
      const { owner: keptFor, eventId } = JSON.parse(raw) as Record<string, unknown>;
      return keptFor === owner && typeof eventId === "string" ? eventId : null;
    } catch {
      return null;
    }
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
