import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Platform, Text, View, useWindowDimensions } from "react-native";
import { Button } from "@/components/button";
import { Sheet, SheetScroll, useSheetContent } from "@/components/sheet";
import { t } from "@/i18n";
import { moveAccessibilityFocus } from "@/lib/accessibility";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { QUESTION_SHOWN_TIMEOUT_MS, chooseRewards, endRewardQuestion, mountRewardHost, onRewardQuestion, rewardQuestion, rewardText, rewardedLink, type RewardQuestion } from "@/lib/rewards";
import { ACCESSIBILITY_TEXT_SCALE_FROM, SHEET_TITLE_MAX_SCALE, asOneWord, buttonPairMaxScale, buttonLabelMaxScale, buttonRowStacked, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Ouvrir avec un lien affilié » (texte et boutons de l'avocat, 30 décembre 2026) : devant une boutique partenaire, avant de
// l'ouvrir. Tout est écrit d'emblée, réseau, référence et cookie compris : rien n'attend derrière un « En savoir plus ». Les
// deux réponses ont la même taille et le même style, et ouvrent toutes les deux la boutique ; tirer la feuille vers le bas
// aussi (c'est un refus). Quand la poser : lib/rewards.ts.
// Sur iPhone, une fenêtre ne s'ouvre que depuis celle du dessus : chaque feuille ou cabine d'où une boutique s'ouvre porte
// donc sa place (`RewardQuestionHost`), en plus de celle de toute l'app (app/(app)/_layout.tsx).

export function RewardQuestionHost() {
  const [me] = useState(() => ({}));
  useEffect(() => mountRewardHost(me), [me]);
  const asked = useSyncExternalStore(onRewardQuestion, rewardQuestion, rewardQuestion);
  const mine = asked?.host === me ? asked : null;
  // Gardée le temps que la feuille redescende.
  const question = useSheetContent(mine);
  return question ? <Question question={question} visible={mine !== null} /> : null;
}

function Question({ question, visible }: { question: RewardQuestion; visible: boolean }) {
  const { width, fontScale } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [next] = useState(() => afterSheetClose(Platform.OS !== "ios"));
  // La question déjà répondue : la boutique ne s'ouvre qu'une fois (double toucher, tirer la feuille après un bouton).
  const answered = useRef<RewardQuestion | null>(null);
  const missing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const title = useRef<Text>(null);

  function first(): boolean {
    if (answered.current === question) return false;
    answered.current = question;
    return true;
  }

  // iPhone : Safari s'ouvre une fois la feuille partie, sinon elle l'emporterait en se fermant. Site : tout de suite, dans
  // le geste même.
  function leaveFor(url: string) {
    next.schedule(() => question.open(url));
    endRewardQuestion(question);
  }

  function openWithout() {
    if (!first()) return;
    leaveFor(question.url);
    // Pas enregistré (hors ligne) : la question reviendra à une prochaine ouverture de l'app.
    chooseRewards(false).catch(() => {});
  }

  async function activate() {
    if (!first()) return;
    // Le site n'attend rien : le navigateur ne laisse ouvrir la boutique que dans le geste. Les liens suivants compteront.
    if (Platform.OS === "web") {
      leaveFor(question.url);
      chooseRewards(true).catch(() => {});
      return;
    }
    setBusy(true);
    leaveFor(await rewardedLink(question.url, question.matchId));
    setBusy(false);
  }

  useEffect(() => {
    if (!visible) return;
    // La fenêtre n'est jamais venue : la boutique s'ouvre, sans rien enregistrer (personne n'a répondu).
    if (Platform.OS === "ios") missing.current = setTimeout(() => first() && leaveFor(question.url), QUESTION_SHOWN_TIMEOUT_MS);
    return () => {
      clearTimeout(missing.current);
      // L'écran est parti sans réponse (déconnexion) : rien ne s'ouvre.
      if (!first()) return;
      question.cancel();
      endRewardQuestion(question);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, question]);

  const text = t.rewards;
  const body = [text.link(question.network), text.commission, text.purchase, ...(question.gain ? [text.reward(rewardText(question.gain, text.gain))] : [])];
  const row = contentWidth(width);
  const labels = [text.without, text.activate];
  // Chacune sur une seule ligne : côte à côte quand les deux y tiennent, sinon l'une sous l'autre, toute la largeur.
  const stacked = buttonRowStacked(labels.map((label) => ({ label: asOneWord(label) })), row, fontScale, space.cell);
  const labelCap = stacked ? Math.min(...labels.map((label) => buttonLabelMaxScale(label, row))) : buttonPairMaxScale(labels, row, "regular", space.cell);
  const each = stacked ? null : styles.half;
  // Sous les boutons ; au très grand texte, tout suit ce qu'on accepte et défile avec lui : le bas en prendrait la place.
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const reversible = <Text style={large ? styles.text : styles.note}>{text.reversible}</Text>;
  const buttons = (
    <View style={stacked ? styles.stack : styles.row}>
      <Button variant="secondary" plain label={text.without} onPress={openWithout} disabled={busy} maxFontSizeMultiplier={labelCap} style={each} testID="ouvrir-sans-recompense" />
      <Button variant="secondary" plain label={text.activate} onPress={activate} loading={busy} maxFontSizeMultiplier={labelCap} style={each} testID="activer-recompenses" />
    </View>
  );
  return (
    <Sheet
      visible={visible}
      onClose={openWithout}
      // La réponse part au moment du geste : sur le site, c'est lui qui permet d'ouvrir la boutique.
      closeViaVisible
      onShow={() => {
        clearTimeout(missing.current);
        moveAccessibilityFocus(title);
      }}
      onDismiss={next.flush}
      dismissible={!busy}
      closeLabel={text.without}
      style={styles.sheet}
      testID="feuille-recompenses"
      footer={
        large ? undefined : (
          <View style={styles.foot}>
            {buttons}
            {reversible}
          </View>
        )
      }
    >
      <SheetScroll contentStyle={[styles.content, large ? styles.contentWithButtons : null]}>
        <Text ref={title} style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={Math.min(SHEET_TITLE_MAX_SCALE, wordSafeMaxScale(text.title, font.title, row, "serif"))}>
          {text.title}
        </Text>
        {body.map((paragraph) => (
          <Text key={paragraph} style={styles.text} maxFontSizeMultiplier={wordSafeMaxScale(paragraph, font.secondary, row)}>
            {paragraph}
          </Text>
        ))}
        {large ? reversible : null}
        {large ? buttons : null}
      </SheetScroll>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", maxHeight: "92%" },
  content: { paddingHorizontal: space.page, gap: space.cell },
  contentWithButtons: { paddingBottom: space.md },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  foot: { gap: space.cell },
  row: { flexDirection: "row", gap: space.cell },
  stack: { gap: space.sm },
  half: { flex: 1 },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
}));
