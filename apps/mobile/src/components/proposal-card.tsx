import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { Piece } from "@/api/types";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { lienSouligne, RETRAIT_DU_TRAIT } from "@/theme/accent";
import { getActiveLocale, t } from "@/i18n";
import { formatPrice } from "@/lib/format";
import { openMerchantLink } from "@/lib/merchant-links";
import { useShopWatch } from "@/lib/use-purchase-question";
import { hasMarks, merchantContextFor, merchantMarkFor, opensOfferPage } from "@/lib/result-sections";
import type { ClickPlacement } from "@/lib/price-first";
import { PieceTile } from "@/components/piece-tile";
import { placeOf } from "@/components/photo-flight";
import type { Place } from "@/lib/photo-flight";
import { TILE_RATIO } from "@/lib/piece-image";
import { ForeignShopNote } from "@/components/foreign-shop-note";
import { OfferMarkNote } from "@/components/offer-mark";
import { StockNote } from "@/components/stock-note";
import { ShopPriceNote } from "@/components/shop-price-note";
import { offerWanted, shownPrice, shownStock } from "@/lib/shop-offer";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { AffiliateMention } from "@/components/affiliate-mention";
import { useAffiliateNow } from "@/lib/use-rewards";
import { ActionContextMenu } from "@/components/action-menu";
import type { MenuAction } from "@/lib/native-menus";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";
import { afterForeignScreen } from "@/lib/foreign-screen";
import { fractionCellWidth, twoColumnCellWidth } from "@/lib/cell-width";
import { cappedType } from "@/lib/capped-type";
import { ACCESSIBILITY_TEXT_SCALE_FROM, cardNameMaxScale, centeredSlack, oneLineMaxScale, shopPriceStacked, sideBySideMaxScale, wordSafeMaxScale, widestWord } from "@/lib/text-fit";

// Carte d'une proposition dans les grilles de l'écran Résultat (« Autres
// propositions » et sections du complément de la voie C). Lot résultats
// lisibles : vignette légère d'abord (la case est petite), et « Voir
// chez … » sur chaque carte, pour aller à la boutique sans remonter. Deux
// zones séparées, jamais l'une dans l'autre : VoiceOver les lit l'une après
// l'autre, et le site garde des éléments cliquables valides.

/** Toucher l'image ou le nom montre la proposition en grand ; le lien, juste
 * dessous, ouvre la boutique. `placement` : sa place à l'écran, pour les
 * statistiques du clic (lib/price-first.ts). `cheapest` : la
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

/** « L'autre proposition monte » (26 décembre 2026) : la carte touchée dit d'abord où est sa photo ; l'écran Résultat la fait
 * grandir jusqu'à la grande image (components/photo-swap.tsx). Sans écran qui la prend : rien. */
export const ProposalLiftContext = createContext<((tile: () => Place | null) => void) | null>(null);

/** Le prix d'une carte, tel qu'affiché : celui de Google, ou celui lu sur le site (« à partir de » s'il y en a plusieurs). */
export function cardPriceText(piece: Pick<Piece, "priceFrom" | "currency" | "shopOffer" | "priceReadOnSite">): string | null {
  const price = shownPrice(piece);
  if (!price) return null;
  const text = formatPrice(price.amount, price.currency, getActiveLocale());
  return price.from ? t.result.shopPrice.from(text) : text;
}

/** Le prix tel qu'écrit à côté de la boutique, sur la même ligne (« · 129 € »). */
function besideShop(price: string): string {
  return `\u00a0· ${price}`;
}

/** « <boutique> · <prix> » d'une carte de `width` points passe-t-il sur deux lignes (la boutique, puis le prix) ?
 * Toujours pour un prix « à partir de » (relecture du lot « résultats-données ») ; recette du lot 8 au simulateur
 * (point 76, limite AX5 : « M. · 129 € ») : aussi quand, aux tailles d'accessibilité, la boutique et le prix entiers ne
 * tiennent plus ensemble sur la ligne (lib/text-fit.ts, shopPriceStacked). À la taille normale, rien ne change. */
