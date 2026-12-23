import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { Piece } from "@/api/types";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import { isForeignPrice, searchCountryFrom } from "@/lib/foreign-shop";
import { formatPrice, formatReadAt } from "@/lib/format";
import { useDayStart } from "@/lib/use-clock";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { openMerchantLink } from "@/lib/merchant-links";
import { useShopWatch } from "@/lib/use-purchase-question";
import { merchantContextFor, merchantMarkFor, opensOfferPage, type IndexedPiece } from "@/lib/result-sections";
import type { ClickPlacement } from "@/lib/price-first";
import { PIECE_CAPTION, pieceCaptionLayout, type PieceCaptionText } from "@/lib/piece-caption";
import { PieceCaption, PieceShopLink } from "@/components/piece-caption";
import { PieceGrid } from "@/components/piece-grid";
import { PieceTile } from "@/components/piece-tile";
import { offerWanted, shownPrice, shownStock } from "@/lib/shop-offer";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { AffiliateMention } from "@/components/affiliate-mention";
import { ActionContextMenu } from "@/components/action-menu";
import type { MenuAction } from "@/lib/native-menus";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";
import { afterForeignScreen } from "@/lib/foreign-screen";

// Carte d'une proposition dans les grilles de l'écran Résultat (« Autres
// propositions » et sections du complément de la voie C). Lot résultats
// lisibles : vignette légère d'abord (la case est petite), et « Voir
// chez … » sur chaque carte, pour aller à la boutique sans remonter. Deux
// zones séparées, jamais l'une dans l'autre : VoiceOver les lit l'une après
// l'autre, et le site garde des éléments cliquables valides.

/** Toucher l'image ou le nom montre la proposition en grand ; le lien, juste
 * dessous, ouvre la boutique. `placement` : sa place à l'écran, pour les
 * statistiques du clic (prix d'abord, lib/price-first.ts). `cheapest` : la
 * moins chère de la devise dominante (lib/result-sort.ts). Retours du build 5 :
 * la seule carte de proposition de l'app, aussi dans les tris par prix (la
 * ligne à petite vignette a disparu). Retours du build 2 (24 novembre 2026) :
 * « Envoyer à un ami » et « Plus disponible ? » ne sont pas sur les cartes
 * (elles prenaient trop de place) ; ils restent seulement sur la grande carte
 * de la pièce choisie (spot/result.tsx). */
/** Retours du build 5 (prix lu sur le site, lib/shop-offer.ts) : l'écran Résultat guette les cartes affichées SANS
 * prix pour demander leur prix, seulement celles qui sont à l'écran (spot/result.tsx). Une carte qui en a besoin se
 * signale (sa vue), puis se retire (null). Sans écran qui guette (autres écrans, serveur sans `shopOffers`) : rien. */
export const OfferWatchContext = createContext<((matchId: string, node: View | null) => void) | null>(null);

/** Charte d'homogénéité (règle R4 ; décision du fondateur du 16 décembre 2026 : « une application homogène,
 * élégante… ») : l'appui long sur une carte ouvre le menu d'iOS avec les actions de la pièce, les mêmes que la rangée
 * de la grande carte (« Garder », « Je l'ai achetée › », « Partager », « Signaler un résultat incohérent › »), données
 * par l'écran Résultat ; VoiceOver les garde (ses actions). Sans écran qui les donne : aucun menu, rien ne change. */
export const ProposalMenuContext = createContext<((piece: Piece) => MenuAction[]) | null>(null);

/** Le prix d'une carte, tel qu'affiché : celui de Google, ou celui lu sur le site (« à partir de » s'il y en a plusieurs). */
export function cardPriceText(piece: Pick<Piece, "priceFrom" | "currency" | "shopOffer" | "priceReadOnSite">): string | null {
  const price = shownPrice(piece);
  if (!price) return null;
  const text = formatPrice(price.amount, price.currency, getActiveLocale());
  return price.from ? t.result.shopPrice.from(text) : text;
}

/** Le stock dit par Google au moment de la recherche (celui lu sur le site reste sur la grande pièce). */
function cardStock(piece: Piece): string | null {
  const stock = shownStock(piece);
  if (!stock || stock.read) return null;
  return stock.inStock ? t.result.stock.inStock : t.result.stock.soldOut;
}

/** Ce que dit la légende commune (version 6, components/piece-caption.tsx) : le nom, puis le prix, « Le moins cher » ou le
 * stock. Le stock qui ne tient pas à côté du prix rejoint la note, sous le lien : les liens voisins restent alignés. */
