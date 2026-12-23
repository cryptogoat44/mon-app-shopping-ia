import { useRef, useState, type RefObject } from "react";
import { Platform, Pressable, Text, TextInput, useWindowDimensions, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import type { PasteEventPayload } from "expo-clipboard";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { useAnnounce } from "@/lib/accessibility";
import { CheckIcon, CloseIcon } from "@/components/icons";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { detectLink, type LinkDetection } from "@/lib/link-detection";
import { linkRefusal, linkStep } from "@/lib/link-step";
import { useLinkEntry } from "@/lib/use-link-entry";
import { APPLE_PASTE_TYPES, applePastedText, pasteProblem, showApplePasteButton } from "@/lib/paste-entry";
import { linkFieldMaxScale, placeholderFor, shortestPlaceholderFor } from "@/lib/text-fit";
import { PlaceholderMeasure } from "@/components/placeholder-measure";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Champ de lien du Spotter (mission « liens vidéo »), sur l'app iPhone comme
// sur le site : un lien TikTok ou Instagram ouvre l'écran « vidéo partagée ».
// Le bouton passe par la même fonction qu'un lien partagé (lib/use-link-entry.ts).
// Retours du build 2 : le champ est toujours affiché sur l'accueil (plus de
// question à déplier). Vide, il tient sur une ligne (libellé, champ, « Coller ») :
// la pastille et « Ouvrir la vidéo » n'apparaissent qu'une fois le champ rempli.
// « Coller » sur un lien de vidéo TikTok ou Instagram l'ouvre tout de suite
// (un geste) ; un lien tapé garde le bouton et la touche « Aller ». Sur l'app,
// plus de ligne d'aide qui promettrait le lecteur : selon le serveur, l'écran
// suivant montre le lecteur, la recherche automatique ou la capture d'écran.
// Le presse-papiers n'est lu qu'au toucher de « Coller », jamais de lui-même
// (sur iPhone, le bouton d'Apple : lib/paste-entry.ts).

function DetectionCard({ detection }: { detection: LinkDetection }) {
  // « Vidéo TikTok détectée », dite aussi sur l'iPhone (analyse VoiceOver du 16 décembre 2026) ; un refus passe par
  // ErrorMessage, déjà annoncé.
  useAnnounce(detection.kind === "supported" ? t.spotter.detected[detection.platform] : null);
  if (detection.kind === "supported") {
    return (
      <View style={styles.detected} accessibilityLiveRegion="polite">
        <CheckIcon size={14} tint={color.encre} />
        <Text style={styles.detectedLabel}>{t.spotter.detected[detection.platform]}</Text>
      </View>
    );
  }
  const refusal = linkRefusal(detection);
  return refusal ? <ErrorMessage style={styles.feedback}>{refusal}</ErrorMessage> : null;
}

/** `onHelp` : le lien ne peut pas être lu — le Spotter montre l'aide « capture d'écran d'abord ». `inputRef` : le champ,
 * pour que Spotter lui donne la main (« Spotter une pièce », lib/spotter-entry-focus.ts). */
export function LinkEntry({ onHelp, inputRef }: { onHelp: () => void; inputRef?: RefObject<TextInput | null> }) {
  const label = t.player.linkLabel;
  const { width: windowWidth, fontScale: deviceScale } = useWindowDimensions();
  // iPhone (iOS 16 et suivants) : le bouton « Coller » d'Apple ; ailleurs, ou constante éteinte, celui d'aujourd'hui.
  const applePaste = showApplePasteButton(Platform.OS, Clipboard.isPasteButtonAvailable);
  // Recette à la plus grande taille du texte (point 69) : « Lien » ne tenait plus dans le champ, réduit par « Coller »
  // qui grandissait aussi. Le champ (et ses mesures) et « Coller » grandissent ensemble jusqu'au plafond où le plus court
  // texte d'attente tient encore à côté de « Coller » (lib/text-fit.ts, d'après la largeur de l'écran ; jamais sous 1,4,
  // aucun effet à la taille normale). Les choix du texte d'attente se font à la taille plafonnée.
  const fieldCap = linkFieldMaxScale(windowWidth, { shortest: t.player.linkPlaceholderShortest, paste: t.spotter.paste, applePaste, inputSize: INPUT_FONT_SIZE });
  const fontScale = Math.min(deviceScale, fieldCap);
  const [inputWidth, setInputWidth] = useState(0);
  // Recette du build 12 : la largeur réelle du libellé en texte d'attente (components/placeholder-measure.tsx).
  const [labelWidth, setLabelWidth] = useState<number | null>(null);
  // Recette du lot 3 (très grand texte) : la largeur réelle du texte d'attente court ; s'il ne tient pas non plus, le
  // plus court (« Lien »), jamais « Lien de la vi » coupé dans le champ.
  const [shortWidth, setShortWidth] = useState<number | null>(null);
  const placeholder = placeholderFor(label, t.player.linkPlaceholderShort, inputWidth, INPUT_FONT_SIZE, fontScale, labelWidth);
  const openLink = useLinkEntry();
  const [link, setLink] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  // Posé dès le toucher (avant la lecture du presse-papiers) : un double toucher n'ouvre la vidéo qu'une fois.
  const opening = useRef(false);
  const detection = detectLink(link);
  const filled = link.length > 0;

  async function handlePaste() {
    if (opening.current || busy) return;
    opening.current = true;
    try {
      setMessage(null);
      let text: string;
      try {
        text = await Clipboard.getStringAsync();
      } catch {
        // Web : le navigateur a refusé la lecture du presse-papiers.
        setMessage(t.spotter.pasteDenied);
        return;
      }
      await takePastedText(text, Platform.OS === "ios");
    } finally {
      opening.current = false;
    }
  }

  /** Le bouton « Coller » d'Apple (iPhone) : il a déjà lu le presse-papiers, au toucher du membre,
   * sans la question d'iOS. Une image collée n'ouvre rien (« ne contient pas de lien »). */
  async function handleApplePaste(data: PasteEventPayload) {
    if (opening.current || busy) return;
    opening.current = true;
    try {
      setMessage(null);
      await takePastedText(applePastedText(data), false);
    } finally {
      opening.current = false;
    }
  }

  /** Le texte collé : le message s'il n'y a pas de lien, sinon le champ rempli (et la vidéo ouverte). */
  async function takePastedText(text: string, iosMayAsk: boolean) {
    const problem = pasteProblem(text, iosMayAsk);
    if (problem) {
      // Lot « simplicité » : iOS rend un texte vide quand on n'a pas touché « Autoriser ».
      setMessage(problem === "refused" ? t.spotter.pasteRefused : t.spotter.pasteEmpty);
      return;
    }
    const pasted = text.trim();
    setLink(pasted);
    // Lien de vidéo TikTok ou Instagram reconnu : la vidéo s'ouvre tout de suite (décision du fondateur).
    if (linkStep(pasted).kind === "video") await openPasted(pasted);
  }

  /** La croix du champ : vide le lien collé ou tapé (et le message qui l'accompagnait). */
  function handleClear() {
    setLink("");
    setMessage(null);
  }

  /** Le lien, par le même chemin qu'un lien partagé : la vidéo, l'aide, ou le refus sous le champ. */
  async function openPasted(text: string) {
    setMessage(null);
    setBusy(true);
    try {
      const outcome = await openLink(text, "paste");
      if (outcome.kind === "refused") setMessage(outcome.message);
      if (outcome.kind === "help") onHelp();
    } finally {
      setBusy(false);
    }
  }

  async function handleContinue() {
    if (detection.kind !== "supported" || opening.current || busy) return;
    opening.current = true;
    try {
      await openPasted(link);
    } finally {
      opening.current = false;
    }
  }

  return (
    <>
      {/* Lot « fidélité aux maquettes » : un bloc plein ; le libellé devient le texte d'attente et reste le nom lu (VoiceOver, aria-label du site).
          Lot « finitions de l'œil » : champ étroit ou texte agrandi, un texte d'attente court (le nom lu reste le libellé entier). */}
      {/* Charte d'homogénéité (R8, 16 décembre 2026) : l'aspect du champ commun (components/text-field.tsx) : plein, filet
          fin dans les deux thèmes, une capsule ; touché, le bord à l'encre. */}
      <View style={[styles.field, focused ? styles.fieldFocused : null]}>
        <PlaceholderMeasure text={label} style={styles.input} onWidth={setLabelWidth} maxFontSizeMultiplier={fieldCap} />
        <PlaceholderMeasure text={t.player.linkPlaceholderShort} style={styles.input} onWidth={setShortWidth} maxFontSizeMultiplier={fieldCap} />
        <TextInput
          ref={inputRef}
          style={styles.input}
          maxFontSizeMultiplier={fieldCap}
          value={link}
          onChangeText={(text) => {
            setLink(text);
            setMessage(null);
          }}
          placeholder={placeholder === t.player.linkPlaceholderShort ? shortestPlaceholderFor(placeholder, t.player.linkPlaceholderShortest, inputWidth, INPUT_FONT_SIZE, fontScale, shortWidth) : placeholder}
          onLayout={(event) => setInputWidth(event.nativeEvent.layout.width)}
          placeholderTextColor={color.acier}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          // Une adresse : le clavier des adresses, jamais la bulle « Remplir » d'iOS ; le clavier suit le thème de l'app.
          textContentType="URL"
          autoComplete="off"
          importantForAutofill="no"
          keyboardAppearance={getActiveScheme()}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType="go"
          onSubmitEditing={handleContinue}
          accessibilityLabel={label}
        />
        {filled ? (
          <Pressable onPress={handleClear} hitSlop={10} style={({ pressed }) => [styles.clearButton, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.spotter.clearLink}>
            {/* Charte (R31) : la croix ronde des champs (comme les recherches), plus le signe « × » écrit en texte. */}
            <CloseIcon size={18} filled tint={color.acier} cross={color.surface} />
          </Pressable>
        ) : null}
        {applePaste ? (
          // Lot « simplicité » : le bouton d'Apple colle sans « Autoriser le collage » ; Apple impose le mot et l'icône,
          // largeur et hauteur fixées (sans elles il n'apparaît pas) ; version 6 : la même capsule noire que « Coller » du site.
          <Clipboard.ClipboardPasteButton
            onPress={(data) => void handleApplePaste(data)}
            acceptedContentTypes={APPLE_PASTE_TYPES}
            backgroundColor={filled ? color.porcelaine : color.encre}
            foregroundColor={filled ? color.encre : color.blanc}
            cornerStyle="capsule"
            displayMode="iconAndLabel"
            style={styles.applePasteButton}
            testID="coller-apple"
          />
        ) : (
          <Pressable onPress={handlePaste} style={({ pressed }) => [styles.pasteButton, filled ? styles.pasteQuiet : null, pressed ? pressedStyle : null]} accessibilityRole="button">
            <Text style={[styles.pasteLabel, filled ? styles.pasteLabelQuiet : null]} maxFontSizeMultiplier={fieldCap}>
              {t.spotter.paste}
            </Text>
          </Pressable>
        )}
      </View>
      {/* Au repos, rien sous le champ. Un lien reconnu : la vidéo, ce que le site en montrera, et le bouton ; sinon, ce qui
          ne va pas, sans bouton éteint. */}
      {filled ? <DetectionCard detection={detection} /> : null}
      {Platform.OS === "web" && linkStep(link).kind === "video" ? <Text style={styles.hint}>{t.player.linkHintWeb}</Text> : null}
      {message ? <ErrorMessage style={styles.feedback}>{message}</ErrorMessage> : null}
      {detection.kind === "supported" ? (
        // Charte d'homogénéité (R9, R25, 16 décembre 2026) : le bouton principal commun ; occupé, la roue à la place du
        // libellé (même largeur), « Préparation… » dit à VoiceOver.
        <Button
          label={t.player.open}
          onPress={handleContinue}
          loading={busy}
          accessibilityLabel={busy ? t.spotter.preparing : t.player.open}
          fullWidth
          style={styles.primary}
        />
      ) : null}
    </>
  );
}

/** Taille du texte du champ : 16 partout, comme le champ commun (en dessous, Safari agrandit la page au toucher). */
const INPUT_FONT_SIZE = font.button;

const styles = themedStyles(() => ({
  hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: size.field,
    borderRadius: radius.field,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
    borderWidth: 1,
    borderColor: color.plinthe,
    // Le retrait du champ commun : « Coller » suffit à dire que c'est un lien, sans le dessin du maillon.
    paddingLeft: space.page - 1,
    // « Coller » (44) est concentrique au champ (52) : 4 partout, bord compris.
    paddingRight: 3,
    gap: space.sm,
    marginTop: space.md,
  },
  fieldFocused: { borderWidth: 1, borderColor: color.encre },
  input: { flex: 1, minWidth: 0, fontSize: INPUT_FONT_SIZE, color: color.encre, paddingVertical: 12, outlineStyle: "solid", outlineWidth: 0 },
  clearButton: { minWidth: 32, minHeight: 44, alignItems: "center", justifyContent: "center" },
  // Une capsule noire de 44, dans le champ de 52.
  pasteButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: size.touchTarget,
    paddingHorizontal: space.page,
    borderRadius: radius.button,
    borderCurve: "continuous",
    backgroundColor: color.encre,
  },
  // Un lien est là : le seul bouton noir devient « Ouvrir la vidéo » ; « Coller » reste, clair.
  pasteQuiet: { backgroundColor: color.porcelaine },
  pasteLabelQuiet: { color: color.encre },
  // Le bouton d'Apple : taille fixe obligatoire ; 44 de haut (la cible), assez large pour l'icône et « Coller ».
  applePasteButton: { width: 112, height: 44 },
  pasteLabel: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.blanc },
  detected: { flexDirection: "row", alignItems: "center", gap: space.xs, marginTop: space.sm },
  detectedLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  feedback: { fontSize: font.caption, marginTop: space.sm, lineHeight: lineHeight.caption },
  primary: { marginTop: space.cell },
}));
