// Build 9, lot « Instagram prévisible » (croquis validé, planche 3 d) : « La pièce trouvée depuis cette vidéo »,
// ouverte depuis la carte « À voir dans Instagram » (components/instagram-elsewhere-card.tsx) ; paramètres `url` (la
// publication) et `key` (la clé « même page » de la pièce). Tous les résultats déjà trouvés pour elle par un autre
// membre (GET /api/video-links/piece), comme une page de résultats : AUCUNE nouvelle recherche, aucun crédit, aucun
// nom ni aucune image de l'autre personne, jamais « Votre pièce », jamais un identifiant. Les prix sont ceux du jour de
// la recherche d'origine (« prix relevés le 3 décembre » ; jamais « vérifiés à l'instant » : rien n'est relu). Les
// boutiques s'ouvrent par le chemin habituel des liens marchands (mention « Lien affilié » comprise). États :
// chargement, pièce plus montrée, erreur, hors ligne. Barre du bas flottante, comme l'écran Résultat.
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { VideoFoundPieceDetail, VideoPieceOffer } from "@monapp/shared-types";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { heroFrame, heroSingle } from "@/lib/seen-pair";
import type { Size } from "@/lib/crop-geometry";
import { contentWidth, smallestCap, wordSafeMaxScale } from "@/lib/text-fit";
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
import { HeroPhoto } from "@/components/hero-photo";
import { ExternalLinkIcon } from "@/components/icons";
import { LoadFailure } from "@/components/load-failure";
import { Skeleton } from "@/components/skeleton";
import { SpotFlowHeader } from "@/components/spot-flow-header";
import { withPressed } from "@/theme/pressed";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { OfferMarkNote } from "@/components/offer-mark";
import { RESULT_TOP } from "@/components/result-photo";
import { ResultTabBar } from "@/components/result-tab-bar";
import { SectionTitle } from "@/components/section-title";
import { themedStyles } from "@/theme/themed-styles";

const KEY = /^[0-9a-f]{64}$/;

type PageState = { kind: "loading" } | { kind: "ready"; detail: VideoFoundPieceDetail } | { kind: "gone" } | { kind: "failed"; offline: boolean };

/** Une autre boutique de la même pièce : la boutique, son prix et le carré fléché, ouverte comme tous les liens marchands ;
 * dessous, hors de la zone du lien, la mention des boutiques décidée par le serveur (« Prix inhabituellement bas »…). */
