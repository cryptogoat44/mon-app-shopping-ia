import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Keyboard, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { Switch } from "@/components/switch";
import type { WishAlertState } from "@monapp/shared-types";
import { bellSwing } from "@/theme/motion";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { couleursInterrupteur } from "@/theme/accent";
import { withPressed } from "@/theme/pressed";
import { ACCESSIBILITY_TEXT_SCALE_FROM, asOneWord } from "@/lib/text-fit";
import { getActiveLocale, t } from "@/i18n";
import { updateWishAlert } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";
import { loadPushDecision, pushPermission, pushSupported, savePushDecision, syncPushDevice } from "@/lib/push";
import { alertsPushStep } from "@/lib/push-state";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import {
  activeKinds,
  alertKindLabel,
  bellLabel,
  bellOn,
  choiceChanged,
  choiceOf,
  currencySymbol,
  discountedTarget,
  initialTarget,
  isAlertsUnavailable,
  parseTargetPrice,
  pushNote,
  pushNoteText,
  switchTurnsOn,
  TARGET_DISCOUNTS,
  targetHint,
  targetPriceText,
  visibleAlertKinds,
  watchErrorMessage,
  watchRequest,
  type AlertChoice,
} from "@/lib/wish-alerts";
import { BellIcon } from "@/components/icons";
import { AlertBell } from "@/components/living-icons";
import { ACTION_ROW_ICON_SIZE, ActionCell } from "@/components/action-row";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { TextField } from "@/components/text-field";
import { TextSheet } from "@/components/text-sheet";
import { PushOfferPanel, usePushOfferAnswer } from "@/components/push-offer-sheet";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet } from "@/components/sheet";

// Lot 2 — alertes prix et stock : la cloche d'une envie (liste des Envies,
// collections, fiche) et sa feuille. Règles : lib/wish-alerts.ts.
// - « Baisse de prix » et « Retour en stock » ; « Épuisé » reste caché
//   (SOLD_OUT_ALERTS_VISIBLE) ;
// - la cloche qui allume l'interrupteur général (première cloche) passe
//   d'abord, sur l'iPhone, par l'explication des notifications (seconde
//   étape de la feuille, la même que pour les messages) ; quelle que soit la
//   réponse, l'alerte est enregistrée ;
// - notifications pas encore allumées sur le serveur : on le dit ; sur le
//   site, elles n'arrivent que sur l'app iPhone ;
// - un seul enregistrement à la fois : pendant qu'il part, l'explication des
//   notifications n'accepte plus de réponse (« Plus tard » défairait l'accord
//   que la personne vient de donner) et rien ne ferme la feuille ;
// - nouvelle version (0041) : sous « Baisse de prix », « Prévenez-moi si le
//   prix passe sous [ ] € », pré-rempli avec le seuil enregistré ou le
//   dernier prix vu (le serveur les dit) ; la personne peut le baisser ;
//   l'indication dit d'où vient le prix affiché (targetHint). Le champ
//   n'apparaît que si la devise du membre est connue (le serveur la déduit au
//   besoin du pays de la recherche) ; sinon, une indication le dit ;
// - le pavé numérique de l'iPhone se ferme (« OK » au-dessus des touches) et
//   ne cache jamais le champ ni « Enregistrer » (la feuille remonte au-dessus
//   du clavier).

/** La note de deux lignes : 44 pt sous le doigt. */
const EXPLAIN_HIT_SLOP = { top: 6, bottom: 6 };

/** La cloche d'une envie dans une grille : un rond au coin de la photo, comme dans l'app d'aujourd'hui (version 8, retour du
 * fondateur sur la version 7 : « j'ai l'impression qu'on ne peut plus gérer les alertes ») ; noir et la cloche pleine quand
 * une alerte est allumée, clair et en trait sinon. 44 pt sous le doigt. */
export function WishAlertBell({ title, state, onPress }: { title: string; state: WishAlertState | null; onPress: () => void }) {
  const on = bellOn(state);
  return (
    <Pressable
      onPress={onPress}
      style={withPressed(styles.bellZone)}
      accessibilityRole="button"
      accessibilityLabel={bellLabel(title, state)}
      accessibilityState={{ selected: on }}
      testID="cloche-envie"
    >
      <View style={[styles.bell, on ? styles.bellOn : null]}>
        <BellIcon size={17} tint={on ? color.surSigne : color.encre} strokeWidth={1.5} filled={on} />
      </View>
    </Pressable>
  );
}

