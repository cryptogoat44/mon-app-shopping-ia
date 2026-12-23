import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { easing } from "@/theme/motion";
import { t } from "@/i18n";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { BREATH_DELAY_MS, BREATH_HALF_MS, BREATH_LOW, breathingAllowed, fadeMs, NOTE_FADE_MS, THUMB_FADE_MS, UPLOAD_FADE_MS } from "@/lib/waiting-timeline";
import type { UploadStep } from "@/lib/upload-steps";
import type { SeenSource, YourPieceImage } from "@/lib/your-piece";
import { contentWidth } from "@/lib/text-fit";
import { PAIR_JOINT, heroFrame } from "@/lib/seen-pair";
import { heroCorners } from "@/components/hero-photo";
import { PHOTO_NOTES_HEIGHT, RESULT_TOP, SeenPicture, seenCaption, useSeenPair } from "@/components/result-photo";
import { YourPieceThumb, useSeenGestures } from "@/components/your-piece";
import { FadeSwap } from "@/components/fade-swap";
import { Button } from "@/components/button";
import { BAR_TEXT_MAX_SCALE, HEADER_HEIGHT } from "@/components/screen-header";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// L'attente d'une recherche (build 7, croquis 3 validé par le fondateur, étude transition-et-capture.md A.2) : la page
// de résultats elle-même, avant ses résultats, aux mêmes mesures : rien ne saute au passage.
// Version 6 : l'image que la personne a vue est déjà là, à gauche ; à côté, la place vide de la pièce respire ; dessous,
// « On la cherche… », là où viendra son nom. Sans la paire (lib/seen-pair.ts) : la place de la grande photo, et la petite
// vignette « Votre pièce ». Aucun faux texte : seules les places des images sont dessinées (plinthe) ; elles respirent
// très lentement, à partir de 600 ms, jamais sous « Réduire les animations ».

/** Fondus et respiration sur le fil de l'affichage (le site n'en a pas). */
const useNativeDriver = Platform.OS !== "web";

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
    // La courbe des respirations de toute l'app (theme/motion.ts : « in-out sinus »).
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: BREATH_LOW, duration: BREATH_HALF_MS, easing: easing.loop, useNativeDriver }),
        Animated.timing(opacity, { toValue: 1, duration: BREATH_HALF_MS, easing: easing.loop, useNativeDriver }),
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
    const fade = Animated.timing(opacity, { toValue: 0, duration: half, easing: easing.standard, useNativeDriver });
    fade.start(() => {
      setShown(text);
      Animated.timing(opacity, { toValue: 1, duration: half, easing: easing.standard, useNativeDriver }).start();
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
        // « Photo envoyée » à l'encre, ce qui se passe ensuite dessous, en gris.
        <Text style={styles.upload} accessibilityLabel={`${t.analysis.uploadSent}. ${t.analysis.uploadComparing}`} testID="attente-envoyee">
          <Text style={styles.uploadDone}>{`${t.analysis.uploadSent}.`}</Text>
          {`\n${t.analysis.uploadComparing}`}
        </Text>
      ) : null}
    </FadeSwap>
  );
}

/** Ce qui arrive pendant l'attente (la zone d'une vidéo vient d'être trouvée) paraît en fondu. */
function FadeInOnce({ fade, children }: { fade: boolean; children: ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(fade ? 0 : 1));
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    if (!fade) return;
    const animation = Animated.timing(opacity, { toValue: 1, duration: fadeMs(THUMB_FADE_MS, reduceMotion), easing: easing.standard, useNativeDriver });
    animation.start();
    return () => animation.stop();
  }, []);
  return (
    <Animated.View style={{ opacity }} pointerEvents="none">
      {children}
    </Animated.View>
  );
}

/** Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : « Continuer à
 * naviguer » (version 6 : « Continuer sans attendre », en texte seul), sous la ligne de durée. Il paraît en fondu quand
 * la photo est envoyée (rien au-dessus ne bouge : il est la dernière chose de la page) ; déjà là au premier rendu (le calque d'entrée des
 * résultats), il ne refait pas son fondu. */
function LeaveButton({ onLeave }: { onLeave: () => void }) {
  const reduceMotion = useReduceMotion();
  const [appeared] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const fade = Animated.timing(appeared, { toValue: 1, duration: fadeMs(UPLOAD_FADE_MS, reduceMotion), easing: easing.standard, useNativeDriver });
    fade.start();
    return () => fade.stop();
  }, []);
  return (
    <Animated.View style={[styles.leave, { opacity: appeared }]}>
      <Button variant="tertiary" label={t.analysis.leave} accessibilityHint={t.analysis.leaveHint} onPress={onLeave} testID="attente-continuer" />
    </Animated.View>
  );
}

