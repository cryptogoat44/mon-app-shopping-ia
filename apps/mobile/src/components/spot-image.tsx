import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { easing } from "@/theme/motion";
import { color } from "@/theme/tokens";
import { photoKey, photoSource } from "@/lib/photo-source";
import { coverBox, HD_FADE_MS, HD_ALONE_MS, hdShape, imageAfterErrors, imageSources, twoStepLayers, twoStepSources, type PieceImageSize, type TwoStepState } from "@/lib/piece-image";

// Image d'une proposition. Grande carte et fiches (« large », par défaut) :
// l'originale du marchand (haute définition) en priorité, et la petite
// vignette de Google si elle ne se charge pas — certains marchands bloquent
// l'affichage de leurs images hors de leur site (constaté : refus 403).
// Depuis les retours du build 2, « large » charge en deux temps comme
// « card » quand les deux images existent (TwoStepImage) ; avec une seule
// image, rien ne change.
// Petite case (« small ») : la vignette légère d'abord, l'originale seulement
// en repli (lot résultats lisibles, lib/piece-image.ts). « Contenue » par
// défaut (jamais rognée ni déformée) ; « cover » pour les grilles carrées
// (Vault, Envies, récentes). Pendant le chargement, le fond du cadre
// (plinthe) suffit : une vignette d'attente restait superposée à l'image
// finale sur le web. Carte des résultats (« card ») : deux temps, voir
// TwoStepImage (« large » aussi, et les grilles des Envies et du Vault).
// Grande image (`placed`), simulateur du fondateur sur 5e8f1b9 (26 décembre 2026 : « la grande photo paraît coupée en deux et
// décalée, 0,15 s, puis se met en place ») : son cadre n'est connu qu'une fois la photo lue. Or le fondu d'expo-image, sur iPhone,
// repart à chaque changement de cadre ou de cadrage, et montre alors l'ancienne photo dans le nouveau cadre. Ses fondus sont donc
// les nôtres, d'opacité seule : l'image, elle, prend sa place d'un coup, encore invisible.
export function SpotImage({
  hdUri,
  fallbackUri,
  style,
  accessibilityLabel,
  fit = "contain",
  position = "center",
  recyclingKey,
  size = "large",
  fullResolution = false,
  fadeIn = false,
  placed,
  ground = false,
  frameRatio,
  onImageSize,
  onImageLoadedWithoutSize,
  onImageFailed,
}: {
  hdUri?: string | null;
  /** Vignette légère (Google, ou image déjà réduite) : en premier dans une
   * petite case, en repli ailleurs. */
  fallbackUri: string;
  style?: StyleProp<ImageStyle>;
  accessibilityLabel?: string;
  fit?: "contain" | "cover";
  /** Ce qu'une image rognée garde (« cover ») : son milieu, ou le haut (l'image d'un essai, components/tryon-photo.tsx). */
  position?: "center" | "top";
  /** Dans une liste : évite d'afficher un instant l'image d'une autre
   * ligne quand la liste réutilise ses éléments. */
  recyclingKey?: string;
  size?: PieceImageSize;
  /** Plein écran avec zoom seulement : l'image est décodée en entier, sans
   * être réduite à la taille du cadre (iPhone, allowDownscaling d'expo-image),
   * pour que le zoom montre les vrais détails. Les fiches et grilles gardent
   * la réduction (mémoire). */
  fullResolution?: boolean;
  /** La première image arrive en fondu court (version 6 ; toutes les tuiles de pièce) ; d'un coup avec « Réduire les
   * animations ». Absent : d'un coup. */
  fadeIn?: boolean;
  /** Grande image seulement, dont le cadre dépend de la photo : faux, elle est cachée ; vrai, son cadre est décidé et elle
   * paraît. `style` la place alors dans la tuile. */
  placed?: boolean;
  /** Version 6 : le fond neutre (plinthe) derrière l'image seulement tant qu'elle n'est pas là (ou en erreur) ; une fois
   * chargée, plus rien derrière elle : aucun gris autour d'une photo ni derrière une image détourée. */
  ground?: boolean;
  /** Cases des grilles : leur forme (largeur / hauteur). L'originale du marchand, plus grande, est alors réduite pendant sa
   * lecture, jamais sur le fil qui dessine l'écran (lib/piece-image.ts, coverBox) ; le cadre coupe ce qui dépasse. */
  frameRatio?: number;
  /** Taille naturelle (pixels) de l'image réellement affichée : la vignette,
   * puis l'originale si elle la remplace (tuile de pièce, piece-tile.tsx : son cadrage), avec son adresse
   * (la tuile n'en garde que la taille depuis le retrait des bords prolongés, lot « photos sans bandes »). */
  onImageSize?: (size: ImageNaturalSize, uri: string) => void;
  /** Une image s'est chargée sans donner sa taille (onLoad sans largeur ni hauteur), avec son adresse : la tuile de
   * pièce ne peut plus attendre sa taille pour la montrer (filet de secours, piece-tile.tsx). */
  onImageLoadedWithoutSize?: (uri: string) => void;
  /** Aucune des adresses ne s'est chargée : rien à montrer (la grande photo du Résultat, hero-photo.tsx). */
  onImageFailed?: () => void;
}) {
  const reduceMotion = useReduceMotion();
  const ownFade = placed !== undefined;
  const fade = fadeIn && !reduceMotion ? HD_FADE_MS : 0;
  const firstFade = ownFade ? 0 : fade;
  const twoStep = twoStepSources(size, hdUri, fallbackUri);
  // Lot 7 (fluidité, audit du 18 décembre 2026) : dans les grilles et les listes (« card »), l'originale du marchand,
  // souvent très grande, passe après les vignettes à l'écran ; la grande image d'une fiche (« large ») garde sa place.
  const image = twoStep ? (
    <TwoStepImage {...twoStep} style={style} fit={fit} position={position} accessibilityLabel={accessibilityLabel} recyclingKey={recyclingKey} fullResolution={fullResolution} firstFade={firstFade} ownFade={ownFade} ground={ground} hdPriority={size === "card" ? "low" : "normal"} frameRatio={size === "card" && fit === "cover" ? frameRatio : undefined} onImageSize={onImageSize} onImageLoadedWithoutSize={onImageLoadedWithoutSize} onImageFailed={onImageFailed} />
  ) : (
    <OneImage hdUri={hdUri} fallbackUri={fallbackUri} style={style} fit={fit} position={position} accessibilityLabel={accessibilityLabel} recyclingKey={recyclingKey} size={size} fullResolution={fullResolution} firstFade={firstFade} ground={ground} onImageSize={onImageSize} onImageLoadedWithoutSize={onImageLoadedWithoutSize} onImageFailed={onImageFailed} />
  );
  return ownFade ? <Appear shown={placed} fade={fade}>{image}</Appear> : image;
}