/** La cloche sur la fiche d'une envie : une case de la rangée d'actions sous la pièce (charte d'homogénéité, règle
 * R7 ; croquis 10) : la cloche pleine et « Alerte activée » quand une alerte est allumée ; VoiceOver lit ce qui est
 * suivi.
 * Croquis 56 « Le petit message » (validé par le fondateur le 16 décembre 2026) : l'alerte coupée ici ne montre plus
 * de message (« Alerte désactivée », trop gros, trop long) : la case le dit elle-même, cloche barrée et « Alerte
 * coupée », tant que la fiche reste ouverte (une envie jamais suivie garde « Alerte »).
 * `covered` : une feuille est ouverte devant elle ; allumée de là, la cloche attend d'être vue pour balancer. */
export function WishAlertButton({ title, state, covered, onPress }: { title: string; state: WishAlertState | null; covered: boolean; onPress: () => void }) {
  const { on, ring } = useBellInSight(bellOn(state), covered);
  // Allumée puis coupée pendant que la fiche est ouverte : « coupée » (rallumée : « activée »).
  const [previous, setPrevious] = useState(on);
  const [cut, setCut] = useState(false);
  if (previous !== on) {
    setPrevious(on);
    setCut(!on);
  }
  return (
    <ActionCell
      icon={(tint) => <AlertBell on={on} ring={ring} size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} slashed={cut && !on} />}
      label={on ? t.wishAlerts.cellOn : cut ? t.wishAlerts.cellCut : t.wishAlerts.cellOff}
      onPress={onPress}
      selected={bellOn(state)}
      accessibilityLabel={bellLabel(title, state)}
      testID="cloche-fiche-envie"
    />
  );
}

/** L'état de la cloche tel qu'on le montre. Changé derrière une feuille : l'ancien reste, puis le nouveau vient quand la feuille
 * est descendue, et la cloche sonne si l'alerte s'allume (`ring`). Sinon (l'écran s'ouvre) : tout de suite, sans rien jouer. */
function useBellInSight(on: boolean, covered: boolean): { on: boolean; ring: number } {
  const [shown, setShown] = useState({ on, ring: 0, behind: covered });
  if (covered && !shown.behind) setShown({ ...shown, behind: true });
  else if (!shown.behind && shown.on !== on) setShown({ ...shown, on });
  useEffect(() => {
    if (covered || !shown.behind) return;
    const settled = setTimeout(() => setShown((was) => ({ on, ring: on && !was.on ? was.ring + 1 : was.ring, behind: false })), bellSwing.wait);
    return () => clearTimeout(settled);
  }, [covered, on, shown.behind]);
  return shown;
}

