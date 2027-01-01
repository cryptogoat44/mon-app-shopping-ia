import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { formatPrice } from "@/lib/format";
import { alertChoiceTurnsOn, type AlertLineChoice } from "@/lib/keep-alert";
import { firstPrice, rulerPrices } from "@/lib/price-ruler";
import { getActiveLocale, t } from "@/i18n";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { PriceChoice } from "@/components/price-ruler";
import { Rise } from "@/components/rise";
import { Switch } from "@/components/switch";
import { couleursInterrupteur } from "@/theme/accent";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les deux alertes d'une pièce, chacune sur sa ligne (retour du fondateur sur le build 16, 1er janvier 2027 : « on ne peut
// mettre « retour en stock », donc modifie-moi ça »). Dans la carte qui paraît après « Garder » (components/keep-alert-pop.tsx) ;
// la seconde ligne seule, dans la ligne de la page (components/price-alert-card.tsx). Un interrupteur touché s'enregistre tout
// de suite ; un échec le remet où il était, et se dit dessous.

/** Une alerte : son nom, ce qu'elle dit, et son interrupteur. `onPress` : toucher son texte (« Fixer un prix »). */
export function AlertSwitchRow({ label, hint, action, value, busy, onChange, onPress, testID }: { label: string; hint: string; action?: string; value: boolean; busy: boolean; onChange: (on: boolean) => void; onPress?: () => void; testID: string }) {
  const text = (
    <>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.hint}>
        {hint}
        {action ? <Text style={styles.action}>{`  ${action}`}</Text> : null}
      </Text>
    </>
  );
  return (
    <View style={styles.row}>
      {onPress ? (
        <Pressable onPress={onPress} disabled={busy} style={withPressed(styles.text)} accessibilityRole="button" accessibilityLabel={`${label}, ${hint}${action ? `, ${action}` : ""}`} testID={`${testID}-regler`}>
          {text}
        </Pressable>
      ) : (
        <View style={styles.text} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {text}
        </View>
      )}
      <Switch value={value} disabled={busy} onValueChange={onChange} accessibilityLabel={label} accessibilityHint={hint} {...couleursInterrupteur(value)} testID={testID} />
    </View>
  );
}

/** Les deux lignes. `price` null : pas de prix connu, donc pas de réglette. `onChoose` rend null une fois enregistré, ou la phrase
 * de l'erreur ; `onRuler` : la réglette s'ouvre ou se referme. */
export function AlertSwitches({
  price,
  currency,
  below,
  priceOn,
  restockOn,
  onChoose,
  onRuler,
}: {
  price: number | null;
  currency: string | null;
  below: number | null;
  priceOn: boolean;
  restockOn: boolean;
  onChoose: (choice: AlertLineChoice) => Promise<string | null>;
  onRuler: (open: boolean) => void;
}) {
  const locale = getActiveLocale();
  const prices = price === null ? [] : rulerPrices(price, below);
  const [ruler, setRuler] = useState(false);
  const [target, setTarget] = useState(0);
  /** Le choix en cours d'envoi : l'interrupteur touché est déjà à sa nouvelle place. */
  const [sending, setSending] = useState<AlertLineChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = sending !== null;
  const shownPrice = sending === "noPrice" ? false : priceOn || (sending !== null && sending !== "restock" && alertChoiceTurnsOn(sending));
  const shownRestock = sending === "noRestock" ? false : restockOn || sending === "restock";

  function showRuler(open: boolean) {
    if (open && price !== null) setTarget(firstPrice(prices, price, below));
    setError(null);
    setRuler(open);
    onRuler(open);
  }

  async function choose(choice: AlertLineChoice) {
    if (busy) return;
    setSending(choice);
    setError(null);
    const failed = await onChoose(choice);
    setSending(null);
    setError(failed);
    if (failed === null && ruler && choice !== "restock" && choice !== "noRestock") showRuler(false);
  }

  return (
    <View>
      <AlertSwitchRow
        label={t.wishAlerts.kinds.price_drop}
        hint={below !== null && priceOn ? t.alertCard.under(formatPrice(below, currency, locale)) : t.alertCard.anyDrop}
        action={price === null || ruler ? undefined : below !== null && priceOn ? t.alertCard.edit : t.alertCard.choose}
        value={shownPrice}
        busy={busy}
        onChange={(on) => void choose(on ? "price" : "noPrice")}
        onPress={price === null ? undefined : () => showRuler(!ruler)}
        testID="alerte-prix"
      />
      {ruler && price !== null ? (
        <Rise style={styles.ruler}>
          <PriceChoice shopPrice={price} currency={currency} prices={prices} value={target} onChange={setTarget} disabled={busy} />
          <Button variant="secondary" label={target >= price ? t.alertCard.dropCta : t.alertCard.priceCta(formatPrice(target, currency, locale))} onPress={() => void choose({ below: target })} fullWidth testID="alerte-prix-valider" />
        </Rise>
      ) : null}
      <AlertSwitchRow label={t.wishAlerts.kinds.restock} hint={t.alertCard.restockHint} value={shownRestock} busy={busy} onChange={(on) => void choose(on ? "restock" : "noRestock")} testID="alerte-retour" />
      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: size.sheetRow, paddingVertical: space.xs },
  text: { flex: 1, minHeight: size.touchTarget, justifyContent: "center" },
  label: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  action: { fontWeight: weight.semibold, color: color.encre },
  ruler: { gap: space.cell, paddingTop: space.xs, paddingBottom: space.md },
  error: { paddingBottom: space.cell },
}));
