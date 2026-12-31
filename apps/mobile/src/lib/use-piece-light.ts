import { useEffect, useRef, useState, type RefObject } from "react";
import { pieceOutline } from "@/lib/piece-outline";
import type { PieceOutline } from "@/lib/piece-outline-types";
import { sameCircle, type PieceZone } from "@/lib/piece-trace";

export interface PieceLightState {
  id: number;
  outline: PieceOutline | null;
  center: { x: number; y: number };
  arriving: boolean;
}

/** L'image tarde ou n'arrivera pas (pause dont la copie a échoué) : passé ce délai, la pastille est posée seule. */
const IMAGE_WAIT_MS = 2000;

/** La lumière de la zone choisie (components/trace-layer.tsx) : son contour est calculé quand la zone et l'image sont là,
 * et montré quand rien ne le retient (`hold`). Une réponse arrivée après une autre zone est oubliée. */
export function usePieceLight({
  zone,
  image,
  prepared,
  hold,
  pointsWide,
  released,
}: {
  zone: PieceZone | null;
  /** undefined : l'écran n'en a pas ; null : pas encore là. */
  image: string | null | undefined;
  prepared: PieceOutline | null | undefined;
  hold: boolean;
  pointsWide: number;
  /** Vrai entre le lâcher et l'arrivée de sa zone. */
  released: RefObject<boolean>;
}): PieceLightState | null {
  const [light, setLight] = useState<(PieceLightState & { zone: PieceZone }) | null>(null);
  const count = useRef(0);
  // La zone dont le contour est déjà trouvé : une image plus nette posée ensuite ne relance rien.
  const found = useRef<PieceZone | null>(null);
  // La zone qui vient d'être tracée, tant que sa lumière n'est pas arrivée.
  const fresh = useRef<PieceZone | null>(null);
  // La zone déjà choisie quand l'écran s'est ouvert.
  const opened = useRef(zone);
  // Largeur au moment du calcul : la photo rétrécit ensuite, la lumière avec elle ; rien n'est recalculé.
  const width = useRef(pointsWide);
  width.current = pointsWide;
  const measured = pointsWide > 0;

  useEffect(() => {
    const trace = zone?.trace;
    if (!zone || !trace || !measured || found.current === zone) return;
    if (released.current) fresh.current = zone;
    released.current = false;
    let current = true;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const show = (outline: PieceOutline | null) => {
      if (!current) return;
      count.current += 1;
      if (outline) found.current = zone;
      const { x, y, width: w, height: h } = zone.crop;
      // Elle arrive en se resserrant après un tracé, et quand elle passe sur la pièce écrite (pas au retour à l'écran).
      const arriving = fresh.current === zone || (zone.from !== undefined && zone !== opened.current);
      // Une seule arrivée par tracé : d'autres mots, et la lumière revient à la zone du membre déjà posée.
      if (outline) fresh.current = null;
      const next = { id: count.current, zone, outline, center: outline?.center ?? { x: x + w / 2, y: y + h / 2 }, arriving };
      // La pastille déjà posée seule n'est pas reposée.
      setLight((last) => (last && last.zone === zone && !last.outline && !outline ? last : next));
    };
    if (prepared !== undefined) show(prepared);
    else if (image) void pieceOutline({ uri: image, trace, pointsWide: width.current, wanted: () => current }).then(show);
    else if (image === null) waiting = setTimeout(() => show(null), IMAGE_WAIT_MS);
    else show(null);
    return () => {
      current = false;
      clearTimeout(waiting);
    };
  }, [zone, image, prepared, measured, released]);

  // D'une zone à l'autre du même tour (la pièce écrite, repérée dedans) : celle d'avant reste le temps du calcul.
  const shown = light !== null && zone?.trace && sameCircle(light.zone, zone) && !hold ? light : null;
  // Arrivée une fois : retirée pendant un agrandissement, elle revient posée, sans rejouer son arrivée.
  const seen = useRef(0);
  useEffect(() => {
    if (shown) {
      seen.current = shown.id;
      return;
    }
    if (hold) setLight((last) => (last && last.arriving && last.id === seen.current ? { ...last, arriving: false } : last));
  }, [shown, hold]);

  return shown;
}
