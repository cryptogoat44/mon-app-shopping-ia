// Build 9, lot « Instagram prévisible » (croquis validé, planche 3 d) : « La pièce trouvée depuis cette vidéo »,
// ouverte depuis la carte « À voir dans Instagram » (components/instagram-elsewhere-card.tsx) ; paramètres `url` (la
// publication) et `key` (la clé « même page » de la pièce). Tous les résultats déjà trouvés pour elle par un autre
// membre (GET /api/video-links/piece), comme une page de résultats : AUCUNE nouvelle recherche, aucun crédit, aucun
// nom ni aucune image de l'autre personne, jamais « Votre pièce », jamais un identifiant. Les prix sont ceux du jour de
// la recherche d'origine (« prix relevés le 3 décembre » ; jamais « vérifiés à l'instant » : rien n'est relu). Les
// boutiques s'ouvrent par le chemin habituel des liens marchands (mention « Lien affilié » comprise). États :
// chargement, pièce plus montrée, erreur, hors ligne. Barre du bas flottante, comme l'écran Résultat.
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView } from "@/components/safe-area";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { VideoFoundPieceDetail, VideoPieceOffer } from "@monapp/shared-types";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { contentWidth, overlineMaxScale, smallestCap, wordSafeMaxScale } from "@/lib/text-fit";
import { surtitre } from "@/theme/surtitre";
import { getActiveLocale, t } from "@/i18n";
import { fetchFoundPiece } from "@/lib/api";
import { formatDayMonth, formatPrice } from "@/lib/format";
import { openMerchantLink } from "@/lib/merchant-links";
import { isNetworkError } from "@/lib/network-error";
import { resultBarCover, resultBottomSpace } from "@/lib/result-tab-bar";
import { closeSpotter } from "@/lib/spot-navigation";
import { FLOATING_BAR } from "@/lib/tab-bar-metrics";
import { useHeroReveal } from "@/lib/use-hero-reveal";
import { useShopWatch } from "@/lib/use-purchase-question";
import { AffiliateMention } from "@/components/affiliate-mention";
import { EmptyState } from "@/components/empty-state";
import { ChevronIcon } from "@/components/icons";
import { LoadFailure } from "@/components/load-failure";
import { Skeleton } from "@/components/skeleton";
import { SpotFlowHeader } from "@/components/spot-flow-header";
import { pressedStyle } from "@/theme/pressed";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { OfferMarkNote } from "@/components/offer-mark";
import { ResultTabBar } from "@/components/result-tab-bar";
import { SpotImage } from "@/components/spot-image";
import { themedStyles } from "@/theme/themed-styles";

const KEY = /^[0-9a-f]{64}$/;

type PageState = { kind: "loading" } | { kind: "ready"; detail: VideoFoundPieceDetail } | { kind: "gone" } | { kind: "failed"; offline: boolean };

/** Une autre boutique de la même pièce : « boutique — prix › », ouverte comme tous les liens marchands ; dessous, hors de
 * la zone du lien, la mention des boutiques douteuses décidée par le serveur (« Prix inhabituellement bas »…), comme sur
 * l'écran Résultat et la page look. */
