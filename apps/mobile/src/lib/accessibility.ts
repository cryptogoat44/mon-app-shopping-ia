import { useEffect, useRef, type RefObject } from "react";
import { AccessibilityInfo, Platform, findNodeHandle, type AccessibilityRole } from "react-native";

// Ce que VoiceOver doit entendre, et où son curseur doit aller (analyse VoiceOver du 16 décembre 2026, règle R13 de
// la charte). Deux faits de React Native 0.86, vérifiés dans le code natif :
// - `accessibilityLiveRegion` ne marche que sur Android : sur l'iPhone, un texte qui change (« Vérification… »,
//   « Aucun profil », un envoi qui échoue) n'est dit que si l'app l'annonce elle-même ;
// - un écran dont le contenu est remplacé sur place (formulaire → « Vérifiez votre boîte mail ») perd le bouton où
//   était VoiceOver : sans un déplacement du curseur, il tombe n'importe où et rien n'est dit.
// Sur le site, les zones `aria-live` (accessibilityLiveRegion) parlent déjà : rien à faire ici. Une annonce attend la
// fin de la précédente (`queue`), pour ne pas couper l'annonce d'un changement d'écran (« Pièce envoyée » puis le
// retour au résultat).

/** Le rôle d'un onglet (Envies : les collections) : sur l'iPhone, « tab » ne donne aucun trait à VoiceOver (ni
 * « bouton » ni « onglet ») ; « bouton », avec l'état sélectionné, comme la barre du bas (components/tab-bar.tsx) ;
 * « onglet » sur Android et le site, où il s'annonce. */
export const TAB_ROLE: AccessibilityRole = Platform.OS === "ios" ? "button" : "tab";

/** Délai avant de déplacer le curseur : l'élément doit être posé à l'écran (le modèle de spot-waiting.tsx). */
export const FOCUS_DELAY_MS = 250;

/** Dit `text` à VoiceOver sur l'iPhone, après ce qu'il est en train de dire. Ailleurs : rien (Android et le site ont
 * leurs zones annoncées). */
export function announce(text: string | null | undefined): void {
  if (!text || Platform.OS !== "ios") return;
  AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
}

/** Annonce `text` chaque fois qu'il change pour une nouvelle valeur (vide, faux ou null : rien). Pour un texte qui
 * paraît sur place, à côté d'un `accessibilityLiveRegion` (Android, site). */
export function useAnnounce(text: string | null | false | undefined): void {
  const last = useRef<string | null>(null);
  useEffect(() => {
    const next = text || null;
    if (next !== null && next !== last.current) announce(next);
    last.current = next;
  }, [text]);
}

/** Pose le curseur de VoiceOver (et de TalkBack) sur cet élément, une fois posé à l'écran. Sur le site : rien. */
export function moveAccessibilityFocus(target: RefObject<unknown>, delayMs: number = FOCUS_DELAY_MS): () => void {
  if (Platform.OS === "web") return () => {};
  const timer = setTimeout(() => {
    const node = target.current as Parameters<typeof findNodeHandle>[0] | null;
    const tag = node ? findNodeHandle(node) : null;
    if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
  }, delayMs);
  return () => clearTimeout(timer);
}

/** Pose le curseur sur cet élément quand `when` devient vrai (un contenu remplacé sur place, un panneau ouvert). */
export function useAccessibilityFocus(target: RefObject<unknown>, when: boolean): void {
  useEffect(() => {
    if (!when) return;
    return moveAccessibilityFocus(target);
    // `target` est une référence stable (useRef).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [when]);
}