export type ImageNaturalSize = { width: number; height: number };

const useNativeDriver = Platform.OS !== "web";

/** Grande image : paraît en `fade` ms (0 : d'un coup) quand `shown` devient vrai, d'opacité seule. Aussi grande que la tuile.
 * Le fondu fini, sa valeur est redite au téléphone : sur iPhone, une tuile qui change de taille à cet instant précis
 * remettrait la photo à l'opacité que React lui connaît encore (0), et elle resterait invisible (rapport du simulateur sur
 * 5780d0f ; components/product-frame.tsx, ClosingRoom). */
function Appear({ shown, fade, children }: { shown: boolean; fade: number; children: ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    if (!shown || fade === 0) return opacity.setValue(shown ? 1 : 0);
    const play = Animated.timing(opacity, { toValue: 1, duration: fade, easing: easing.standard, useNativeDriver });
    play.start(({ finished }) => {
      if (finished) opacity.setValue(1);
    });
    return () => play.stop();
  }, [shown, fade]);
  return <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>{children}</Animated.View>;
}

/** Taille naturelle lue dans l'événement onLoad d'expo-image (null si absente). */
function naturalSize(source: { width?: number; height?: number } | undefined): ImageNaturalSize | null {
  return source && source.width && source.height ? { width: source.width, height: source.height } : null;
}