function cardCaption(piece: Piece, cheapest: boolean, width: number, fontScale: number): PieceCaptionText {
  const text = { name: piece.name, price: cardPriceText(piece), state: cheapest ? t.result.cheapestBadge : null };
  const detail = cheapest ? null : cardStock(piece);
  return detail && !pieceCaptionLayout({ ...text, detail }, null, width, fontScale).detailBelow ? { ...text, detail } : { ...text, detail: null };
}
const priceLine = (text: PieceCaptionText) => Boolean(text.price || text.state || text.detail);

/** Version 6 : une grille de propositions (deux colonnes, la grille commune) ; les cases voisines s'alignent. */
export function ProposalGrid({ items, onSelect, placements, cheapestIndex = null }: { items: readonly IndexedPiece[]; onSelect: (index: number) => void; placements?: ReadonlyMap<number, ClickPlacement>; cheapestIndex?: number | null }) {
  return (
    <PieceGrid
      items={items}
      keyOf={(item) => item.piece.id}
      renderCell={({ piece, index }, { width, neighbour }) => (
        <ProposalCard
          piece={piece}
          onSelect={() => onSelect(index)}
          placement={placements?.get(index)}
          cheapest={index === cheapestIndex}
          width={width}
          neighbour={neighbour?.piece}
          neighbourCheapest={neighbour?.index === cheapestIndex}
        />
      )}
    />
  );
}

export function ProposalCard({
  piece,
  onSelect,
  placement,
  cheapest = false,
  width,
  neighbour,
  neighbourCheapest = false,
}: {
  piece: Piece;
  onSelect: () => void;
  placement?: ClickPlacement;
  cheapest?: boolean;
  /** La largeur de la case, calculée par la grille (jamais mesurée : le menu d'iOS la reçoit dès le premier rendu). */
  width: number;
  /** La case voisine de la même rangée : noms, prix et liens à la même hauteur dans les deux. */
  neighbour?: Piece;
  neighbourCheapest?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  const text = cardCaption(piece, cheapest, width, fontScale);
  const beside = neighbour ? cardCaption(neighbour, neighbourCheapest, width, fontScale) : null;
  const layout = pieceCaptionLayout(text, beside, width, fontScale);
  const stock = cardStock(piece);
  const label = [piece.name, piece.merchantName, text.price, text.state, stock ? `${stock}, ${t.result.stock.source}` : null].filter(Boolean).join(", ");
  // Retours du build 5 : sans prix, la carte se signale à l'écran qui guette ; il demande son prix une fois à l'écran.
  const watch = useContext(OfferWatchContext);
  const menuFor = useContext(ProposalMenuContext);
  const actions = menuFor ? menuFor(piece) : [];
  const wanted = watch !== null && offerWanted(piece, true);
  const root = useRef<View>(null);
  useEffect(() => {
    if (!wanted || !watch) return;
    watch(piece.id, root.current);
    return () => watch(piece.id, null);
  }, [wanted, watch, piece.id]);

  return (
    <View ref={root} collapsable={false}>
      {/* La carte soulevée (iPhone) a la largeur calculée de la case. */}
      <ActionContextMenu actions={actions} width={width}>
        {(menu) => (
          <Pressable onPress={onSelect} {...menu} style={({ pressed }) => (pressed ? pressedStyle : null)} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t.result.showLargeHint}>
            {/* Rien n'est posé sur la photo : « Le moins cher » suit le prix. */}
            <PieceTile variant="grid" size="card" hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} edgeColor={piece.edgeColor} />
            <PieceCaption text={text} layout={layout} />
            {/* Sans prix à côté d'une case qui en a un : sa ligne est gardée, les liens restent alignés. */}
            {!priceLine(text) && beside && priceLine(beside) ? <View style={{ height: PIECE_CAPTION.price + layout.priceHeight }} /> : null}
          </Pressable>
        )}
      </ActionContextMenu>
      {piece.merchantUrl ? <ShopLink piece={piece} placement={placement} width={width} /> : null}
      <CardNote piece={piece} stock={text.detail ? null : stock} width={width} />
    </View>
  );
}

/** Au-delà de cette taille du texte, la note d'une case n'est plus coupée. */
const NOTE_WHOLE_FROM = 1.3;

/** Sous le lien, une seule note grise, sans pictogramme : d'abord ce dont il faut se méfier (un prix inhabituellement bas, une
 * boutique à l'étranger), puis la boutique quand le lien mène à la page de l'offre, le stock qui ne tenait pas à côté du prix,
 * la mention de la boutique, un prix lu sur le site. Deux lignes ; un prix inhabituellement bas, trois mentions ou un texte
 * agrandi : tout est écrit. Leur explication est dans « À propos » ; VoiceOver entend aussi quand le prix a été lu. */