export function cardShopPriceStacked(piece: Pick<Piece, "merchantName" | "priceFrom" | "currency" | "shopOffer" | "priceReadOnSite">, width: number, fontScale: number): boolean {
  if (shownPrice(piece)?.from === true) return true;
  const price = cardPriceText(piece);
  if (!price || !piece.merchantName) return false;
  const priceText = besideShop(price);
  return shopPriceStacked(piece.merchantName, priceText, width, fontScale, oneLineMaxScale(priceText, font.caption, width));
}

export function ProposalCard({
  piece,
  onSelect,
  placement,
  cheapest = false,
  column,
  rowHasMarks,
  neighbour,
}: {
  piece: Piece;
  onSelect: () => void;
  placement?: ClickPlacement;
  cheapest?: boolean;
  /** Grille de deux colonnes à 8 pt (lot « fidélité aux maquettes ») : la moitié de la largeur, l'écart porté par la carte. Absent : 48 %, comme avant. */
  column?: "left" | "right";
  /** Grille : la carte voisine de la même rangée a une mention (rowHasMarks) ; la rangée des mentions est alors
   * réservée, même vide, pour que « Voir chez … » soit à la même hauteur dans les deux cartes. Absent : cette carte seule. */
  rowHasMarks?: boolean;
  /** Grille : la carte voisine de la même rangée (point 76). Quand sa boutique et son prix passent sur deux lignes aux
   * tailles d'accessibilité, ceux de cette carte aussi : « Voir chez … » reste à la même hauteur dans les deux cartes. */
  neighbour?: Piece;
}) {
  const price = cardPriceText(piece);
  const label = [piece.name, piece.merchantName, price, cheapest ? t.result.cheapestBadge : null].filter(Boolean).join(", ");
  const marksRow = hasMarks(piece) || rowHasMarks === true;
  // Le stock lu sur la page de la boutique ne se montre pas sur ces petites cartes (components/stock-note.tsx).
  const stock = shownStock(piece);
  const stockShown = stock !== null && !stock.read;
  // Retours du build 5 : sans prix, la carte se signale à l'écran qui guette ; il demande son prix une fois à l'écran.
  const watch = useContext(OfferWatchContext);
  const menuFor = useContext(ProposalMenuContext);
  const actions = menuFor ? menuFor(piece) : [];
  const wanted = watch !== null && offerWanted(piece, true);
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la carte, calculée (la fenêtre,
  // les marges de l'écran Résultat, l'écart des deux colonnes ; sans colonne, 48 % : lib/cell-width.ts), jamais mesurée.
  // Donnée au menu d'iOS dès le premier rendu, et aux textes comme largeur maximale : un nom ou une boutique longs se
  // coupent dans la carte, le prix reste entier.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const cardWidth = column === undefined ? fractionCellWidth(windowWidth, { fraction: 0.48 }) : twoColumnCellWidth(windowWidth);
  // Relecture du lot : « à partir de 49 € » est long ; il passe sous le nom de la boutique pour n'être jamais coupé.
  // Point 76 : de même, aux tailles d'accessibilité, quand la boutique et le prix entiers ne tiennent plus ensemble sur
  // la ligne (ici ou chez la voisine de la rangée) ; la boutique a sa ligne (raccourcie là si besoin), le prix la sienne.
  const stacked =
    cardShopPriceStacked(piece, cardWidth, fontScale) ||
    (fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM && neighbour !== undefined && cardShopPriceStacked(neighbour, cardWidth, fontScale));
  const root = useRef<View>(null);
  // La photo, en haut de la carte : mesurée sur la carte, hors du menu d'iOS (dedans, la fenêtre n'est pas la bonne).
  const lift = useContext(ProposalLiftContext);
  const photoPlace = (): Place | null => {
    const card = root.current && placeOf(root.current);
    return card ? { x: card.x + (column === "right" ? COLUMN_GAP : 0), y: card.y, width: cardWidth, height: cardWidth / TILE_RATIO } : null;
  };
  const select = () => {
    lift?.(photoPlace);
    onSelect();
  };
  useEffect(() => {
    if (!wanted || !watch) return;
    watch(piece.id, root.current);
    return () => watch(piece.id, null);
  }, [wanted, watch, piece.id]);

  return (
    <View style={column === undefined ? styles.card : [styles.cardColumn, column === "left" ? styles.cardLeft : styles.cardRight]} ref={root} collapsable={false}>
      {/* La carte soulevée (iPhone) a la largeur calculée `cardWidth` (la colonne de la carte, moins l'écart). */}
      <ActionContextMenu actions={actions} width={cardWidth}>
        {(menu) => (
          <Pressable onPress={select} {...menu} style={({ pressed }) => (pressed ? pressedStyle : null)} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t.result.showLargeHint}>
            {/* La tuile « Écrin » des grilles (components/piece-tile.tsx) ; le libellé est celui du bouton. */}
            <View>
              <PieceTile variant="grid" size="card" hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} edgeColor={piece.edgeColor} />
              {/* Lot « finitions de l'œil » : « Le moins cher » posé sur le coin de la photo, pour que les lignes de la
                  carte restent alignées sur celles de sa voisine (lu avec la carte : son libellé le contient). */}
              {cheapest ? <CheapestBadge onTile /> : null}
            </View>
            {/* Plus grande taille du texte (recette du build 12, point 69 : « Escar / pins ») : le nom ne grandit que tant que
                chacun de ses mots tient sur la largeur de la carte (lib/text-fit.ts) ; il passe à la ligne entre eux. Point
                80 d : à la même taille que celui de la carte voisine (lib/text-fit.ts, cardNameMaxScale). */}
            <Text style={[styles.cardName, { maxWidth: cardWidth }]} numberOfLines={2} maxFontSizeMultiplier={cardNameMaxScale(piece.name, cardWidth, fontScale, neighbour?.name)}>
              {piece.name}
            </Text>
            {/* Le prix n'est jamais coupé : c'est le nom de la boutique qui se raccourcit (lot « finitions de l'œil »). */}
            <ShopAndPrice shop={piece.merchantName} price={price} stacked={stacked} maxWidth={cardWidth} />
            {/* Lot premier essai : prix dans la devise d'un autre pays que celui de la recherche. */}
            <ForeignShopNote piece={piece} compact />
          </Pressable>
        )}
      </ActionContextMenu>
      {/* Côte à côte quand elles tiennent (« Boutique connue · En stock »), sinon l'une sous l'autre (retours du build 3).
          Rien à dire dans la rangée (ni ici ni chez la voisine) : pas de rangée (ses marges négatives, rythme de la
          maquette 5, ne tirent rien sur le prix). La voisine en a une : rangée vide de même hauteur (cartes alignées). */}
      {marksRow ? (
        <View style={[styles.marks, marksPull(fontScale)]}>
          {/* Boutiques douteuses : « Boutique connue » ou « Prix inhabituellement bas ». Croquis 47 (validé par le fondateur
              le 16 décembre 2026) : les mentions restent écrites, sans « ⓘ » ; leur explication est dans « À propos ». */}
          <OfferMarkNote piece={piece} maxWidth={cardWidth} />
          {/* Stock affiché : « En stock » ou « Épuisée » d'après Google (components/stock-note.tsx). Le « · » est posé dans
              l'écart, à gauche de la mention : passée à la ligne, il sort de la rangée, qui le coupe (jamais un point seul). */}
          {/* Essai du build 17 (1er janvier 2027) : sans stock à dire, pas de zone vide ; son écart décalait « Prix lu sur le site »
              vers la droite. */}
          {stockShown ? (
            <View style={styles.stock}>
              {piece.offerMark ? (
                <Text style={styles.markDot} accessible={false}>
                  ·
                </Text>
              ) : null}
              <StockNote piece={piece} withReadStock={false} maxWidth={cardWidth} />
            </View>
          ) : null}
          {/* Retours du build 5 : « Prix lu sur le site » (components/shop-price-note.tsx). */}
          <ShopPriceNote piece={piece} maxWidth={cardWidth} />
        </View>
      ) : null}
      {/* Sous une rangée de mentions, le lien ne remonte pas : sa zone de 44 points s'arrête sous leur texte
          (correctif du lot « finitions de l'œil » : toucher « En stock » n'ouvre jamais la boutique). */}
      {piece.merchantUrl ? <ShopLink piece={piece} placement={placement} tight={!marksRow} width={cardWidth} /> : null}
    </View>
  );
}

