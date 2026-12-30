import { useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { CounterRow } from "@/components/formula-counter";
import { ExternalLinkIcon } from "@/components/icons";
import { LoadFailure } from "@/components/load-failure";
import { AppRefreshControl, FirstLoadPlaceholder } from "@/components/refresh-control";
import { SafeAreaView } from "@/components/safe-area";
import { PushedHeader, ScreenTitle, useScrolledUnder } from "@/components/screen-header";
import { SettingsGroup, SettingsLine, SettingsRow } from "@/components/settings-rows";
import { getActiveLocale } from "@/i18n";
import { formulesText } from "@/i18n/formules";
import { formatDayMonth } from "@/lib/format";
import { counterLines, dropSentence, fairUseSearches, firstChoice, hasSubscription, outcomeNotice, periodSentence, type OutcomeNotice } from "@/lib/formulas";
import { rewardPromise } from "@/lib/rewards";
import { manageSubscription, restorePurchases } from "@/lib/store-purchase";
import { asOneWord, contentWidth, settingsNoteMaxScale, settingsRowTitleMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { useToast } from "@/lib/toast-context";
import { useFreshMembership } from "@/lib/use-fresh-membership";
import { useRewards } from "@/lib/use-rewards";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Ma formule », « Mon abonnement » pour un abonné (croquis « compte » et « abonnement » validés par le fondateur le
// 30 décembre 2026) : ce qui reste, et le jour où tout repart. Les nombres et la date viennent du serveur ; « Voir les formules »
// et « Changer de formule » ne se montrent que si une formule peut se prendre ici (lib/formulas-for-sale.ts, firstChoice) ;
// « Restaurer mes achats » si elles sont en vente, pour qui a déjà payé et ne retrouve pas sa formule.
export default function MyFormulaScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { scrolled, scrollProps } = useScrolledUnder();
  const { showToast } = useToast();
  const { status, forSale, asked, waiting, refresh } = useFreshMembership();
  const { mine, fullNames, names, offers, outcome: said } = formulesText;
  // Une formule offerte n'est pas un abonnement : rien à gérer ni à résilier chez Apple.
  const subscribed = status !== null && hasSubscription(status);
  const canChoose = forSale && status !== null && firstChoice(status) !== null;
  const [restored, setRestored] = useState<OutcomeNotice | null>(null);

  const locale = getActiveLocale();
  const lines = status ? counterLines(status, mine, (n) => n.toLocaleString(locale)) : [];
  // « 14 janvier » ne se coupe pas en fin de ligne.
  const day = status ? asOneWord(formatDayMonth(status.resetsOn, locale)) : "";
  const period = status ? periodSentence(status, day, mine, names) : "";
  const drops = status ? dropSentence(status, day, mine) : null;
  const fairUse = status ? fairUseSearches(status) : null;
  const gain = rewardPromise(status, useRewards());
  // Des recherches en plus ne disent rien à un abonné : elles sont déjà illimitées.
  const gained = gain ? { searches: gain.unlimited ? 0 : gain.searches, photos: gain.photos } : null;
  const notes = [fairUse === null ? null : offers.fairUse(fairUse, day), gained && gained.searches + gained.photos > 0 ? mine.bonus(gained.searches, gained.photos) : null].filter((note): note is string => note !== null);

  async function manage() {
    await manageSubscription();
    await refresh();
  }

  async function restore() {
    setRestored(null);
    const outcome = await restorePurchases();
    if (outcome.kind !== "active") return setRestored(outcomeNotice(outcome, said, "restore"));
    if (outcome.formula === "gratuit") return setRestored({ text: said.ended, failed: false, manage: false });
    showToast(said.active(names[outcome.formula]));
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} title={subscribed ? mine.subscribed : mine.free} scrolled={scrolled} ground="groups" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
        refreshControl={<AppRefreshControl onRefresh={refresh} />}
        {...scrollProps}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {status === null ? (
          asked ? (
            <LoadFailure message={mine.unread} onRetry={() => void refresh()} />
          ) : (
            <FirstLoadPlaceholder />
          )
        ) : (
          <>
            <View style={styles.head}>
              <ScreenTitle>{fullNames[status.formula]}</ScreenTitle>
              <Text style={styles.sentence} maxFontSizeMultiplier={wordSafeMaxScale(period, font.secondary, contentWidth(width))}>
                {period}
              </Text>
              {drops ? <Text style={styles.waiting}>{drops}</Text> : null}
              {waiting ? (
                <Text style={styles.waiting} accessibilityLiveRegion="polite">
                  {mine.kept}
                </Text>
              ) : null}
            </View>
            {lines.length > 0 ? (
              <SettingsGroup label={mine.left}>
                {lines.map((line) => (
                  <CounterRow key={line.key} line={line} />
                ))}
              </SettingsGroup>
            ) : null}
            {notes.map((note) => (
              <Text key={note} style={styles.note} maxFontSizeMultiplier={settingsNoteMaxScale(width, note)}>
                {note}
              </Text>
            ))}
            {subscribed ? (
              <SettingsGroup>
                {canChoose ? <SettingsRow title={mine.change} onPress={() => router.push("/formules")} testID="changer-de-formule" /> : null}
                <SettingsLine>
                  <Pressable
                    {...listRowPress}
                    onPress={() => void manage()}
                    accessibilityRole="button"
                    accessibilityLabel={mine.manage}
                    accessibilityHint={mine.manageHint}
                    testID="gerer-abonnement"
                    style={({ pressed }) => [styles.manage, pressed ? pressedStyle : null]}
                  >
                    <Text style={styles.manageLabel} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, mine.manage, LEAVE_ICON + space.sm)}>
                      {mine.manage}
                    </Text>
                    <ExternalLinkIcon size={LEAVE_ICON} tint={color.acier} />
                  </Pressable>
                </SettingsLine>
              </SettingsGroup>
            ) : canChoose ? (
              <Button label={mine.see} onPress={() => router.push("/formules")} fullWidth style={styles.see} testID="voir-les-formules" />
            ) : null}
            {forSale ? <Button variant="tertiary" label={offers.restoreLabel} onPress={restore} fullWidth style={styles.restore} testID="restaurer-mes-achats" /> : null}
            {restored ? (
              <ErrorMessage tone={restored.failed ? "error" : "plain"} style={styles.restored}>
                {restored.text}
              </ErrorMessage>
            ) : null}
            {restored?.manage && !subscribed ? <Button variant="tertiary" label={mine.manage} accessibilityHint={mine.manageHint} onPress={() => void manage()} fullWidth testID="gerer-chez-apple" /> : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Le carré fléché : la feuille d'Apple, hors de l'app. */
const LEAVE_ICON = 18;

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.fondGroupes },
  content: { paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  head: { paddingTop: space.cell, gap: space.xs },
  sentence: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  waiting: { marginTop: space.xs, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  note: { paddingHorizontal: space.md, paddingTop: space.sm, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  see: { marginTop: space.lg },
  restore: { marginTop: space.sm },
  restored: { paddingHorizontal: space.md, marginTop: space.xs, fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center" },
  manage: { minHeight: size.settingsRow, paddingHorizontal: space.md, flexDirection: "row", alignItems: "center", gap: space.sm },
  manageLabel: { flex: 1, paddingVertical: space.sm, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
}));
