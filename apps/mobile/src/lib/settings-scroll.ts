// Retours du build 5 (demande 2) : changer la langue ou l'apparence REMONTE
// tous les écrans (clé `${scheme}-${locale}` de lib/preferences-context.tsx,
// voulue : textes et couleurs sont lus au rendu). L'écran Réglages renaissait
// donc tout en haut. Il note ici, hors de l'arbre des écrans (une variable de
// module survit au remontage), le bloc touché et sa distance au haut de
// l'écran, puis le repose au même endroit. Ouvrir les Réglages normalement
// commence toujours en haut : la place ne vit que quelques secondes.

export type SettingsAnchor = "language" | "appearance";

export type SettingsPlace = {
  anchor: SettingsAnchor;
  /** Distance entre le haut du bloc et le haut de la partie visible. */
  gap: number;
  /** Points défilés au moment du toucher : première position, avant toute mesure. */
  scrollY: number;
  at: number;
};

/** Un choix qui ne remonte rien (« Système » déjà dans le thème affiché) ne laisse rien traîner. */
export const SETTINGS_PLACE_TTL_MS = 3_000;

let kept: SettingsPlace | null = null;

export function keepSettingsPlace(anchor: SettingsAnchor, anchorY: number, scrollY: number, now = Date.now()): void {
  kept = { anchor, gap: anchorY - scrollY, scrollY, at: now };
}

export function keptSettingsPlace(now = Date.now()): SettingsPlace | null {
  if (!kept) return null;
  if (now - kept.at > SETTINGS_PLACE_TTL_MS) {
    kept = null;
    return null;
  }
  return kept;
}

export function forgetSettingsPlace(): void {
  kept = null;
}

/** Position à poser pour que le bloc retrouve sa distance au haut de l'écran,
 * bornée au contenu (iOS ne borne pas lui-même un défilement demandé). */
export function restoredScrollY(place: Pick<SettingsPlace, "gap">, anchorY: number, contentHeight: number, viewportHeight: number): number {
  const wanted = anchorY - place.gap;
  const max = Math.max(0, contentHeight - viewportHeight);
  return Math.min(Math.max(0, wanted), max);
}