/** La feuille de la cloche. `onSaved` : la cloche enregistrée par le serveur. */
export function WishAlertSheet({
  wish,
  state,
  visible,
  onClose,
  onSaved,
}: {
  wish: { id: string; title: string } | null;
  state: WishAlertState | null;
  visible: boolean;
  onClose: () => void;
  onSaved: (state: WishAlertState) => void;
}) {
  const status = useWishAlertsStatus();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [choice, setChoice] = useState<AlertChoice>(() => choiceOf(state));
  const initial = useRef<AlertChoice>(choiceOf(state));
  const locale = getActiveLocale();
  const [targetText, setTargetText] = useState(() => targetPriceText(initialTarget(state), locale));
  const initialTargetText = useRef(targetPriceText(initialTarget(state), locale));
  const [step, setStep] = useState<"choose" | "push">("choose");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [explained, setExplained] = useState(false);
  const largeText = useWindowDimensions().fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  // Un seul envoi à la fois, vu tout de suite (l'état React n'arrive qu'au rendu suivant).
  const sending = useRef(false);
  // Seconde étape : « Activer » ou « Plus tard », puis l'alerte est enregistrée.
  const offer = usePushOfferAnswer("alerts", () => void send(), step === "push");

  // Chaque ouverture repart de la cloche enregistrée, sans erreur affichée.
  useEffect(() => {
    if (!visible) return;
    const saved = choiceOf(state);
    initial.current = saved;
    setChoice(saved);
    const text = targetPriceText(initialTarget(state), locale);
    initialTargetText.current = text;
    setTargetText(text);
    setStep("choose");
    setExplained(false);
    setError(null);
    setSaving(false);
    sending.current = false;
  }, [visible, wish?.id]);

  /** Sur l'iPhone : faut-il d'abord l'explication des notifications ? */
  async function pushStepNow(): Promise<"offer" | "adopt" | "none"> {
    if (!userId || Platform.OS !== "ios") return "none";
    try {
      const [supported, messages, alerts, permission] = await Promise.all([pushSupported(), loadPushDecision(userId, "messages"), loadPushDecision(userId, "alerts"), pushPermission()]);
      return alertsPushStep({ platform: Platform.OS, status, supported }, { messages, alerts }, permission);
    } catch {
      return "none";
    }
  }

  async function save() {
    if (!wish || saving) return;
    if (switchTurnsOn(choice, status) && userId) {
      setSaving(true);
      const next = await pushStepNow();
      setSaving(false);
      if (next === "offer") {
        setStep("push");
        return;
      }
      // L'appareil reçoit déjà les notifications : elles valent aussi pour les alertes.
      if (next === "adopt") await savePushDecision(userId, "on", "alerts").catch(() => {});
    }
    await send();
  }

  async function send() {
    if (!wish || sending.current) return;
    sending.current = true;
    const target = parseTargetPrice(targetText);
    if (choice.price_drop && targetFieldShown && target === "invalid") {
      sending.current = false;
      setError(t.wishAlerts.targetInvalid);
      setStep("choose");
      return;
    }
    // Seuil inchangé : rien n'est envoyé (le serveur garde le sien ou le pré-remplit) ; vidé : null.
    const changedTarget = targetFieldShown && targetText !== initialTargetText.current && target !== "invalid" ? target : undefined;
    const request = watchRequest(choice, status, undefined, changedTarget);
    setSaving(true);
    setError(null);
    try {
      const saved = await updateWishAlert(wish.id, request);
      if (saved) onSaved(saved);
      // Interrupteur allumé : l'appareil est enregistré si la personne a dit oui.
      if (request.enableAlerts && userId) syncPushDevice(userId).catch(() => {});
      // Réponse illisible : le choix envoyé fait foi pour le message.
      const on = saved ? bellOn(saved) : activeKinds(choice).length > 0;
      // Charte (R17) : la vibration de réussite d'iOS quand l'alerte est enregistrée, comme les autres enregistrements.
      // Croquis 56 « Le petit message » (validé par le fondateur le 16 décembre 2026) : plus de message ; la cloche
      // (fiche, grille) change d'elle-même ; coupée, un petit retour haptique. VoiceOver l'entend toujours.
      if (on) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(on ? t.wishAlerts.saved : t.wishAlerts.cellCut);
      onClose();
    } catch (e) {
      // Alertes devenues indisponibles : tout est caché, la feuille aussi.
      if (isAlertsUnavailable(e)) {
        onClose();
        return;
      }
      setError(watchErrorMessage(e));
      setStep("choose");
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  // Pendant l'enregistrement : ni fermeture, ni réponse à l'explication.
  const dismiss = () => (saving ? undefined : step === "push" ? offer.dismiss() : onClose());
  const turnsOn = switchTurnsOn(choice, status);
  const targetCurrency = state?.targetCurrency ?? state?.lastCurrency ?? null;
  const targetFieldShown = targetCurrency !== null;
  // Le prix de la boutique, dans la devise du seuil : sans lui, pas de choix tout prêt.
  const lastPrice = state?.lastCurrency === targetCurrency ? (state?.lastPrice ?? null) : null;
  const targetChanged = choice.price_drop && targetFieldShown && targetText !== initialTargetText.current;
  const targetInvalid = choice.price_drop && targetFieldShown && parseTargetPrice(targetText) === "invalid";
  const hint = targetHint(state, targetText, initialTargetText.current, locale);
  const canSave = !saving && !targetInvalid && (choiceChanged(initial.current, choice) || turnsOn || targetChanged);
  const note = pushNoteText(pushNote(status, Platform.OS));

  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer, au-dessus du clavier (avoidKeyboard). Fermer à la seconde étape
  // vaut « Plus tard » et enregistre d'abord l'alerte : la feuille reste ouverte pendant l'envoi et ne descend que
  // quand l'écran la ferme (closeViaVisible) ; pendant l'enregistrement, rien ne la ferme (dismissible).
  // Revue des champs (build 11, 14 décembre 2026) : seuil en cours de saisie, la feuille et le pavé numérique ne tiennent
  // pas toujours ensemble (petits iPhone) ; la feuille montait alors sous l'heure. La feuille partagée s'arrête sous la
  // barre d'état ; son contenu défile, le champ (près du haut) et « Enregistrer » restant au-dessus du clavier.
  // Charte d'homogénéité (16 décembre 2026 ; croquis 27 « La feuille type », validé par le fondateur le même jour) : le
  // titre centré sous la poignée, UN bouton principal en bas (« Enregistrer », toute la largeur, la roue pendant
  // l'envoi), plus de « Annuler » (on tire vers le bas ou on touche le fond, comme avant) ; le seuil dans le champ
  // commun (R8), son erreur juste dessous (R28). La seconde étape (les notifications) garde son propre titre et ses
  // boutons.
  const choosing = step === "choose";
  return (
    <Sheet
      visible={visible}
      onClose={dismiss}
      dismissible={!saving}
      closeViaVisible
      avoidKeyboard
      style={styles.sheet}
      title={choosing ? t.wishAlerts.sheetTitle : undefined}
      footer={
        choosing ? (
          <Button
            label={t.wishAlerts.save}
            onPress={() => void save()}
            loading={saving}
            disabled={!canSave}
            fullWidth
            testID="enregistrer-alerte"
          />
        ) : undefined
      }
      nested={<TextSheet visible={explained} onClose={() => setExplained(false)} title={t.wishAlerts.sheetTitle} sections={[{ text: t.wishAlerts.sheetIntro }]} />}
    >
      {step === "push" ? (
        <View style={styles.push}>
          <PushOfferPanel kind="alerts" offer={offer} saving={saving} />
        </View>
      ) : (
        // Petit iPhone au-dessus du pavé numérique, ou très grand texte : le contenu défile, le seuil reste en haut.
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          {wish ? (
            <Text style={styles.pieceTitle} numberOfLines={largeText ? undefined : 1}>
              {wish.title}
            </Text>
          ) : null}
          {visibleAlertKinds().map((kind) => (
            <View key={kind} style={kind === "price_drop" ? null : styles.nextAlert}>
              <View style={styles.option}>
                <View style={styles.optionText}>
                  <Text style={styles.optionLabel}>{alertKindLabel(kind)}</Text>
                  {/* Le champ du seuil, dessous, dit déjà la même chose (VoiceOver la lit sur l'interrupteur). */}
                  {kind === "price_drop" && choice.price_drop && targetFieldShown ? null : <Text style={styles.optionHint}>{t.wishAlerts.kindHints[kind]}</Text>}
                </View>
                <Switch
                  value={choice[kind]}
                  onValueChange={(on) => setChoice((current) => ({ ...current, [kind]: on }))}
                  disabled={saving}
                  accessibilityLabel={alertKindLabel(kind)}
                  accessibilityHint={t.wishAlerts.kindHints[kind]}
                  {...couleursInterrupteur(choice[kind])}
                  testID={`alerte-${kind}`}
                />
              </View>
              {/* Le seuil, juste sous « Baisse de prix » qu'il règle. */}
              {kind === "price_drop" && choice.price_drop && targetFieldShown ? (
                <View style={styles.target}>
                  <Text style={styles.targetLabel} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {t.wishAlerts.targetLabel}
                  </Text>
                  <View>
                    <TextField
                      label={t.wishAlerts.targetFieldLabel(currencySymbol(targetCurrency))}
                      value={targetText}
                      onChangeText={(text) => {
                        setTargetText(text);
                        setError(null);
                      }}
                      keyboardType="decimal-pad"
                      inputMode="decimal"
                      textContentType="none"
                      autoComplete="off"
                      autoCorrect={false}
                      returnKeyType="done"
                      inputAccessoryViewButtonLabel={t.wishAlerts.keyboardDone}
                      onSubmitEditing={() => Keyboard.dismiss()}
                      maxLength={12}
                      editable={!saving}
                      error={targetInvalid ? t.wishAlerts.targetInvalid : null}
                      testID="seuil-baisse-prix"
                    />
                    {/* La devise dans la capsule, au bout. */}
                    <View style={styles.currency} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      <Text style={styles.currencyText} maxFontSizeMultiplier={2}>
                        {currencySymbol(targetCurrency)}
                      </Text>
                    </View>
                  </View>
                  {/* Retour du fondateur sur le build 13 : trois choix tout prêts, depuis le prix de la boutique ; chacun écrit
                      son montant dans le champ, qui se modifie toujours. */}
                  {lastPrice !== null && targetCurrency !== null ? (
                    <View style={styles.choices}>
                      {TARGET_DISCOUNTS.map((percent) => {
                        const price = discountedTarget(lastPrice, percent);
                        const chosen = parseTargetPrice(targetText) === price;
                        const written = formatPrice(price, targetCurrency, locale);
                        return (
                          <Pressable
                            key={percent}
                            disabled={saving}
                            onPress={() => {
                              setTargetText(targetPriceText(price, locale));
                              setError(null);
                            }}
                            style={withPressed(styles.choiceZone)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: chosen, disabled: saving }}
                            accessibilityLabel={percent === 0 ? t.wishAlerts.targetAnyDropLabel(written) : t.wishAlerts.targetChoiceLabel(percent, written)}
                            testID={`seuil-${percent}`}
                          >
                            <View style={[styles.choice, chosen ? styles.choiceOn : null]}>
                              <Text style={[styles.choiceLabel, chosen ? styles.choiceLabelOn : null]}>{percent === 0 ? t.wishAlerts.targetAnyDrop : t.wishAlerts.targetPercent(percent)}</Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                  {hint ? <Text style={styles.optionHint}>{hint}</Text> : null}
                </View>
              ) : kind === "price_drop" && choice.price_drop ? (
                <Text style={styles.optionHint}>{t.wishAlerts.targetHintNoCountry}</Text>
              ) : null}
            </View>
          ))}
          {/* La phrase qui protège, toujours visible ; toute l'explication derrière « En savoir plus » (la phrase entière se
              touche). Pas pendant l'enregistrement : la feuille se fermerait sous l'explication. */}
          <Pressable
            disabled={saving}
            onPress={() => {
              // Le clavier du prix couvrirait l'explication (elle n'a pas de champ, elle se pose en bas).
              Keyboard.dismiss();
              setExplained(true);
            }}
            style={withPressed(styles.explain)}
            hitSlop={EXPLAIN_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={`${t.wishAlerts.sheetPrivacy} ${t.common.learnMore}`}
            testID="alerte-en-savoir-plus"
          >
            <Text style={styles.note}>
              {t.wishAlerts.sheetPrivacy} <Text style={styles.more}>{largeText ? t.common.learnMore : asOneWord(t.common.learnMore)}</Text>
            </Text>
          </Pressable>
          {turnsOn ? <Text style={styles.note}>{t.wishAlerts.switchTurnsOn}</Text> : null}
          {note ? <Text style={styles.note}>{note}</Text> : null}
          {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
        </ScrollView>
      )}
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  // Le rond de 32 à 8 du coin de la photo, au milieu de ses 44 pt.
  bellZone: { position: "absolute", top: 2, right: 2, width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  bell: { width: 32, height: 32, borderRadius: radius.full, backgroundColor: color.surface, boxShadow: `0 0 0 0.5px ${color.filet}`, alignItems: "center", justifyContent: "center" },
  bellOn: { backgroundColor: color.signe, boxShadow: "none" },
  sheet: {
    width: "100%",
    maxWidth: size.contentMaxWidth,
    alignSelf: "center",
    // Trop haute pour la place laissée par le clavier : elle rétrécit par le haut (le bas reste posé sur le clavier).
    flexShrink: 1,
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  // 16 pt de marge, comme le titre et le bouton du bas de la feuille.
  push: { paddingHorizontal: space.page, paddingBottom: space.sm, gap: space.sm, flexShrink: 1 },
  // Le nom de la pièce est juste sous le titre de la feuille, qui garde 12 dessous.
  scroll: { flexGrow: 0, flexShrink: 1, marginTop: -space.sm },
  body: { paddingHorizontal: space.page, gap: space.sm },
  pieceTitle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center", marginBottom: space.xs },
  // Entre deux alertes : 20 (le vide de 8 des lignes compris).
  nextAlert: { marginTop: space.cell },
  option: { minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", gap: space.cell },
  optionText: { flex: 1 },
  optionLabel: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  optionHint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  target: { gap: space.xs, marginTop: space.xs },
  targetLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Le symbole de la devise, dans le champ (52 pt), à 20 de son bord.
  currency: { position: "absolute", top: 0, right: space.page, height: size.field, justifyContent: "center" },
  currencyText: { fontSize: font.button, lineHeight: lineHeight.button, color: color.acier },
  // Les choix du seuil : les pastilles des filtres (components/result-sort-bar.tsx), 44 pt sous le doigt ; elles passent à
  // la ligne au grand texte.
  choices: { flexDirection: "row", flexWrap: "wrap", columnGap: space.sm },
  choiceZone: { minHeight: size.touchTarget, justifyContent: "center" },
  choice: { minHeight: 32, paddingVertical: 4, paddingHorizontal: 12, borderRadius: radius.full, borderWidth: 1, borderColor: color.filet, justifyContent: "center" },
  choiceOn: { backgroundColor: color.vert, borderColor: color.vert },
  choiceLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: "500", color: color.encre },
  choiceLabelOn: { color: color.blanc },
  explain: { marginTop: space.cell },
  more: { color: color.encre },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption },
}));
