import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { AccessibilityInfo, ActivityIndicator, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, type ReturnKeyTypeOptions, type StyleProp, type TextStyle } from "react-native";
import { Image } from "expo-image";
import { SEARCH_QUERY_MAX_LENGTH } from "@monapp/shared-types";
import { color, font, getActiveScheme, lineHeight, radius, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { VideoIcon } from "@/components/icons";
import { LinkNotice } from "@/components/link-notice";
import { SearchLimitsNotice } from "@/components/search-limits-notice";
import { PieceTracer } from "@/components/piece-tracer";
import { zoneLooksWide, type Size } from "@/lib/crop-geometry";
import { placeholderFor } from "@/lib/text-fit";
import { WHOLE_IMAGE_ZONE, type PieceZone } from "@/lib/piece-trace";
import { SPOT_WORDS_FIELD } from "@/lib/spot-flags";
import type { LimitsNotice } from "@/lib/search-limits";
import type { PhotoWordsMode } from "@/lib/words-outcome";
import type { FramePreview } from "@/lib/video-timeline";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Vues de l'écran unique du Spotter (lot 4 ter) : l'aperçu, la question
// « Que cherchez-vous ? » et « Lancer », l'accord au premier usage, les replis.

export type Action = { label: string; onPress: () => void; busy?: boolean };

/** Bouton principal puis boutons secondaires. Charte d'homogénéité (R9 ; décision du fondateur du 16 décembre 2026) :
 * les boutons communs (components/button.tsx) : une hauteur, un rayon, une typographie ; occupés, la roue à la place
 * du libellé, même largeur, jamais deux départs. */
export function ActionButtons({ primary, secondary = [] }: { primary?: Action; secondary?: Action[] }) {
  return (
    <>
      {primary ? <Button label={primary.label} onPress={primary.onPress} loading={primary.busy} fullWidth style={styles.primary} /> : null}
      {secondary.map((action) => (
        <Button key={action.label} variant="secondary" label={action.label} onPress={action.onPress} loading={action.busy} fullWidth style={styles.secondary} />
      ))}
    </>
  );
}

/** Aperçu de la vidéo (une image de son milieu, et sa durée) ou de la photo. */
export function LaunchPreview({ source, failed, duration, height }: { source: FramePreview | null; failed: boolean; duration: string | null; height: number }) {
  return (
    <View
      style={[styles.preview, { height }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={duration ? t.launch.videoPreview(duration) : t.launch.photoPreview}
    >
      {/* Toujours en place, même vide : sur iPhone, une image arrivée en même temps que
          le composant pouvait s'afficher agrandie et rognée (constaté au lot 4). */}
      <Image source={source} style={[styles.fill, source ? null : styles.hidden]} contentFit="contain" />
      {source ? null : <View style={styles.overlay}>{failed ? <VideoIcon size={28} tint={color.acier} /> : <ActivityIndicator color={color.acier} />}</View>}
      {duration ? (
        <View style={styles.badge}>
          <VideoIcon size={14} tint={color.surImage} />
          <Text style={styles.badgeLabel}>{duration}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Photo (option B du fondateur, lot 4 ter), ou image d'une vidéo (Ciblage) :
 * « Entourez la pièce » d'emblée — seule la zone entourée part à l'analyse,
 * sans IA et sans aucun autre envoi. Étape 2 : 0 proposition sur une capture
 * entière, 30 sur le vêtement seul — mesuré pendant une panne de SerpApi :
 * plausible, non confirmé. La pièce s'entoure au doigt (lot entourer la
 * pièce) ; « Utiliser toute l'image » sert à qui ne peut pas tracer
 * (VoiceOver, motricité) ou le préfère. Retours du build 4 : sous l'image,
 * le conseil « Zone large » quand la zone tracée est manifestement large
 * (zoneLooksWide) — jamais un blocage, annoncé une fois à VoiceOver.
 * Seulement sur une zone tracée par le membre (wideHint) : jamais sur le
 * cadre posé par l'IA, que personne n'a encore tracé. */
export function PhotoFrame({
  uri,
  zone,
  onChange,
  onDragChange,
  onImageSize,
  onHintMeasure,
  onCaptionMeasure,
  wideHint = false,
  height,
  caption = t.targeting.caption,
  another,
}: {
  uri: string;
  zone: PieceZone | null;
  onChange: (zone: PieceZone) => void;
  onDragChange: (dragging: boolean) => void;
  onImageSize?: (size: Size) => void;
  /** Hauteur mesurée du conseil « Zone large » (0 sans conseil) : l'écran règle la taille de la photo. */
  onHintMeasure?: (height: number) => void;
  /** Retours du build 5 : hauteur mesurée de la consigne sous le titre (deux lignes pour celle de l'IA ou de la capture). */
  onCaptionMeasure?: (height: number) => void;
  /** La zone est celle du membre (pas le cadre de l'IA) : le conseil « Zone large » peut s'afficher. */
  wideHint?: boolean;
  height: number;
  /** Texte sous le titre (par défaut : la consigne habituelle). */
  caption?: string;
  /** Build 11 (décision du fondateur du 15 décembre 2026, « Croquis 22 23 validés ») : à gauche de « Utiliser toute
   * l'image », sur la même ligne (aucune hauteur de plus) : « Choisir une autre photo » (photo de la galerie) ou
   * « Choisir un autre moment » (image d'une vidéo de la galerie). */
  another?: { label: string; onPress: () => void; busy?: boolean };
}) {
  // Lot 7A : la taille de l'image, pour la règle « silhouette » du conseil (zoneLooksWide).
  const [imageSize, setImageSize] = useState<Size | null>(null);
  const handleImageSize = (next: Size) => {
    setImageSize(next);
    onImageSize?.(next);
  };
  return (
    <>
      <Text style={styles.frameTitle} accessibilityRole="header">
        {t.targeting.title}
      </Text>
      <Text style={styles.caption} onLayout={onCaptionMeasure ? (event) => onCaptionMeasure(event.nativeEvent.layout.height) : undefined}>
        {caption}
      </Text>
      <View style={styles.cropArea}>
        <PieceTracer uri={uri} zone={zone} onChange={onChange} onDragChange={onDragChange} onImageSize={handleImageSize} height={height} />
      </View>
      <WideZoneHint wide={wideHint && zoneLooksWide(zone, imageSize)} onMeasure={onHintMeasure} />
      <View style={another ? styles.frameActions : null}>
        {another ? (
          <Pressable
            onPress={another.onPress}
            disabled={another.busy === true}
            style={styles.anotherAction}
            accessibilityRole="button"
            accessibilityState={{ disabled: another.busy === true, busy: another.busy === true }}
          >
            <Text style={styles.wholeImageLabel}>{another.label}</Text>
          </Pressable>
        ) : null}
        {/* Un nouvel objet à chaque toucher : retoucher le bouton efface aussi le message d'un tracé refusé. */}
        <Pressable onPress={() => onChange({ ...WHOLE_IMAGE_ZONE })} style={styles.wholeImage} accessibilityRole="button">
          <Text style={styles.wholeImageLabel}>{t.targeting.wholeImage}</Text>
        </Pressable>
      </View>
    </>
  );
}

/** « Zone large : entourez seulement la pièce… » : toujours en place (vide
 * sans conseil, 0 de haut) pour que la région polie existe avant le texte
 * (site, Android) ; sur iPhone, annoncé une seule fois, sans prendre le
 * focus. */
function WideZoneHint({ wide, onMeasure }: { wide: boolean; onMeasure?: (height: number) => void }) {
  const announced = useRef(false);
  useEffect(() => {
    if (!wide || announced.current) return;
    announced.current = true;
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(t.launch.wideZoneHint);
  }, [wide]);
  return (
    <View accessibilityLiveRegion="polite" onLayout={(event) => onMeasure?.(event.nativeEvent.layout.height)}>
      {wide ? (
        <Text style={styles.wideHint} testID="spot-wide-zone-hint">
          {t.launch.wideZoneHint}
        </Text>
      ) : null}
    </View>
  );
}

/** Le champ « Que cherchez-vous ? » : exemples précis en gris.
 * Charte d'homogénéité (règle R8 ; décision du fondateur du 16 décembre 2026 : « une application homogène,
 * élégante… ») : l'aspect du champ commun (components/text-field.tsx) : plein, sur la surface avec un filet fin,
 * coins de 12, 52 pt de haut au moins ; touché, son bord passe à l'encre (le repère reste visible au clavier, sans
 * l'anneau du navigateur). Les deux formes d'avant (soulignée et en bloc) n'en font plus qu'une ; `boxed` ne règle
 * plus que la taille du texte (16 sur le site). Le clavier suit le thème de l'app. */
export function QueryInput({
  value,
  onChangeText,
  onSubmit,
  autoFocus = false,
  testID,
  style,
  placeholder = t.launch.placeholder,
  shortPlaceholder,
  label = t.launch.title,
  boxed = false,
  returnKeyType = "search",
  onFocusChange,
}: {
  value: string;
  onChangeText: (value: string) => void;
  onSubmit: () => void;
  autoFocus?: boolean;
  testID: string;
  style?: StyleProp<TextStyle>;
  placeholder?: string;
  /** Lot « finitions de l'œil » : le texte d'attente court, quand le long ne tient pas dans la largeur du champ. */
  shortPlaceholder?: string;
  label?: string;
  /** Un bloc plein (photo, maquette « Écrin » 3) au lieu du champ souligné (question des vidéos). */
  boxed?: boolean;
  /** Retours du build 5 (« préciser ») : « done » (« OK ») ferme seulement le clavier ; par défaut « search ». */
  returnKeyType?: ReturnKeyTypeOptions;
  /** Retours du build 5 : l'écran sait quand le champ est touché (la note, le voile qui ferme le clavier). */
  onFocusChange?: (focused: boolean) => void;
}) {
  const [focused, setFocused] = useState(false);
  const { fontScale } = useWindowDimensions();
  const [inputWidth, setInputWidth] = useState(0);
  // Bloc plein : 14 points de marge intérieure de chaque côté.
  const shownPlaceholder =
    placeholder && shortPlaceholder ? placeholderFor(placeholder, shortPlaceholder, inputWidth - (boxed ? 28 : 0), boxed ? BOXED_FONT_SIZE : font.body, fontScale) : placeholder;
  return (
    <TextInput
      style={[styles.input, boxed ? styles.inputBoxed : null, focused ? styles.inputFocused : null, style]}
      value={value}
      onChangeText={onChangeText}
      placeholder={shownPlaceholder}
      onLayout={shortPlaceholder ? (event) => setInputWidth(event.nativeEvent.layout.width) : undefined}
      placeholderTextColor={color.acier}
      maxLength={SEARCH_QUERY_MAX_LENGTH}
      // Build 11 (revue des champs, décision du fondateur du 14 décembre 2026) : des mots de recherche. Jamais la
      // bulle « Remplir » d'iOS ni le remplissage d'Android ; pas de correction automatique, qui changerait une
      // marque (« Rouje » en « Rouge ») ; pas de majuscule imposée.
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      textContentType="none"
      autoComplete="off"
      importantForAutofill="no"
      keyboardAppearance={getActiveScheme()}
      autoFocus={autoFocus}
      returnKeyType={returnKeyType}
      onSubmitEditing={onSubmit}
      onFocus={() => {
        setFocused(true);
        onFocusChange?.(true);
      }}
      onBlur={() => {
        setFocused(false);
        onFocusChange?.(false);
      }}
      accessibilityLabel={label}
      testID={testID}
    />
  );
}

/** Préciser la pièce (lot 7A, refait aux retours du build 5, option A) : toujours là sous l'image d'une photo —
 * « Plusieurs pièces dans la zone ? Précisez laquelle. », « Sans précision, la recherche peut se tromper de pièce. »,
 * puis le champ (« Facultatif · ex. le pantalon rose »). Rien ne s'ouvre, donc rien dont il faille ressortir. Jamais
 * de clavier qui s'ouvre de lui-même. La touche du clavier est « OK » : elle ferme le clavier, elle ne lance JAMAIS
 * la recherche (« Chercher cette pièce » le fait, toujours visible). La note qui dit où partent les mots s'affiche
 * au toucher du champ et tant qu'il contient des mots (décision du fondateur du 2 décembre) ; ses textes ne changent
 * pas. Description d'un lien analysé : le champ et sa note, sans les deux lignes. */
function PhotoWords({ prompt, ask }: { prompt: PhotoWordsPrompt; ask: AskProps }) {
  const announced = useRef(false);
  const lines = !ask.linkWords;
  // La zone du membre devient large : la question, déjà à l'écran, est annoncée une fois à VoiceOver (sans prendre le focus).
  useEffect(() => {
    if (!lines || !prompt.wide || announced.current) return;
    announced.current = true;
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(t.launch.wordsWideQuestion);
  }, [lines, prompt.wide]);
  return (
    <>
      {lines ? (
        <View testID="spot-words-lines">
          <Text style={styles.wordsQuestion} testID="spot-words-question">
            {t.launch.wordsWideQuestion}
          </Text>
          <Text style={styles.wordsRisk}>{t.launch.wordsRisk}</Text>
        </View>
      ) : null}
      <QueryInput
        value={ask.query}
        onChangeText={ask.onQuery}
        // « OK » ferme le clavier, les mots restent ; jamais une recherche (ni un crédit) depuis le clavier.
        returnKeyType="done"
        onSubmit={() => Keyboard.dismiss()}
        onFocusChange={prompt.onFocusChange}
        testID="spot-photo-words"
        placeholder={t.launch.photoWordsOptional}
        shortPlaceholder={t.launch.photoWordsExample}
        label={t.launch.photoLabel}
        boxed
      />
      <View accessibilityLiveRegion="polite">{prompt.noteShown ? <Text style={styles.photoNote}>{photoWordsNoteText(ask, prompt)}</Text> : null}</View>
      {prompt.consent ? <NamedPieceConsent consent={prompt.consent} /> : null}
    </>
  );
}

/** Lot 7B : l'accord, une phrase et deux boutons, sous le champ ; jamais bloquant (« Chercher cette pièce » reste là,
 * et part alors sans IA). « Accepter » et « Non merci » lancent aussitôt la recherche, avec ou sans l'IA. */
function NamedPieceConsent({ consent }: { consent: NonNullable<PhotoWordsPrompt["consent"]> }) {
  // VoiceOver ne lit pas les zones annoncées (accessibilityLiveRegion : Android seulement) : annoncée une fois sur iPhone.
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(t.launch.namedPieceConsent);
  }, []);
  return (
    <View style={styles.consentBox} accessibilityLiveRegion="polite" testID="spot-named-piece-consent">
      <Text style={styles.consentText}>{t.launch.namedPieceConsent}</Text>
      <View style={styles.consentActions}>
        <Pressable onPress={consent.onAccept} disabled={consent.saving} style={styles.consentButton} accessibilityRole="button" accessibilityState={{ disabled: consent.saving, busy: consent.saving }} testID="spot-named-piece-accept">
          <Text style={styles.consentAccept}>{t.launch.namedPieceAccept}</Text>
        </Pressable>
        <Pressable onPress={consent.onDecline} disabled={consent.saving} style={styles.consentButton} accessibilityRole="button" accessibilityState={{ disabled: consent.saving }} testID="spot-named-piece-decline">
          <Text style={styles.consentDecline}>{t.launch.namedPieceDecline}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** La note sous le champ des mots (lot 7A) : celle d'un lien analysé, celle de la recherche avec les mots, ou celle de l'avocat. */
function photoWordsNoteText(ask: Pick<AskProps, "linkWords">, prompt: Pick<PhotoWordsPrompt, "shopsNote" | "aiNote">): string {
  // Lot 7B : la note de l'IA seulement quand le serveur l'annonce (sinon, la note de l'avocat reste mot pour mot) ;
  // les deux annoncés : une note qui dit les deux (jamais « ils ne partent pas avec l'image »).
  if (ask.linkWords) return t.launch.linkWordsNote;
  if (prompt.shopsNote && prompt.aiNote) return t.launch.photoWordsAiShopNote;
  return prompt.shopsNote ? t.launch.photoWordsShopNote : prompt.aiNote ? t.launch.photoWordsAiNote : t.launch.photoWordsNote;
}

/** Lot 7A : les deux lignes, la note et la demande d'accord, mesurées hors de la vue (invisibles, sans place ni lecture
 * par VoiceOver), à la largeur du champ, AVANT d'être affichées : l'écran sait d'avance la place qu'elles prendront et
 * ne règle la taille de la photo qu'une fois, d'un seul mouvement, quand la note apparaît. */
function PhotoWordsMeasure({ prompt, ask }: { prompt: PhotoWordsPrompt; ask: AskProps }) {
  return (
    <View style={styles.measureBox} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <View style={styles.measureLayer}>
        <View onLayout={(event) => ask.onMeasure?.("question", event.nativeEvent.layout.height)}>
          <Text style={styles.wordsQuestion}>{t.launch.wordsWideQuestion}</Text>
          <Text style={styles.wordsRisk}>{t.launch.wordsRisk}</Text>
        </View>
        <View onLayout={(event) => ask.onMeasure?.("note", event.nativeEvent.layout.height)}>
          <Text style={styles.photoNote}>{photoWordsNoteText(ask, prompt)}</Text>
        </View>
        <View style={styles.consentBox} onLayout={(event) => ask.onMeasure?.("consent", event.nativeEvent.layout.height + space.sm)}>
          <Text style={styles.consentText}>{t.launch.namedPieceConsent}</Text>
          <View style={styles.consentButton} />
        </View>
      </View>
    </View>
  );
}

export interface AskProps {
  /** Le champ « Que cherchez-vous ? » : seulement pour une vidéo analysée par
   * l'IA, qui se sert des mots pour trouver la pièce. Vidéo sans l'IA : aucun
   * champ. Les mots ne partent jamais avec l'image vers Google Lens (petit lot). */
  withQuery: boolean;
  /** Photo : le champ « Quelle pièce ? (facultatif) », dont les mots trient
   * les propositions (petit lot 2, décision du fondateur du 2026-10-27). */
  photoWords: boolean;
  /** Moment d'un lien vidéo analysé : le champ porte la description, qui
   * part aussi vers Google Shopping si rien n'a de prix (décision du
   * fondateur du 17 novembre 2026) ; la phrase sous le champ le dit. */
  linkWords?: boolean;
  /** Photo : la pièce pas encore entourée (rien de tracé, ou toute l'image), avec ou sans mots : conseil de l'entourer seule. */
  frameHint: boolean;
  query: string;
  onQuery: (value: string) => void;
  onLaunch: () => void;
  launchLabel: string;
  canLaunch: boolean;
  /** Analyse automatique refusée : on le dit, et on propose de l'activer. */
  declined: boolean;
  onEnableAi: () => void;
  /** Un lien a été collé dans le champ : il ne permet pas de lire la vidéo. */
  linkInQuery: boolean;
  onAddVideo: () => void;
  addingVideo: boolean;
  message: string | null;
  privacy: string | null;
  /** Photo : la pastille de la vidéo associée (et sa phrase), entre « Utiliser toute l'image » et le champ — donc avant le bouton. */
  context?: ReactNode;
  /** Photo : hauteurs mesurées de la pastille, de la note des mots, des deux lignes « Plusieurs pièces… » et de la
   * demande d'accord (l'écran règle la taille de la photo). */
  onMeasure?: (part: "context" | "note" | "question" | "consent" | "limits", height: number) => void;
  /** Retours du build 5 : le bouton, pour mesurer sa place à l'écran (l'écran descend jusqu'à lui s'il en sort). */
  buttonRef?: Ref<View>;
  /** Lot 7A (SPOT_WORDS_WHEN_WIDE) : le bloc « préciser la pièce » ; absent : rien. */
  wordsPrompt?: PhotoWordsPrompt;
  /** Croquis 48 : les recherches restantes, dites juste au-dessus du bouton (lib/search-limits.ts, remainingNotice). */
  remaining?: LimitsNotice | null;
}

/** Lot 7A, préciser la pièce par écrit (lib/words-outcome.ts, photoWordsMode). */
export interface PhotoWordsPrompt {
  /** « none » : rien d'affiché, mais les lignes et la note sont mesurées d'avance (PhotoWordsMeasure). */
  mode: PhotoWordsMode;
  /** Zone du membre large (silhouette comprise) : la question, déjà affichée, est annoncée une fois à VoiceOver. */
  wide: boolean;
  /** La note sous le champ : au toucher du champ, et tant qu'il contient des mots (photoWordsNoteShown). */
  noteShown: boolean;
  /** Le champ touché ou quitté (l'écran affiche la note et le voile qui ferme le clavier). */
  onFocusChange: (focused: boolean) => void;
  /** Le serveur annonce la recherche des boutiques avec les mots : la note qui le dit, à la place de celle de l'avocat. */
  shopsNote: boolean;
  /** Lot 7B : le serveur annonce la précision par écrit avec l'IA : sa note, à la place de celle de l'avocat. */
  aiNote?: boolean;
  /** Lot 7B : la demande d'accord, sous le champ (mots écrits, fonction allumée, accord à demander). */
  consent?: { onAccept: () => void; onDecline: () => void; saving: boolean } | null;
}

/** La question (vidéo analysée par l'IA ; plus de clavier ouvert d'office,
 * retours du build 4 : la personne touche le champ si elle veut écrire), ou
 * — si SPOT_WORDS_FIELD — les mots facultatifs d'une photo, puis « Lancer ». */
export function AskView(p: AskProps) {
  return (
    <>
      {p.photoWords ? (
        <>
          {/* Lot « fidélité aux maquettes » (maquette « Écrin » 3) : la pastille de la vidéo, un seul champ, puis la note des mots —
              ce qu'ils deviennent est lu (et entendu avec VoiceOver) avant « Chercher cette pièce ». */}
          {p.context ? <View onLayout={(event) => p.onMeasure?.("context", event.nativeEvent.layout.height)}>{p.context}</View> : null}
          {/* Retours du build 4 (« une seule voie ») : on entoure, puis « Chercher cette pièce » — le champ et sa note
              ne sont affichés que si SPOT_WORDS_FIELD (l'écran du build 4, à l'identique). */}
          {SPOT_WORDS_FIELD ? (
            <>
              <QueryInput
                value={p.query}
                onChangeText={p.onQuery}
                onSubmit={() => p.canLaunch && p.onLaunch()}
                testID="spot-photo-words"
                placeholder={`${t.launch.photoLabel} · ${t.launch.photoPlaceholder}`}
                shortPlaceholder={t.launch.photoLabel}
                label={t.launch.photoLabel}
                boxed
              />
              <Text style={styles.photoNote} onLayout={(event) => p.onMeasure?.("note", event.nativeEvent.layout.height)}>
                {p.linkWords ? t.launch.linkWordsNote : t.launch.photoWordsNote}
              </Text>
            </>
          ) : null}
          {p.wordsPrompt ? <PhotoWordsMeasure prompt={p.wordsPrompt} ask={p} /> : null}
          {p.wordsPrompt && p.wordsPrompt.mode !== "none" ? <PhotoWords prompt={p.wordsPrompt} ask={p} /> : null}
        </>
      ) : p.withQuery ? (
        <>
          <Text style={styles.title} accessibilityRole="header">
            {t.launch.title}
          </Text>
          <QueryInput value={p.query} onChangeText={p.onQuery} onSubmit={() => p.canLaunch && p.onLaunch()} testID="spot-query" />
          <Text style={styles.note}>{t.launch.wordsHelpAi}</Text>
          {p.linkInQuery ? <LinkNotice style={styles.notice} onAddVideo={p.onAddVideo} busy={p.addingVideo} /> : null}
        </>
      ) : p.declined ? (
        // Vidéo sans l'IA (le cadre de la photo a son propre titre).
        <Text style={styles.title} accessibilityRole="header">
          {t.launch.yourVideo}
        </Text>
      ) : null}
      {p.message ? <ErrorMessage style={styles.message}>{p.message}</ErrorMessage> : null}
      {/* Croquis 48 « Un seul écran, un seul verbe » (validé par le fondateur le 16 décembre 2026) : « Il vous reste N
          recherches aujourd'hui. », toujours dit avant le bouton, dans la ligne discrète commune ; sa hauteur est mesurée
          (la photo rétrécit d'autant, le bouton reste visible). */}
      {p.remaining ? (
        <View onLayout={(event) => p.onMeasure?.("limits", event.nativeEvent.layout.height)} testID="recherches-restantes">
          <SearchLimitsNotice notice={p.remaining} />
        </View>
      ) : null}
      {/* Le bouton principal commun (R9) ; la vue autour garde la référence que l'écran mesure. */}
      <View ref={p.buttonRef} style={[styles.primary, p.photoWords ? styles.primaryPhoto : null]}>
        <Button label={p.launchLabel} onPress={p.onLaunch} disabled={!p.canLaunch} fullWidth />
      </View>
      {/* Photo : le conseil de cadrage, sous le bouton (le bouton reste grisé tant que rien n'est entouré). */}
      {p.photoWords && p.frameHint ? (
        <Text style={styles.frameHint} accessibilityLiveRegion="polite">
          {t.launch.frameHint}
        </Text>
      ) : null}
      {p.declined ? (
        <>
          <Text style={styles.note}>{t.launch.declinedNote}</Text>
          <Pressable onPress={p.onEnableAi} style={({ pressed }) => [styles.discreet, pressed ? pressedStyle : null]} accessibilityRole="button">
            <Text style={styles.discreetLabel}>{t.launch.enableAi}</Text>
          </Pressable>
        </>
      ) : null}
      {p.privacy ? <Text style={styles.note}>{p.privacy}</Text> : null}
    </>
  );
}

/** Accord au premier usage : « Accepter » en bouton principal ; le refus
 * reste libre et ne bloque rien — un lien discret ouvre le curseur, sans IA
 * et sans envoi d'image. Lien TikTok ou Instagram (lot « vidéo auto ») : même
 * accord et même texte (commun aux deux écrans : une seule version
 * enregistrée), et, au refus, la capture d'écran (`declineLabel`). */
export function ConsentView({
  saving,
  error,
  onAccept,
  onChooseMyself,
  onPolicy,
  declineLabel = t.videoAuto.chooseMyself,
}: {
  saving: boolean;
  error: string | null;
  onAccept: () => void;
  onChooseMyself: () => void;
  onPolicy: () => void;
  declineLabel?: string;
}) {
  return (
    <>
      <Text style={styles.title} accessibilityRole="header">
        {t.videoAuto.consentTitle}
      </Text>
      {t.videoAuto.consentBody.map((paragraph) => (
        <Text key={paragraph} style={styles.body}>
          {paragraph}
        </Text>
      ))}
      <Pressable onPress={onPolicy} style={({ pressed }) => [styles.link, pressed ? pressedStyle : null]} accessibilityRole="link">
        <Text style={styles.linkLabel}>{t.videoAuto.consentPolicy}</Text>
      </Pressable>
      {error ? <ErrorMessage style={styles.message}>{error}</ErrorMessage> : null}
      <ActionButtons primary={{ label: t.videoAuto.accept, onPress: onAccept, busy: saving }} />
      <Pressable onPress={onChooseMyself} disabled={saving} style={({ pressed }) => [styles.discreet, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityState={{ disabled: saving }}>
        <Text style={styles.discreetLabel}>{declineLabel}</Text>
      </Pressable>
    </>
  );
}

/** Repli : un titre, une explication, des actions. Une panne est annoncée
 * comme une erreur ; « pièce non repérée », un vrai résultat, ne l'est pas. */
export function FallbackView({ title, text, failure, actions }: { title: string; text: string; failure: boolean; actions: Action[] }) {
  const [primary, ...secondary] = actions;
  return (
    <>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {failure ? <ErrorMessage style={styles.message}>{text}</ErrorMessage> : <Text style={styles.body}>{text}</Text>}
      <ActionButtons primary={primary} secondary={secondary} />
    </>
  );
}

/** Taille du texte du champ en bloc plein (16 sur le site : en dessous, Safari agrandit la page au toucher). */
const BOXED_FONT_SIZE = Platform.OS === "web" ? 16 : font.secondary;

const styles = themedStyles(() => ({
  preview: { borderRadius: radius.sm, overflow: "hidden", backgroundColor: color.plinthe },
  fill: { width: "100%", height: "100%" },
  hidden: { opacity: 0 },
  overlay: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    left: space.sm,
    bottom: space.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: color.voileImage,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    height: 26,
  },
  badgeLabel: { color: color.surImage, fontSize: font.caption, fontWeight: "600", fontVariant: ["tabular-nums"] },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, color: color.encre, lineHeight: serifLineHeight.title, marginTop: space.lg },
  fieldLabel: { fontSize: font.secondary, color: color.encre, fontWeight: "600", marginTop: space.lg },
  frameTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, color: color.encre, lineHeight: serifLineHeight.title },
  caption: { fontSize: font.caption, color: color.acier, marginTop: 2, lineHeight: lineHeight.caption },
  cropArea: { marginTop: 12 },
  // Centré sous l'image, elle-même centrée (le cadre a la forme de l'image).
  wholeImage: { alignSelf: "center", minHeight: size.touchTarget, justifyContent: "center", marginTop: 4 },
  wholeImageLabel: { ...lienSouligne, fontSize: font.caption, color: color.vert },
  // Build 11 : « Choisir une autre photo » (ou « … un autre moment ») à gauche, « Utiliser toute l'image » à droite.
  frameActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.md },
  anotherAction: { minHeight: size.touchTarget, justifyContent: "center", marginTop: 4, flexShrink: 1 },
  body: { fontSize: font.secondary, color: color.encre, marginTop: space.md, lineHeight: lineHeight.secondary },
  // Le champ commun (R8, components/text-field.tsx) : plein, filet fin, coins de 12, 52 pt au moins (le texte agrandi le
  // fait grandir) ; touché, le bord à l'encre. Contour « plein » de largeur nulle : remplace l'anneau du navigateur.
  input: {
    minHeight: size.field,
    borderRadius: radius.field,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    marginTop: space.sm,
    fontSize: font.body,
    color: color.encre,
    outlineStyle: "solid",
    outlineWidth: 0,
  },
  inputFocused: { borderWidth: 1, borderColor: color.encre },
  // Photo : 16 sur le site (Safari sur iPhone zoome toute la page sous 16 px), 15 sur l'iPhone, comme avant.
  inputBoxed: { fontSize: BOXED_FONT_SIZE },
  photoNote: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
  // Lot 7B : la demande d'accord sous le champ (texte, puis deux boutons texte de 44 pt).
  consentBox: { marginTop: space.sm },
  consentText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  consentActions: { flexDirection: "row", flexWrap: "wrap", columnGap: space.lg },
  consentButton: { minHeight: size.touchTarget, justifyContent: "center" },
  consentAccept: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600" },
  consentDecline: { ...lienSouligne, fontSize: font.secondary, color: color.acier, borderBottomColor: color.acier },
  frameHint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: 12 },
  // Sous l'image, au-dessus de « Utiliser toute l'image » : discret, comme le conseil de cadrage.
  wideHint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs, textAlign: "center" },
  primaryPhoto: { marginTop: 12 },
  // Retours du build 5 (« pas assez visible ») : la question en texte courant, à l'encre ; dessous, ce qui arrive sans précision.
  wordsQuestion: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre, fontWeight: "500", marginTop: space.xs },
  wordsRisk: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: 2 },
  // Lot 7A : mesure invisible de la question et de la note (aucune place dans la page, à la largeur du contenu).
  measureBox: { height: 0, overflow: "hidden", opacity: 0 },
  measureLayer: { position: "absolute", left: 0, right: 0, top: 0 },
  notice: { marginTop: space.md },
  link: { minHeight: 44, justifyContent: "center", marginTop: space.sm },
  linkLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
  discreet: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: space.xs },
  discreetLabel: { ...lienSouligne, fontSize: font.secondary, color: color.acier, borderBottomColor: color.acier },
  message: { fontSize: font.secondary, marginTop: space.md, lineHeight: lineHeight.secondary },
  note: { fontSize: font.caption, color: color.acier, marginTop: space.md, lineHeight: lineHeight.caption, textAlign: "center" },
  // Charte d'homogénéité (R9, 16 décembre 2026) : la place des boutons communs (components/button.tsx).
  primary: { marginTop: space.lg },
  secondary: { marginTop: space.sm },
}));
