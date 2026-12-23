import { useState } from "react";
import { View, useWindowDimensions } from "react-native";
import type { SearchVerdict } from "@monapp/shared-types";
import type { Piece } from "@/api/types";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import { FadeSwap } from "@/components/fade-swap";
import { FACT_CHECK, FactLine, VerdictLine, verdictLineShown } from "@/components/verdict-line";
import { isForeignPrice, searchCountryFrom } from "@/lib/foreign-shop";
import { formatPrice, formatReadAt } from "@/lib/format";
import { shownPrice, shownStock } from "@/lib/shop-offer";
import { INFO_FADE_MS, infoLineContent, infoLineFadeKey, keepTallest, reservedInfoHeight, tallestAtScale, type TallestSeen } from "@/lib/shops-wave";
import { FACT_LINES_MAX } from "@/lib/seen-pair";
import { contentWidth, oneLineWidth } from "@/lib/text-fit";
import { useDayStart } from "@/lib/use-clock";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { fadeMs } from "@/lib/waiting-timeline";
import { font, lineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : les faits de la pièce, entre son prix et « Voir chez … » : trois lignes de 13 au plus, sans pastille. La
// première, à l'encre, est ce qui compte avant d'acheter ; les autres, en gris. Le même ordre que la page partagée.
// 1. l'offre : « ✓ Boutique connue, en stock, le moins cher » (la coche : une boutique connue ou officielle) ;
// 2. « Identifiée d'après les titres de 3 boutiques » (première, avec la coche, quand l'offre ne dit rien d'utile avant
//    d'acheter : « En stock » ou « Le moins cher » seuls viennent alors en dernier, en gris) ;
// 3. « De 99 € à 149 € au moment de la recherche » (rouverte un autre jour : « … , prix vus le 12 décembre »).
// Une mise en garde (« Pas de pièce exacte trouvée… », « Pièce probable… ») passe toujours avant l'offre, à l'encre.
// Sans verdict : l'offre, puis les prix trouvés, ou « D'autres boutiques arrivent… ».
// Boutiques attendues : la place de trois lignes est gardée dès le départ, puis toute la visite ; rien ne descend sous le
// doigt quand elles arrivent (lib/shops-wave.ts). Les mentions sont expliquées dans « À propos de ces résultats ».

interface FactInput {
  piece: Piece;
  /** « Le moins cher » de toutes les propositions (sauf quand `rank` le dit déjà). */
  cheapest: boolean;
  verdict: SearchVerdict | undefined;
  /** « 4 offres, à partir de … », sans verdict. */
  summary: string | null;
  shopsAwaited: boolean;
  /** La place de la pièce : « Meilleure proposition », « Correspond à vos mots »… ; null : rien à en dire. */
  rank: string | null;
  /** La proposition montrée d'office : sa place n'est écrite que si toute la ligne tient. */
  best: boolean;
  /** Ce qui manque à la pièce pour le filtre choisi (elle reste là, estompée). */
  outside: string | null;
  /** « 12 décembre » : une recherche rouverte un autre jour. */
  seenOn: string | null;
}

interface Fact {
  key: "verdict" | "prices" | "offer" | "summary" | "awaited" | "seen";
  text: string;
  /** Lu par VoiceOver à la place du texte (d'où cela vient, et quand). */
  spoken?: string;
  /** Déjà dit par la phrase du verdict. */
  silent?: boolean;
  /** La coche, quand la ligne est la première : une boutique que Spotto connaît. */
  check?: boolean;
  /** L'offre dit ce qui compte avant d'acheter : une boutique connue ou officielle, ou une mise en garde. */
  lead?: boolean;
}

const lower = (text: string) => text.charAt(0).toLocaleLowerCase() + text.slice(1);
const sentence = (parts: readonly string[]) => parts.map((part, index) => (index === 0 ? part : lower(part))).join(", ");

/** L'offre de cette pièce, dans l'ordre : ce que le filtre lui reproche, sa place, un prix dans la devise d'un autre pays, la
 * boutique, le stock, le prix. */
function offerFact({ piece, cheapest, rank, best, outside }: FactInput, today: Date, room: number, fontScale: number): Fact | null {
  const stock = shownStock(piece);
  const price = shownPrice(piece);
  const readAt = piece.shopOffer ? formatReadAt(piece.shopOffer.readAt, getActiveLocale(), today) : null;
  const parts: { text: string; source?: string | null }[] = [];
  if (isForeignPrice(piece.priceFrom, piece.currency, searchCountryFrom(acceptLanguage()))) parts.push({ text: t.firstTry.foreignShop });
  const foreign = parts.length > 0;
  const known = piece.offerMark === "known_shop" || piece.offerMark === "official_shop";
  const lead = Boolean(piece.offerMark) || foreign || outside !== null || stock?.inStock === false;
  // Jamais la coche devant ce qui manque à la pièce, ni devant « Boutique à l'étranger ».
  const check = known && !foreign && outside === null;
  if (piece.offerMark) parts.push({ text: t.result.offerMark[piece.offerMark] });
  if (stock) parts.push({ text: stock.inStock ? t.result.stock.inStock : t.result.stock.soldOut, source: stock.read ? [t.result.shopPrice.stockSource, readAt].filter(Boolean).join(", ") : t.result.stock.source });
  if (price?.read && piece.shopOffer) parts.push({ text: t.result.shopPrice.label, source: readAt });
  if (cheapest) parts.push({ text: t.result.cheapestBadge });
  if (outside && !parts.some((part) => part.text === outside)) parts.unshift({ text: outside });
  const texts = parts.map((part) => part.text);
  // La meilleure proposition : VoiceOver le dit avec le nom ; à l'écran, seulement si la ligne tient.
  const placed = rank === null ? texts : [rank, ...texts];
  const shown = best && (parts.length === 0 || oneLineWidth(sentence(placed), font.caption, fontScale) > room - (check ? FACT_CHECK : 0)) ? texts : placed;
  if (shown.length === 0) return null;
  return { key: "offer", check, lead, text: sentence(shown), spoken: parts.length > 0 ? parts.map((part) => [part.text, part.source].filter(Boolean).join(", ")).join(". ") : undefined };
}

/** Les lignes, dans l'ordre. */
export function resultFacts(input: FactInput, today: Date, room: number, fontScale: number): Fact[] {
  const { verdict, summary, shopsAwaited, seenOn } = input;
  const texts = t.result.verdict.short;
  const offer = offerFact(input, today, room, fontScale);
  const content = infoLineContent({ awaited: shopsAwaited, verdict: verdictLineShown(verdict), summary });
  const facts: Fact[] = [];
  let dated = seenOn === null;
  const offerFirst = content !== "verdict" || (verdict?.level === "identified" && offer?.lead === true);
  if (offer && offerFirst) facts.push(offer);
  if (content === "verdict" && verdict) {
    facts.push({ key: "verdict", text: "" });
    const range = verdict.priceRange;
    if (range) {
      const price = (value: number) => formatPrice(value, range.currency, getActiveLocale());
      const prices = range.min === range.max ? texts.onePrice(price(range.min)) : texts.range(price(range.min), price(range.max));
      facts.push(seenOn ? { key: "prices", text: texts.seenOn(prices, seenOn) } : { key: "prices", text: texts.atSearch(prices), silent: true });
      dated = true;
    }
  }
  if (offer && !offerFirst) facts.push(offer);
  if (content === "awaited") facts.push({ key: "awaited", text: t.result.shopsPending });
  if (content === "summary" && summary) facts.push({ key: "summary", text: summary });
  if (!dated && seenOn) facts.push({ key: "seen", text: t.result.pricesSeenOn(seenOn) });
  return facts;
}

/** Les faits de cette pièce sur cet écran. */
export function useResultFacts(input: FactInput | null): Fact[] {
  const { width, fontScale } = useWindowDimensions();
  const today = new Date(useDayStart());
  return input ? resultFacts(input, today, contentWidth(width), fontScale) : [];
}

export function ResultFacts({ facts, verdict, shopsAwaited, reserved }: { facts: Fact[]; verdict: SearchVerdict | undefined; shopsAwaited: boolean; /** Des boutiques ont été attendues pendant cette visite. */ reserved: boolean }) {
  const { fontScale } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  // Point 62 : la plus grande hauteur vue vaut pour UNE taille du texte.
  const [seen, setSeen] = useState<TallestSeen>({ scale: fontScale, height: 0 });
  const least = Math.max(reservedInfoHeight(fontScale, tallestAtScale(seen, fontScale)), FACT_LINES_MAX * lineHeight.caption * Math.max(1, fontScale));
  return (
    <View style={styles.facts} accessibilityLiveRegion="polite" testID="info-line">
      <View
        style={reserved ? { minHeight: least } : null}
        onLayout={(event) => {
          const height = event.nativeEvent.layout.height;
          setSeen((previous) => keepTallest(previous, height, fontScale));
        }}
      >
        <FadeSwap swapKey={infoLineFadeKey(shopsAwaited)} durationMs={fadeMs(INFO_FADE_MS, reduceMotion)}>
          {facts.map((fact, index) =>
            fact.key === "verdict" ? (
              <VerdictLine key={fact.key} verdict={verdict} after={index > 0} />
            ) : (
              <FactLine
                key={fact.key}
                text={fact.text}
                spoken={fact.spoken}
                ink={index === 0 && fact.key === "offer"}
                check={index === 0 && fact.check === true}
                silent={fact.silent}
                testID={TEST_IDS[fact.key]}
              />
            )
          )}
        </FadeSwap>
      </View>
    </View>
  );
}

const TEST_IDS: Record<Exclude<Fact["key"], "verdict">, string> = { prices: "verdict-prix", offer: "mention-offre", summary: "price-summary", awaited: "shops-awaited", seen: "prix-vus-le" };

const styles = themedStyles(() => ({
  facts: { marginTop: space.xs },
}));
