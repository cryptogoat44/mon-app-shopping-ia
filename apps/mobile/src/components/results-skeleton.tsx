import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { getActiveScheme } from "@/theme/tokens";
import { surtitre } from "@/theme/surtitre";
import { easing } from "@/theme/motion";
import { t } from "@/i18n";
import { DEFAULT_RESULT_VIEW } from "@/lib/result-sort";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { BREATH_DELAY_MS, BREATH_HALF_MS, BREATH_LOW, breathingAllowed, fadeMs, NOTE_FADE_MS, THUMB_FADE_MS, UPLOAD_FADE_MS } from "@/lib/waiting-timeline";
import type { UploadStep } from "@/lib/upload-steps";
import type { YourPieceImage } from "@/lib/your-piece";
import { heroAspectRatio } from "@/lib/result-hero";
import { PIECE_GALLERY } from "@/lib/piece-gallery";
import { GALLERY_DOTS_BAND } from "@/components/piece-gallery";
import { ResultSortBar } from "@/components/result-sort-bar";
import { YourPieceChip } from "@/components/your-piece";
import { WaitingSea } from "@/components/waiting-sea";
import { FadeSwap } from "@/components/fade-swap";
import { Button } from "@/components/button";
import { themedStyles } from "@/theme/themed-styles";

// L'attente d'une recherche (build 7, croquis 3 validé par le fondateur, étude transition-et-capture.md A.2) : la
// page de résultats elle-même, avant ses résultats. Les blocs du haut sont ceux de l'écran Résultat, aux mêmes
// mesures (styles recopiés de spot/result.tsx et vérifiés identiques par tests/attente-resultats.test.ts) :
// « Annuler » à la place de « Fermer », les pastilles du membre (inertes), la place de la rangée des liens, la place
// de la grande image avec « Votre pièce » nette posée dessus, et la phrase d'attente en Bodoni à la place exacte du nom.
// Croquis 29 « Résultats : le prix tout de suite » (validé par le fondateur le 16 décembre 2026) : la grande image est
// plafonnée en hauteur (lib/result-hero.ts, la même forme que sur la page), « Votre pièce » est une pastille posée sur
// elle, et la ligne grise est passée sous le prix : plus de ligne réservée sous les pastilles.
// Aucun faux texte : seules les places des images sont dessinées (plinthe, la couleur réservée aux photos des
// pièces). Seules ces places respirent, très lentement, à partir de 600 ms, jamais sous « Réduire les animations ».

const NBSP = "\u00a0";
const noop = () => {};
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

/** La vignette nette, qui paraît en fondu par-dessus sa place (vidéo : la zone vient d'être trouvée). Croquis 29 : la
 * pastille « Votre pièce » posée sur la place de la grande image (le calque couvre l'image, seule la pastille touche). */
function ThumbnailFadeIn({ image, fade }: { image: YourPieceImage; fade: boolean }) {
  const opacity = useRef(new Animated.Value(fade ? 0 : 1)).current;
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    if (!fade) return;
    const animation = Animated.timing(opacity, { toValue: 1, duration: fadeMs(THUMB_FADE_MS, reduceMotion), easing: easing.standard, useNativeDriver });
    animation.start();
    return () => animation.stop();
  }, []);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="box-none">
      <YourPieceChip image={image} />
    </Animated.View>
  );
}

/** Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : « Continuer à
 * naviguer », le bouton secondaire commun (R9), sous la ligne de durée. Il paraît en fondu quand la photo est envoyée
 * (rien au-dessus ne bouge : il est la dernière chose de la page) ; déjà là au premier rendu (le calque d'entrée des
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
      <Button variant="secondary" label={t.analysis.leave} accessibilityHint={t.analysis.leaveHint} onPress={onLeave} fullWidth testID="attente-continuer" />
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
  linksRow = true,
  links = null,
  heroPlace,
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
  /** « Annuler », en haut à gauche, à la place de « Fermer ». Absent : pas de barre (l'écran a la sienne). */
  onCancel?: () => void;
  /** La respiration (sinon tout est fixe, comme sur le calque d'entrée des résultats). */
  breathing?: boolean;
  /** Résultat rouvert en chargement : les pastilles et la place de la grande image, sans phrase (simulateur du fondateur sur
   * 2e5b8be, 26 décembre 2026 : sans les pastilles, tout descendait de 93 points quand les résultats arrivaient). */
  shapesOnly?: boolean;
  /** La page qui arrive aura-t-elle sa rangée des liens (« Une autre pièce de cette vidéo › ») ? Sinon, pas de place pour elle. */
  linksRow?: boolean;
  /** Les liens de cette rangée, déjà connus : dessinés sans être vus, pour sa vraie hauteur (très grand texte : deux lignes). */
  links?: ReactNode;
  /** Avec `shapesOnly`, quand une photo de « Récemment spottées » y grandit (lib/photo-flight.ts) : la place de la grande image,
   * mesurée, là où la page la mettra (sous les pastilles et la rangée des liens). */
  heroPlace?: RefObject<View | null>;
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
  // Une nouvelle recherche s'ouvre toujours sans tri ni filtre (décision du fondateur du 30 décembre 2026).
  const view = DEFAULT_RESULT_VIEW;
  // La vignette n'a pas été connue d'emblée : quand elle arrive, elle paraît en fondu.
  const startedPending = useRef(thumbnail === "pending");
  // Croquis 29 : la forme de la grande image de la page (lib/result-hero.ts), à la même largeur.
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  // Point 51 (très grand texte) : la même forme que l'écran, taille du texte comprise (lib/result-hero.ts).
  const heroRatio = heroAspectRatio(Math.min(windowWidth, size.contentMaxWidth) - 2 * space.page, windowHeight, fontScale);
  // Elle respire quand elle est seule ; pendant l'attente, les vagues la remplissent.
  const hero = <Animated.View ref={heroPlace} collapsable={false} style={[styles.hero, { aspectRatio: heroRatio }, shapesOnly && !heroPlace ? { opacity: breath } : null]} testID="skeleton-hero" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
  // Les pastilles, telles qu'elles seront : inertes et cachées à VoiceOver (rien à trier encore). Puis la place de la
  // rangée des liens (« Ce n'est pas la bonne pièce ? », que toute nouvelle recherche propose).
  const above = (
    <>
      <View collapsable={false} style={styles.verdictPlace} />
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {/* « En stock » montré comme sur le croquis validé : il s'affiche avec la plupart des résultats. */}
        <ResultSortBar view={view} onChange={noop} summary={null} stockShown />
      </View>
      {linksRow ? (
        <View style={[styles.contextRow, styles.unseen]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {links}
        </View>
      ) : null}
    </>
  );

  if (shapesOnly) return <>{above}{hero}</>;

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
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} scrollsToTop={false} showsHorizontalScrollIndicator={false}>
        {above}
        {/* La place de la grande image, et « Votre pièce » posée dessus (vidéo : son rond vide tant que la zone n'est pas
            trouvée ; la vignette nette paraît ensuite en fondu par-dessus). */}
        <View>
          {hero}
          {/* Les vagues de l'accueil autour du « S », dans toute la place de l'image, pendant que Spotto cherche (choix du
              fondateur, 26 décembre 2026) ; posées sur le calque d'entrée des résultats, qui s'efface avec elles. */}
          <WaitingSea still={!breathing} />
          {thumbnail === "pending" || (thumbnail && startedPending.current) ? <YourPieceChip image={null} /> : null}
          {thumbnail && thumbnail !== "pending" ? <ThumbnailFadeIn image={thumbnail} fade={startedPending.current} /> : null}
        </View>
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
        {onLeave ? (
          leaveFades.current ? (
            <LeaveButton onLeave={onLeave} />
          ) : (
            <View style={styles.leave}>
              <Button variant="secondary" label={t.analysis.leave} onPress={onLeave} fullWidth />
            </View>
          )
        ) : null}
      </ScrollView>
    </>
  );
}

// Mesures de spot/result.tsx (nav, navSide, close, content, verdictPlace, contextRow, heroSkeleton, rankLabel,
// name) : les mêmes au point près, pour que le passage aux résultats ne fasse rien sauter.
const styles = themedStyles(() => ({
  // Au moins 44 pt, jamais une hauteur fixe : aux plus grandes tailles de texte, « Fermer » et le titre poussent la
  // barre au lieu de déborder sur le contenu (analyse VoiceOver du 16 décembre 2026, R20).
  nav: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.porcelaine },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  close: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  verdictPlace: { minHeight: 1 },
  contextRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", columnGap: space.md, minHeight: 44, marginBottom: space.xs },
  unseen: { opacity: 0 },
  // La place de la grande image : celle de la galerie pendant son chargement (piece-gallery.tsx, `waiting`), avec le
  // filet très fin de la tuile en thème clair (piece-tile.tsx). Le carré par défaut ; sa forme vraie au rendu (heroRatio).
  hero: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: radius.piece,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
    borderWidth: getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0,
    borderColor: color.filet,
  },
  // Comme l'écran des résultats (point 64 des retours du build 11 : la bande des points de la galerie avant le
  // surtitre) : rien ne saute quand les résultats arrivent.
  rankLabel: { ...surtitre, color: color.acier, marginTop: PIECE_GALLERY ? GALLERY_DOTS_BAND : space.sm },
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, color: color.encre, lineHeight: serifLineHeight.title, marginTop: 4 },
  query: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.xs },
  note: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.xs },
  // La ligne discrète des étapes de l'envoi : 13/18, acier, comme la ligne grise des résultats ; la coche à l'encre.
  upload: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
  uploadCheck: { color: color.encre },
  // Croquis 45 : 24 pt sous la ligne de durée, toute la largeur du contenu.
  leave: { marginTop: space.lg },
}));