/** « <boutique> · <prix> » sur une ligne : le nom de la boutique se raccourcit
 * (points de suspension), le prix reste entier, à toutes les largeurs et en
 * grand texte (lot « finitions de l'œil »). Lu avec la carte (son libellé).
 * `stacked` (relecture du lot « résultats-données ») : un prix « à partir de »
 * est trop long pour partager la ligne à 320 points ou en grand texte ; il
 * passe sur sa propre ligne sous la boutique et peut aller à la ligne, jamais
 * coupé. Recette du lot 8 (point 76) : aussi aux tailles d'accessibilité quand la
 * boutique et le prix entiers ne tiennent plus ensemble (cardShopPriceStacked) ;
 * jusqu'à la plus grande taille ordinaire, les autres cartes ne changent pas. */
export function ShopAndPrice({ shop, price, stacked = false, maxWidth }: { shop: string | null | undefined; price: string | null; stacked?: boolean; maxWidth?: number }) {
  if (!shop && !price) return null;
  // Point 41 (17 décembre 2026) : la largeur calculée de la carte, quand elle est donnée (jamais plus large qu'elle).
  const bound = maxWidth === undefined ? null : { maxWidth };
  // Plus grande taille du texte (retours du build 11, point 69) : le prix, jamais coupé ni raccourci, ne grandit que tant
  // qu'il tient sur la largeur de la carte (lib/text-fit.ts) : en entier sur sa ligne d'une ligne (la boutique se
  // raccourcit à côté) ; mot à mot quand il a sa propre ligne et peut passer à la ligne (« à partir de »).
  const priceText = price === null ? "" : shop && !stacked ? besideShop(price) : price;
  const priceCap = maxWidth === undefined ? undefined : stacked ? wordSafeMaxScale(priceText, font.caption, maxWidth) : oneLineMaxScale(priceText, font.caption, maxWidth);
  if (stacked) {
    return (
      <View style={[styles.cardMetaStack, bound]}>
        {shop ? (
          <Text style={styles.cardMeta} numberOfLines={1}>
            {shop}
          </Text>
        ) : null}
        {price ? <Text style={styles.cardMeta} maxFontSizeMultiplier={priceCap}>{price}</Text> : null}
      </View>
    );
  }
  return (
    <View style={[styles.cardMetaRow, bound]}>
      {shop ? (
        <Text style={[styles.cardMeta, styles.cardShop]} numberOfLines={1}>
          {shop}
        </Text>
      ) : null}
      {price ? (
        <Text style={[styles.cardMeta, styles.cardPrice]} numberOfLines={1} maxFontSizeMultiplier={priceCap}>
          {priceText}
        </Text>
      ) : null}
    </View>
  );
}

