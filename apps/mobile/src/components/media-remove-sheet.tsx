import { useEffect, useRef } from "react";
import { getActiveLocale, t } from "@/i18n";
import { confirmDestructive } from "@/lib/confirm";
import { formatDayMonth } from "@/lib/format";
import { localDay, type KeptMedia } from "@/lib/media-library-rules";

// « Mes vidéos » (build 7, lot « garder ») : la question avant un retrait — une publication (appui long sur son
// affiche, croquis du circuit 4, écran 4) ou toutes (Réglages → Vos données). Tout le reste (« Annuler », toucher à
// côté, retour d'Android) annule : rien n'est retiré sans le bouton rouge. L'historique reste.
// Build 9 (lot « traces », branché) : ce qui reste, c'est le lien et le moment spotté (plus aucun fichier).
// Charte d'homogénéité (règle R3 ; croquis 18 « Supprimer, alerte au centre », décision du fondateur du 16 décembre
// 2026 : « une application homogène, élégante… ») : plus de feuille avec un titre en Bodoni et un paragraphe, mais
// l'alerte au centre commune (lib/confirm.ts) : la question courte, une ligne, « Annuler » et le verbe en rouge.

export type MediaRemoveTarget = { scope: "one"; item: KeptMedia } | { scope: "all" };

/** La question, sa ligne et le verbe du bouton rouge (règle pure, testée par la lecture du source). */
export function mediaRemoveText(target: MediaRemoveTarget): { title: string; body: string; confirm: string } {
  const library = t.retrouverPieces.library;
  if (target.scope === "all") return { title: library.traces.removeAllTitle, body: library.traces.removeAllBody, confirm: library.traces.removeAllConfirm };
  const date = formatDayMonth(localDay(target.item.expiresAt), getActiveLocale());
  return { title: library.removeTitle(target.item.kind), body: library.traces.removeBody(target.item.kind, date), confirm: library.traces.removeConfirm };
}

/** Pose la question au centre (R3). `onConfirm` seulement sur le bouton rouge ; `onCancel` sinon. */
export function confirmMediaRemove(target: MediaRemoveTarget, onConfirm: () => void, onCancel?: () => void): void {
  const text = mediaRemoveText(target);
  confirmDestructive({ title: text.title, message: text.body, confirmLabel: text.confirm, onConfirm, onCancel });
}

/** Pour les écrans qui montent encore la question comme une feuille (Réglages › Vos données) : montée, elle pose
 * l'alerte au centre, une seule fois ; « Annuler » appelle `onClose`, le bouton rouge `onConfirm`. Ne dessine rien. */
export function MediaRemoveSheet({ target, onConfirm, onClose }: { target: MediaRemoveTarget; onConfirm: () => void; onClose: () => void }) {
  const asked = useRef(false);
  useEffect(() => {
    // Une seule question, même si React monte l'effet deux fois (mode développement).
    if (asked.current) return;
    asked.current = true;
    confirmMediaRemove(target, onConfirm, onClose);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
