import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { SUBSCRIPTION_MINIMUM_AGE } from "@monapp/shared-types";
import { BirthDateField } from "@/components/birth-date-field";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { Sheet } from "@/components/sheet";
import { t } from "@/i18n";
import { formulesText } from "@/i18n/formules";
import { tryonText } from "@/i18n/tryon";
import { ApiError } from "@/lib/api-error";
import { isoBirthDate } from "@/lib/birth-date-field";
import { refreshMembership } from "@/lib/membership";
import { sendSubscriptionAge } from "@/lib/membership-api";
import { buttonLabelMaxScale, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { birthDateIssueMessage, parisDay } from "@/lib/tryon-flow";
import { checkBirthDate } from "@/lib/tryon-read";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Avant un premier abonnement (décision du fondateur, 30 décembre 2026 : 18 ans partout) : la date de naissance, avec le champ et les
// mots du premier essayage. Demandée une seule fois, et jamais à qui l'a déjà donnée pour l'essayage. Le serveur ne garde que
// « majeur » ou « mineur ». `onAnswer(true)` : l'achat continue, une fois la feuille partie.

export function SubscriptionAgeSheet({ visible, onClose, onAnswer }: { visible: boolean; onClose: () => void; onAnswer: (adult: boolean) => void }) {
  const { width } = useWindowDimensions();
  const [birth, setBirth] = useState("");
  const [problem, setProblem] = useState<{ field: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [minor, setMinor] = useState(false);
  const acting = useRef(false);
  const adult = useRef(false);
  const field = useRef<TextInput>(null);
  const text = formulesText.age;

  useEffect(() => {
    if (!visible) return;
    adult.current = false;
    setBirth("");
    setProblem(null);
    setMinor(false);
  }, [visible]);

  async function submit() {
    if (acting.current) return;
    const birthDate = isoBirthDate(birth);
    const issue = checkBirthDate(birthDate, parisDay(new Date()));
    setProblem(issue ? { field: true, message: birthDateIssueMessage(issue) } : null);
    if (issue) return field.current?.focus();
    acting.current = true;
    setBusy(true);
    try {
      // Déjà donnée ailleurs (l'essayage, un autre iPhone) : la formule relue dit la réponse d'alors.
      const answer = await sendSubscriptionAge(birthDate).catch(async (error: unknown) => {
        if (error instanceof ApiError && error.status === 409) return (await refreshMembership())?.subscriptionAge ?? "unknown";
        throw error;
      });
      if (answer === "minor") return setMinor(true);
      if (answer === "unknown") return setProblem({ field: false, message: t.common.genericError });
      adult.current = true;
      onClose();
    } catch (error) {
      setProblem({ field: false, message: error instanceof ApiError ? error.message : t.common.genericError });
    } finally {
      acting.current = false;
      setBusy(false);
    }
  }

  const title = minor ? tryonText.minor.title : tryonText.age.title;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismiss={() => onAnswer(adult.current)}
      dismissible={!busy}
      avoidKeyboard
      style={styles.sheet}
      testID="feuille-age-abonnement"
      footer={
        minor ? null : (
          <View style={styles.foot}>
            <Button label={text.submit} onPress={() => void submit()} loading={busy} fullWidth maxFontSizeMultiplier={buttonLabelMaxScale(text.submit, contentWidth(width))} testID="valider-age-abonnement" />
            <Button variant="tertiary" label={tryonText.first.later} onPress={onClose} disabled={busy} fullWidth testID="plus-tard-age-abonnement" />
          </View>
        )
      }
    >
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, minor ? styles.contentAlone : null]} alwaysBounceVertical={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(title, font.title, contentWidth(width), "serif")}>
          {title}
        </Text>
        <Text style={styles.text}>{text.body(SUBSCRIPTION_MINIMUM_AGE)}</Text>
        {minor ? null : (
          <>
            <BirthDateField
              value={birth}
              onChange={(next) => {
                setProblem(null);
                setBirth(next);
              }}
              problem={problem?.field ? problem.message : null}
              editable={!busy}
              inputRef={field}
            />
            <Text style={styles.note}>
              {text.note} {tryonText.first.birthFinal}
            </Text>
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
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption },
  foot: { gap: space.xs },
}));
