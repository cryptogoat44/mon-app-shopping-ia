import { useMemo, useState } from "react";
import { StyleSheet } from "react-native";
import { Image } from "expo-image";
import type { Size } from "@/lib/crop-geometry";
import type { PieceZone } from "@/lib/piece-trace";
import { TraceLayer } from "@/components/trace-layer";

interface Props {
  uri: string;
  /** Zone choisie (entourée, ou l'image entière) ; null tant que rien n'est choisi. */
  zone: PieceZone | null;
  /** Un tracé retenu : sa zone remplace la précédente. */
  onChange: (zone: PieceZone) => void;
  /** Taille réelle de l'image, une fois chargée. */
  onImageSize?: (size: Size) => void;
  /** Vrai pendant le tracé (iPhone) — le parent coupe alors son défilement. */
  onDragChange?: (dragging: boolean) => void;
  height: number;
  /** Un simple toucher (version 8 : agrandir l'image déjà entourée). Sans lui, un toucher est un tracé refusé. */
  onTap?: () => void;
}

// « Entourez la pièce » : l'image, et par-dessus la couche où l'on entoure la
// pièce (components/trace-layer.tsx, sortie d'ici au lot « socle » du build 7 ;
// le dessin, les gestes et la zone remontée n'ont pas changé). Sans `onTap`, un
// simple toucher reste un tracé refusé, comme avant.
export function PieceTracer({ uri, zone, onChange, onImageSize, onDragChange, height, onTap }: Props) {
  const [imageSize, setImageSize] = useState<Size | null>(null);
  // Même source d'un rendu à l'autre : l'image ne se recharge pas.
  const source = useMemo(() => ({ uri }), [uri]);

  return (
    <TraceLayer mediaSize={imageSize} zone={zone} onChange={onChange} onDragChange={onDragChange} height={height} onTap={onTap} image={uri}>
      <Image
        source={source}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        // En mémoire seulement : aucune copie de l'image sur le disque (moment
        // d'une vidéo reçu d'un lien, gardé en « data: » ; instantané du lecteur).
        cachePolicy="memory"
        onLoad={(event) => {
          const size = { width: event.source.width, height: event.source.height };
          setImageSize(size);
          onImageSize?.(size);
        }}
        accessibilityIgnoresInvertColors
      />
    </TraceLayer>
  );
}