export function ResultsSkeleton({
  sentence = null,
  query = "",
  note = null,
  thumbnail = null,
  source = null,
  onCancel,
  breathing = true,
  shapesOnly = false,
  sentenceRef,
  upload = "none",
  onLeave,
}: {
  /** La phrase d'attente, en Bodoni, à la place du nom de la pièce (« Spotto parcourt les boutiques… »). */
  sentence?: string | null;
  /** Vidéo, pendant l'analyse par l'IA : les mots tapés, entre guillemets. */
  query?: string;
  /** La durée habituelle, ou la phrase « plus long que d'habitude ». */
  note?: string | null;
  /** « Votre pièce » : la vignette nette, sa place (« pending », elle respire), ou rien. */
  thumbnail?: YourPieceImage | "pending" | null;
  /** D'où vient l'image vue (« Vidéo, à 0:08 »), sous elle. */
  source?: SeenSource | null;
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
  /** Croquis 45 : « Continuer à naviguer » (absent : pas de bouton). */
  onLeave?: () => void;
}) {
  const breath = useBreath(breathing);
  // Le bouton absent au premier rendu (l'attente) paraît en fondu ; présent d'emblée (le calque d'entrée), il est fixe.
  const leaveFades = useRef(onLeave === undefined);
  // La vignette n'a pas été connue d'emblée : quand elle arrive, elle paraît en fondu.
  const startedPending = useRef(thumbnail === "pending");
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const image = thumbnail === "pending" ? null : thumbnail;
  const pair = useSeenPair(image);
  const [failed, setFailed] = useState(false);
  // La vignette de l'attente ne se touche pas.
  const { press: still } = useSeenGestures(null, undefined);

  // La place de la grande photo : 4:5, calée à gauche, comme sur la page.
  const frame = heroFrame(contentWidth(windowWidth), windowHeight, fontScale, false);
  const place = <Animated.View style={[styles.place, heroCorners("peek"), frame, { opacity: breath }]} testID="skeleton-hero" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
  if (shapesOnly) return place;

  const top =
    !pair || !image || failed ? (
      <View style={{ minHeight: frame.height + size.touchTarget }}>
        <View style={frame}>
          {place}
          {image && !failed ? (
            <View style={StyleSheet.absoluteFill}>
              <FadeInOnce fade={startedPending.current}>
                <View style={frame}>
                  <YourPieceThumb image={image} gestures={still} onFailed={() => setFailed(true)} />
                </View>
              </FadeInOnce>
            </View>
          ) : null}
        </View>
        {image && !failed ? (
          <View style={styles.wordLine}>
            <Text style={[styles.word, styles.wordAlone]} accessibilityElementsHidden importantForAccessibility="no">
              {t.result.yourPiece}
            </Text>
          </View>
        ) : null}
      </View>
    ) : (
    <View style={[styles.pair, { minHeight: pair.frame.height + PHOTO_NOTES_HEIGHT }]}>
      <View style={{ width: pair.frame.seen }} accessible accessibilityRole="image" accessibilityLabel={t.result.yourPiece}>
        <FadeInOnce fade={startedPending.current}>
          <SeenPicture uri={image.uri} pair={pair} onFailed={() => setFailed(true)} />
        </FadeInOnce>
        <Text style={styles.word}>{seenCaption(source ?? { kind: "yourImage" })}</Text>
      </View>
      <Animated.View
        style={[styles.place, heroCorners("half"), { width: pair.frame.shop, height: pair.frame.height, opacity: breath }]}
        testID="skeleton-hero"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    </View>
    );

  return (
    <>
      {onCancel ? (
        <View style={styles.nav}>
          <Pressable onPress={onCancel} style={withPressed(styles.navSide)} accessibilityRole="button" testID="attente-annuler">
            <Text style={styles.close} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
              {t.analysis.cancel}
            </Text>
          </Pressable>
        </View>
      ) : null}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} scrollsToTop={false} showsHorizontalScrollIndicator={false}>
        {top}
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
        {onLeave ? (
          leaveFades.current ? (
            <LeaveButton onLeave={onLeave} />
          ) : (
            <View style={styles.leave}>
              <Button variant="tertiary" label={t.analysis.leave} onPress={onLeave} />
            </View>
          )
        ) : null}
      </ScrollView>
    </>
  );
}

// Les mesures de la page des résultats, au point près, pour que le passage ne fasse rien sauter.
const styles = themedStyles(() => ({
  // Au moins 44 pt, jamais une hauteur fixe : le texte agrandi pousse la barre (analyse VoiceOver du 16 décembre 2026, R20).
  nav: { minHeight: HEADER_HEIGHT + StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", paddingHorizontal: space.cell },
  navSide: { minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: space.sm, justifyContent: "center" },
  close: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  content: { paddingTop: RESULT_TOP, paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  pair: { flexDirection: "row", alignItems: "flex-start", columnGap: PAIR_JOINT },
  // La place d'une photo pendant son chargement.
  place: { backgroundColor: color.plinthe },
  wordLine: { height: size.touchTarget, justifyContent: "center" },
  word: { marginTop: space.sm, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  wordAlone: { marginTop: 0 },
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, color: color.encre, lineHeight: serifLineHeight.title },
  query: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.xs },
  note: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.xs },
  // La ligne discrète des étapes de l'envoi : 13, comme les faits de la pièce.
  upload: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.cell },
  uploadDone: { color: color.encre },
  // Croquis 45 : sous la ligne de durée ; son texte sur la marge.
  leave: { marginTop: space.md, marginLeft: -space.sm, alignSelf: "flex-start" },
}));
