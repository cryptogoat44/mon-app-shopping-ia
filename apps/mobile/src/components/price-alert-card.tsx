import { useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { formatPrice } from "@/lib/format";
import type { AlertLineChoice, AlertLineState } from "@/lib/keep-alert";
import { firstPrice, rulerPrices } from "@/lib/price-ruler";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { getActiveLocale, t } from "@/i18n";
import { AlertSwitchRow } from "@/components/alert-switches";
import { BellIcon, ChevronIcon } from "@/components/icons";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { PriceChoice } from "@/components/price-ruler";
import { Rise } from "@/components/rise";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// L'alerte, écrite dans la page, sous la pièce (retour du fondateur sur le build 15, point 10 : « on voit pas directement
// la possibilité de fixer un prix […] proposer de manière plus claire les alertes de prix ou de restock » ; croquis validé
// le 28 décembre 2026) : le prix se choisit là, sans feuille ni clavier ; épuisée, c'est son retour qu'elle propose.
// Sa règle, donnée avec la validation : « je veux pas que ce soit une contrainte non plus pour l'utilisateur, il doit
// pouvoir l'ignorer ».
// Retour du fondateur sur le build 16 (1er janvier 2027 : « on ne peut mettre « retour en stock » ») : ouverte, elle porte aussi
// « Retour en stock », sous le prix, pour une pièce en stock comme ailleurs.
// - UNE ligne, partout, qui ne s'ouvre JAMAIS d'elle-même (ni après « Garder », ni sur la fiche d'une envie) ;
// - ouverte, sa première ligne la referme d'un toucher, sans rien enregistrer ;
// - une alerte allumée se refuse d'ici (« Ne plus me prévenir », « Arrêter »).
// `onChoose` rend null une fois le choix enregistré (la ligne se replie), ou la phrase de l'erreur (elle reste ouverte).
// `onFolded` : la ligne vient de se replier sur ce choix, à sa nouvelle place (la page la ramène en vue si besoin).

export function PriceAlertCard({
  price,
  currency,
  soldOut,
  state,
  onChoose,
  onFolded,
  style,
}: {
  price: number;
  currency: string | null;
  soldOut: boolean;
  state: AlertLineState;
  onChoose: (choice: AlertLineChoice) => Promise<string | null>;
  onFolded: (event: LayoutChangeEvent) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const locale = getActiveLocale();
  const largeText = useWindowDimensions().fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const below = state.kind === "price" ? state.below : null;
  const prices = rulerPrices(price, below);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(() => firstPrice(prices, price, below));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** L'interrupteur touché, le temps de l'enregistrer. */
  const [restock, setRestock] = useState<boolean | null>(null);
  const folding = useRef(false);

  function toggle() {
    if (busy) return;
    // Chaque ouverture repart du seuil enregistré, ou du prix proposé.
    if (!open) setTarget(firstPrice(prices, price, below));
    setError(null);
    setOpen(!open);
  }

  async function choose(choice: AlertLineChoice) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const failed = await onChoose(choice);
    folding.current = failed === null && open;
    setBusy(false);
    setError(failed);
    if (failed === null) setOpen(false);
  }

  /** « Retour en stock », dans la ligne ouverte : enregistré tout de suite, et la ligne reste ouverte (le prix s'y choisit encore). */
  async function switchRestock(wanted: boolean) {
    if (busy) return;
    setBusy(true);
    setRestock(wanted);
    setError(null);
    const failed = await onChoose(wanted ? "restock" : "noRestock");
    setBusy(false);
    setRestock(null);
    setError(failed);
  }

  const folded = !open || soldOut;
  // Posé aussi sur la ligne ouverte, où il ne dit rien : le site ne suit que ce qui l'avait dès le départ.
  function onLineLayout(event: LayoutChangeEvent) {
    if (!folded || !folding.current) return;
    folding.current = false;
    onFolded(event);
  }

  // Ouverte aussi, la première ligne dit l'alerte déjà réglée (rapport du simulateur du 29 décembre 2026 : « Modifier »
  // redisait « Fixez votre prix », comme sans alerte).
  const on = state.kind !== "off";
  const restockOn = state.kind === "restock" || (state.kind === "price" && state.restock === true);
  const text = state.kind === "restock" ? t.alertCard.restockOn : soldOut ? t.alertCard.soldOut : state.kind === "price" ? priceText(state.below === null ? null : formatPrice(state.below, currency, locale), restockOn) : t.alertCard.title;
  const bell = <BellIcon size={20} tint={on ? color.signeMot : color.encre} filled={on} strokeWidth={1.5} />;

  if (folded) {
    // En stock, sans alerte : toute la ligne s'ouvre.
    if (!on && !soldOut) {
      return (
        <Pressable onPress={toggle} onLayout={onLineLayout} style={withPressed([styles.card, styles.line, style])} accessibilityRole="button" accessibilityState={{ expanded: false }} testID="carte-alerte-ouvrir">
          {bell}
          <Text style={[styles.lineText, styles.strong]}>{text}</Text>
          <ChevronIcon size={18} tint={color.acier} direction="down" />
        </Pressable>
      );
    }
    const action =
      state.kind === "restock" && soldOut
        ? { label: t.alertCard.stopShort, spoken: t.alertCard.stop, run: () => void choose("none"), testID: "carte-alerte-arreter" }
        : soldOut
          ? { label: t.alertCard.restockShort, spoken: t.alertCard.restock, run: () => void choose("restock"), testID: "carte-alerte-prevenir" }
          : { label: below === null && !restockOn ? t.alertCard.choose : t.alertCard.edit, spoken: below === null && !restockOn ? t.alertCard.choose : t.alertCard.editLabel, run: toggle, testID: "carte-alerte-modifier" };
    return (
      <View style={[styles.card, style]} onLayout={onLineLayout} testID={on ? "carte-alerte-allumee" : "carte-alerte-retour"}>
        <View style={[styles.line, largeText ? styles.lineLarge : null]}>
          <View style={[styles.lineLead, largeText ? null : styles.lineLeadBeside]}>
            {bell}
            <Text style={styles.lineText}>{text}</Text>
          </View>
          <Pressable onPress={action.run} disabled={busy} style={withPressed(styles.action)} accessibilityRole="button" accessibilityLabel={action.spoken} accessibilityState={{ disabled: busy, busy }} testID={action.testID}>
            <Text style={[styles.actionText, busy ? styles.actionBusy : null]}>{action.label}</Text>
          </Pressable>
        </View>
        {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
      </View>
    );
  }

  return (
    <View style={[styles.card, style]} onLayout={onLineLayout} testID="carte-alerte">
      <Pressable onPress={toggle} style={withPressed(styles.line)} accessibilityRole="button" accessibilityState={{ expanded: true }} accessibilityHint={t.alertCard.closeHint} testID="carte-alerte-fermer">
        {bell}
        <Text style={[styles.lineText, styles.strong]}>{text}</Text>
        <ChevronIcon size={18} tint={color.acier} direction="up" />
      </Pressable>
      <Rise style={styles.body}>
        <PriceChoice shopPrice={price} currency={currency} prices={prices} value={target} onChange={setTarget} disabled={busy} />
        <Button variant="secondary" label={target >= price ? t.alertCard.dropCta : t.alertCard.priceCta(formatPrice(target, currency, locale))} onPress={() => choose({ below: target })} fullWidth testID="carte-alerte-prevenir" />
        <AlertSwitchRow label={t.wishAlerts.kinds.restock} hint={t.alertCard.restockHint} value={restock ?? restockOn} busy={busy} onChange={(wanted) => void switchRestock(wanted)} testID="carte-alerte-retour-en-stock" />
        {state.kind === "price" ? <Button variant="tertiary" quiet label={t.alertCard.stop} onPress={() => choose("none")} disabled={busy} testID="carte-alerte-arreter" /> : null}
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      </Rise>
    </View>
  );
}

/** La baisse de prix (sous un prix choisi, ou dès qu'il baisse), et le retour en stock s'il est demandé aussi. */
function priceText(below: string | null, restock: boolean): string {
  if (restock) return below === null ? t.alertCard.dropAndRestockOn : t.alertCard.priceAndRestockOn(below);
  return below === null ? t.alertCard.dropOn : t.alertCard.priceOn(below);
}

const styles = themedStyles(() => ({
  card: { paddingHorizontal: space.page, borderRadius: radius.photo, borderCurve: "continuous", backgroundColor: color.surface, borderWidth: 1, borderColor: color.filet, overflow: "hidden" },
  // Sur deux lignes (texte agrandi), la phrase ne touche pas le bord.
  line: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: size.sheetRow, paddingVertical: space.xs },
  // Texte très agrandi : l'action passe sous la phrase.
  lineLarge: { flexDirection: "column", alignItems: "flex-start", gap: 0, paddingVertical: space.sm },
  lineLead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  lineLeadBeside: { flex: 1 },
  lineText: { flex: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  strong: { fontWeight: weight.semibold },
  action: { minHeight: size.touchTarget, justifyContent: "center" },
  actionText: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  actionBusy: { color: color.acier },
  body: { gap: space.cell, paddingBottom: space.page },
  error: { paddingBottom: space.cell },
}));
