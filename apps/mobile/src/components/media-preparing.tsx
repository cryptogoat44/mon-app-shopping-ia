// L'attente d'ouverture du lecteur de Spotto (build 7, voie B, lot « lecteur » ; croquis circuit 5, écran 1) : le cadre
// du média, déjà à sa place et à son format, sur la plinthe ; pas de rond qui tourne ; dès l'arrivée, une ligne fine en
// bas du cadre et « Préparation de la vidéo… » (ou « des photos… » ; ou,
// tant que la sorte n'est pas connue — lien court TikTok —, « Ouverture de la publication… ») ; à 3 s, « Encore un
// instant… ». La ligne est exacte quand l'avancement est connu (`progress`, 0..1), sinon elle avance
// d'elle-même vers 90 % sans jamais finir. Logique : lib/viewer-state.ts (loadingLine).
// Réutilisable : le lot « branchement » l'affiche pendant l'obtention et le téléchargement ; NativeSpot l'affiche
// ensuite jusqu'à ce que la vidéo soit prête, au même endroit et à la même taille (rien ne saute). `since` (l'heure du
// début de l'attente) fait continuer la ligne et ses textes d'un écran à l'autre.
// Aucun délai de repli ici : c'est l'appelant qui replie (ses délais : lib/media-acquire.ts, NativeSpot).
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Text, View } from "react-native";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { duration, easing } from "@/theme/motion";
import { t } from "@/i18n";
import { LOADING_DRIFT_MS, LOADING_SLOW_MS, driftFraction, loadingLine } from "@/lib/viewer-state";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { themedStyles } from "@/theme/themed-styles";

/** Les fondus de la ligne (apparition, avancement exact) : le fondu court commun (theme/motion.ts). */
const FADE_MS = duration.quick;
/** Analyse « mouvement » du 16 décembre 2026 : la ligne et son fondu sur le fil de l'affichage (le site n'en a pas).
 * Avant, sa largeur en % et son opacité changeaient sur le fil JavaScript, occupé à préparer le média à ce moment-là :
 * la ligne que l'on regarde saccadait. La partie remplie est désormais toute la ligne, réduite depuis son bord gauche. */
const useNativeDriver = Platform.OS !== "web";
const TICK_MS = 250;

export interface MediaPreparingProps {
  /** `post` : la sorte n'est pas encore connue (lien court TikTok, avant la réponse du relais) — texte neutre. */
  kind: "video" | "photos" | "post";
  /** Avancement exact du téléchargement (0..1), ou null s'il n'est pas connu. */
  progress: number | null;
  /** Début de l'attente (Date.now()). Par défaut : l'apparition de ce composant. */
  since?: number;
  /** Le cadre : celui que le média prendra (même taille, même place). */
  width: number;
  height: number;
}

export function MediaPreparing({ kind, progress, since, width, height }: MediaPreparingProps) {
  const reduceMotion = useReduceMotion();
  const start = useRef(since ?? Date.now()).current;
  const [elapsed, setElapsed] = useState(() => Date.now() - start);
  // L'horloge avance jusqu'au second texte, puis s'arrête (plus rien ne change).
  useEffect(() => {
    if (elapsed >= LOADING_SLOW_MS) return;
    const timer = setInterval(() => setElapsed(Date.now() - start), TICK_MS);
    return () => clearInterval(timer);
  }, [elapsed >= LOADING_SLOW_MS, start]); // eslint-disable-line react-hooks/exhaustive-deps

  const line = loadingLine(elapsed, progress);
  const opacity = useRef(new Animated.Value(line.visible ? 1 : 0)).current;
  // La ligne reprend là où l'écran d'avant l'a laissée (même `since`) : jamais de retour à 0 au relais.
  const fill = useRef(new Animated.Value(line.fraction ?? driftFraction(elapsed))).current;

  useEffect(() => {
    if (!line.visible) return;
    if (reduceMotion) opacity.setValue(1);
    else Animated.timing(opacity, { toValue: 1, duration: FADE_MS, easing: easing.standard, useNativeDriver }).start();
  }, [line.visible, reduceMotion, opacity]);

  // Exacte : elle suit l'avancement ; inconnue : elle dérive lentement (fixe sous « Réduire les animations »).
  const exact = line.fraction;
  useEffect(() => {
    fill.stopAnimation();
    if (exact !== null) {
      if (reduceMotion) fill.setValue(exact);
      else Animated.timing(fill, { toValue: exact, duration: FADE_MS, easing: easing.standard, useNativeDriver }).start();
      return;
    }
    if (reduceMotion) return fill.setValue(0.3);
    // Le reste de la courbe depuis l'instant atteint (une courbe « out quad » reprise en son milieu reste la même ; elle
    // est celle de driftFraction, lib/viewer-state.ts : c'est elle qui fait continuer la ligne d'un écran à l'autre).
    const left = Math.max(0, LOADING_DRIFT_MS - (Date.now() - start));
    const drift = Animated.timing(fill, { toValue: driftFraction(LOADING_DRIFT_MS), duration: left, easing: Easing.out(Easing.quad), useNativeDriver });
    drift.start();
    return () => drift.stop();
  }, [exact, reduceMotion, fill, start]);

  const preparingText = kind === "photos" ? t.player.native.preparingPhotos : kind === "post" ? t.player.postOpening : t.player.preparingVideo;
  const label = line.text === "still" ? t.player.moment.slow : preparingText;
  return (
    <View
      style={[styles.frame, { width, height }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={preparingText}
      accessibilityValue={exact !== null ? { min: 0, max: 100, now: Math.round(exact * 100) } : undefined}
    >
      <Animated.View pointerEvents="none" style={[styles.bottom, { opacity }]}>
        {line.visible ? (
          <Text style={styles.label} numberOfLines={2} maxFontSizeMultiplier={1.6} accessibilityLiveRegion="polite">
            {label}
          </Text>
        ) : null}
        <View style={styles.track}>
          <Animated.View style={[styles.fill, { transform: [{ scaleX: fill }] }]} />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = themedStyles(() => ({
  frame: { backgroundColor: color.plinthe, borderRadius: radius.piece, overflow: "hidden", justifyContent: "flex-end" },
  bottom: { paddingHorizontal: space.md, paddingBottom: space.md, gap: space.sm },
  // Texte sur la plinthe : le gris prévu pour elle (acier seul : 4,48:1 en clair, sous le seuil AA).
  label: { fontSize: font.caption, color: color.acierSurPlinthe, textAlign: "center", lineHeight: lineHeight.caption },
  track: { height: 2, borderRadius: 1, backgroundColor: color.filet, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: color.encre, transformOrigin: "left" },
}));
