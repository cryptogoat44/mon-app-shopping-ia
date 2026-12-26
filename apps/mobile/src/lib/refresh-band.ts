// La bande de rechargement (idée validée par le fondateur le 26 décembre 2026, « Garde les 4 » : « on a juste l'impression d'aller au
// bout et on n'a pas l'impression de recharger du tout »). Ici, ce qui se décide sans rien dessiner ; le dessin est dans
// components/refresh-band.tsx, le geste dans components/refresh-control.tsx. Aucun import de React Native : lu par vitest.

/** La hauteur de la bande : la place exacte qu'iOS garde ouverte en haut de la liste pendant un rechargement. */
export const BAND_HEIGHT = 60;

/** Ce qu'un rechargement a donné. Chaque écran doit le dire (le type l'y oblige) : la bande n'annonce « Vous êtes à jour » que si
 * c'est vrai. `failed` : rien n'a pu être relu, ou la lecture a été abandonnée (un autre onglet) ; `fresh` : le nombre de nouveautés. */
export type RefreshOutcome = "failed" | "done" | { readonly fresh: number };

/** Pour un écran qui sait seulement s'il a pu relire sa liste. */
export function refreshOutcome(read: boolean): RefreshOutcome {
  return read ? "done" : "failed";
}

/** Combien de publications de `after` n'étaient pas dans la liste affichée avant (`null` : rien n'était affiché). Celles qui suivent la
 * dernière déjà connue ne sont pas nouvelles : une publication retirée fait seulement remonter la page d'après. */
export function freshCount(before: readonly { readonly id: string }[] | null, after: readonly { readonly id: string }[]): number {
  if (before === null) return 0;
  const known = new Set(before.map((item) => item.id));
  const unseen = after.map((item) => !known.has(item.id));
  const lastKnown = unseen.lastIndexOf(false);
  return (lastKnown === -1 ? unseen : unseen.slice(0, lastKnown)).filter(Boolean).length;
}

/** Ce que la bande dit à la fin ; rien après un échec (l'écran a déjà son message, la bande se referme). */
export function refreshResult(outcome: RefreshOutcome, texts: { readonly upToDate: string; readonly fresh: (count: number) => string }): string | null {
  if (outcome === "failed") return null;
  if (outcome === "done" || outcome.fresh <= 0) return texts.upToDate;
  return texts.fresh(outcome.fresh);
}

/** Où se pose la bande, comptée depuis le haut de la liste : juste au-dessus d'elle, ou, sous un titre qui reste en haut pendant
 * qu'on tire, contre le bas de ce titre (qui la cache au repos). */
export function bandTop(titleHeight: number): number {
  return titleHeight - BAND_HEIGHT;
}

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
