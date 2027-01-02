import type { LayoutAnimationConfig } from "react-native";

// La grammaire du mouvement de Spotto (charte d'homogénéité, règles R13 et R23 ; analyse « mouvement » du 16 décembre
// 2026 ; décision du fondateur du 16 décembre 2026 : « une application homogène, élégante… Je ne veux que tu rates
// aucun endroit »). Avant, l'app avait 13 durées, 4 courbes, 8 ressorts (un défini deux fois), 2 rythmes de squelette
// et 3 fenêtres de double toucher : rien ne se voyait isolément, mais l'ensemble paraissait moins « fini ».
// Tout ce qui bouge prend ses valeurs ici, à côté des jetons (tokens.ts) et de l'appui (pressed.ts).
// - Les valeurs validées sur l'iPhone par le fondateur et tenues par tests/reglages-valides.test.ts (zoom de 240 ms et
//   son ressort de retour, glissé du cadre du lecteur, points des photos 260 ms) gardent leur ligne telle quelle : ce
//   vocabulaire en reprend les valeurs, il ne les remplace pas.
// - Les ressorts propres à la barre du bas (lib/tab-bar-motion.ts : la goutte, le creux sous le pouce, croquis 3 et 8)
//   restent où ils sont.
// - Le pilote natif : `Platform.OS !== "web"` (la constante `useNativeDriver` de chaque fichier ; le site n'en a pas).
// Fichier sans import de React Native (types seulement) : lu par vitest.

/** Les durées (ms), à la façon d'iOS : `quick` pour ce qui paraît ou s'efface sur place (fondus, messages courts,
 * voiles) ; `standard` pour ce qui bouge ou change de taille sur place (la valeur validée du zoom et du cadre) ;
 * `large` pour une partie de l'écran qui voyage loin (la recherche qui monte en haut). */
export const duration = { quick: 180, standard: 240, large: 320 } as const;

/** Version 6 : un bouton plein s'enfonce à peine sous le doigt (0,98), et le trait des onglets glisse d'un mot à
 * l'autre ; deux gestes si courts qu'ils ont leur durée à eux. */
export const PRESS_MS = 120;
export const PRESSED_SCALE = 0.98;
export const TAB_SLIDE_MS = 200;

/** Une courbe d'animation (la forme attendue par `Animated.timing({ easing })`). */
export type EasingCurve = (value: number) => number;

/** Une décélération franche (« out cubic », celle déjà validée pour le zoom et le cadre du lecteur) : le même calcul
 * que `Easing.out(Easing.cubic)` de React Native. */
function outCubic(value: number): number {
  return 1 - (1 - value) ** 3;
}

/** Un va-et-vient doux (« in-out sinus ») pour ce qui respire en boucle : le même calcul que
 * `Easing.inOut(Easing.sin)`. */
function inOutSine(value: number): number {
  return (1 - Math.cos(Math.PI * value)) / 2;
}

/** Les courbes : `standard` pour toute entrée, sortie, fondu et déplacement ; `loop` pour les squelettes qui respirent. */
export const easing: { readonly standard: EasingCurve; readonly loop: EasingCurve } = { standard: outCubic, loop: inOutSine };

/** Un ressort de React Native Animated (raideur, amortissement, masse ; et, pour les panneaux, l'arrêt net à leur place). */
export type MotionSpring = {
  readonly stiffness: number;
  readonly damping: number;
  readonly mass: number;
  readonly overshootClamping?: boolean;
  readonly restDisplacementThreshold?: number;
  readonly restSpeedThreshold?: number;
};

/** Les ressorts. `sheet` : les panneaux qui montent du bas (vif, presque sans rebond, jamais au-dessus de leur place ;
 * seuils d'arrêt en points, sinon la fin du ressort dure pour rien). `settle` : le retour au repos après un geste (le
 * ressort validé du zoom, components/zoom-trace.tsx). `pop` : les petites choses qui paraissent avec un peu de vie (un
 * menu qui grandit depuis son message, le cœur du double toucher). */
export const spring = {
  sheet: { stiffness: 320, damping: 32, mass: 1, overshootClamping: true, restDisplacementThreshold: 0.5, restSpeedThreshold: 0.5 },
  settle: { stiffness: 260, damping: 26, mass: 1 },
  pop: { stiffness: 340, damping: 28, mass: 1 },
} as const satisfies Record<"sheet" | "settle" | "pop", MotionSpring>;

