// Build 9 (lot « traces ») : la trace d'une recherche faite dans un lecteur — pour « Une autre pièce de cette
// vidéo » et « Mes vidéos », sans aucun fichier de la plateforme. Monté par l'écran du lecteur officiel (lot
// « branchement » : OfficialGate, à la place de l'abonnement de components/spot-viewer-gate.tsx) pour le lien ouvert :
// chaque recherche montrée qui vient de ce lecteur (sources `tiktok_player`, `instagram_player`, même lien) laisse sa
// trace sur le téléphone — le lien, l'instant au dixième, l'élément, la photo de boutique de la première pièce trouvée
// et la copie du moment spotté (l'image sur laquelle la personne a entouré : celle donnée au lancement par
// saveMomentImage, sinon l'image cherchée du brouillon). Rien n'est envoyé à notre serveur ; interrupteur éteint
// (MOMENT_TRACES) ou hors de l'app iPhone : recordTrace ne fait rien.
import { useEffect, useRef, useState } from "react";
import { useAuth } from "./auth-context";
import { recordTrace, takeSavedMomentImage, traceForSearch } from "./media-library";
import { traceInputFromShown, type LibraryKind, type MomentTrace } from "./media-library-rules";
import { onSearchShown } from "./spot-identify";
import { momentToKeep } from "./viewer-state";

/** L'élément et l'instant exact de l'image cherchée (comme `onShot` de NativeSpot), et la sorte de publication. */
export interface TraceShot {
  itemIndex: number;
  seconds: number | null;
  kind?: LibraryKind | null;
}

/** `url` : le lien ouvert par le lecteur (null : rien n'est noté). `lastShot` : lu au moment où la recherche est
 * montrée ; absent, la trace prend ce que le lancement a donné (saveMomentImage), puis la seconde du brouillon. */
export function useMomentTraceRecorder(url: string | null, lastShot?: () => TraceShot | null): void {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const shotRef = useRef(lastShot);
  shotRef.current = lastShot;
  useEffect(() => {
    if (!userId || !url) return;
    return onSearchShown((draft, shown) => {
      // L'instant exact de l'image cherchée, seulement s'il correspond à la seconde du brouillon (même règle qu'au
      // build 7 : momentToKeep) ; sinon la seconde du brouillon, élément 0.
      const raw = shotRef.current?.() ?? null;
      const kept = raw ? momentToKeep(raw, draft.video?.momentSeconds ?? null) : null;
      const shot = kept ? { ...kept, kind: raw?.kind ?? null } : null;
      // Une recherche d'un autre lecteur (ou hors lecteur) : rien, et l'image donnée au lancement reste à son lecteur.
      if (!traceInputFromShown(draft, shown, { url, shot })) return;
      const input = traceInputFromShown(draft, shown, { url, shot, saved: takeSavedMomentImage() });
      if (input) void recordTrace(userId, input);
    });
  }, [userId, url]);
}

/** « Une autre pièce de cette vidéo » et « Mes vidéos » (paramètre `search` du lecteur) : la trace à rouvrir — l'instant
 * et l'élément où reprendre, et la copie du moment à poser AUSSITÔT sur le cadre (entourable tout de suite) pendant que
 * le lecteur officiel se charge. `pending` le temps de la lecture locale (quelques millisecondes) ; `trace` null :
 * aucune trace (autre téléphone, effacée, expirée) — le lecteur s'ouvre comme pour un lien partagé. La recherche peut
 * changer sans que l'écran soit démonté (retour au lecteur du même lien, router.dismissTo) : elle est alors relue, et
 * la publication devient la plus récente de « Mes vidéos ». */
export function useTraceStart(search: string | null): { pending: boolean; trace: MomentTrace | null } {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const key = `${userId ?? ""}|${search ?? ""}`;
  const [found, setFound] = useState<{ key: string; trace: MomentTrace | null } | null>(null);
  useEffect(() => {
    if (!userId || !search) return;
    let live = true;
    void traceForSearch(userId, search, { opened: true }).then((trace) => {
      if (live) setFound({ key, trace });
    });
    return () => {
      live = false;
    };
  }, [userId, search, key]);
  if (!userId || !search) return { pending: false, trace: null };
  if (!found || found.key !== key) return { pending: true, trace: null };
  return { pending: false, trace: found.trace };
}
