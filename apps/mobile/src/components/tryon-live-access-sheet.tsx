import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { Sheet } from "@/components/sheet";
import { TextSheet, type TextSheetSection } from "@/components/text-sheet";
import { getActiveLocale, t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { tryonLiveText } from "@/i18n/tryon-live";
import { TRYON_LIVE_CONSENT_TEXT_VERSION } from "@/i18n/tryon-live-fr";
import { OnNight } from "@/lib/on-night";
import { asOneWord, buttonLabelMaxScale, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { acceptLiveConsent } from "@/lib/tryon-live-api";
import { liveFailureOf, liveFailureView, liveNeedsStatus } from "@/lib/tryon-live-flow";
import { applyLiveConsent, liveConsent } from "@/lib/tryon-modes";
import { refreshTryonStatus, tryonStatus } from "@/lib/tryon-status";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// L'accord de la vidéo et du miroir (croquis « accord », validé par le fondateur le 30 décembre 2026) : la même feuille que
// pour la photo (components/tryon-access-sheet.tsx), un autre texte, parce que c'est un autre prestataire : Decart, aux
// États-Unis. Demandé une seule fois pour les deux, la première fois qu'on se filme ou qu'on allume le miroir, et « cette
// personne, c'est vous » y est dit. Il se retire dans Réglages.

function details(): TextSheetSection[] {
  const { consent } = tryonLiveText;
  return [
    { title: consent.sentTitle, text: [consent.sentVideo, consent.sentMirror, consent.sentNever] },
    { title: consent.keptTitle, text: [consent.kept, consent.usage] },
    { title: consent.rulesTitle, text: consent.rules },
    { title: tryonText.settings.title, text: consent.withdraw },
  ];
}

export function TryonLiveAccessSheet({
  visible,
  acceptLabel = tryonText.first.accept,
  onClose,
  onDismiss,
  onGranted,
}: {
  visible: boolean;
  /** « Accepter et filmer », « Accepter et allumer » ; dans Réglages, « Accepter et continuer ». */
  acceptLabel?: string;
  onClose: () => void;
  onDismiss: () => void;
  onGranted: () => void;
}) {
  const status = useTryonStatus();
  const { width } = useWindowDimensions();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  // Double appui avant le nouveau rendu : une seule demande part.
  const acting = useRef(false);
  const open = useRef(visible);
  const consent = liveConsent(status);

  useEffect(() => {
    open.current = visible;
    if (visible) return;
    setProblem(null);
    setMore(false);
  }, [visible]);

  // Déjà donné ailleurs (un autre iPhone) : l'état relu le dit, la suite s'ouvre.
  const given = consent !== null && !consent.required;
  useEffect(() => {
    if (visible && given && !acting.current) onGranted();
  }, [visible, given]);

  async function accept() {
    if (acting.current) return;
    acting.current = true;
    setProblem(null);
    setBusy(true);
    try {
      applyLiveConsent(await acceptLiveConsent(TRYON_LIVE_CONSENT_TEXT_VERSION));
      if (open.current) onGranted();
    } catch (error) {
      const failure = liveFailureOf(error);
      if (!failure) return;
      // Texte changé, fonction coupée : le statut relu dit quoi montrer.
      if (failure.kind === "server" && liveNeedsStatus(failure)) await refreshTryonStatus().catch(() => null);
      if (!open.current) return;
      setProblem(failure.kind === "server" ? liveFailureView("video", failure, tryonStatus(), null, getActiveLocale()).message : failure.kind === "offline" ? tryonText.fallback.offline : tryonText.fallback.generic);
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
  const title = plain ? plain.title : texts.title;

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
        nested={<TextSheet visible={more} onClose={() => setMore(false)} title={tryonLiveText.settings.title} sections={details()} />}
        footer={
          plain ? null : (
            <View style={styles.foot}>
              <Button label={acceptLabel} onPress={() => void accept()} loading={busy} fullWidth maxFontSizeMultiplier={buttonLabelMaxScale(acceptLabel, contentWidth(width))} testID="accepter-video-miroir" />
              <Button variant="tertiary" label={tryonText.first.later} onPress={onClose} disabled={busy} fullWidth testID="plus-tard-video-miroir" />
            </View>
          )
        }
      >
        <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, plain ? styles.contentAlone : null]} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(title, font.title, contentWidth(width), "serif")}>
            {title}
          </Text>
          {plain ? (
            <Text style={styles.text}>{plain.body}</Text>
          ) : (
            <>
              <Text style={styles.text}>{texts.body}</Text>
              <Text style={styles.text}>{texts.promise}</Text>
              <Pressable onPress={() => setMore(true)} accessibilityRole="button" accessibilityLabel={`${texts.choice} ${t.common.learnMore}`} style={withPressed(styles.more)} testID="en-savoir-plus-video-miroir">
                <Text style={styles.note}>
                  {texts.choice} <Text style={styles.moreWord}>{asOneWord(t.common.learnMore)}</Text>
                </Text>
              </Pressable>
              {problem ? <ErrorMessage style={styles.error}>{problem}</ErrorMessage> : null}
            </>
          )}
        </ScrollView>
      </Sheet>
    </OnNight.Provider>
  );
}

const styles = themedStyles(() => ({
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", maxHeight: "92%" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.page, gap: space.cell },
  contentAlone: { paddingBottom: space.lg },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  more: { minHeight: size.touchTarget, justifyContent: "center" },
  moreWord: { color: color.encre },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption },
  foot: { gap: space.xs },
}));
