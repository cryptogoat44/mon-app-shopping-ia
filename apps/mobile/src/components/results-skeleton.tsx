import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { getActiveScheme } from "@/theme/tokens";
import { surtitre } from "@/theme/surtitre";
import { t } from "@/i18n";
import { usePreferences } from "@/lib/preferences-context";
import { useReduceMotion } from "@/lib/use-hero-reveal";
import { BREATH_DELAY_MS, BREATH_HALF_MS, BREATH_LOW, breathingAllowed, fadeMs, NOTE_FADE_MS, THUMB_FADE_MS, UPLOAD_FADE_MS } from "@/lib/waiting-timeline";
import type { UploadStep } from "@/lib/upload-steps";
import type { YourPieceImage } from "@/lib/your-piece";
import { ResultInfoLine, ResultSortBar } from "@/components/result-sort-bar";
import { YourPiece, YourPiecePlace } from "@/components/your-piece";
import { FadeSwap } from "@/components/fade-swap";
import { themedStyles } from "@/theme/themed-styles";

// L'attente d'une recherche (build 7, croquis 3 validé par le fondateur, étude transition-et-capture.md A.2) : la
// page de résultats elle-même, avant ses résultats. Les blocs du haut sont ceux de l'écran Résultat, aux mêmes
// mesures (styles recopiés de spot/result.tsx et vérifiés identiques par tests/attente-resultats.test.ts) :
// « Annuler » à la place de « Fermer », les pastilles du membre (inertes), la ligne grise réservée, « Votre pièce »
// nette, la place de la grande image, et la phrase d'attente en Bodoni à la place exacte du nom de la pièce.
// Aucun faux texte : seules les places des images sont dessinées (plinthe, la couleur réservée aux photos des
// pièces). Seules ces places respirent, très lentement, à partir de 600 ms, jamais sous « Réduire les animations ».

const NBSP = "\u00a0";
/** La ligne grise réservée : deux lignes vides, la place du verdict (« Pièce identifiée, d'après les titres des
 * boutiques : 8 boutiques, de 58 € à 128 € ») tel qu'il s'écrit le plus souvent, comme sur le croquis : « Votre
 * pièce » et la grande image sont déjà à leur place définitive. */
const RESERVED_INFO = `${NBSP}\n${NBSP}`;
const noop = () => {};

/** La respiration des places d'images : opacité de 1 à 0,6 et retour (2,4 s par souffle), à partir de 600 ms après
 * l'apparition ; fixe à 1 quand `active` est faux ou sous « Réduire les animations ». */
export function useBreath(active: boolean): Animated.Value {
  const opacity = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReduceMotion();
  const moving = active && breathingAllowed(reduceMotion);
  useEffect(() => {
    if (!moving) {
      opacity.stopAnimation();
      opacity.setValue(1);
      return;
    }
    const easing = Easing.inOut(Easing.sin);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: BREATH_LOW, duration: BREATH_HALF_MS, easing, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: BREATH_HALF_MS, easing, useNativeDriver: true }),
      ])
    );
    const start = setTimeout(() => loop.start(), BREATH_DELAY_MS);
    return () => {
      clearTimeout(start);
      loop.stop();
    };
  }, [moving, opacity]);
  return opacity;
}

/** Un texte qui change (durée habituelle → « C'est plus long que d'habitude… ») : l'ancien laisse place au
 * nouveau par un fondu, jamais un saut. Ce qui est dessous (`children` : la ligne des étapes de l'envoi) est dans le
 * même fondu : si le nouveau texte prend une ligne de plus, cela ne bouge que pendant que tout est invisible. */
function FadingText({ text, style, children }: { text: string; style: object; children?: ReactNode }) {
  const [shown, setShown] = useState(text);
  const opacity = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    if (text === shown) return;
    const half = fadeMs(NOTE_FADE_MS, reduceMotion) / 2;
    const fade = Animated.timing(opacity, { toValue: 0, duration: half, useNativeDriver: true });
    fade.start(() => {
      setShown(text);
      Animated.timing(opacity, { toValue: 1, duration: half, useNativeDriver: true }).start();
    });
    return () => fade.stop();
  }, [text]);
  return (
    <Animated.View style={{ opacity }}>
      <Text style={style} accessibilityLiveRegion="polite">
        {shown}
      </Text>
      {children}
    </Animated.View>
  );
}

/** Build 8 (1 bis, lib/upload-steps.ts) : les étapes vraies de l'envoi, sous la ligne de durée — « Envoi de la photo… »,
 * puis « Photo envoyée ✓ · Comparaison avec les sites en ligne… » (la coche à l'encre), en fondu ; rien tant qu'aucune
 * progression n'est arrivée. Ni pourcentage, ni barre. Elle est la dernière ligne de la page : elle ne déplace rien ;
 * rendue dans le fondu de la ligne de durée (FadingText), elle ne bouge que quand elle est invisible. */
function UploadLine({ step }: { step: UploadStep }) {
  const reduceMotion = useReduceMotion();
  return (
    <FadeSwap swapKey={step} durationMs={fadeMs(UPLOAD_FADE_MS, reduceMotion)}>
      {step === "sending" ? (
        <Text style={styles.upload} testID="attente-envoi">
          {t.analysis.uploadSending}
        </Text>
      ) : step === "sent" ? (
        // Espaces insécables : la coche reste avec « envoyée », et la ligne ne se coupe qu'avant le « · ».
        <Text style={styles.upload} accessibilityLabel={`${t.analysis.uploadSent}. ${t.analysis.uploadComparing}`} testID="attente-envoyee">
          {t.analysis.uploadSent}
          {NBSP}
          <Text style={styles.uploadCheck}>✓</Text>
          {` ·${NBSP}${t.analysis.uploadComparing}`}
        </Text>
      ) : null}
    </FadeSwap>
  );
}