function CardNote({ piece, stock, width }: { piece: Piece; stock: string | null; width: number }) {
  const dayStart = useDayStart();
  const { fontScale } = useWindowDimensions();
  const readAt = shownPrice(piece)?.read && piece.shopOffer ? formatReadAt(piece.shopOffer.readAt, getActiveLocale(), new Date(dayStart)) : null;
  const shop = opensOfferPage(piece) ? piece.merchantName : null;
  const mark = piece.offerMark ? t.result.offerMark[piece.offerMark] : null;
  const wary = piece.offerMark === "unusual_price";
  const parts = [
    wary ? mark : null,
    isForeignPrice(piece.priceFrom, piece.currency, searchCountryFrom(acceptLanguage())) ? t.firstTry.foreignShop : null,
    shop,
    stock,
    wary ? null : mark,
    shownPrice(piece)?.read ? t.result.shopPrice.label : null,
  ].filter((part): part is string => Boolean(part));
  if (parts.length === 0) return null;
  // Une phrase : la majuscule en tête seulement (et au nom de la boutique).
  const note = parts.map((part, index) => (index === 0 || part === shop ? part : part.charAt(0).toLocaleLowerCase() + part.slice(1))).join(", ");
  return (
    // Le toucher passe au lien, dont la zone de 44 points s'étend ici.
    <View pointerEvents="none" accessible accessibilityLabel={[note, readAt].filter(Boolean).join(", ")} testID="mention-offre">
      <Text style={styles.note} numberOfLines={wary || parts.length > 2 || fontScale > NOTE_WHOLE_FROM ? undefined : 2} maxFontSizeMultiplier={wordSafeMaxScale(note, font.caption, width)}>
        {note}
      </Text>
    </View>
  );
}

/** Même lien que le bouton de la grande carte, par le point
 * de passage unique (openMerchantLink : adresses web seulement, clic suivi).
 * Le lien de secours, si le navigateur bloque l'ouverture, est celui
 * qu'openMerchantLink renvoie, donc déjà vérifié. La mention « Lien
 * affilié » est écrite sous le lien (et lue avec lui par VoiceOver).
 * Version 6 : le nom de la boutique et le carré fléché (on quitte l'app) ; VoiceOver lit « Voir chez … ».
 * Parcours 3 : l'écran Résultat guette le retour de la boutique pour CETTE
 * pièce (« Vous l'avez achetée ? », lib/use-purchase-question.ts) ; l'appel
 * openMerchantLink lui est confié tel quel. Sans écran qui guette, rien ne
 * change. */
function ShopLink({ piece, placement, width }: { piece: Piece; placement?: ClickPlacement; width: number }) {
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const shop = useShopWatch();
  const offerPage = opensOfferPage(piece);
  const spoken = offerPage ? t.result.viewOffer : t.result.viewAt(piece.merchantName ?? "");
  const isAffiliate = isAffiliateLink(piece);

  async function handlePress() {
    const url = piece.affiliateUrl ?? piece.merchantUrl;
    if (!url) return;
    setBlockedUrl(null);
    const outcome = await shop.open(
      merchantContextFor(piece),
      () => openMerchantLink({ matchId: piece.real ? piece.id : null, url, context: merchantContextFor(piece), placement, mark: merchantMarkFor(piece) }),
      piece
    );
    if (outcome.blocked) setBlockedUrl(outcome.url);
  }

  return (
    <View>
      <PieceShopLink
        label={offerPage || !piece.merchantName ? spoken : piece.merchantName}
        onPress={handlePress}
        width={width}
        // Le nom de la pièce : parmi les liens de la page (rotor de VoiceOver), « Voir chez … » seul serait ambigu.
        accessibilityLabel={[spoken, piece.name, isAffiliate ? t.result.affiliateDisclosure : null].filter(Boolean).join(", ")}
      />
      <AffiliateMention isAffiliate={isAffiliate} />
      {blockedUrl ? (
        <Pressable
          onPress={() => {
            afterForeignScreen(WebBrowser.openBrowserAsync(blockedUrl)).catch(() => {});
            setBlockedUrl(null);
          }}
          accessibilityRole="link"
        >
          <Text style={styles.blockedLink}>{t.result.merchantLinkBlocked}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  blockedLink: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, fontWeight: "600", marginTop: space.sm, alignSelf: "flex-start" },
}));