/** Retours du build 11 (point 68, capture au texte ×1,8 : « Le moins c… ») : la pastille posée sur la photo d'une carte
 * ne se coupe plus. Son texte grandit jusqu'à 1,4 fois (R20 : la tuile, elle, ne grandit pas avec lui) ; s'il ne tient
 * toujours pas, il passe à la ligne, dans la tuile. Ailleurs (la grande carte), il suit le réglage sans borne. */
const TILE_BADGE_MAX_SCALE = 1.4;

/** Pastille « Le moins cher » (lib/result-sort.ts, cheapestIndex) : sur une
 * carte, une ligne de la liste triée ou la grande carte. Lue avec la carte
 * par VoiceOver (son libellé la contient). `onTile` : posée sur le coin de la
 * photo d'une carte de grille (elle ne décale plus les lignes de la carte).
 * Point 68 : jamais coupée (« Le moins c… ») ; un texte trop long passe à la ligne. */
export function CheapestBadge({ onTile = false, inline = false }: { onTile?: boolean; inline?: boolean } = {}) {
  const badge = (
    <View style={onTile ? [styles.badge, styles.badgeOnTile] : inline ? [styles.badge, styles.badgeInline] : styles.badge} testID="cheapest-badge">
      {onTile ? (
        <Text style={styles.badgeLabel} maxFontSizeMultiplier={TILE_BADGE_MAX_SCALE}>
          {t.result.cheapestBadge}
        </Text>
      ) : (
        <Text style={styles.badgeLabel}>{t.result.cheapestBadge}</Text>
      )}
    </View>
  );
  // Sur la photo : une zone posée à 8 points des bords gauche ET droit de la tuile ; la pastille y garde sa largeur
  // de contenu, bornée par la zone (au grand texte, son texte passe à la ligne dans la tuile, jamais au-delà).
  return onTile ? (
    <View style={styles.badgeOnTileZone} pointerEvents="none">
      {badge}
    </View>
  ) : (
    badge
  );
}