/** Appelle `onImageSize` quand la taille ou l'adresse affichées changent (une fois par image). */
function useReportSize(displayed: ImageNaturalSize | null, uri: string | null, onImageSize: ((size: ImageNaturalSize, uri: string) => void) | undefined) {
  const report = useRef(onImageSize);
  // Lot 7 (fluidité, audit du 18 décembre 2026) : suivie une fois l'affichage posé (plus pendant le rendu, que le
  // compilateur React refuse) ; toujours avant l'effet ci-dessous, qui la lit (les effets de mise en page passent avant).
  useLayoutEffect(() => {
    report.current = onImageSize;
  });
  const width = displayed?.width ?? 0;
  const height = displayed?.height ?? 0;
  useEffect(() => {
    if (width > 0 && height > 0 && uri) report.current?.({ width, height }, uri);
  }, [width, height, uri]);
}

/** Appelle `onImageFailed` quand la dernière adresse possible a échoué (une fois par image). */
function useReportFailure(failed: boolean, key: string, onImageFailed: (() => void) | undefined) {
  const report = useRef(onImageFailed);
  useLayoutEffect(() => {
    report.current = onImageFailed;
  });
  useEffect(() => {
    if (failed) report.current?.();
  }, [failed, key]);
}

/** Deux temps : la vignette tout de suite, l'originale par-dessus, en fondu,
 * dès qu'elle est arrivée (la vignette est retirée à la fin du fondu) ; originale bloquée
 * par le marchand, ou plus étroite que la vignette (retours du build 2) : la
 * vignette reste (lib/piece-image.ts, twoStepLayers). Deux images empilées
 * plutôt que la « placeholder » d'expo-image, restée superposée à l'image
 * finale sur le web. Les largeurs viennent d'onLoad (source.width, aussi sur
 * le site : largeur naturelle de l'image). */
