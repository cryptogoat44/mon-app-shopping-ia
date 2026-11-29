import { useEffect, useState } from "react";
import { PixelRatio, StyleSheet, View, type ImageStyle, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { SpotImage, type ImageNaturalSize } from "@/components/spot-image";
import { EnlargeableImage, type ZoomState } from "@/components/image-viewer";
import { gridFraming, heroFirstSight, heroFraming, heroPhotoBox, heroSizeDecides, twoStepSources, type HeroFirstSight, type PieceImageSize, type PieceTileVariant } from "@/lib/piece-image";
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
//   (« whole » par défaut, choix du fondateur : entière dans un passe-partout
//   du fond neutre de la carte, coins arrondis ; « crop » : recadrée)
//   (heroFraming). Le cadrage est décidé UNE fois, au PREMIER affichage de
//   l'image (heroFirstSight : taille de la première image arrivée, couleur
//   connue à cet instant, originale annoncée ou non), et gardé tant que la
//   tuile reste à l'écran : ni l'originale qui remplace la vignette, ni une
//   originale ou une couleur apportées plus tard par la relecture ne le font
//   sauter. Tant qu'il n'est pas décidé (taille pas encore connue), la photo
//   n'est pas montrée : le fond de la tuile reste, comme pendant le
//   chargement, et la première image vue a déjà son cadrage définitif
//   (jamais « contenue » puis « recadrée »). Filet de secours au bout de
//   4 s : la photo paraît contenue (rien n'est encore peint si le chargement
//   est lent : la taille qui arrive avec la première image décide encore ;
//   seule l'originale d'un chargement en deux temps ne recadre plus, la
//   vignette a pu paraître sans taille : heroSizeDecides).
// Sous une photo, aucun fond d'une autre couleur (plus la plinthe sombre :
// fine ligne de la capture 14), et la photo entière est posée au pixel près
// (heroPhotoBox). Une image seule n'est jamais agrandie au-delà d'un point
// par pixel. Thème clair seulement : un filet très fin, pour qu'une photo sur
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
  // `from` : l'adresse de l'image mesurée (vignette ou originale).
  const [natural, setNatural] = useState<{ uri: string; size: ImageNaturalSize; from: string } | null>(null);
  // Une autre pièce (liste qui réutilise ses éléments) repart de zéro. Clé
  // sur la vignette seule : quand la grande image arrive (relecture), la
  // taille mesurée reste jusqu'à ce que l'original soit vraiment chargé.
  const imageKey = fallbackUri;
  const naturalSize = natural?.uri === imageKey ? natural.size : null;
  // Une originale plus nette va remplacer la vignette (chargement en deux temps de SpotImage) : la vignette prend déjà sa place.
  // Valeur du moment : seule celle du premier affichage compte pour le cadrage (sight.sharperComing).
  const twoStep = twoStepSources(size ?? "large", hdUri, fallbackUri);
  const sharperComing = twoStep !== null;
  // Filet de secours : si aucune taille n'arrivait (image sans dimensions, ou chargement lent), la photo paraît quand même,
  // contenue. Liée à l'image montrée : une autre image (ou le retour à celle-ci) repart de zéro.
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  if (revealedKey !== null && revealedKey !== imageKey) setRevealedKey(null);
  const revealed = revealedKey === imageKey;
  // Premier affichage de cette image (taille de la première image arrivée, couleur des bords connue à cet instant,
  // originale annoncée ou non), gardé ensuite : aucun saut quand l'originale remplace la vignette, quand la relecture
  // apporte l'originale ou la couleur après.
  const [firstSight, setFirstSight] = useState<HeroFirstSight | null>(null);
  // Après la révélation, la taille de la première image peinte décide encore (rien n'était visible) ; celle de l'originale
  // qui remplace une vignette déjà montrée sans taille, non (heroSizeDecides).
  const sizeDecides = heroSizeDecides(revealed, natural?.uri === imageKey ? natural.from : null, twoStep);
  const sight = variant === "hero" && sizeDecides ? heroFirstSight(firstSight, imageKey, naturalSize, edgeColor, sharperComing) : null;
  if (sight !== firstSight && sight !== null) setFirstSight(sight);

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

  // Cadre intérieur : onLayout mesure la tuile filet compris (thème clair), la photo est posée à l'intérieur du filet.
  const border = getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0;
  const inner = { width: Math.max(0, frame.width - 2 * border), height: Math.max(0, frame.height - 2 * border) };
  // Grande image dont la taille n'est pas encore connue : pas encore de cadrage (null), photo cachée.
  const framing = variant === "grid" ? gridFraming() : heroFraming(sight?.natural ?? null, inner, sight?.color ?? null, undefined, sight?.sharperComing ?? false);
  const background = framing?.kind === "whole-on-color" ? framing.color : null;
  const undecided = variant === "hero" && framing === null;
  useEffect(() => {
    if (!undecided) return;
    const timer = setTimeout(() => setRevealedKey(imageKey), HERO_REVEAL_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [undecided, imageKey]);
  const hidden = undecided && !revealed;
  // Aucun fond sous la photo (transparent) : seul le fond de la tuile, ou sa couleur unie, peut se voir au bord.
  let foreground: { style: StyleProp<ImageStyle>; fit: "contain" | "cover" } = { style: [StyleSheet.absoluteFill, hidden ? styles.hidden : null], fit: "contain" };
  if (framing?.kind === "fill") foreground = { style: StyleSheet.absoluteFill, fit: "cover" };
  else if (framing && sight) {
    // Photo entière : sa boîte a sa forme (au pixel près) ; « cover » y rogne au plus un pixel, sans jamais laisser de liseré.
    const box = heroPhotoBox(sight.natural, inner, framing, PixelRatio.get(), sight.sharperComing);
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
      onImageSize={variant === "hero" ? (measured, from) => setNatural({ uri: imageKey, size: measured, from }) : undefined}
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

/** Filet de secours : délai après lequel une grande image dont la taille n'est jamais connue paraît quand même (contenue). */
const HERO_REVEAL_FALLBACK_MS = 4000;

const tile = (rounded: number): ViewStyle => ({
  width: "100%",
  aspectRatio: 4 / 5,
  overflow: "hidden",
  borderRadius: rounded,
  borderCurve: "continuous",
  // Pendant le chargement, image en erreur, et passe-partout de la photo entière (« whole ») : la plinthe, fond neutre.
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
  // Photo entière, centrée (position au pixel : heroPhotoBox).
  whole: { position: "absolute" },
  // Entière dans le passe-partout du fond neutre : coins arrondis au rayon des tuiles, et en thème clair le même filet
  // très fin que la tuile (une photo sur fond blanc garde son bord ; aucun en sombre).
  wholeOnTile: {
    borderRadius: radius.pieceGrid,
    borderCurve: "continuous",
    overflow: "hidden",
    borderWidth: getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0,
    borderColor: color.filet,
  },
  // Grande image dont le cadrage n'est pas encore décidé : rien n'est montré (le fond de la tuile reste).
  hidden: { opacity: 0 },
}));
