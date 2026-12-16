import { EmptyState } from "@/components/empty-state";

/** État « erreur » d'un écran (charte, règle 1) : le message, annoncé aux
 * lecteurs d'écran (hors ligne compris, voir lib/load-error.ts), et
 * « Réessayer ».
 * Charte d'homogénéité (R16 ; croquis 26 « Un écran vide », validé par le fondateur le 16 décembre 2026 : « même
 * modèle pour une erreur ») : c'est l'écran vide commun dans sa forme « erreur » (components/empty-state.tsx) —
 * même place, mêmes écarts, « Réessayer » en texte seul. Même nom et mêmes propriétés pour les écrans. */
export function LoadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <EmptyState variant="error" message={message} onRetry={onRetry} />;
}
