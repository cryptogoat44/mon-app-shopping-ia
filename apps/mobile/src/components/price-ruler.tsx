import { useEffect, useRef, useState } from "react";
import { Platform, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import * as Haptics from "expo-haptics";
import { getActiveLocale, t } from "@/i18n";
import { formatPrice } from "@/lib/format";
import { priceAt, priceIndex, shareBelow } from "@/lib/price-ruler";
import { color, font, lineHeight, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La réglette du prix (retour du fondateur sur le build 15, point 10 ; croquis validé le 28 décembre 2026) : on la fait
// glisser pour choisir son prix, sans clavier ; un petit toucher à chaque trait ; le repère du milieu est en bronze. La même
// dans la page (components/price-alert-card.tsx) et dans la feuille de la cloche. Ses prix : lib/price-ruler.ts.

/** L'écart entre deux traits. */
const GAP = 10;

/** Le prix choisi en grand, ce qu'il veut dire dessous, et la réglette. `prices` : lib/price-ruler.ts, rulerPrices. */
export function PriceChoice({ shopPrice, currency, prices, value, onChange, disabled = false }: { shopPrice: number; currency: string | null; prices: readonly number[]; value: number; onChange: (price: number) => void; disabled?: boolean }) {
  const locale = getActiveLocale();
  const chosen = Math.min(value, shopPrice);
  const written = formatPrice(chosen, currency, locale);
  const note = chosen >= shopPrice ? t.alertCard.shopPrice : t.alertCard.below(shareBelow(chosen, shopPrice), formatPrice(shopPrice, currency, locale));
  return (
    <View style={styles.choice}>
      {/* Dit une seule fois à VoiceOver : par la réglette, qui se règle. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={styles.price}>{written}</Text>
        <Text style={styles.note}>{note}</Text>
      </View>
      <PriceRuler prices={prices} value={chosen} onChange={onChange} disabled={disabled} label={t.alertCard.rulerLabel} spoken={`${written}, ${note}`} />
    </View>
  );
}

function PriceRuler({ prices, value, onChange, disabled, label, spoken }: { prices: readonly number[]; value: number; onChange: (price: number) => void; disabled: boolean; label: string; spoken: string }) {
  const scroll = useRef<ScrollView>(null);
  const index = priceIndex(prices, value);
  /** Le trait sous le repère, tel que la réglette le montre. */
  const current = useRef(index);
  // Mesurée, elle se pose sur son prix, une fois : ensuite, seul le doigt la déplace (une place redonnée à chaque trait
  // retiendrait le glissé).
  const [measured, setMeasured] = useState<{ width: number; start: number } | null>(null);
  // Avant qu'elle soit posée, ce qu'elle dit de sa place ne compte pas.
  const placed = useRef(false);
  function place() {
    if (placed.current) return;
    placed.current = true;
    scroll.current?.scrollTo({ x: current.current * GAP, animated: false });
  }

  // Le prix changé d'ailleurs (la feuille rouverte) : la réglette le suit.
  useEffect(() => {
    if (index === current.current) return;
    current.current = index;
    scroll.current?.scrollTo({ x: index * GAP, animated: false });
  }, [index]);

  function follow(event: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!placed.current || disabled) return;
    const next = priceAt(prices, event.nativeEvent.contentOffset.x / GAP);
    if (next === current.current) return;
    current.current = next;
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    onChange(prices[next]!);
  }

  function move(by: number) {
    const next = priceAt(prices, current.current + by);
    if (disabled || next === current.current) return;
    current.current = next;
    scroll.current?.scrollTo({ x: next * GAP, animated: false });
    onChange(prices[next]!);
  }

  return (
    <View
      style={styles.ruler}
      onLayout={(event) => {
        const { width } = event.nativeEvent.layout;
        setMeasured((was) => ({ width, start: was?.start ?? index }));
      }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: spoken }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => move(event.nativeEvent.actionName === "increment" ? 1 : -1)}
      testID="reglette-prix"
    >
      {measured ? (
        <ScrollView
          ref={scroll}
          horizontal
          scrollEnabled={!disabled}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          snapToInterval={GAP}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={follow}
          contentOffset={{ x: measured.start * GAP, y: 0 }}
          onContentSizeChange={place}
          contentContainerStyle={{ paddingHorizontal: Math.max(0, (measured.width - GAP) / 2) }}
        >
          {prices.map((price, at) => (
            <View key={price} style={styles.place}>
              <View style={[styles.tick, (prices.length - 1 - at) % 5 === 0 ? styles.tickLong : null]} />
            </View>
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.mark} pointerEvents="none" />
    </View>
  );
}

const styles = themedStyles(() => ({
  choice: { gap: space.cell },
  price: { fontSize: font.part, lineHeight: serifLineHeight.part, fontWeight: weight.semibold, color: color.encre, fontVariant: ["tabular-nums"], textAlign: "center" },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
  // D'un bord à l'autre de sa carte ou de sa feuille.
  ruler: { height: size.touchTarget, justifyContent: "center", marginHorizontal: -space.page },
  place: { width: GAP, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  tick: { width: 1, height: 12, backgroundColor: color.pisteEteinte },
  tickLong: { height: 20, backgroundColor: color.acier },
  mark: { position: "absolute", alignSelf: "center", width: 2, height: 32, borderRadius: 1, backgroundColor: color.signe },
}));