/** Même lien et même libellé que le bouton de la grande carte, par le point
 * de passage unique (openMerchantLink : adresses web seulement, clic suivi).
 * Le lien de secours, si le navigateur bloque l'ouverture, est celui
 * qu'openMerchantLink renvoie, donc déjà vérifié. La mention « Lien
 * affilié » est écrite sous le lien (et lue avec lui par VoiceOver) ; ce
 * qu'elle signifie se lit sur la grande carte, en touchant la pièce.
 * Parcours 3 : l'écran Résultat guette le retour de la boutique pour CETTE
 * pièce (« Vous l'avez achetée ? », lib/use-purchase-question.ts) ; l'appel
 * openMerchantLink lui est confié tel quel. Sans écran qui guette, rien ne
 * change. */
function ShopLink({ piece, placement, tight = false, width }: { piece: Piece; placement?: ClickPlacement; tight?: boolean; width: number }) {
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const shop = useShopWatch();
  const label = opensOfferPage(piece) ? t.result.viewOffer : t.result.viewAt(piece.merchantName ?? "");
  const { fontScale } = useWindowDimensions();
  // Recette à la plus grande taille du texte (point 69 : « Voir … » posé sur le « › ») : le libellé et sa flèche ne
  // grandissent que tant que le plus large mot du libellé tient à côté de la flèche, sur la largeur de la carte.
  const linkCap = sideBySideMaxScale(width, [
    { text: widestWord(label), size: font.caption },
    { text: "\u00a0›", size: font.caption },
  ]);
  // Le même « › » sous chaque carte, à des plafonds différents : la taille est écrite en clair (lib/capped-type.ts).
  const linkType = cappedType(font.caption, lineHeight.caption, fontScale, linkCap);
  const isAffiliate = useAffiliateNow(isAffiliateLink(piece), piece.merchantUrl);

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
    <>
      <Pressable
        onPress={handlePress}
        style={({ pressed }) => [styles.shopLink, tight ? [styles.shopLinkTight, linkPull(fontScale)] : null, pressed ? pressedStyle : null]}
        accessibilityRole="link"
        // Le nom de la pièce : parmi les liens de la page (rotor de VoiceOver), « Voir chez … » seul serait ambigu.
        accessibilityLabel={[label, piece.name, isAffiliate ? t.result.affiliateDisclosure : null].filter(Boolean).join(", ")}
      >
        {/* Une seule ligne (lot « finitions de l'œil ») : le libellé souligné se raccourcit (points de suspension),
            le « › », hors du soulignement et du texte raccourci, reste toujours visible. */}
        <View style={styles.shopLinkLine}>
          <Text style={[styles.shopLinkLabel, linkType]} numberOfLines={1} allowFontScaling={false}>
            {label}
          </Text>
          <Text style={[styles.shopLinkChevron, linkType]} allowFontScaling={false}>
            {"\u00a0›"}
          </Text>
        </View>
      </Pressable>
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
    </>
  );
}

/** Les marges négatives de la maquette 5 (styles `marks` et `shopLinkTight` ci-dessous) : la rangée des mentions remonte
 * de 5 points vers le prix et le lien de 8 vers elle ; sans mentions, le lien remonte de 6 vers le prix. */
export const CARD_PULL = { marksTop: 5, marksBottom: 8, linkTop: 6, marksBox: 32 } as const;

