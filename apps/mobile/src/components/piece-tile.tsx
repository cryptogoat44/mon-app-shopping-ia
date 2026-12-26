import { useEffect, useState } from "react";
import { LayoutAnimation, PixelRatio, Platform, StyleSheet, View, type ImageStyle, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { PhotoEdge } from "@/components/photo-edge";
import { useEmerge } from "@/components/rise";
import { SpotImage, type ImageNaturalSize } from "@/components/spot-image";
import { EnlargeableImage, type ZoomState } from "@/components/image-viewer";
import { photoArrived } from "@/lib/photo-flight";
import { gridFraming, heroFirstSight, heroPhotoBox, TILE_RATIO, twoStepSources, type HeroFirstSight, type PieceImageSize, type PieceTileVariant } from "@/lib/piece-image";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { color, radius } from "@/theme/tokens";
import { duration } from "@/theme/motion";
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
//   (« whole » par défaut, choix du fondateur : entière, coins arrondis, avec
//   une marge tout autour ; « crop » : recadrée)
//   (heroFraming). Une seule règle (heroFirstSight) : la photo reste cachée
//   (le fond de la tuile, comme pendant le chargement) tant que rien n'est
//   décidé ; la décision est prise UNE fois par image, au premier des deux
//   moments : taille de la première image arrivée et cadre connus (avec la
//   couleur connue à cet instant, originale annoncée ou non), ou filet de
//   secours — image chargée sans donner sa taille, ou, en dernier recours,
//   15 s sans aucune nouvelle d'elle (la photo paraît alors contenue, sur la
//   couleur de ses bords si elle est connue, et le reste pour cette image) ;
//   puis elle ne change plus tant que la même image reste :
//   ni l'originale qui remplace la vignette, ni une originale, une couleur ou
//   une taille arrivées après ne la font sauter.
// Sous une photo, aucun fond d'une autre couleur (plus la plinthe sombre :
// fine ligne de la capture 14), et la photo entière est posée au pixel près
// (heroPhotoBox). Une image seule n'est jamais agrandie au-delà d'un point
// par pixel. Aucun geste propre : la tuile peut être posée telle quelle dans
// une galerie horizontale.
// Version 6 : une photo arrondie posée sur la page, jamais dans un cadre gris.
// La photo remplit toute la case ; un trait très fin posé PAR-DESSUS
// (components/photo-edge.tsx) garde ses coins quand elle est blanche. Entière
// sur le fond neutre (« whole-on-tile ») : c'est la photo qui porte ses coins
// et son trait, la tuile autour ne se voit plus. Le gris (plinthe) ne sert que
// pendant le chargement ; la photo arrive en fondu.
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
  corner = "tile",
  framed = false,
}: {
  hdUri?: string | null;
  fallbackUri: string;
  /** « hero » : grandes images (radius.photo, 18) ; « grid » : grilles (radius.tile, 14). */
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
  /** Grilles seulement : l'arrondi de la case. « tile » : deux colonnes (14) ; « tileSmall » : trois colonnes (12) ;
   * « vignette » : une petite vignette de ligne (8). */
  corner?: "tile" | "tileSmall" | "vignette";
  /** Grande image du Résultat : le cadre du fond neutre reste autour de la photo entière, comme sa place pendant
   * l'attente ; « Votre pièce » et les flèches y sont posées. */
  framed?: boolean;
}) {
  const reduceMotion = useReduceMotion();
  // Version 9 : dans une grille qui s'ouvre, la photo monte dans son cadre à son arrivée (components/rise.tsx).
  const emerge = useEmerge();
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  // Taille naturelle de l'image réellement affichée (grande image seulement : la grille ne dépend que de sa forme).
  const [natural, setNatural] = useState<{ uri: string; size: ImageNaturalSize } | null>(null);
  // Une autre pièce (liste qui réutilise ses éléments) repart de zéro. Clé
  // sur la vignette seule : quand la grande image arrive (relecture), la
  // décision déjà prise reste.
  const imageKey = fallbackUri;
  const naturalSize = natural?.uri === imageKey ? natural.size : null;
  // Une originale plus nette va remplacer la vignette (chargement en deux temps de SpotImage) : la vignette prend déjà sa place.
  // Valeur du moment : seule celle de la décision compte (sight.sharperComing).
  const sharperComing = twoStepSources(size ?? "large", hdUri, fallbackUri) !== null;
  // Filet de secours pour cette image (une autre image, ou le retour à celle-ci, repart de zéro) : l'image s'est
  // chargée sans donner sa taille, ou, en dernier recours, le minuteur s'est écoulé.
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  if (revealedKey !== null && revealedKey !== imageKey) setRevealedKey(null);
  const timedOut = revealedKey === imageKey;

  // La décision unique de cette image (heroFirstSight) : prise au premier des deux moments, taille et cadre connus ou
  // filet écoulé, puis gardée telle quelle tant que la même image reste. Avant elle, la photo est cachée.
  const [firstSight, setFirstSight] = useState<HeroFirstSight | null>(null);
  const sight = variant === "hero" ? heroFirstSight(firstSight, imageKey, naturalSize, frame, edgeColor, sharperComing, timedOut) : null;
  if (sight !== firstSight && sight !== null) {
    // Retours du build 5 (HERO_SHARPER_REFRAME) : l'image plus grande arrivée après coup prend sa vraie place une fois,
    // en douceur (iPhone ; aucun mouvement avec « Réduire les animations » ; le site la pose d'un coup).
    if (sight.reframed && firstSight !== null && !firstSight.reframed && !reduceMotion && Platform.OS !== "web") {
      LayoutAnimation.configureNext(LayoutAnimation.create(REFRAME_MS, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    }
    setFirstSight(sight);
  }

  const handleLayout = (event: LayoutChangeEvent) => {
    // Lot 7 (fluidité, audit du 18 décembre 2026) : le cadre ne sert qu'à la grande image ; en grille (sa forme seule
    // compte), il n'est plus gardé : un rendu de moins par case pendant le défilement.
    if (variant === "hero") {
      const { width, height } = event.nativeEvent.layout;
      setFrame((previous) => (previous.width === width && previous.height === height ? previous : { width, height }));
    }
    onLayout?.(event);
  };
  // Agrandissable : la mesure de l'écran (onLayout) est celle de l'enveloppe, posée dans la page.
  const handleTileLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setFrame((previous) => (previous.width === width && previous.height === height ? previous : { width, height }));
  };

  const shown = variant === "grid" ? gridFraming() : (sight?.shown ?? null);
  const background = shown?.kind === "whole-on-color" ? shown.color : null;
  const undecided = variant === "hero" && sight === null;
  useEffect(() => {
    if (!undecided) return;
    const timer = setTimeout(() => setRevealedKey(imageKey), HERO_REVEAL_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [undecided, imageKey]);
  // La grande image est là : la photo venue de « Récemment spottées » peut s'effacer (sans effet partout ailleurs).
  useEffect(() => {
    if (variant === "hero" && !undecided) photoArrived();
  }, [variant, undecided]);
  // Aucun fond sous la photo (transparent) : seul le fond de la tuile, ou sa couleur unie, peut se voir au bord.
  // Rien de décidé : cachée ; filet de secours (« contain », ou « whole-on-color » sans taille) : contenue en plein
  // cadre, pour toujours pour cette image.
  // Le trait posé par-dessus : aux coins de la case, ou à ceux de la photo entière posée sur la page.
  let edge: { corner: number; box: ViewStyle | null } = { corner: variant === "hero" ? radius.photo : radius[corner], box: null };
  let foreground: { style: StyleProp<ImageStyle>; fit: "contain" | "cover" } = { style: [StyleSheet.absoluteFill, shown === null ? styles.hidden : null], fit: "contain" };
  if (shown?.kind === "fill") foreground = { style: StyleSheet.absoluteFill, fit: "cover" };
  else if (shown && shown.kind !== "contain" && sight?.natural) {
    // Photo entière : sa boîte a sa forme (au pixel près) ; « cover » y rogne au plus un pixel, sans jamais laisser de liseré.
    const box = heroPhotoBox(sight.natural, frame, shown, PixelRatio.get(), sight.sharperComing);
    foreground = { style: [styles.whole, box, shown.kind === "whole-on-tile" ? (framed ? styles.wholeInFrame : styles.wholeOnTile) : null], fit: "cover" };
    if (shown.kind === "whole-on-tile" && !framed) edge = { ...edge, box };
  }

  const image = (
    <SpotImage
      hdUri={hdUri}
      fallbackUri={fallbackUri}
      size={size}
      fullResolution={fullResolution}
      fadeIn
      // Grande image : cachée tant que son cadre n'est pas décidé, puis elle paraît à sa place (components/spot-image.tsx).
      placed={variant === "hero" ? !undecided : undefined}
      // Grille : le fond d'attente s'en va avec l'arrivée de la photo (la grande image le tient elle-même, styles.settled).
      ground={variant === "grid"}
      // Grille : la forme de la case, pour que l'originale arrive déjà à sa taille (fluidité, lib/piece-image.ts, coverBox).
      frameRatio={variant === "grid" ? (aspectRatio ?? TILE_RATIO) : undefined}
      fit={foreground.fit}
      style={foreground.style}
      // Agrandissable : le libellé est porté par le bouton qui l'entoure (lu une seule fois).
      accessibilityLabel={enlargeable ? undefined : accessibilityLabel}
      recyclingKey={recyclingKey}
      onImageSize={variant === "hero" ? (measured) => setNatural({ uri: imageKey, size: measured }) : emerge?.arrived}
      // Chargée sans taille : rien de plus à attendre pour cette image (une ancienne image d'une ligne réutilisée ne compte pas).
      onImageLoadedWithoutSize={variant === "hero" ? (uri) => { if (uri === fallbackUri || uri === hdUri) setRevealedKey(imageKey); } : emerge?.arrived}
    />
  );

  const tileView = (
    <View
      style={[
        variant === "hero" ? styles.hero : styles[corner],
        enlargeable ? null : style,
        aspectRatio !== undefined ? { aspectRatio } : null,
        variant === "hero" && !framed && (sight?.shown.kind ?? "contain") !== "contain" ? styles.settled : null,
      ]}
      onLayout={enlargeable ? handleTileLayout : handleLayout}
    >
      {background ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]} accessible={false} importantForAccessibility="no-hide-descendants" />
      ) : null}
      {emerge && variant === "grid" ? emerge.layer(image) : image}
      {variant === "hero" && shown === null ? null : edge.box ? <PhotoEdge corner={edge.corner} style={edge.box} /> : <PhotoEdge corner={edge.corner} />}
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

/** Dernier recours du filet de secours : délai après lequel une grande image paraît quand même (contenue, ou sur la
 * couleur de ses bords) si aucune image n'a signalé ni sa taille ni son chargement (onLoad jamais reçu). Une image
 * lente qui arrive avant reçoit son cadrage normal ; une image chargée sans taille paraît dès son chargement. */
const HERO_REVEAL_FALLBACK_MS = 15000;

/** Durée du passage en douceur de la photo à sa vraie place (HERO_SHARPER_REFRAME) : ce qui change de taille sur
 * place, la durée commune (theme/motion.ts, 240 ms ; 260 avant). */
const REFRAME_MS = duration.standard;

const tile = (rounded: number, ground: string): ViewStyle => ({
  width: "100%",
  aspectRatio: 4 / 5,
  overflow: "hidden",
  borderRadius: rounded,
  borderCurve: "continuous",
  backgroundColor: ground,
  padding: 0,
});

const styles = themedStyles(() => ({
  // Pendant le chargement, ou image en erreur : la plinthe, fond neutre (en grille, c'est SpotImage qui la pose, `ground`).
  hero: tile(radius.photo, color.plinthe),
  tile: tile(radius.tile, "transparent"),
  tileSmall: tile(radius.tileSmall, "transparent"),
  vignette: tile(radius.vignette, "transparent"),
  // Grande image arrivée et cadrée : la tuile s'efface, la photo est posée sur la page.
  settled: { backgroundColor: "transparent" },
  // Enveloppe de zoom (agrandissable) : aussi large que la tuile le serait seule.
  zoomFrame: { width: "100%" },
  // Photo entière, centrée (position au pixel : heroPhotoBox).
  whole: { position: "absolute" },
  // Entière, posée sur la page : c'est elle qui porte les coins et le trait très fin de la tuile.
  wholeOnTile: { borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },
  // Résultat : entière dans son cadre du fond neutre (l'app d'avant), un arrondi plus petit que lui.
  wholeInFrame: { borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden" },
  // Grande image dont le cadrage n'est pas encore décidé : rien n'est montré (le fond de la tuile reste).
  hidden: { opacity: 0 },
}));