/** Un battement (version 6) : ce qui vient de s'allumer (le signet gardé, le cœur) grandit un peu et revient, UNE fois :
 * 1 → 1,15 → 1 en 250 ms (components/pop.tsx). */
export const beat = { scale: 1.15, up: 100, down: 150 } as const;

/** La respiration des squelettes : un seul rythme (1,2 s par demi-souffle, de 1 à 0,6), qui ne commence qu'après
 * 0,6 s (un chargement rapide ne montre aucun mouvement). */
export const breath = { delay: 600, half: 1200, low: 0.6 } as const;

/** Un appui long sur un message ouvre son menu au bout de ce temps (essai du build 16, 1er janvier 2027 : « le temps qu'on passe à
 * appuyer sur le message n'est pas assez rapide » ; React Native attend sinon une demi-seconde). Un doigt qui fait défiler
 * la conversation bouge avant : il n'ouvre rien. */
export const MESSAGE_HOLD_MS = 220;

/** Le menu d'un message, mesuré image par image sur l'enregistrement d'Instagram du fondateur (1er janvier 2027 : « Fais exactement
 * comme Instagram, pas les couleurs et autres mais au niveau des animations et du placement »). Tout part du même instant, celui où
 * l'appui long aboutit ; `at` : quand chaque mouvement commence (ms). Joué par lib/message-menu-motion.ts.
 * - `press` : sous le doigt, la bulle se resserre un peu avant que le menu s'ouvre (l'appui long dure MESSAGE_HOLD_MS) ;
 * - `travel` : la bulle quitte sa place, reprend sa taille et gagne le bord de l'écran ;
 * - `menu` : le menu, accroché sous elle, grandit depuis un point, en haut, à 28 % de sa largeur ;
 * - `capsule` : les réactions s'ouvrent depuis le doigt, sur le bord du bas de leur capsule ;
 * - `glyph` : chaque émoji gonfle depuis sa base et se pose, l'un après l'autre (`step`) ;
 * - `blur` : tout l'écran derrière se floute, et redevient net ;
 * - `close` : tout repart ensemble ; la bulle retrouve sa place. */
export const messageMenu = {
  press: { at: 120, ms: 100, scale: 0.95 },
  travel: { at: 0, spring: { stiffness: 462, damping: 34, mass: 1 } },
  menu: { at: 37, from: 0.05, fade: 70, spring: { stiffness: 529, damping: 34, mass: 1 }, origin: "28% 5%" },
  capsule: { at: 105, from: 0.5, fade: 60, spring: { stiffness: 1936, damping: 81, mass: 1 } },
  glyph: { at: 122, step: 17, up: 100, hold: 40, down: 160, peak: 1.29 },
  blur: { open: 220, close: 200 },
  close: 200,
} as const;

/** Deux touchers comptent pour un double toucher dans cette fenêtre (publications, messages, image en grand). */
export const DOUBLE_TAP_MS = 300;

/** « L'eau » (version 9, demandée par le fondateur le 23 décembre 2026 : « en jouant sur notre logo, et le fait qu'il
 * sorte de l'eau ») : tout ce qui arrive monte, comme le « S » du logo, et se pose sans rebond.
 * - `rise` : une ligne ou une bulle monte de `shift` points ; chacune part `step` après la précédente ;
 * - `photo` : une photo monte de `photoShift` points DANS son cadre, qui ne bouge pas ;
 * - `letter` : une capitale de SPOTTO sort de sa ligne ; */
export const water = { rise: 460, shift: 16, step: 55, photo: 620, photoShift: 30, letter: 620, letterStep: 70 } as const;

/** « Vérifiez votre boîte mail » (components/mail-wait.tsx) : l'enveloppe arrive une fois ; puis le halo de son point
 * grandit et s'efface (`pulse`), et se repose (`rest`) avant de recommencer. */
export const mailWait = { arrive: 420, pulse: 1600, rest: 500 } as const;

/** L'ouverture d'un membre connecté (« B », choisie par le fondateur le 27 décembre 2026), comptée du départ du film de l'accueil :
 * le « S » sort de l'eau, les vagues gagnent l'écran ; SPOTTO commence à sortir de sa ligne (`OPENING_NAME_MS`) et se lit un
 * instant ; puis l'app paraît en fondu. */