function TwoStepImage({
  thumb,
  hd,
  style,
  fit,
  position,
  accessibilityLabel,
  recyclingKey,
  fullResolution,
  firstFade,
  ownFade,
  ground,
  hdPriority,
  frameRatio,
  onImageSize,
  onImageLoadedWithoutSize,
  onImageFailed,
}: {
  thumb: string;
  hd: string;
  style?: StyleProp<ImageStyle>;
  fit: "contain" | "cover";
  position: "center" | "top";
  accessibilityLabel?: string;
  recyclingKey?: string;
  fullResolution: boolean;
  /** Le fondu de la vignette à son arrivée (ms ; 0 : aucun). */
  firstFade: number;
  /** Grande image : l'originale paraît par notre fondu, pas celui d'expo-image (SpotImage, `placed`). */
  ownFade: boolean;
  /** Le fond neutre pendant l'attente (SpotImage, `ground`). */
  ground: boolean;
  /** Ordre de chargement de l'originale (`priority` d'expo-image, sans effet sur le site). */
  hdPriority: "low" | "normal";
  /** La forme de la case d'une grille (SpotImage, `frameRatio`) ; absent : l'originale est réduite à son arrivée. */
  frameRatio?: number;
  onImageSize?: (size: ImageNaturalSize, uri: string) => void;
  onImageLoadedWithoutSize?: (uri: string) => void;
  onImageFailed?: () => void;
}) {
  const key = `${photoKey(thumb)}\n${photoKey(hd)}`;
  const address = `${thumb}\n${hd}`;
  type Local = TwoStepState & { key: string; address: string; hdSize: ImageNaturalSize | null; thumbSize: ImageNaturalSize | null; shape: ImageNaturalSize | null; hdAlone: boolean };
  const fresh: Local = { key, address, hd: "loading", hdWidth: null, thumbLoaded: false, thumbWidth: null, thumbFailed: false, hdFaded: false, hdSize: null, thumbSize: null, shape: null, hdAlone: false };
  const [state, setState] = useState(fresh);
  // Une autre carte (liste qui réutilise ses éléments) repart de zéro. Les mêmes photos sous une nouvelle adresse signée
  // (lib/photo-source.ts) restent telles quelles ; seules celles qui avaient échoué sont redemandées.
  const settled = (from: Local): Local =>
    from.key !== key ? fresh : from.address === address ? from : { ...from, address, hd: from.hd === "failed" ? "loading" : from.hd, thumbFailed: false };
  const current = settled(state);
  const update = (patch: Partial<Local>) => setState((previous) => ({ ...settled(previous), ...patch }));
  const { showThumb, showHd } = twoStepLayers(current);
  // La vignette reste sous l'originale le temps de son fondu : le fond opaque
  // de la tuile (plinthe) ne se voit jamais seul au changement d'image.
  const fading = current.hd === "loaded" && !current.hdFaded;
  useEffect(() => {
    if (!fading) return;
    // Notre fondu part une ou deux images après l'arrivée de l'originale : la vignette l'attend un peu plus.
    const timer = setTimeout(() => update({ hdFaded: true }), ownFade ? 2 * HD_FADE_MS : HD_FADE_MS);
    return () => clearTimeout(timer);
    // Seulement pour une autre image ou un autre fondu (`update` change à chaque rendu : le minuteur repartirait).
    // Lot 7 (fluidité) : sans consigne pour l'outil de relecture, que le compilateur React refuse (il laissait la case
    // de côté) ; le comportement ne change pas.
  }, [key, fading]);
  // Case d'une grille (`frameRatio`) : l'originale attend la forme de la photo, donnée par la vignette (ou son échec, ou le
  // délai de garde) ; elle est alors lue à sa taille à l'écran, hors du fil d'affichage (lib/piece-image.ts, coverBox).
  const waitsForShape = frameRatio !== undefined && !current.thumbLoaded && !current.thumbFailed && !current.hdAlone;
  useEffect(() => {
    if (!waitsForShape) return;
    const timer = setTimeout(() => update({ hdAlone: true }), HD_ALONE_MS);
    return () => clearTimeout(timer);
  }, [key, waitsForShape]);
  const box = frameRatio !== undefined && current.shape && !current.hdAlone ? coverBox(current.shape, frameRatio) : null;
  // L'image du dessus : l'originale arrivée et gardée, sinon la vignette.
  const hdOnTop = showHd && current.hd === "loaded";
  useReportSize(hdOnTop ? current.hdSize : showThumb ? current.thumbSize : null, hdOnTop ? hd : showThumb ? thumb : null, onImageSize);
  useReportFailure(current.thumbFailed && current.hd === "failed", key, onImageFailed);
  const original = (
    <Image
      source={photoSource(hd)}
      style={box ? [styles.hd, box] : StyleSheet.absoluteFill}
      enforceEarlyResizing={box !== null}
      contentFit={fit}
      contentPosition={position}
      cachePolicy="memory-disk"
      recyclingKey={recyclingKey}
      transition={ownFade ? 0 : HD_FADE_MS}
      priority={hdPriority}
      allowDownscaling={!fullResolution}
      onLoad={(event) => {
        update({ hd: "loaded", hdWidth: event.source?.width ?? null, hdSize: naturalSize(event.source) });
        update({ shape: hdShape(current.shape, naturalSize(event.source)) });
        if (!naturalSize(event.source)) onImageLoadedWithoutSize?.(hd);
      }}
      onError={() => update({ hd: "failed" })}
    />
  );
  return (
    <View style={[style as StyleProp<ViewStyle>, ground && !current.thumbLoaded && !hdOnTop ? { backgroundColor: color.plinthe } : null]} accessible={Boolean(accessibilityLabel)} accessibilityRole={accessibilityLabel ? "image" : undefined} accessibilityLabel={accessibilityLabel}>
      {showThumb ? (
        <Image
          source={photoSource(thumb)}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          contentPosition={position}
          cachePolicy="memory-disk"
          recyclingKey={recyclingKey}
          transition={firstFade}
          allowDownscaling={!fullResolution}
          onLoad={(event) => {
            update({ thumbLoaded: true, thumbWidth: event.source?.width ?? null, thumbSize: naturalSize(event.source) });
            update({ shape: naturalSize(event.source) });
            if (!naturalSize(event.source)) onImageLoadedWithoutSize?.(thumb);
          }}
          onError={() => update({ thumbFailed: true })}
        />
      ) : null}
      {showHd && !waitsForShape ? ownFade ? <Appear shown={current.hd === "loaded"} fade={HD_FADE_MS}>{original}</Appear> : original : null}
    </View>
  );
}