function OfferRow({ offer }: { offer: VideoPieceOffer }) {
  const shop = useShopWatch();
  const name = offer.merchantName ?? offer.brand ?? offer.productName;
  const price = offer.priceValue !== null ? formatPrice(offer.priceValue, offer.currency, getActiveLocale()) : null;
  const label = [t.merchant.viewAt(name), price, offer.isAffiliate ? t.result.affiliateDisclosure : null].filter(Boolean).join(", ");
  return (
    <View>
      <Pressable
        onPress={() => void shop.open("result", () => openMerchantLink({ matchId: null, url: offer.merchantUrl, context: "result" }))}
        style={({ pressed }) => [styles.offer, pressed ? pressedStyle : null]}
        accessibilityRole="link"
        accessibilityLabel={label}
      >
        <View style={styles.offerText}>
          <Text style={styles.offerName} numberOfLines={2}>
            {name}
          </Text>
          <AffiliateMention isAffiliate={offer.isAffiliate} url={offer.merchantUrl} />
        </View>
        {price ? <Text style={styles.offerPrice}>{price}</Text> : null}
        {/* La flèche des lignes (R31 : une icône de la famille, jamais un caractère). */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ChevronIcon direction="right" size={18} tint={color.acier} />
        </View>
      </Pressable>
      {offer.mark ? <OfferMarkNote piece={{ offerMark: offer.mark }} /> : null}
    </View>
  );
}

export default function PieceVideoScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ url?: string; key?: string }>();
  const url = typeof params.url === "string" ? params.url.trim() : "";
  const key = typeof params.key === "string" && KEY.test(params.key) ? params.key : null;
  const [state, setState] = useState<PageState>(url && key ? { kind: "loading" } : { kind: "gone" });
  const run = useRef<AbortController | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const heroReveal = useHeroReveal(scrollRef);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const barHeight = Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height;

  const load = useCallback(() => {
    if (!url || !key) return setState({ kind: "gone" });
    run.current?.abort();
    const current = new AbortController();
    run.current = current;
    setState({ kind: "loading" });
    fetchFoundPiece(url, key, current.signal)
      .then((detail) => {
        if (!current.signal.aborted) setState(detail ? { kind: "ready", detail } : { kind: "gone" });
      })
      .catch((error: unknown) => {
        if (!current.signal.aborted) setState({ kind: "failed", offline: isNetworkError(error) });
      });
  }, [url, key]);

  useEffect(() => {
    load();
    return () => run.current?.abort();
  }, [load]);

  // Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter.
  const nav = <SpotFlowHeader onBack={() => router.back()} onClose={() => closeSpotter(router)} />;
  const tabBar = <ResultTabBar viewport={heroReveal.viewport} scrolled={heroReveal.scrolled} scrollToTop={heroReveal.scrollToTop} />;

  // Charte d'homogénéité (R16 et R25 ; croquis 26, validé par le fondateur le 16 décembre 2026) : l'attente a la forme
  // de la page (l'image, le titre, le prix, le bouton : le squelette commun, jamais un rond qui tourne) ; l'échec et la
  // pièce plus montrée sont l'état commun (une phrase, UNE action).
  if (state.kind === "loading") {
    const skeletonHero = Math.round(Math.min(width - 2 * space.page, size.contentMaxWidth) * 0.62);
    return (
      <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
        {nav}
        <View style={styles.content} accessible accessibilityRole="progressbar" accessibilityLabel={t.videoLink.elsewhere.pieceSurtitle}>
          <Skeleton style={[styles.skeletonLine, styles.skeletonTop]} />
          <Skeleton style={[styles.hero, { height: skeletonHero }]} />
          <Skeleton style={[styles.skeletonLine, styles.skeletonName]} />
          <Skeleton style={[styles.skeletonLine, styles.skeletonPrice]} />
          <Skeleton style={styles.skeletonButton} />
        </View>
        {tabBar}
      </SafeAreaView>
    );
  }
  if (state.kind !== "ready") {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
        {nav}
        <View style={[styles.center, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}>
          {state.kind === "failed" ? (
            <LoadFailure message={state.offline ? t.common.offline : t.common.genericError} onRetry={load} />
          ) : (
            <EmptyState title={t.videoLink.elsewhere.pieceGone} action={{ label: t.common.back, onPress: () => router.back(), variant: "tertiary" }} />
          )}
        </View>
        {tabBar}
      </SafeAreaView>
    );
  }

  const { piece, offers, notedOn } = state.detail;
  const locale = getActiveLocale();
  const price = piece.priceMin !== null ? formatPrice(piece.priceMin, piece.currency, locale) : null;
  const shopName = piece.merchantName ?? piece.brand;
  const heroHeight = Math.round(Math.min(width - 2 * space.page, size.contentMaxWidth) * 0.62);
  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {nav}
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}
        scrollIndicatorInsets={{ bottom: resultBarCover(insets.bottom, barHeight) }}
        onScroll={heroReveal.onScroll}
        onLayout={heroReveal.onViewportLayout}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        <Text style={styles.top}>{t.videoLink.elsewhere.pieceTop(formatDayMonth(notedOn, locale))}</Text>
        <View style={[styles.hero, { height: heroHeight }]}>
          <SpotImage fallbackUri={piece.imageUrl} style={styles.heroImage} fit="contain" size="large" accessibilityLabel={piece.productName} />
        </View>
        {/* Plus grande taille du texte (retours du build 11, point 69 : « Escar / pins ») : le surtitre et le nom de la pièce
            ne grandissent que tant que chacun de leurs mots tient sur la largeur du contenu (lib/text-fit.ts). */}
        <Text style={styles.surtitle} maxFontSizeMultiplier={overlineMaxScale(t.videoLink.elsewhere.pieceSurtitle, contentWidth(width))}>
          {t.videoLink.elsewhere.pieceSurtitle}
        </Text>
        <Text style={styles.name} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(piece.productName, font.title, contentWidth(width), "serif")}>
          {piece.productName}
        </Text>
        {price ? (
          // Le prix en grand et la boutique (plus petite, à sa suite) : mots entiers, chacun à sa taille.
          <Text style={styles.price} maxFontSizeMultiplier={smallestCap(wordSafeMaxScale(price, font.title, contentWidth(width)), wordSafeMaxScale(shopName ? ` · ${shopName}` : "", font.secondary, contentWidth(width)))}>
            {price}
            {shopName ? <Text style={styles.priceShop}> · {shopName}</Text> : null}
          </Text>
        ) : shopName ? (
          <Text style={styles.shopAlone}>{shopName}</Text>
        ) : null}
        <View style={styles.button}>
          <MerchantLinkButton url={piece.merchantUrl} merchantName={piece.merchantName} matchId={null} context="result" isAffiliate={piece.isAffiliate} primary externalIcon />
        </View>
        {offers.length > 0 ? (
          <>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {t.result.complementTitleAi}
            </Text>
            {offers.map((offer, index) => (
              <OfferRow key={`${offer.merchantUrl}-${index}`} offer={offer} />
            ))}
          </>
        ) : null}
      </ScrollView>
      {tabBar}
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  center: { flex: 1, justifyContent: "center" },
  // Le squelette : les places de la ligne du haut, du titre, du prix et du bouton (mêmes hauteurs que la page).
  skeletonLine: { height: 14, borderRadius: radius.sm },
  skeletonTop: { width: "55%", marginTop: space.sm + space.xs, marginBottom: space.md },
  skeletonName: { width: "70%", height: 22, marginTop: space.lg },
  skeletonPrice: { width: "40%", height: 20, marginTop: space.sm },
  skeletonButton: { height: size.button, borderRadius: radius.button, marginTop: space.md },
  top: { minHeight: 36, marginBottom: space.xs, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingTop: space.sm },
  hero: { borderRadius: radius.piece, borderCurve: "continuous", backgroundColor: color.plinthe, borderWidth: 0.5, borderColor: color.filet, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  heroImage: { width: "100%", height: "100%" },
  surtitle: { ...surtitre, marginTop: space.sm, color: color.acier },
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, marginTop: space.xs, color: color.encre },
  price: { marginTop: space.xs, fontSize: font.title, lineHeight: 28, fontWeight: "500", color: color.encre },
  priceShop: { fontSize: font.secondary, fontWeight: "400", color: color.acier },
  shopAlone: { marginTop: space.xs, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  button: { marginTop: 12 },
  sectionTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, marginTop: space.lg, marginBottom: space.sm, color: color.encre },
  offer: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: color.filet, paddingVertical: space.xs },
  offerText: { flex: 1, minWidth: 0 },
  offerName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  offerPrice: { fontSize: font.secondary, fontWeight: "600", color: color.encre },
}));