export const OPENING_NAME_MS = 1300;
export const OPENING_MS = 2700;
export const OPENING_FADE_MS = 360;

/** L'accueil ouvre lui-même (choix du fondateur, 25 décembre 2026) : le « S » sort de l'eau à sa place, sans
 * bouger (refusé : qu'il naisse au milieu de l'écran puis remonte), les vagues gagnent tout le haut de l'écran, puis les
 * mots se posent. Un seul mouvement, compté en millisecondes :
 * - `words` : depuis le départ du film (image 94 sur 60 par seconde), le nom commence à sortir de sa ligne ;
 * - puis, comptés de là, la phrase, la barre du haut, les deux boutons et le pied montent de `shift` points en `arrive` ;
 * - `loop` : l'instant du film où les vagues tournent en rond (image 330). */
export const welcomeWater = { words: 1567, sentence: 367, top: 467, cta: 500, login: 617, foot: 733, arrive: 600, shift: 12, loop: 5500 } as const;

/** Les petits gestes (validés par le fondateur le 26 décembre 2026, après la grande vague : « je valide toutes les animations »).
 * Chacun joue UNE fois, quand la chose arrive ; ses courbes sont dans lib/gesture-curves.ts.
 * - `keepFill` : « Garder », le signet se remplit de bronze comme de l'eau (`fill`), penche un peu d'un bord à l'autre (`tilt`,
 *   degrés), son trait suit à partir de `outline` ; puis il bat (`beat`) ;
 * - `bellSwing` : la cloche de l'alerte prend sa couleur (`fill`) et balance (`angle`, degrés ; `turns` allers-retours par
 *   seconde ; `fade`, l'amortissement), le battant un peu en retard ; `wait` : la feuille finit d'abord de descendre ;
 * - `priceRoll` : le prix descend jusqu'au nouveau (`roll`), après `wait` ; puis « Baisse de prix » monte à sa place ;
 * - `glint` : un reflet traverse la soie du bouton principal quand les résultats arrivent (`cross`), après `wait` ;
 * - `photoFlight` : la photo touchée grandit jusqu'à la grande image (`fly`) ; `read` : ce qu'on attend au plus sous le doigt pour
 *   la lire ; `guard` : sans page au bout de ce temps, elle ne reste pas ; `pixels` : la taille à laquelle elle est lue ;
 * - `floors` : du lecteur aux pièces déjà repérées dessous, la page descend d'un étage (`glide`) ; elles montent à partir de `tiles` ;
 * - `swap` : dans les résultats, l'autre proposition monte jusqu'à la grande image : la page d'avant s'efface (`out`), la nouvelle
 *   paraît (`in`) ; la photo voyage au-dessus (`photoFlight.fly`) ;
 * - `keepEcho` : « Garder » réussi, l'icône Profil prend le bronze (`up`), le garde un instant (`hold`) et le rend (`down`) ;
 *   elle saute à peine (`bounce` : hauteur en points, part de sa taille, allers-retours par seconde, amortissement) ;
 * - `likeHeart` (essai du build 16, 1er janvier 2027 : « un cœur plus sympa […] pas juste un cœur en 2D qui pope ») : deux appuis sur
 *   une photo, un cœur de bronze poli naît sous le doigt (`from`, sa taille de départ ; `settle` et `swing`, son ressort), tourne
 *   sur lui-même (30 images calculées en volume, components/heart-burst.tsx), bat deux fois (`beats` : quand, de combien), puis
 *   s'envole de `rise` points à partir de `leave`. */
export const keepFill = { fill: 560, tilt: 9, outline: 0.43 } as const;
export const bellSwing = { swing: 1500, fill: 180, angle: 15, turns: 3.1, fade: 330, wait: 280 } as const;
export const priceRoll = { wait: 500, roll: 900, note: 950, shift: 6 } as const;
export const glint = { wait: 700, cross: 1200 } as const;
export const photoFlight = { fly: 380, read: 120, guard: 1200, pixels: 1200 } as const;
export const floors = { glide: 700, tiles: 260 } as const;
export const swap = { out: 180, in: 330 } as const;
export const likeHeart = { lasts: 1050, appear: 80, from: 0.45, settle: 125, swing: 72, beats: [{ at: 400, by: 0.1 }, { at: 560, by: 0.06 }], beat: 170, leave: 770, rise: 46 } as const;
export const keepEcho = { up: 230, hold: 680, down: 600, bounce: { lift: 2.2, scale: 0.16, turns: 2.1, fade: 200 } } as const;

