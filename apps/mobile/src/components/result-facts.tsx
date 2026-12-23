import { useState } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import type { SearchVerdict } from "@monapp/shared-types";
import type { Piece } from "@/api/types";
import { getActiveLocale, t } from "@/i18n";
import { CheckIcon } from "@/components/icons";
import { FadeSwap } from "@/components/fade-swap";
import { VerdictLine, verdictLineShown } from "@/components/verdict-line";
import { formatReadAt } from "@/lib/format";
import { shownPrice, shownStock } from "@/lib/shop-offer";
import { INFO_FADE_MS, infoLineContent, infoLineFadeKey, keepTallest, reservedInfoHeight, tallestAtScale, type TallestSeen } from "@/lib/shops-wave";
import { useDayStart } from "@/lib/use-clock";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { fadeMs } from "@/lib/waiting-timeline";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : les faits de la pièce, entre son prix et « Voir chez … » : trois lignes de 13 au plus, sans pastille.
// 1. ce qu'on sait de l'offre, à l'encre avec la coche : « Boutique connue, en stock, le moins cher » ;
// 2. ce que disent les boutiques (le verdict, sinon les prix trouvés, sinon « D'autres boutiques arrivent… ») ;
// 3. la place de la pièce (« Meilleure proposition avec prix », ce que le filtre lui reproche, « Prix vus le … »).
// Aucune pièce exacte : c'est dit en premier, à l'encre, et l'offre passe dessous, en gris.
// Boutiques attendues : la place de deux lignes est gardée dès le départ, puis toute la visite ; rien ne descend sous le
// doigt quand elles arrivent (lib/shops-wave.ts). Les mentions sont expliquées dans « À propos de ces résultats ».

type OfferFacts = { text: string; spoken: string; known: boolean } | null;

/** Ce qu'on sait de l'offre, écrit en une phrase ; VoiceOver lit aussi d'où cela vient et quand. */
function useOfferFacts(piece: Piece, cheapest: boolean): OfferFacts {
  const dayStart = useDayStart();
  const stock = shownStock(piece);
  const price = shownPrice(piece);
  const readAt = piece.shopOffer ? formatReadAt(piece.shopOffer.readAt, getActiveLocale(), new Date(dayStart)) : null;
  const parts: { text: string; source?: string | null }[] = [];
  if (piece.offerMark) parts.push({ text: t.result.offerMark[piece.offerMark] });
  if (stock) parts.push({ text: stock.inStock ? t.result.stock.inStock : t.result.stock.soldOut, source: stock.read ? [t.result.shopPrice.stockSource, readAt].filter(Boolean).join(", ") : t.result.stock.source });
  if (price?.read && piece.shopOffer) parts.push({ text: t.result.shopPrice.label, source: readAt });
  if (cheapest) parts.push({ text: t.result.cheapestBadge });
  if (parts.length === 0) return null;
  const lower = (text: string) => text.charAt(0).toLocaleLowerCase() + text.slice(1);
  return {
    text: parts.map((part, index) => (index === 0 ? part.text : lower(part.text))).join(", "),
    spoken: parts.map((part) => [part.text, part.source].filter(Boolean).join(", ")).join(". "),
    known: piece.offerMark === "known_shop" || piece.offerMark === "official_shop",
  };
}

export function ResultFacts({
  piece,
  cheapest,
  verdict,
  summary,
  shopsAwaited,
  rank,
  outside,
  seenOn,
}: {
  piece: Piece;
  /** « Le moins cher » de toutes les propositions (sauf quand `rank` le dit déjà). */
  cheapest: boolean;
  verdict: SearchVerdict | undefined;
  /** « 4 offres, à partir de … », sans verdict. */
  summary: string | null;
  shopsAwaited: boolean;
  /** « Correspond à vos mots », « Autre proposition »… ; null : la meilleure, rien à en dire. */
  rank: string | null;
  /** Ce qui manque à la pièce pour le filtre choisi (elle reste là, estompée). */
  outside: string | null;
  /** « Prix vus le 12 décembre » : une recherche rouverte un autre jour. */
  seenOn: string | null;
}) {
  const { fontScale } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  // Point 62 : la plus grande hauteur vue vaut pour UNE taille du texte.
  const [seen, setSeen] = useState<TallestSeen>({ scale: fontScale, height: 0 });
  const [awaitedHere, setAwaitedHere] = useState(shopsAwaited);
  if (shopsAwaited && !awaitedHere) setAwaitedHere(true);
  const offer = useOfferFacts(piece, cheapest);
  const lookalikes = !shopsAwaited && verdict?.level === "lookalikes";
  const content = infoLineContent({ awaited: shopsAwaited, verdict: verdictLineShown(verdict), summary });
  const offerLine = offer ? (
    <View style={styles.offer} accessible accessibilityLabel={offer.spoken} testID="mention-offre">
      {offer.known && !lookalikes ? (
        <View style={styles.check}>
          <CheckIcon size={13} tint={color.encre} />
        </View>
      ) : null}
      <Text style={[styles.line, lookalikes ? null : styles.ink]}>{offer.text}</Text>
    </View>
  ) : null;
  const last = [rank, outside, seenOn].filter((part) => part !== null);
  return (
    <View style={styles.facts}>
      <View accessibilityLiveRegion="polite" testID="info-line">
        <View
          style={awaitedHere ? { minHeight: reservedInfoHeight(fontScale, tallestAtScale(seen, fontScale)) } : null}
          onLayout={(event) => {
            const height = event.nativeEvent.layout.height;
            setSeen((previous) => keepTallest(previous, height, fontScale));
          }}
        >
          <FadeSwap swapKey={infoLineFadeKey(shopsAwaited)} durationMs={fadeMs(INFO_FADE_MS, reduceMotion)}>
            {lookalikes ? <VerdictLine verdict={verdict} /> : null}
            {offerLine}
            {content === "awaited" ? (
              <Text style={styles.line} testID="shops-awaited">
                {t.result.shopsPending}
              </Text>
            ) : content === "verdict" && !lookalikes ? (
              <VerdictLine verdict={verdict} />
            ) : content === "summary" ? (
              <Text style={styles.line} testID="price-summary">
                {summary}
              </Text>
            ) : null}
          </FadeSwap>
        </View>
      </View>
      {last.length > 0 ? (
        <Text style={[styles.line, outside ? styles.ink : null]}>{last.map((part, index) => (index === 0 ? part : part.charAt(0).toLocaleLowerCase() + part.slice(1))).join(", ")}</Text>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  facts: { marginTop: space.xs },
  offer: { flexDirection: "row", alignItems: "flex-start", gap: space.xs },
  check: { height: lineHeight.caption, justifyContent: "center" },
  line: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  ink: { color: color.encre },
}));
