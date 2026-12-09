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
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { VideoFoundPieceDetail, VideoPieceOffer } from "@monapp/shared-types";
import { color, font, radius, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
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
        style={({ pressed }) => [styles.offer, pressed ? styles.offerPressed : null]}
        accessibilityRole="link"
        accessibilityLabel={label}
      >
        <View style={styles.offerText}>
          <Text style={styles.offerName} numberOfLines={2}>
            {name}
          </Text>
          <AffiliateMention isAffiliate={offer.isAffiliate} />
        </View>
        {price ? <Text style={styles.offerPrice}>{price}</Text> : null}
        <Text style={styles.chevron}>›</Text>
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

  const nav = (
    <View style={styles.nav}>
      <Pressable onPress={() => router.back()} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
        <Text style={styles.navLabel}>‹ {t.common.back}</Text>
      </Pressable>
      <Pressable onPress={() => closeSpotter(router)} style={[styles.navSide, styles.navRight]} accessibilityRole="button">
        <Text style={styles.navLabel}>{t.spotter.close}</Text>
      </Pressable>
    </View>
  );
  const tabBar = <ResultTabBar viewport={heroReveal.viewport} scrolled={heroReveal.scrolled} scrollToTop={heroReveal.scrollToTop} />;

  if (state.kind !== "ready") {
    return (
      <SafeAreaView style={styles.screen}>
        {nav}
        <View style={[styles.center, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}>
          {state.kind === "loading" ? (
            // Une ligne fine, pas de rond qui tourne.
            <View style={styles.loadingTrack} accessible accessibilityRole="progressbar" accessibilityLabel={t.videoLink.elsewhere.pieceSurtitle}>
              <View style={styles.loadingFill} />
            </View>
          ) : (
            <>
              <Text style={styles.stateText} accessibilityRole={state.kind === "failed" ? "alert" : undefined}>
                {state.kind === "gone" ? t.videoLink.elsewhere.pieceGone : state.offline ? t.common.offline : t.common.genericError}
              </Text>
              {state.kind === "failed" ? (
                <Pressable onPress={load} style={styles.retry} accessibilityRole="button" hitSlop={8}>
                  <Text style={styles.retryLabel}>{t.videoLink.retry}</Text>
                </Pressable>
              ) : null}
            </>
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
  const heroHeight = Math.round(Math.min(width - 2 * space.md, size.contentMaxWidth) * 0.62);
  return (
    <SafeAreaView style={styles.screen}>
      {nav}
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}
        scrollIndicatorInsets={{ bottom: resultBarCover(insets.bottom, barHeight) }}
        onScroll={heroReveal.onScroll}
        onLayout={heroReveal.onViewportLayout}
        scrollEventThrottle={16}
      >
        <Text style={styles.top}>{t.videoLink.elsewhere.pieceTop(formatDayMonth(notedOn, locale))}</Text>
        <View style={[styles.hero, { height: heroHeight }]}>
          <SpotImage fallbackUri={piece.imageUrl} style={styles.heroImage} fit="contain" size="large" accessibilityLabel={piece.productName} />
        </View>
        <Text style={styles.surtitle}>{t.videoLink.elsewhere.pieceSurtitle}</Text>
        <Text style={styles.name} accessibilityRole="header">
          {piece.productName}
        </Text>
        {price ? (
          <Text style={styles.price}>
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
  nav: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: 8, justifyContent: "center" },
  navRight: { alignItems: "flex-end" },
  navLabel: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.md, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xl, gap: space.sm },
  loadingTrack: { width: "60%", height: 2, borderRadius: 1, backgroundColor: color.filet, overflow: "hidden" },
  loadingFill: { width: "30%", height: "100%", backgroundColor: color.encre },
  stateText: { fontSize: font.secondary, lineHeight: 21, color: color.acier, textAlign: "center" },
  retry: { minHeight: size.touchTarget, justifyContent: "center" },
  retryLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600", alignSelf: "center" },
  top: { minHeight: 36, marginBottom: space.xs, fontSize: font.caption, lineHeight: 18, color: color.acier, paddingTop: space.sm },
  hero: { borderRadius: radius.piece, borderCurve: "continuous", backgroundColor: color.plinthe, borderWidth: 0.5, borderColor: color.filet, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  heroImage: { width: "100%", height: "100%" },
  surtitle: { ...surtitre, marginTop: space.sm, color: color.acier },
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, marginTop: space.xs, color: color.encre },
  price: { marginTop: space.xs, fontSize: font.title, lineHeight: 28, fontWeight: "500", color: color.encre },
  priceShop: { fontSize: font.secondary, fontWeight: "400", color: color.acier },
  shopAlone: { marginTop: space.xs, fontSize: font.secondary, lineHeight: 21, color: color.acier },
  button: { marginTop: 12 },
  sectionTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, marginTop: space.lg, marginBottom: space.sm, color: color.encre },
  offer: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: color.filet, paddingVertical: space.xs },
  offerPressed: { opacity: 0.7 },
  offerText: { flex: 1, minWidth: 0 },
  offerName: { fontSize: font.secondary, lineHeight: 20, color: color.encre },
  offerPrice: { fontSize: font.secondary, fontWeight: "600", color: color.encre },
  chevron: { fontSize: 22, lineHeight: 22, color: color.acier },
}));
