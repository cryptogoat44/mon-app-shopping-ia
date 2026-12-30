import { useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { Sheet } from "@/components/sheet";
import { TextSheet, type TextSheetSection } from "@/components/text-sheet";
import { getActiveLocale, t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { TRYON_CONSENT_TEXT_VERSION } from "@/i18n/tryon-fr";
import { isoBirthDate, typeBirthDate } from "@/lib/birth-date-field";
import { asOneWord, buttonLabelMaxScale, contentWidth, lineValueStacked, wordSafeMaxScale } from "@/lib/text-fit";
import { acceptTryonConsent, submitBirthDate } from "@/lib/tryon-api";
import { birthDateIssueMessage, failureNeedsStatus, failureOf, failureView, parisDay, stepForStatus } from "@/lib/tryon-flow";
import { checkBirthDate } from "@/lib/tryon-read";
import { refreshTryonStatus, tryonStatus, updateTryonStatus } from "@/lib/tryon-status";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { withPressed } from "@/theme/pressed";
import { color, font, getActiveScheme, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le premier essayage (croquis « accord », validé par le fondateur le 30 décembre 2026 : « Une seule feuille, une seule
// fois ») : ce qui part et ce qui ne reste pas, la date de naissance, un seul bouton. Il envoie la date puis l'accord, dans
// l'ordre du serveur : la porte d'âge, puis le consentement dans la version des textes d'ici. La même feuille dit qu'il est
// réservé aux adultes, qu'un nouveau texte demande une mise à jour, ou qu'il n'est pas disponible. Un accord retiré puis
// redonné : sans la date, déjà vue.

/** Ce que dit « En savoir plus » : les textes du site, plus la photo gardée sur l'iPhone. */
function details(): TextSheetSection[] {
  const { consent, own, age } = tryonText;
  return [
    { title: consent.sentTitle, text: consent.sent },
    { title: consent.keptTitle, text: [consent.kept, consent.training, consent.usage] },
    { title: own.keptTitle, text: own.kept },
    { title: consent.rulesTitle, text: consent.rules },
    { title: age.label, text: [age.intro, age.final] },
    { title: tryonText.settings.title, text: consent.withdraw },
  ];
}

export function TryonAccessSheet({ visible, onClose, onDismiss, onGranted }: { visible: boolean; onClose: () => void; onDismiss: () => void; onGranted: () => void }) {
  const status = useTryonStatus();
  const [birth, setBirth] = useState("");
  const [focused, setFocused] = useState(false);
  const [problem, setProblem] = useState<{ field: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  // Le nom à gauche et la date à droite ; l'un sous l'autre dès qu'ils ne tiennent plus sur la ligne.
  const stacked = lineValueStacked(contentWidth(width) - 2 * space.page, fontScale, tryonText.age.label, tryonText.first.birthPlaceholder, space.md);
  // Double appui avant le nouveau rendu : une seule demande part.
  const acting = useRef(false);
  const open = useRef(visible);
  const field = useRef<TextInput>(null);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    open.current = visible;
    if (visible) return;
    setBirth("");
    setProblem(null);
    setMore(false);
  }, [visible]);

  const access = stepForStatus(status).step;
  const outdated = status.enabled && status.ageGate !== "minor" && status.consent.required && status.consent.version !== TRYON_CONSENT_TEXT_VERSION;
  const asksBirth = access === "age";
  // L'état relu à l'ouverture dit que tout est déjà donné (sur le site, ou sur un autre iPhone) : la cabine s'ouvre.
  useEffect(() => {
    if (visible && access === "photo" && !acting.current) onGranted();
  }, [visible, access]);

  async function accept() {
    if (acting.current) return;
    const birthDate = isoBirthDate(birth);
    const issue = asksBirth ? checkBirthDate(birthDate, parisDay(new Date())) : null;
    setProblem(issue ? { field: true, message: birthDateIssueMessage(issue) } : null);
    if (issue) return field.current?.focus();
    acting.current = true;
    setBusy(true);
    try {
      if (asksBirth) {
        const ageGate = await submitBirthDate(birthDate);
        updateTryonStatus({ ageGate });
        if (ageGate === "minor") return;
      }
      updateTryonStatus({ consent: await acceptTryonConsent(TRYON_CONSENT_TEXT_VERSION) });
      if (open.current) onGranted();
    } catch (error) {
      const failure = failureOf(error);
      // Déjà répondu ailleurs (le site), texte changé, fonction coupée : le statut relu dit quoi montrer.
      const fresh = failureNeedsStatus(failure) ? await refreshTryonStatus().catch(() => null) : null;
      if (!open.current) return;
      const next = fresh ? stepForStatus(fresh).step : null;
      if (next === "photo") return onGranted();
      if (next === null || next === access) setProblem({ field: false, message: failureView(failure, tryonStatus(), getActiveLocale()).message });
    } finally {
      acting.current = false;
      setBusy(false);
    }
  }

  const plain =
    access === "unavailable" ? { title: tryonText.sheet.title, body: tryonText.sheet.unavailable }
    : access === "minor" ? tryonText.minor
    : outdated ? { title: tryonText.first.updateTitle, body: tryonText.first.updateBody }
    : null;
  const title = plain ? plain.title : tryonText.first.title;
  const heading = (
    <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(title, font.title, contentWidth(width), "serif")}>
      {title}
    </Text>
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      dismissible={!busy}
      avoidKeyboard
      style={styles.sheet}
      testID="feuille-accord-essayage"
      nested={<TextSheet visible={more} onClose={() => setMore(false)} title={tryonText.sheet.title} sections={details()} />}
      footer={
        plain ? null : (
          <View style={styles.foot}>
            <Button label={tryonText.first.accept} onPress={() => void accept()} loading={busy} fullWidth maxFontSizeMultiplier={buttonLabelMaxScale(tryonText.first.accept, contentWidth(width))} testID="accepter-essayage" />
            <Button variant="tertiary" label={tryonText.first.later} onPress={onClose} disabled={busy} fullWidth testID="plus-tard-essayage" />
          </View>
        )
      }
    >
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        contentContainerStyle={[styles.content, plain ? styles.contentAlone : null]}
        alwaysBounceVertical={false}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        // Le clavier vient de prendre sa place : la date reste en vue.
        onLayout={() => {
          if (focused) scroll.current?.scrollToEnd({ animated: true });
        }}
      >
        {heading}
        {plain ? (
          <Text style={styles.text}>{plain.body}</Text>
        ) : (
          <>
            <Text style={styles.text}>{tryonText.consent.body}</Text>
            <Text style={styles.text}>{tryonText.consent.promise}</Text>
            <Pressable
              onPress={() => {
                // Le clavier couvrirait l'explication (elle n'a pas de champ, elle se pose en bas).
                Keyboard.dismiss();
                setMore(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${tryonText.consent.choice} ${t.common.learnMore}`}
              style={withPressed(styles.more)}
              testID="en-savoir-plus-essayage"
            >
              <Text style={styles.note}>
                {tryonText.consent.choice} <Text style={styles.moreWord}>{asOneWord(t.common.learnMore)}</Text>
              </Text>
            </Pressable>
            {asksBirth ? (
              <>
                {/* Toute la capsule ouvre le clavier ; VoiceOver ne lit que le champ, sous son nom. */}
                <Pressable onPress={() => field.current?.focus()} accessible={false} style={[styles.field, stacked ? styles.fieldStacked : null, focused ? styles.fieldFocused : null, problem?.field ? styles.fieldInvalid : null]}>
                  <Text style={styles.label} accessible={false} accessibilityElementsHidden importantForAccessibility="no">
                    {tryonText.age.label}
                  </Text>
                  <TextInput
                    ref={field}
                    value={birth}
                    onChangeText={(typed) => {
                      setProblem(null);
                      setBirth((before) => typeBirthDate(before, typed));
                    }}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    editable={!busy}
                    placeholder={tryonText.first.birthPlaceholder}
                    placeholderTextColor={color.acier}
                    keyboardType="number-pad"
                    keyboardAppearance={getActiveScheme()}
                    textContentType="birthdate"
                    autoComplete="off"
                    accessibilityLabel={tryonText.age.label}
                    accessibilityHint={problem?.field ? problem.message : tryonText.first.birthPlaceholder}
                    style={[styles.input, stacked ? styles.inputStacked : null]}
                    testID="date-de-naissance"
                  />
                </Pressable>
                <Text style={styles.note}>
                  {tryonText.first.birthNote} {tryonText.first.birthFinal}
                </Text>
              </>
            ) : null}
            {problem ? <ErrorMessage style={styles.error}>{problem.message}</ErrorMessage> : null}
          </>
        )}
      </ScrollView>
    </Sheet>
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
  // Le champ commun (components/text-field.tsx), avec son nom dedans.
  field: {
    minHeight: size.field,
    borderRadius: radius.field,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: getActiveScheme() === "dark" ? color.poseBloc : color.plinthe,
    backgroundColor: getActiveScheme() === "dark" ? color.poseBloc : color.plinthe,
    paddingHorizontal: space.page - 1,
    flexDirection: "row",
    alignItems: "center",
    columnGap: space.md,
  },
  fieldStacked: { flexDirection: "column", alignItems: "stretch", paddingTop: space.cell, paddingBottom: space.xs },
  fieldFocused: { borderColor: color.encre },
  fieldInvalid: { borderColor: color.erreur },
  label: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  input: { flex: 1, minWidth: 0, minHeight: size.touchTarget, fontSize: font.button, color: color.encre, textAlign: "right", fontVariant: ["tabular-nums"], outlineStyle: "solid", outlineWidth: 0 },
  inputStacked: { flex: 0, textAlign: "left" },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption },
  foot: { gap: space.xs },
}));