/** Plus grande taille du texte (recette du build 12, point 69 : « Voir chez … » posé sur « En stock » et sur le « · »).
 * Ces marges reprennent le vide des zones de 32 et 44 points autour des lignes de 12 sur 16 ; quand le texte agrandi
 * remplit ces zones, elles se réduisent d'autant (lib/text-fit.ts, centeredSlack) et aucun texte n'en recouvre un autre.
 * À la taille normale (8 et 14 points de vide, plus que les 5, 8 et 6 repris), rien ne change : pas de style en plus. */
function marksPull(fontScale: number) {
  const top = Math.min(CARD_PULL.marksTop, centeredSlack(lineHeight.caption, fontScale, CARD_PULL.marksBox));
  const bottom = Math.min(CARD_PULL.marksBottom, centeredSlack(lineHeight.caption, fontScale));
  return top < CARD_PULL.marksTop || bottom < CARD_PULL.marksBottom ? { marginTop: -top, marginBottom: -bottom } : null;
}
function linkPull(fontScale: number) {
  const top = Math.min(CARD_PULL.linkTop, centeredSlack(lineHeight.caption, fontScale));
  return top < CARD_PULL.linkTop ? { marginTop: -top } : null;
}

// Mêmes mesures que l'ancienne carte de la grille ; le lien a la zone
// tactile minimale (44 points).
/** L'écart des deux colonnes, porté par moitié par chaque carte. */
const COLUMN_GAP = 4;

const styles = themedStyles(() => ({
  card: { width: "48%" },
  cardColumn: { width: "50%" },
  cardLeft: { paddingRight: COLUMN_GAP },
  cardRight: { paddingLeft: COLUMN_GAP },
  // Rythme de la maquette 5 (lot « finitions de l'œil ») : environ 21 points d'axe à axe entre le prix et la
  // mention, 24 entre la mention et « Voir chez … » ; les zones touchables (32 et 44 points) débordent sur
  // l'espace vide de leurs voisines, sans les recouvrir.
  // Sous les mentions (32 points, texte de 12 centré : 8 points vides en bas), le lien commence où finit leur texte :
  // marginBottom -8 seul, jamais de marge négative du lien en plus (shopLinkTight). minHeight : rangée vide réservée.
  marks: { flexDirection: "row", flexWrap: "wrap", columnGap: space.md, marginTop: -5, marginBottom: -8, alignItems: "center", minHeight: 32, overflow: "hidden" },
  stock: { flexDirection: "row", alignItems: "center", flexShrink: 1, maxWidth: "100%" },
  markDot: { position: "absolute", left: -space.md, width: space.md, textAlign: "center", fontSize: font.label, color: color.acier },
  // Deux lignes réservées : les rangées restent alignées (minHeight, jamais height).
  cardName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: "500", color: color.encre, marginTop: 8, minHeight: 2 * lineHeight.secondary },
  cardMetaRow: { flexDirection: "row", marginTop: 2 },
  cardMeta: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  cardShop: { flexShrink: 1 },
  cardPrice: { flexShrink: 0 },
  cardMetaStack: { marginTop: 2 },
  shopLink: { minHeight: size.touchTarget, justifyContent: "center" },
  // Carte de grille : la zone de 44 points remonte sur l'espace vide de la ligne d'au-dessus.
  shopLinkTight: { marginTop: -6 },
  shopLinkLine: { flexDirection: "row", alignItems: "center" },
  shopLinkLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, flexShrink: 1 },
  shopLinkChevron: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, flexShrink: 0 },
  blockedLink: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: "600", marginBottom: space.xs + RETRAIT_DU_TRAIT, alignSelf: "flex-start" },
  // Pastille pleine : l'encre sur le bronze (contraste AA vérifié, tests/contrast.test.ts).
  badge: { alignSelf: "flex-start", backgroundColor: color.signe, borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 2, marginTop: 4 },
  badgeLabel: { fontSize: font.label, color: color.surSigne, fontWeight: "600" },
  badgeOnTileZone: { position: "absolute", top: space.sm, left: space.sm, right: space.sm, alignItems: "flex-start" },
  badgeOnTile: { marginTop: 0, maxWidth: "100%" },
  // Sur la rangée des mentions de la grande carte : centrée sur la ligne, sans marge.
  badgeInline: { marginTop: 0, alignSelf: "center" },
}));
