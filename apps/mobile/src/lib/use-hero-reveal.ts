// Comparer sans remonter (lot résultats lisibles) : la position de la page et
// la place de la grande image sont suivies sans nouveau rendu ; choisir une
// proposition ne fait remonter la page que si la grande image n'est plus
// assez visible (lib/result-scroll.ts). La logique sans écran est testée.
import { useRef, useState, type RefObject } from "react";
import { AccessibilityInfo, Platform, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView } from "react-native";
import { t } from "../i18n";
import { foldedLineTarget, noticeScrollTarget, returnToTopOnViewChange, sectionArrivedAbove, sectionScrollTarget, shouldRevealHero, type Area, type Viewport } from "./result-scroll";
import { pageScrolled, resetPagePosition } from "./result-tab-bar";
// « Réduire les animations » : la page saute d'un coup au lieu de défiler (le réglage commun, suivi en direct).
import { useReduceMotion } from "./use-reduce-motion";

/** `onPosition` (croquis 29, validé par le fondateur le 16 décembre 2026) : la position de la page et la hauteur de la
 * rangée collée, à chaque position lue (défilement, fin d'un geste, page remise en haut) ; la pastille « prix · Voir
 * chez … » de la barre du haut s'en sert (lib/result-hero.ts, buyPillShown). */
export function useHeroReveal(scrollRef: RefObject<ScrollView | null>, onPosition?: (scrollY: number, covered: number) => void) {
  const viewport = useRef<Viewport>({ scrollY: 0, height: 0 });
  const hero = useRef<Area>({ top: 0, height: 0 });
  // Retours du build 4 (lot « résultats ») : hauteur de la rangée de pastilles collée en haut (0 tant qu'elle n'est
  // pas mesurée), et « la page est-elle descendue ? » pour la loupe de la barre du bas (elle remonte, et VoiceOver
  // l'annonce), dont l'état ne change qu'au passage du seuil (pas un rendu par défilement).
  const covered = useRef(0);
  const [scrolled, setScrolled] = useState(false);
  const scrolledRef = useRef(false);
  const reduceMotion = useReduceMotion();
  // Lu au moment de l'appel (le dernier rendu de l'écran), sans relancer le hook.
  const positionListener = useRef(onPosition);
  positionListener.current = onPosition;
  const updateScrolled = () => {
    positionListener.current?.(viewport.current.scrollY, covered.current);
    const next = pageScrolled(viewport.current);
    if (next === scrolledRef.current) return;
    scrolledRef.current = next;
    setScrolled(next);
  };
  const scrollToTop = () => scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion });

  return {
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      viewport.current.scrollY = event.nativeEvent.contentOffset.y;
      updateScrolled();
    },
    onViewportLayout: (event: LayoutChangeEvent) => {
      viewport.current.height = event.nativeEvent.layout.height;
    },
    /** La rangée de pastilles collée en haut a été mesurée (elle grandit au grand texte). */
    onStickyLayout: (event: LayoutChangeEvent) => {
      covered.current = event.nativeEvent.layout.height;
    },
    /** Une autre page s'affiche (« rien trouvé » ↔ la liste des résultats) : elle s'ouvre en haut, la position repart de 0. */
    resetPosition: () => {
      resetPagePosition(viewport.current);
      updateScrolled();
    },
    /** La page est-elle descendue (lib/result-tab-bar.ts, pageScrolled) ? Suivi au passage du seuil seulement. */
    scrolled,
    /** La position de la page au moment présent (la loupe de la barre décide d'après elle, au toucher). */
    viewport: () => viewport.current,
    /** La loupe touchée, page descendue : tout en haut, en douceur (d'un coup avec « Réduire les animations »). */
    scrollToTop,
    /** Un tri ou un filtre vient de changer : retour en douceur au début de la liste si la page était descendue. */
    afterViewChange: () => {
      if (returnToTopOnViewChange(viewport.current)) scrollToTop();
    },
    onHeroLayout: (event: LayoutChangeEvent) => {
      hero.current = { top: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height };
    },
    /** Pour la photo qui monte jusqu'à la grande image (components/photo-swap.tsx) : ce que la rangée collée cache en haut, et
     * de combien la page va remonter. */
    heroTrip: () => ({ top: covered.current, rise: shouldRevealHero(viewport.current, hero.current, covered.current) ? viewport.current.scrollY : 0 }),
    /** Après le choix d'une proposition : la page remonte en haut (« Votre
     * pièce » et la grande image ensemble) seulement si besoin. VoiceOver ne
     * suit pas ce changement (la carte touchée quitte la grille) : il est
     * dit, en file d'attente pour ne rien couper. `still` : d'un coup, sous le
     * voile de la photo qui monte. */
    revealHero: (name: string | null, still = false) => {
      if (shouldRevealHero(viewport.current, hero.current, covered.current)) scrollRef.current?.scrollTo({ y: 0, animated: !still && !reduceMotion });
      if (name && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.result.shownAbove(name), { queue: true });
    },
    /** Amener une section en haut de l'écran à la demande de la personne (prix
     * d'abord : section « Sans prix » depuis « Ce n'est pas la bonne pièce ? »),
     * d'un coup avec « Réduire les animations ». Posée sous la rangée collée, jamais dessous. */
    scrollToSection: (y: number) => {
      scrollRef.current?.scrollTo({ y: sectionScrollTarget(y, covered.current), animated: !reduceMotion });
    },
    /** Le message de « Garder », quand il arrive derrière la barre du bas (`below`) : la page descend de ce qu'il manque. */
    revealNotice: (notice: Area, below: number) => {
      const target = noticeScrollTarget(viewport.current, notice, covered.current, below);
      if (target !== null) scrollRef.current?.scrollTo({ y: target, animated: !reduceMotion });
    },
    /** La ligne de l'alerte se replie sur le choix enregistré : passée au-dessus de l'écran, la page remonte jusqu'à elle. */
    revealFoldedLine: (event: LayoutChangeEvent) => {
      const target = foldedLineTarget(viewport.current.scrollY, event.nativeEvent.layout.y, covered.current);
      if (target !== null) scrollRef.current?.scrollTo({ y: target, animated: !reduceMotion });
    },
    /** Section apparue d'elle-même (« Résultats pour vos mots ») : amenée en
     * haut de l'écran seulement si elle est arrivée au-dessus de la partie
     * visible (lib/result-scroll.ts, sectionArrivedAbove) ; sinon la page
     * reste où elle est. */
    revealArrivedSection: (y: number) => {
      if (sectionArrivedAbove(viewport.current, y, covered.current)) scrollRef.current?.scrollTo({ y: sectionScrollTarget(y, covered.current), animated: !reduceMotion });
    },
  };
}
