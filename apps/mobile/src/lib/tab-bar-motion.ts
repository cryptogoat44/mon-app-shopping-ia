// Build 11 (décision du fondateur du 14 décembre 2026, croquis validés
// « Barre en verre », « Sous le pouce » et « Transparence et mouvements
// réduits ») : la logique pure du verre et du mouvement de la barre du bas,
// lue par components/tab-bar.tsx et par les tests (pas de rendu ici).
// - Le verre : seulement sur un iPhone qui l'a (iOS 26) et sans « Réduire la
//   transparence » ; sinon le fond d'aujourd'hui (94 %, plein avec ce réglage).
// - La pastille s'étire comme une goutte : son bord du côté
//   où elle va part devant (ressort ferme), l'autre suit (ressort doux), puis
//   elle se resserre sous le nouvel onglet (environ 0,35 s en tout) et
//   s'efface (version 6 : plus de pastille au repos).
// - Sous le pouce, la barre se creuse un peu vers lui (environ 4 % en hauteur)
//   et reprend sa forme quand le doigt se lève.
// - « Réduire les animations » : ni pli ni étirement, un simple fondu.

/** Ce qui fait le fond de la barre : le verre d'iOS 26, le fond très légèrement
 * translucide d'aujourd'hui (94 %), ou plein avec « Réduire la transparence ». */
export type BarSurface = "glass" | "translucent" | "solid";

/** `liquidGlass` : l'iPhone sait dessiner le verre (iOS 26, lu une fois) ;
 * `reduceTransparency` : le réglage d'accessibilité, suivi en direct. Le
 * réglage l'emporte toujours : plus de verre, un fond plein. */
export function barSurface(liquidGlass: boolean, reduceTransparency: boolean): BarSurface {
  if (reduceTransparency) return "solid";
  return liquidGlass ? "glass" : "translucent";
}

/** La pastille posée : 56 × 44 (maquettes « Écrin »), jamais plus large
 * qu'une place ; étirée, elle s'amincit un peu (40 de haut, croquis « Sous le
 * pouce », étape 3). */
export const PILL = { width: 56, height: 44, stretchedHeight: 40 } as const;

/** Bords gauche et droit de la pastille, comptés depuis le bord gauche de la
 * rangée d'onglets. */
export type PillEdges = { lead: number; trail: number };

/** La pastille posée derrière la place `index` d'une rangée de `rowWidth`
 * points partagée en `count` places égales : centrée, 56 de large au plus. */
export function pillEdges(index: number, rowWidth: number, count: number): PillEdges {
  const width = Number.isFinite(rowWidth) && rowWidth > 0 ? rowWidth : 0;
  const slot = width / Math.max(1, count);
  const pill = Math.min(PILL.width, slot);
  const center = index * slot + slot / 2;
  return { lead: center - pill / 2, trail: center + pill / 2 };
}

/** Un ressort de React Native Animated (raideur, amortissement, masse). */
export type Spring = { stiffness: number; damping: number; mass: number };

/** Les deux ressorts de la goutte. Devant : ferme et un peu vif (il dépasse à
 * peine, environ 0,2 s) ; derrière : doux, presque sans rebond (environ
 * 0,35 s). Leur écart étire la pastille au plus du double de sa largeur. */
export const PILL_SPRING = {
  front: { stiffness: 900, damping: 44, mass: 1 },
  back: { stiffness: 250, damping: 31, mass: 1 },
} as const satisfies Record<"front" | "back", Spring>;

/** Quel bord part devant : vers la droite, le bord droit ; vers la gauche, le
 * bord gauche. Sur place, rien ne s'étire (les deux bords vont au même endroit). */
export function pillSprings(from: PillEdges, to: PillEdges): { lead: Spring; trail: Spring } {
  return to.lead >= from.lead ? { lead: PILL_SPRING.back, trail: PILL_SPRING.front } : { lead: PILL_SPRING.front, trail: PILL_SPRING.back };
}

/** « Réduire les animations » : la pastille s'efface (ms) puis réapparaît sous
 * le nouvel onglet, sans glisser ni s'étirer. */
export const PILL_FADE = { out: 90, in: 160 } as const;

/** La pastille qui glisse (la goutte) : son fondu, le temps des ressorts (ms) ; elle paraît sous un onglet, ou
 * s'efface sous un onglet caché ouvert par son adresse (croquis 53 : plus de « + » dans la barre). Nommée ici avec les autres valeurs de la barre (charte d'homogénéité R13, analyse
 * « mouvement » du 16 décembre 2026 : aucune durée écrite en chiffres dans un composant). */
export const PILL_GLIDE_FADE_MS = 120;

/** Version 6 : aucune pastille au repos. Arrivée sous le nouvel onglet (`hold`, le temps que la goutte se resserre),
 * elle s'efface (`out`) ; il reste l'icône pleine. */
export const PILL_REST = { hold: 200, out: 220 } as const;

/** La barre sous le pouce : elle se creuse vers lui (1,5 % en largeur, 4 % en
 * hauteur), vite et sans rebond ; au lever du doigt, elle reprend sa forme avec
 * un ressort souple. */
export const BEND = {
  scaleX: 0.985,
  scaleY: 0.96,
  press: { stiffness: 1000, damping: 63, mass: 1 },
  release: { stiffness: 420, damping: 24, mass: 1 },
} as const satisfies { scaleX: number; scaleY: number; press: Spring; release: Spring };

/** Le décalage (en points) qui fait plier la barre autour du pouce plutôt
 * qu'autour de son centre : `pageX` est le doigt dans la fenêtre, `frame` la
 * place de la barre (lib/tab-bar-metrics.ts, barFrame). React Native réduit
 * autour du centre ; décaler de (pouce − centre) × (1 − échelle) garde le point
 * sous le pouce immobile. Un doigt hors de la barre compte pour son bord. */
export function bendShift(pageX: number, frame: { left: number; width: number }): number {
  if (!Number.isFinite(pageX) || !(frame.width > 0)) return 0;
  const half = frame.width / 2;
  const fromCenter = Math.min(half, Math.max(-half, pageX - (frame.left + half)));
  return fromCenter * (1 - BEND.scaleX);
}