function OfferRow({ offer, first }: { offer: VideoPieceOffer; first: boolean }) {
  const shop = useShopWatch();
  const name = offer.merchantName ?? offer.brand ?? offer.productName;
  const price = offer.priceValue !== null ? formatPrice(offer.priceValue, offer.currency, getActiveLocale()) : null;
  const label = [t.merchant.viewAt(name), price, offer.isAffiliate ? t.result.affiliateDisclosure : null].filter(Boolean).join(", ");
  return (
    <View style={first ? null : styles.divided}>
      <Pressable
        onPress={() => void shop.open("result", () => openMerchantLink({ matchId: null, url: offer.merchantUrl, context: "result" }))}
        style={withPressed(styles.offer)}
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
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ExternalLinkIcon size={18} tint={color.acier} />
        </View>
      </Pressable>
      {offer.mark ? (
        <View style={styles.mark}>
          <OfferMarkNote piece={{ offerMark: offer.mark }} />
        </View>
      ) : null}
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
  const { width, height, fontScale } = useWindowDimensions();
  // La photo de la pièce, seule : sa place prend sa forme, comme sur le Résultat (lib/seen-pair.ts).
  const [photo, setPhoto] = useState<Size | null>(null);
  const page = contentWidth(width);
  const place = heroFrame(page, height, fontScale);
  const hero = heroSingle(photo, place, page, true);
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
  const nav = <SpotFlowHeader onBack={() => router.back()} onClose={() => closeSpotter(router)} gutter={space.page} />;
  const tabBar = <ResultTabBar viewport={heroReveal.viewport} scrolled={heroReveal.scrolled} scrollToTop={heroReveal.scrollToTop} />;

  // Charte d'homogénéité (R16 et R25 ; croquis 26, validé par le fondateur le 16 décembre 2026) : l'attente a la forme
  // de la page (l'image, le titre, le prix, le bouton : le squelette commun, jamais un rond qui tourne) ; l'échec et la
  // pièce plus montrée sont l'état commun (une phrase, UNE action).
  if (state.kind === "loading") {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
        {nav}
        <View style={styles.content} accessible accessibilityRole="progressbar" accessibilityLabel={t.videoLink.elsewhere.pieceSurtitle}>
          <Skeleton style={[styles.photo, hero]} />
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
        {/* L'échec, en haut de la page, comme au Résultat ; il défile seulement au très grand texte. */}
        {state.kind === "failed" ? (
          <ScrollView alwaysBounceVertical={false} contentContainerStyle={{ paddingBottom: resultBottomSpace(insets.bottom, barHeight) }} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
            <LoadFailure message={state.offline ? t.common.offline : t.common.genericError} onRetry={load} />
          </ScrollView>
        ) : (
          <View style={[styles.center, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}>
            <EmptyState title={t.videoLink.elsewhere.pieceGone} action={{ label: t.common.back, onPress: () => router.back(), variant: "tertiary" }} />
          </View>
        )}
        {tabBar}
      </SafeAreaView>
    );
  }

  const { piece, offers, notedOn } = state.detail;
  const locale = getActiveLocale();
  const price = piece.priceMin !== null ? formatPrice(piece.priceMin, piece.currency, locale) : null;
  const shopName = piece.merchantName ?? piece.brand;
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
        <View accessible accessibilityRole="image" accessibilityLabel={piece.productName}>
          <HeroPhoto fallbackUri={piece.imageUrl} frame={hero} place="single" onSize={setPhoto} />
        </View>
        {/* Plus grande taille du texte (retours du build 11, point 69 : « Escar / pins ») : le nom de la pièce ne grandit que
            tant que chacun de ses mots tient sur la largeur du contenu (lib/text-fit.ts). */}
        <Text style={styles.name} accessibilityRole="header" accessibilityLabel={`${piece.productName}, ${t.videoLink.elsewhere.pieceSurtitle}`} maxFontSizeMultiplier={wordSafeMaxScale(piece.productName, font.part, contentWidth(width), "serif")}>
          {piece.productName}
        </Text>
        {price ? (
          // Le prix en grand et la boutique (plus petite, à sa suite) : mots entiers, chacun à sa taille.
          <Text style={styles.price} maxFontSizeMultiplier={smallestCap(wordSafeMaxScale(price, font.part, contentWidth(width)), wordSafeMaxScale(shopName ?? "", font.secondary, contentWidth(width)))}>
            {price}
            {shopName ? <Text style={styles.priceShop}>{`\u2002${t.result.atShop(shopName)}`}</Text> : null}
          </Text>
        ) : shopName ? (
          <Text style={styles.shopAlone}>{shopName}</Text>
        ) : null}
        <Text style={styles.fact}>{t.videoLink.elsewhere.pieceTop(formatDayMonth(notedOn, locale))}</Text>
        <View style={styles.button}>
          <MerchantLinkButton url={piece.merchantUrl} merchantName={piece.merchantName} matchId={null} context="result" isAffiliate={piece.isAffiliate} primary externalIcon />
        </View>
        {offers.length > 0 ? (
          <>
            <SectionTitle title={t.result.complementTitleAi} />
            {offers.map((offer, index) => (
              <OfferRow key={`${offer.merchantUrl}-${index}`} offer={offer} first={index === 0} />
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
  content: { paddingTop: RESULT_TOP, paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  center: { flex: 1, justifyContent: "center" },
  // L'attente : les places de la photo, du nom, du prix et du bouton (mêmes hauteurs que la page).
  photo: { borderRadius: radius.photo, borderCurve: "continuous" },
  skeletonLine: { borderRadius: radius.vignette },
  skeletonName: { width: "70%", height: space.page, marginTop: space.page },
  skeletonPrice: { width: "40%", height: space.page, marginTop: space.cell },
  skeletonButton: { height: size.button, borderRadius: radius.button, marginTop: space.section },
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.part, lineHeight: serifLineHeight.part, marginTop: space.md, color: color.encre },
  price: { marginTop: space.xs, fontSize: font.part, lineHeight: 28, fontWeight: "600", color: color.encre },
  priceShop: { fontSize: font.secondary, fontWeight: "400", color: color.acier },
  shopAlone: { marginTop: space.xs, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  fact: { marginTop: space.xs, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  button: { marginTop: space.cell },
  offer: { minHeight: size.settingsRow, flexDirection: "row", alignItems: "center", gap: space.cell, paddingVertical: space.sm },
  offerText: { flex: 1, minWidth: 0 },
  offerName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  offerPrice: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: "600", color: color.encre },
  mark: { marginTop: -space.xs, marginBottom: space.sm },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
}));