/** La bande de rechargement (validée par le fondateur le 26 décembre 2026 : on doit SENTIR que l'app recharge ; components/refresh-band.tsx).
 * - `busy` : « Actualisation… » reste au moins ce temps, même quand la réponse arrive aussitôt ; `result` : le temps de lire le résultat ;
 * - `extend` : la soie gagne la moitié de la bande, de `reach` points ; `retract` : elle se retire ; `check` : la coche se dessine ;
 * - `close` : le temps que la bande se referme ; `settle` : le titre retenu est déjà à sa place, rien ne doit se voir. */
export const refreshBand = { busy: 700, result: 1000, extend: 620, retract: 480, reach: 62, check: 360, close: 480, settle: 0 } as const;

/** L'attente de l'essayage (croquis « attente », validé par le fondateur le 30 décembre 2026) : la soie du logo passe sur la
 * photo (`sweep`), encore et encore ; dessous, un trait gagne vite les neuf dixièmes (`line`, la durée la plus fréquente d'un
 * essai), puis presque plus rien (`rest`) : il n'arrive jamais au bout avant l'image. */
export const tryonWait = { sweep: 2900, line: 12000, rest: 60000 } as const;

/** Se filmer pour l'essayage vidéo (croquis « vcompte », « vfilme » et « vattente », validés par le fondateur le 30 décembre
 * 2026) : un grand chiffre par seconde (`beat`) qui paraît, se pose et pâlit ; le trait de la prise se vide d'un pas égal pendant
 * les dix secondes (`take`) ; celui de l'attente avance par petits pas (`wait`), de plus en plus courts (lib/tryon-video.ts). */
export const tryonFilm = { beat: 1000, take: 10000, wait: 4000 } as const;

/** La fête d'un achat (« B : la soie se retire », choisie par le fondateur le 30 décembre 2026 ; components/purchase-party.tsx), une
 * seule fois, comptée du moment où la pièce est vraiment dans Mes achats :
 * - `photo` : la vignette de la question devient la grande photo, déjà sous la soie du logo ;
 * - `slide` : la soie glisse et la découvre, à partir de `hold` ;
 * - `words` : les mots montent un par un, comme l'eau ; `others` : ses autres achats se rangent de chaque côté ;
 * - `sheet` : ouverte toute seule, la feuille finit d'abord de monter. */
export const purchaseParty = { photo: 380, hold: 300, slide: 1200, words: 620, others: 1300, sheet: 320 } as const;

/** « Réduire les animations » (R13, croquis 8 « Transparence et mouvements réduits ») : rien ne glisse, ne grandit ni
 * ne rebondit ; ce qui paraît ou s'en va passe par un fondu `quick`. */
export const REDUCED_FADE_MS = duration.quick;

// La recherche qui monte en haut de l'écran (règle R5 ; croquis 14 et 15) : le même mouvement sur Spotter, le Fil et
// les Envies (et les écrans « Envoyer à… »). Spotter fait voyager le champ d'un bout à l'autre de l'écran (une valeur
// Animated, components/history-search-mode.tsx) ; ailleurs la ligne s'étire sur place et ce qui est au-dessus
// s'efface (LayoutAnimation, qui suit la mise en page). Même durée (`large`), même décélération (la courbe « easeOut »
// d'iOS, la plus proche de `easing.standard` que LayoutAnimation connaisse), même fondu `quick` sous « Réduire les
// animations ». Objets simples (la forme de `LayoutAnimation.create`) : aucun import de React Native ici.

/** L'ouverture et la fermeture d'une recherche sur place : la mise en page glisse, ce qui paraît ou s'en va fond. */
export const SEARCH_LAYOUT: LayoutAnimationConfig = {
  duration: duration.large,
  create: { type: "easeOut", property: "opacity" },
  update: { type: "easeOut" },
  delete: { type: "easeOut", property: "opacity" },
};

/** « Réduire les animations » : rien ne bouge, ce qui paraît ou s'en va passe en fondu. */
export const FADE_LAYOUT: LayoutAnimationConfig = {
  duration: REDUCED_FADE_MS,
  create: { type: "easeInEaseOut", property: "opacity" },
  delete: { type: "easeInEaseOut", property: "opacity" },
};
