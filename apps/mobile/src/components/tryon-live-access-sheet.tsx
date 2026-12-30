import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { Button } from "@/components/button";
import { CheckboxRow } from "@/components/checkbox-row";
import { ErrorMessage } from "@/components/error-message";
import { Sheet, SheetScroll } from "@/components/sheet";
import { TextSheet, type TextSheetSection } from "@/components/text-sheet";
import { getActiveLocale, t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { tryonLiveText } from "@/i18n/tryon-live";
import { TRYON_LIVE_CONSENT_TEXT_VERSION } from "@/i18n/tryon-live-fr";
import { OnNight } from "@/lib/on-night";
import { ACCESSIBILITY_TEXT_SCALE_FROM, asOneWord, buttonLabelMaxScale, buttonPairMaxScale, buttonRowStacked, contentWidth, fitsOnOneLine, wordSafeMaxScale } from "@/lib/text-fit";
import { acceptLiveConsent } from "@/lib/tryon-live-api";
import { liveFailureOf, liveFailureView, liveNeedsStatus } from "@/lib/tryon-live-flow";
import { applyLiveConsent, liveConsent, type NewCabinMode } from "@/lib/tryon-modes";
import { refreshTryonStatus, tryonStatus } from "@/lib/tryon-status";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// L'accord de la vidéo, ou du miroir (croquis « accord » du 30 décembre 2026, puis le texte de l'avocat le même jour) : ce qui
// part chez Decart et ce que Decart peut en faire. Un accord par mode, demandé la première fois qu'on se filme ou qu'on allume
// le miroir, et retiré dans Réglages.
// - La case n'est jamais cochée d'avance, et rien ne s'accepte sans elle.
// - Deux réponses de la même taille et du même style (comme « Vos achats vous rapportent », components/reward-question.tsx) :
//   refuser ouvre la photo et ne ferme rien d'autre.

function details(mode: NewCabinMode): TextSheetSection[] {
  const { consent } = tryonLiveText;
  return [
    { title: consent.whatTitle, text: [consent[mode].what, consent.never] },
    { title: consent.keptTitle, text: [consent.keptByDecart, consent[mode].kept, consent.usage] },
    { title: consent.rulesTitle, text: consent.rules },
    { title: tryonText.settings.title, text: consent.withdraw },
  ];
}

export function TryonLiveAccessSheet({
  mode,
  visible,
  acceptLabel = tryonText.first.accept,
  onClose,
  onPhoto,
  onDismiss,
  onGranted,
}: {
  mode: NewCabinMode;
  visible: boolean;
  /** « Accepter et filmer », « Accepter et allumer » ; dans Réglages, « Accepter et continuer ». */
  acceptLabel?: string;
  onClose: () => void;
  /** « Essayer en photo », dans la cabine. Absent (Réglages) : « Pas maintenant », qui ferme. */
  onPhoto?: () => void;
  onDismiss: () => void;
  onGranted: () => void;
}) {
  const status = useTryonStatus();
  const { width, fontScale } = useWindowDimensions();
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  // Double appui avant le nouveau rendu : une seule demande part.
  const acting = useRef(false);
  const open = useRef(visible);
  const consent = liveConsent(status, mode);

  useEffect(() => {
    open.current = visible;
    if (visible) return;
    setAgreed(false);
    setProblem(null);
    setMore(false);
  }, [visible]);

  // Déjà donné ailleurs (un autre iPhone) : l'état relu le dit, la suite s'ouvre.
  const given = consent !== null && !consent.required;
  useEffect(() => {
    if (visible && given && !acting.current) onGranted();
  }, [visible, given]);

  async function accept() {
    if (acting.current || !agreed) return;
    acting.current = true;
    setProblem(null);
    setBusy(true);
    try {
      applyLiveConsent(mode, await acceptLiveConsent(mode, TRYON_LIVE_CONSENT_TEXT_VERSION));
      if (open.current) onGranted();
    } catch (error) {
      const failure = liveFailureOf(error);
      if (!failure) return;
      // Texte changé, fonction coupée : le statut relu dit quoi montrer.
      if (failure.kind === "server" && liveNeedsStatus(failure)) await refreshTryonStatus().catch(() => null);
      if (!open.current) return;
      setProblem(failure.kind === "server" ? liveFailureView(mode, failure, tryonStatus(), null, getActiveLocale()).message : failure.kind === "offline" ? tryonText.fallback.offline : tryonText.fallback.generic);
    } finally {
      acting.current = false;
      setBusy(false);
    }
  }

  const plain =
    consent === null ? { title: tryonText.sheet.title, body: tryonText.sheet.unavailable }
    : consent.required && consent.version !== TRYON_LIVE_CONSENT_TEXT_VERSION ? { title: tryonText.first.updateTitle, body: tryonText.first.updateBody }
    : null;
  const texts = tryonLiveText.consent;
  const title = plain ? plain.title : texts[mode].title;
  const room = contentWidth(width);
  const refuse = onPhoto ? { label: texts.photo, act: onPhoto, testID: "essayer-en-photo" } : { label: tryonText.first.later, act: onClose, testID: "plus-tard-video-miroir" };
  const labels = [refuse.label, acceptLabel];
  const half = (room - space.cell) / 2;
  // Côte à côte seulement si chacun tient sur une ligne : l'une sous l'autre, elles gardent la même taille.
  const stacked = buttonRowStacked(labels.map((label) => ({ label })), room, fontScale, space.cell) || labels.some((label) => !fitsOnOneLine(label, font.button, fontScale, half - 2 * space.md));
  const labelCap = stacked ? Math.min(...labels.map((label) => buttonLabelMaxScale(label, room))) : buttonPairMaxScale(labels, room, "regular", space.cell);
  const each = stacked ? null : styles.half;
  // Au très grand texte, les réponses suivent ce qu'on accepte et défilent avec lui : le bas en prendrait la place.
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const buttons = (
    <View style={stacked ? styles.stack : styles.row}>
      <Button variant="secondary" plain label={refuse.label} onPress={refuse.act} disabled={busy} maxFontSizeMultiplier={labelCap} style={each} testID={refuse.testID} />
      <Button variant="secondary" plain label={acceptLabel} onPress={() => void accept()} disabled={!agreed} accessibilityHint={agreed ? undefined : texts.tickFirst} loading={busy} maxFontSizeMultiplier={labelCap} style={each} testID="accepter-video-miroir" />
    </View>
  );

  return (
    // Posée sur la cabine, toujours noire, la feuille garde le thème du téléphone, comme toutes les autres.
    <OnNight.Provider value={false}>
      <Sheet
        visible={visible}
        onClose={onClose}
        onDismiss={onDismiss}
        dismissible={!busy}
        style={styles.sheet}
        testID="feuille-accord-video-miroir"
        nested={<TextSheet visible={more} onClose={() => setMore(false)} title={tryonLiveText.modes[mode]} sections={details(mode)} />}
        footer={plain || large ? undefined : buttons}
      >
        <SheetScroll contentStyle={[styles.content, plain || large ? styles.contentAlone : null]}>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(title, font.title, room, "serif")}>
            {title}
          </Text>
          {plain ? (
            <Text style={styles.text}>{plain.body}</Text>
          ) : (
            <>
              <Text style={styles.main}>{texts[mode].sent}</Text>
              <Text style={styles.main}>{texts.training}</Text>
              <Pressable onPress={() => setMore(true)} accessibilityRole="button" accessibilityLabel={`${texts[mode].stop} ${t.common.learnMore}`} style={withPressed(styles.more)} testID="en-savoir-plus-video-miroir">
                <Text style={styles.text}>
                  {texts[mode].stop} <Text style={styles.moreWord}>{asOneWord(t.common.learnMore)}</Text>
                </Text>
              </Pressable>
              <Text style={styles.text}>{texts.avoid}</Text>
              <CheckboxRow label={texts.agree} checked={agreed} onToggle={() => setAgreed((was) => !was)} />
              {problem ? <ErrorMessage style={styles.error}>{problem}</ErrorMessage> : null}
              {large ? buttons : null}
            </>
          )}
        </SheetScroll>
      </Sheet>
    </OnNight.Provider>
  );
}

const styles = themedStyles(() => ({
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", maxHeight: "92%" },
  content: { paddingHorizontal: space.page, gap: space.cell },
  contentAlone: { paddingBottom: space.lg },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  // Ce qui part et ce que Decart peut en faire : à l'encre, comme un texte à lire ; le reste, en acier.
  main: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  more: { minHeight: size.touchTarget, justifyContent: "center" },
  moreWord: { color: color.encre },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption },
  row: { flexDirection: "row", gap: space.cell },
  stack: { gap: space.sm },
  half: { flex: 1 },
}));
