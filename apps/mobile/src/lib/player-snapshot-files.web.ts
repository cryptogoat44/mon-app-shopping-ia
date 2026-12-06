// Site : jamais d'instantané du lecteur, rien à effacer. Version app iPhone :
// player-snapshot-files.ts.
export const PLAYER_SNAPSHOT_FOLDER = "lecteur-instantane";

export function clearPlayerSnapshots(): void {}

/** Le lecteur de Spotto n'existe pas sur le site : rien à ranger. */
export async function intoSnapshotFolder(uri: string): Promise<string | null> {
  return uri;
}
