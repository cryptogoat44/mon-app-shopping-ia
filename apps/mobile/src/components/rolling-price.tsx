import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Platform, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle } from "react-native";
import { dropShown, noteDropShown, priceColumns, type PriceRoll } from "@/lib/price-roll";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { easing, priceRoll } from "@/theme/motion";

// « Le prix baisse » (animation validée par le fondateur, 26 décembre 2026), sur la fiche d'une envie : les chiffres du prix
// gardé descendent jusqu'au nouveau prix, chacun à sa place, une fois par baisse. Le vrai prix est dans la mise en page dès le
// début : rien autour ne bouge. « Réduire les animations » : il est écrit tout de suite. VoiceOver lit la ligne qui le porte.

const useNativeDriver = Platform.OS !== "web";
/** Au-delà de cette part de sa ligne, un chiffre qui passe ne se voit plus. */
const GONE = 0.8;

type Props = { text: string; style: TextStyle & { lineHeight: number }; maxFontSizeMultiplier?: number };

/** `from` : le prix gardé, écrit pareil ; null, le prix seul. `id` : cette baisse, pour ne la montrer qu'une fois. */
export function RollingPrice({ from, id, ...price }: Props & { from: string | null; id: string }) {
  return from === null ? <Price {...price} /> : <Drop key={id} from={from} id={id} {...price} />;
}

function Price({ text, style, maxFontSizeMultiplier }: Props) {
  return (
    <Text style={[style, styles.digits]} maxFontSizeMultiplier={maxFontSizeMultiplier}>
      {text}
    </Text>
  );
}

function Drop({ from, id, ...price }: Props & { from: string; id: string }) {
  const [roll, setRoll] = useState<PriceRoll | null>(() => (reduceMotionNow() || dropShown(id) ? null : priceColumns(from, price.text)));
  useEffect(() => noteDropShown(id), [id]);
  return roll ? <Columns roll={roll} onEnd={() => setRoll(null)} {...price} /> : <Price {...price} />;
}

function Columns({ roll, onEnd, style, maxFontSizeMultiplier }: Props & { roll: PriceRoll; onEnd: () => void }) {
  const { fontScale } = useWindowDimensions();
  const line = style.lineHeight * Math.min(fontScale, maxFontSizeMultiplier ?? fontScale);
  const [progress] = useState(() => new Animated.Value(0));
  const lead = useRef<View>(null);
  const [leadWidth, setLeadWidth] = useState(0);
  // Le « 1 » de « 109 € » : sa largeur, avant le premier affichage (le reste part d'à côté de lui).
  useLayoutEffect(() => {
    lead.current?.measure((_x, _y, width) => setLeadWidth(width));
  }, []);
  useEffect(() => {
    const play = Animated.timing(progress, { toValue: 1, delay: priceRoll.wait, duration: priceRoll.roll, easing: easing.standard, useNativeDriver });
    play.start(({ finished }) => finished && onEnd());
    return () => play.stop();
  }, []);
  const text = [style, styles.digits];
  return (
    <Animated.View style={[styles.row, { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [leadWidth, 0] }) }] }]}>
      {roll.lead ? (
        <Animated.View ref={lead} style={[styles.lead, { opacity: progress.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: "clamp" }) }]}>
          <Text style={text} maxFontSizeMultiplier={maxFontSizeMultiplier}>
            {roll.lead}
          </Text>
        </Animated.View>
      ) : null}
      {roll.columns.map(({ steps }, column) => {
        const last = steps.length - 1;
        if (last === 0) {
          return (
            <Text key={column} style={text} maxFontSizeMultiplier={maxFontSizeMultiplier}>
              {steps[0]}
            </Text>
          );
        }
        return (
          <View key={column}>
            {steps.map((digit, index) => {
              // Le chiffre passe devant quand `last * progress` vaut son rang.
              const at = [index - GONE, index, index + GONE].map((place) => place / last);
              return (
                <Animated.View
                  key={index}
                  style={[
                    index === last ? null : styles.passing,
                    {
                      opacity: progress.interpolate({ inputRange: at, outputRange: [0, 1, 0], extrapolate: "clamp" }),
                      transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [index * line, (index - last) * line] }) }],
                    },
                  ]}
                >
                  <Text style={text} maxFontSizeMultiplier={maxFontSizeMultiplier}>
                    {digit}
                  </Text>
                </Animated.View>
              );
            })}
          </View>
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Des chiffres de même largeur : le prix ne tremble pas, ni en descendant ni quand il se pose.
  digits: { fontVariant: ["tabular-nums"] },
  row: { flexDirection: "row", alignItems: "baseline" },
  lead: { position: "absolute", right: "100%", top: 0 },
  passing: { position: "absolute", top: 0, left: 0, right: 0, alignItems: "center" },
});