/** La vignette nette, qui paraît en fondu quand elle remplace sa place (vidéo : la zone vient d'être trouvée). */
function ThumbnailFadeIn({ image, fade }: { image: YourPieceImage; fade: boolean }) {
  const opacity = useRef(new Animated.Value(fade ? 0 : 1)).current;
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    if (!fade) return;
    const animation = Animated.timing(opacity, { toValue: 1, duration: fadeMs(THUMB_FADE_MS, reduceMotion), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, []);
  return (
    <Animated.View style={{ opacity }}>
      <YourPiece image={image} actionPlace />
    </Animated.View>
  );
}

export function ResultsSkeleton({
  sentence = null,
  query = "",
  note = null,
  thumbnail = null,
  onCancel,
  breathing = true,
  shapesOnly = false,
  sentenceRef,
  upload = "none",
}: {
  /** La phrase d'attente, en Bodoni, à la place du nom de la pièce (« Spotto parcourt les boutiques… »). */
  sentence?: string | null;
  /** Vidéo, pendant l'analyse par l'IA : les mots tapés, entre guillemets. */
  query?: string;
  /** La durée habituelle, ou la phrase « plus long que d'habitude ». */
  note?: string | null;
  /** « Votre pièce » : la vignette nette, sa place (« pending », elle respire), ou rien. */
  thumbnail?: YourPieceImage | "pending" | null;
  /** « Annuler », en haut à gauche, à la place de « Fermer ». Absent : pas de barre (l'écran a la sienne). */
  onCancel?: () => void;
  /** La respiration (sinon tout est fixe, comme sur le calque d'entrée des résultats). */
  breathing?: boolean;
  /** Résultat rouvert en chargement : les formes seules (la place de la grande image), sans pastilles ni phrase. */
  shapesOnly?: boolean;
  /** La phrase, pour y porter le focus de VoiceOver à l'apparition. */
  sentenceRef?: RefObject<Text | null>;
  /** Build 8 (1 bis) : l'étape de l'envoi de la photo, sous la ligne de durée (« none » : rien). */
  upload?: UploadStep;
}) {
  const breath = useBreath(breathing);
  const { resultView: view } = usePreferences();
  // La vignette n'a pas été connue d'emblée : quand elle arrive, elle paraît en fondu.
  const startedPending = useRef(thumbnail === "pending");
  const hero = <Animated.View style={[styles.hero, { opacity: breath }]} testID="skeleton-hero" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;

  if (shapesOnly) return hero;

  return (
    <>
      {onCancel ? (
        <View style={styles.nav}>
          <Pressable onPress={onCancel} style={styles.navSide} accessibilityRole="button" testID="attente-annuler">
            <Text style={styles.close}>{t.analysis.cancel}</Text>
          </Pressable>
          <View style={styles.navSide} />
        </View>
      ) : null}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} scrollsToTop={false}>
        <View collapsable={false} style={styles.verdictPlace} />
        {/* Les pastilles du membre, telles qu'elles seront : inertes et cachées à VoiceOver (rien à trier encore). */}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {/* « En stock » montré comme sur le croquis validé : il s'affiche avec la plupart des résultats. */}
          <ResultSortBar view={view} onChange={noop} summary={null} stockShown />
          {/* La ligne grise réservée (deux lignes vides), cachée à VoiceOver. */}
          <ResultInfoLine summary={RESERVED_INFO} />
        </View>
        {thumbnail ? (
          <View style={styles.contextRow}>
            {thumbnail === "pending" ? <YourPiecePlace opacity={breath} actionPlace /> : <ThumbnailFadeIn image={thumbnail} fade={startedPending.current} />}
          </View>
        ) : null}
        {hero}
        <Text style={styles.rankLabel} accessibilityElementsHidden importantForAccessibility="no">
          {NBSP}
        </Text>
        {sentence ? (
          <Text ref={sentenceRef} style={styles.name} accessibilityRole="header">
            {sentence}
          </Text>
        ) : null}
        {query.trim() ? <Text style={styles.query}>{t.common.quoted(query.trim())}</Text> : null}
        {/* La ligne des étapes, sous la ligne de durée et dans son fondu : elle ne bouge jamais en pleine vue. */}
        {note ? (
          <FadingText text={note} style={styles.note}>
            <UploadLine step={upload} />
          </FadingText>
        ) : (
          <UploadLine step={upload} />
        )}
      </ScrollView>
    </>
  );
}

// Mesures de spot/result.tsx (nav, navSide, close, content, verdictPlace, contextRow, heroSkeleton, rankLabel,
// name) : les mêmes au point près, pour que le passage aux résultats ne fasse rien sauter.
const styles = themedStyles(() => ({
  nav: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  close: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  verdictPlace: { minHeight: 1 },
  contextRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", columnGap: space.md, minHeight: 44, marginBottom: space.md },
  // La place de la grande image : celle de la galerie pendant son chargement (piece-gallery.tsx, `waiting`), avec le
  // filet très fin de la tuile en thème clair (piece-tile.tsx).
  hero: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: radius.piece,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
    borderWidth: getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0,
    borderColor: color.filet,
  },
  rankLabel: { ...surtitre, color: color.acier, marginTop: space.sm },
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, color: color.encre, lineHeight: serifLineHeight.title, marginTop: 4 },
  query: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.xs },
  note: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.xs },
  // La ligne discrète des étapes de l'envoi : 13/18, acier, comme la ligne grise des résultats ; la coche à l'encre.
  upload: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
  uploadCheck: { color: color.encre },
}));