/** Une seule image à la fois : la première adresse, la suivante en cas d'erreur. */
function OneImage({
  hdUri,
  fallbackUri,
  style,
  accessibilityLabel,
  fit,
  position,
  recyclingKey,
  size,
  fullResolution,
  firstFade,
  ground,
  onImageSize,
  onImageLoadedWithoutSize,
  onImageFailed,
}: {
  hdUri?: string | null;
  fallbackUri: string;
  style?: StyleProp<ImageStyle>;
  accessibilityLabel?: string;
  fit: "contain" | "cover";
  position: "center" | "top";
  recyclingKey?: string;
  size: PieceImageSize;
  fullResolution: boolean;
  firstFade: number;
  ground: boolean;
  onImageSize?: (size: ImageNaturalSize, uri: string) => void;
  onImageLoadedWithoutSize?: (uri: string) => void;
  onImageFailed?: () => void;
}) {
  const sources = imageSources(size, hdUri, fallbackUri);
  const key = sources.join("\n");
  // Échecs comptés pour ces adresses-là : une autre image repart de la
  // première dès son premier affichage, sans repasser par l'ancien repli.
  const [errors, setErrors] = useState({ key, count: 0 });
  const uri = imageAfterErrors(sources, errors.key === key ? errors.count : 0);
  // La même photo sous une nouvelle adresse signée (lib/photo-source.ts) est déjà là.
  const shown = uri === null ? null : photoKey(uri);
  const [loaded, setLoaded] = useState<{ photo: string | null; size: ImageNaturalSize | null }>({ photo: null, size: null });
  useReportSize(loaded.photo === shown ? loaded.size : null, uri, onImageSize);
  useReportFailure(uri === null, key, onImageFailed);

  return (
    <Image
      source={uri ? photoSource(uri) : null}
      style={[style, ground && (shown === null || loaded.photo !== shown) ? { backgroundColor: color.plinthe } : null]}
      contentFit={fit}
      contentPosition={position}
      // Garde les images déjà vues en mémoire et sur le disque : revenir en
      // arrière dans le fil ne les recharge pas.
      cachePolicy="memory-disk"
      recyclingKey={recyclingKey}
      transition={firstFade}
      allowDownscaling={!fullResolution}
      // Seulement quand on demande la taille ou le fond d'attente : les autres cases ne se redessinent pas.
      onLoad={
        ground || onImageSize || onImageLoadedWithoutSize
          ? (event) => {
              setLoaded({ photo: shown, size: naturalSize(event.source) });
              if (uri && !naturalSize(event.source)) onImageLoadedWithoutSize?.(uri);
            }
          : undefined
      }
      onError={() => setErrors((previous) => ({ key, count: (previous.key === key ? previous.count : 0) + 1 }))}
      accessibilityLabel={accessibilityLabel}
    />
  );
}

const styles = StyleSheet.create({
  // L'originale d'une case : à la forme de la photo (coverBox), le cadre de la case coupe ce qui dépasse.
  hd: { position: "absolute" },
});
