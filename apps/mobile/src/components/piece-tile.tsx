import { useState } from "react";
import { PixelRatio, StyleSheet, View, type ImageStyle, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { SpotImage, type ImageNaturalSize } from "@/components/spot-image";
import { EnlargeableImage, type ZoomState } from "@/components/image-viewer";
import { edgeBackground, gridFraming, heroFraming, honestSize, photoBox, type PieceImageSize, type PieceTileVariant } from "@/lib/piece-image";
import { color, getActiveScheme, radius } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

export type { PieceTileVariant } from "@/lib/piece-image";

// La tuile de pièce de toute l'app, direction « Écrin » (retours du build 3,
// 26 novembre 2026 : « des arrondis très légers mais qui font la
// différence », « partout où on affiche les pièces »). Une seule forme :
// 4:5, coins doux en courbe continue, plus aucune bande.
// Retours du build 4 (lot « photos sans bandes ») : plus rien n'est étiré
// autour d'une photo (les « bords prolongés » sont retirés). Le cadrage vient
// des règles pures de lib/piece-image.ts :
// - grille (« grid ») : la photo remplit toujours sa case, recadrée au
//   centre, dès le premier affichage (gridFraming) ;
// - grande image (« hero ») : remplie dans les tolérances ; sinon entière sur
//   la couleur unie de ses bords (`edgeColor`, mesurée par le serveur,
//   interrupteur EDGE_COLOR_ENABLED) ; sinon selon HERO_UNFILLED_PHOTO
//   (recadrée, ou entière sur le fond neutre de la tuile, coins arrondis)
//   (heroFraming). La couleur prise en compte est celle connue au PREMIER
//   affichage de l'image : une couleur arrivée plus tard par la relecture ne
//   fait pas sauter l'image tant que la tuile reste à l'écran.
// Sous une photo, aucun fond d'une autre couleur (plus la plinthe sombre :
// fine ligne de la capture 14), et la photo entière est posée au pixel près
// (photoBox). Une petite image n'est jamais agrandie au-delà d'un point par
// pixel. Thème clair seulement : un filet très fin, pour qu'une photo sur
// fond blanc ne se fonde pas dans la page. Aucun geste propre : la tuile peut
// être posée telle quelle dans une galerie horizontale.
export function PieceTile({
  hdUri,
  fallbackUri,
  variant,
  size,
  accessibilityLabel,
  recyclingKey,
  enlargeable = false,
  onZoomStateChange,
  fullResolution = false,
  edgeColor,
  style,
  onLayout,
  aspectRatio,
}: {
  hdUri?: string | null;
  fallbackUri: string;
  /** « hero » : grandes images (rayon 14) ; « grid » : grilles (rayon 10). */
  variant: PieceTileVariant;
  /** Passé à SpotImage (« card » dans les grilles). */
  size?: PieceImageSize;
  /** Absent : l'image n'est pas lue séparément (cases qui portent déjà leur libellé). */
  accessibilityLabel?: string;
  recyclingKey?: string;
  /** Grandes images des fiches : zoom à deux doigts sur place (iPhone), plein écran au clic (site) ou par VoiceOver
   * (EnlargeableImage, qui enveloppe alors la tuile entière). */
  enlargeable?: boolean;
  /** Agrandissable seulement : l'écran bloque son défilement pendant « zooming ». */
  onZoomStateChange?: (state: ZoomState) => void;
  /** L'unique grande image zoomable de l'écran seulement (envie, Vault, grande carte) : décodée en entier, nette au zoom.
   * Jamais dans les grilles (mémoire). */
  fullResolution?: boolean;
  /** Couleur des bords mesurée par le serveur, « #RRGGBB » ; absente tant qu'elle n'est pas mesurée (ou interrupteur éteint). */
  edgeColor?: string | null;
  /** Largeur, maxWidth, marges propres à l'écran. */
  style?: StyleProp<ViewStyle>;
  onLayout?: (event: LayoutChangeEvent) => void;
  /** Absent : 4:5, la forme de toutes les tuiles. Grande image du Résultat : 1 (carrée, maquette « Écrin » 4). */
  aspectRatio?: number;
}) {
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  // Taille naturelle de l'image réellement affichée (grande image seulement : la grille ne dépend que de sa forme).
  const [natural, setNatural] = useState<{ uri: string; size: ImageNaturalSize } | null>(null);
  // Une autre pièce (liste qui réutilise ses éléments) repart de zéro. Clé
  // sur la vignette seule : quand la grande image arrive (relecture), la
  // taille mesurée reste jusqu'à ce que l'original soit vraiment chargé.
  const imageKey = fallbackUri;
  const naturalSize = natural?.uri === imageKey ? natural.size : null;
  // Couleur des bords connue au premier affichage de cette image, gardée ensuite (aucun saut quand elle arrive après).
  const [firstColor, setFirstColor] = useState<{ key: string; color: string | null } | null>(null);
  if (variant === "hero" && naturalSize && firstColor?.key !== imageKey) setFirstColor({ key: imageKey, color: edgeBackground(edgeColor) });
  const keptColor = firstColor?.key === imageKey ? firstColor.color : null;

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setFrame((previous) => (previous.width === width && previous.height === height ? previous : { width, height }));
    onLayout?.(event);
  };
  // Agrandissable : la mesure de l'écran (onLayout) est celle de l'enveloppe, posée dans la page.
  const handleTileLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setFrame((previous) => (previous.width === width && previous.height === height ? previous : { width, height }));
  };

  // Grande image dont la taille n'est pas encore connue : contenue sur toute la tuile (null).
  const framing = variant === "grid" ? gridFraming() : heroFraming(naturalSize, frame, keptColor);
  const background = framing?.kind === "whole-on-color" ? framing.color : null;
  // Aucun fond sous la photo (transparent) : seul le fond de la tuile, ou sa couleur unie, peut se voir au bord.
  let foreground: { style: StyleProp<ImageStyle>; fit: "contain" | "cover" } = { style: StyleSheet.absoluteFill, fit: "contain" };
  if (framing?.kind === "fill") foreground = { style: StyleSheet.absoluteFill, fit: "cover" };
  else if (framing && naturalSize) {
    // Photo entière : sa boîte a sa forme (au pixel près) ; « cover » y rogne au plus un pixel, sans jamais laisser de liseré.
    const box = photoBox(honestSize(naturalSize, frame, "hero"), frame, PixelRatio.get());
    foreground = { style: [styles.whole, box, framing.kind === "whole-on-tile" ? styles.wholeOnTile : null], fit: "cover" };
  }

  const image = (
    <SpotImage
      hdUri={hdUri}
      fallbackUri={fallbackUri}
      size={size}
      fullResolution={fullResolution}
      fit={foreground.fit}
      style={foreground.style}
      // Agrandissable : le libellé est porté par le bouton qui l'entoure (lu une seule fois).
      accessibilityLabel={enlargeable ? undefined : accessibilityLabel}
      recyclingKey={recyclingKey}
      onImageSize={variant === "hero" ? (measured) => setNatural({ uri: imageKey, size: measured }) : undefined}
    />
  );

  const tileView = (
    <View
      style={[variant === "hero" ? styles.hero : styles.grid, enlargeable ? null : style, aspectRatio !== undefined ? { aspectRatio } : null]}
      onLayout={enlargeable ? handleTileLayout : handleLayout}
    >
      {background ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]} accessible={false} importantForAccessibility="no-hide-descendants" />
      ) : null}
      {image}
    </View>
  );

  if (!enlargeable) return tileView;
  // Retours du build 3 (zoom à deux doigts sur place) : l'enveloppe de zoom
  // entoure la tuile ENTIÈRE (fond, coins et coupe compris) : toute la carte
  // arrondie grandit sous les doigts. Le style de l'écran et sa mesure vont
  // à l'enveloppe, qui est le cadre posé dans la page.
  return (
    <EnlargeableImage
      hdUri={hdUri}
      fallbackUri={fallbackUri}
      label={accessibilityLabel ?? ""}
      style={[styles.zoomFrame, style]}
      onLayout={onLayout}
      onZoomStateChange={onZoomStateChange}
    >
      {tileView}
    </EnlargeableImage>
  );
}

const tile = (rounded: number): ViewStyle => ({
  width: "100%",
  aspectRatio: 4 / 5,
  overflow: "hidden",
  borderRadius: rounded,
  borderCurve: "continuous",
  // Pendant le chargement, image en erreur, et marge de la photo entière (« whole ») : la plinthe, fond neutre.
  backgroundColor: color.plinthe,
  padding: 0,
  // Thème clair seulement : un filet très fin (aucun en sombre).
  borderWidth: getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0,
  borderColor: color.filet,
});

const styles = themedStyles(() => ({
  hero: tile(radius.piece),
  grid: tile(radius.pieceGrid),
  // Enveloppe de zoom (agrandissable) : aussi large que la tuile le serait seule.
  zoomFrame: { width: "100%" },
  // Photo entière, centrée (position au pixel : photoBox).
  whole: { position: "absolute" },
  // Entière sur le fond neutre de la tuile : coins arrondis au rayon de la grande tuile.
  wholeOnTile: { borderRadius: radius.piece, borderCurve: "continuous", overflow: "hidden" },
}));
