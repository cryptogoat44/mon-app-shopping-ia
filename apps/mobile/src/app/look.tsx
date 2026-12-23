import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, Linking, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { LinkPressable } from "@/components/link-pressable";
import Head from "expo-router/head";
import type { LookOffer, PublicLook } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { CONTACT_EMAIL } from "@/lib/contact";
import { formatLongDate, formatPrice } from "@/lib/format";
import {
  lookDateNote,
  lookReportMailto,
  lookSeenText,
  lookShopLinkLabel,
  lookStockText,
  lookTokenFrom,
  lookVerdictSentence,
  markSignupFromLook,
} from "@/lib/look-page";
import { fetchPublicLook, wakeServer } from "@/lib/look-public";
import { WAKING_NOTICE_AFTER_MS } from "@/lib/root-route";
import { PieceTile } from "@/components/piece-tile";
import { ActionLine, ActionLines } from "@/components/action-line";
import { AffiliateMention } from "@/components/affiliate-mention";
import { OfferMarkNote } from "@/components/offer-mark";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { ConnectingNotice } from "@/components/connecting";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ExternalLinkIcon } from "@/components/icons";
import { LoadFailure } from "@/components/load-failure";
import { Skeleton } from "@/components/skeleton";
import { LARGE_TITLE_MAX_SCALE, PushedHeader } from "@/components/screen-header";
import { useScrolledUnder } from "@/components/screen-header";
import { SectionTitle } from "@/components/section-title";
import { SiteHeader, useSiteLayout } from "@/components/site-header";
import { SITE_TWO_COLUMNS_MAX_WIDTH } from "@/lib/site-layout";
import { color, font, lineHeight, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// La page look (lot « page look », migration 0057, décisions du fondateur du
// 23 novembre 2026) : ce qu'un visiteur SANS compte voit d'un lien partagé.
// Hors des groupes protégés (layout racine), adresse /look?l=<jeton> : un
// paramètre, retiré des rapports d'erreur (lib/sentry-scrub.ts). Un seul
// appel à l'affichage, la route publique du serveur (lib/look-public.ts),
// sans session ; tant que le serveur dort, l'attente habituelle
// (« Spotto se réveille… »). Jamais le nom ni la photo du membre ; rien n'est
// compté ni écrit sur l'appareil du visiteur ; page non proposée aux moteurs
// de recherche. Les liens des boutiques s'ouvrent dans un nouvel onglet (site)
// ou le navigateur (iPhone), sans enregistrer de clic.
// Charte d'homogénéité (16 décembre 2026) : ouverte dans l'app (un membre qui touche un lien), la barre des écrans
// poussés avec « ‹ » (R11, R18) ; un visiteur du site arrivé par le lien n'a pas d'écran d'avant : la page seule. Les
// boutons sont les boutons communs (R9) ; le chargement a la forme de la page (R25), l'échec « Réessayer » et la page
// disparue l'écran vide commun (R16) ; chaque lien de boutique a 44 pt sous le doigt (R13) ; 20 pt de marge (R19).
// Site, sur un ordinateur (croquis 37 « Le site sur ordinateur », validé par le fondateur le 16 décembre 2026 ; revue
// « site web » du même jour : « un écran de téléphone posé sur un bureau », sans rien qui dise « Spotto ») : à partir
// d'environ 900 px (lib/site-layout.ts), la barre fine du mot-symbole, qui ramène à l'accueil, puis deux colonnes :
// l'image à gauche ; à droite le surtitre, le nom en grand titre, la boutique et son prix daté, « Voir chez … »,
// les autres boutiques, puis « Trouver la mienne » en simple lien (deux boutons noirs identiques, avant). Toujours rien du
// membre.
// Version 6 : la fiche d'une pièce, comme le Résultat, sans carte : la photo, le nom, le prix et sa boutique, la date et
// le stock en petit, UN bouton noir ; chaque autre boutique, une ligne qui quitte l'app ; « Trouver la mienne » en gris.

/** La part de l'écran d'un téléphone prise au plus par la photo. */
const PHOTO_SHARE = 0.46;

type ScreenState = { kind: "loading" } | { kind: "found"; look: PublicLook } | { kind: "gone" } | { kind: "error" };

/** Titre d'onglet et « noindex » : site seulement (expo-router/head, comme components/web-title.tsx). */
function LookHead() {
  if (Platform.OS !== "web") return null;
  return (
    <Head>
      <title>{t.look.pageTitle}</title>
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
    </Head>
  );
}

/** Lien d'une boutique : nouvel onglet sur le site, navigateur sur iPhone ; aucun clic enregistré. */
function openShop(url: string): void {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  Linking.openURL(url).catch(() => undefined);
}

function announce(message: string): void {
  if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
}

export default function LookScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { l } = useLocalSearchParams<{ l?: string | string[] }>();
  const token = lookTokenFrom(l);
  const [state, setState] = useState<ScreenState>(() => (token ? { kind: "loading" } : { kind: "gone" }));
  const [waking, setWaking] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Jeton mal formé : introuvable, sans rien demander au serveur.
    if (!token) {
      setState({ kind: "gone" });
      return;
    }
    const controller = new AbortController();
    setState({ kind: "loading" });
    setWaking(false);
    const timer = setTimeout(() => setWaking(true), WAKING_NOTICE_AFTER_MS);
    fetchPublicLook(token, controller.signal).then((result) => {
      clearTimeout(timer);
      if (controller.signal.aborted) return;
      setState(result.kind === "found" ? { kind: "found", look: result.look } : result);
    });
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [token, attempt]);

  useEffect(() => {
    if (state.kind === "found") announce(state.look.piece.name);
    else if (state.kind === "gone") announce(t.look.goneTitle);
    else if (state.kind === "error") announce(t.look.loadError);
  }, [state]);

  // « Trouver la mienne » : un seul appel à /health, au toucher, pour réveiller le serveur pendant l'inscription.
  const findMine = useCallback(() => {
    wakeServer();
    if (session) {
      router.replace("/");
      return;
    }
    markSignupFromLook();
    router.push("/sign-up");
  }, [router, session]);

  const discover = useCallback(() => router.replace("/"), [router]);
  // Ouverte dans l'app depuis un autre écran : « ‹ » y revient (et le geste de retour, R6 : n'importe où à partir
  // d'iOS 26, lib/back-gesture.ts) ; arrivée directe : rien.
  const canGoBack = router.canGoBack();
  // Croquis 37 : deux colonnes sur un ordinateur assez large (jamais sur l'iPhone).
  const twoColumns = useSiteLayout() === "two-columns";
  const { scrolled, scrollProps } = useScrolledUnder();

  return (
    <SafeAreaView style={styles.screen}>
      <LookHead />
      {canGoBack ? <PushedHeader onBack={() => router.back()} title={t.look.pageTitle} scrolled={scrolled} /> : twoColumns ? <SiteHeader /> : null}
      <ScrollView contentContainerStyle={[styles.content, twoColumns ? styles.contentWide : null]} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {canGoBack || twoColumns ? null : <Text style={styles.kicker}>{t.look.pageTitle}</Text>}
        {state.kind === "loading" ? (
          <View accessibilityLiveRegion="polite">
            {waking ? (
              <View style={styles.block}>
                <ConnectingNotice state="waking" />
              </View>
            ) : (
              // R25 : la forme de la page (l'image, le nom, une ligne), et « Chargement de la page… » pour VoiceOver.
              // Sur deux colonnes : l'image à gauche, les lignes à droite.
              <View accessible accessibilityLabel={t.look.loading} style={twoColumns ? styles.columns : null}>
                <Skeleton style={twoColumns ? [styles.column, styles.skeletonHeroWide] : styles.skeletonHero} />
                <View style={twoColumns ? [styles.column, styles.skeletonLines] : styles.skeletonLines}>
                  <Skeleton style={{ width: "70%", height: 20 }} />
                  <Skeleton style={{ width: "50%", height: 20 }} />
                  <Skeleton style={{ width: "40%", height: 13 }} />
                </View>
              </View>
            )}
          </View>
        ) : null}
        {state.kind === "gone" ? (
          <View accessibilityLiveRegion="polite">
            <EmptyState title={t.look.goneTitle} message={t.look.goneBody} action={{ label: t.look.discover, onPress: discover }} />
          </View>
        ) : null}
        {state.kind === "error" ? (
          <View accessibilityLiveRegion="polite">
            <LoadFailure message={t.look.loadError} onRetry={() => setAttempt((value) => value + 1)} />
          </View>
        ) : null}
        {state.kind === "found" ? <LookContentView look={state.look} onFindMine={findMine} twoColumns={twoColumns} kicker={!canGoBack} /> : null}
        <LookFooter look={state.kind === "found" ? state.look : null} token={token} onDocument={(path) => router.push(path)} />
      </ScrollView>
    </SafeAreaView>
  );
}

/** La page trouvée. `twoColumns` : le dessin de l'ordinateur (croquis 37) ; `kicker` : le surtitre de la colonne de
 * droite (sans barre « ‹ » qui le porte déjà). Les morceaux sont les mêmes dans les deux dessins, seule leur place change. */
function LookContentView({ look, onFindMine, twoColumns, kicker }: { look: PublicLook; onFindMine: () => void; twoColumns: boolean; kicker: boolean }) {
  const locale = getActiveLocale();
  const { width, height } = useWindowDimensions();
  const [shared, ...others] = look.offers;
  if (!shared) return null;
  const verdict = look.verdict ? lookVerdictSentence(look.verdict, look.searchedOn, t, locale) : null;
  // Téléphone : la photo laisse le prix et « Voir chez … » à l'écran sans défiler (au plus 4:5) ; ordinateur : 4:5.
  const photoWidth = Math.min(width, size.contentMaxWidth) - 2 * space.page;
  const photoRatio = photoWidth / Math.min((photoWidth * 5) / 4, Math.round(height * PHOTO_SHARE));
  const hero = look.piece.image ? (
    <PieceTile variant="hero" fallbackUri={look.piece.image} accessibilityLabel={look.piece.name} aspectRatio={twoColumns ? undefined : photoRatio} />
  ) : null;
  const identity = (
    <>
      <Text style={twoColumns ? styles.titleWide : styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
        {look.piece.name}
      </Text>
      {look.piece.brand ? <Text style={styles.brand}>{look.piece.brand}</Text> : null}
      <SharedPrice offer={shared} searchedOn={look.searchedOn} />
      {verdict ? <Text style={[styles.verdict, look.verdict?.level === "identified" ? styles.affirmed : null]}>{verdict}</Text> : null}
    </>
  );
  const sharedOffer = (
    <>
      <Button
        label={t.result.viewAt(shared.shop)}
        accessibilityLabel={lookShopLinkLabel(shared, look.searchedOn, t.look, locale)}
        onPress={() => openShop(shared.url)}
        trailingIcon={(tint) => <ExternalLinkIcon size={16} tint={tint} />}
        fullWidth
        style={styles.primary}
      />
      <AffiliateMention isAffiliate={shared.affiliate} explain centered />
    </>
  );
  const otherShops =
    others.length > 0 ? (
      <>
        <SectionTitle title={t.result.complementTitleAi} style={styles.sectionTitle} />
        <ActionLines>
          {others.map((offer, index) => (
            <OtherShop key={`${offer.url}-${index}`} offer={offer} searchedOn={look.searchedOn} />
          ))}
        </ActionLines>
      </>
    ) : null;
  const note = <Text style={styles.note}>{lookDateNote(look.searchedOn, t.look, locale)}</Text>;
  // Croquis 37 : sur l'ordinateur, « Trouver la mienne » est un simple lien, sous les boutiques. Version 6 : sur le
  // téléphone, le bouton gris ; « Voir chez … » reste partout le seul bouton plein.
  const findMine = (
    <View style={styles.block}>
      <Text style={styles.body}>{t.look.findMineExplain}</Text>
      <Button
        variant={twoColumns ? "tertiary" : "secondary"}
        label={t.look.findMine}
        accessibilityHint={t.look.findMineHint}
        onPress={onFindMine}
        fullWidth={!twoColumns}
        style={twoColumns ? styles.findMineLink : styles.findMine}
      />
    </View>
  );

  if (twoColumns) {
    return (
      <View accessibilityLiveRegion="polite" style={styles.columns}>
        <View style={styles.column}>{hero}</View>
        <View style={styles.column}>
          {kicker ? <Text style={styles.eyebrow}>{t.look.pageTitle}</Text> : null}
          {identity}
          {sharedOffer}
          {otherShops}
          {note}
          {findMine}
        </View>
      </View>
    );
  }
  return (
    <View accessibilityLiveRegion="polite">
      {hero}
      <View style={hero ? styles.identity : null}>{identity}</View>
      {sharedOffer}
      {otherShops}
      {note}
      {findMine}
    </View>
  );
}

/** Le prix et sa boutique, puis la date et le stock en petit : jamais un prix sans sa date. */
function SharedPrice({ offer, searchedOn }: { offer: LookOffer; searchedOn: string }) {
  const locale = getActiveLocale();
  const stock = lookStockText(offer, searchedOn, t.look, locale);
  const seen = lookSeenText(offer, searchedOn, t.look, locale);
  return (
    <View style={styles.facts}>
      {offer.price !== null ? (
        // La boutique passe sous le prix, d'un bloc, quand la ligne ne suffit plus.
        <View style={styles.priceRow} accessible>
          <Text style={styles.price}>{formatPrice(offer.price, offer.currency, locale)}</Text>
          <Text style={styles.priceShop}>{t.look.atShop(offer.shop)}</Text>
        </View>
      ) : (
        <Text style={styles.priceShop}>{t.result.priceOnSite}</Text>
      )}
      {/* La mention, touchable comme sur le résultat (même feuille d'explication). */}
      {offer.mark ? <OfferMarkNote piece={{ offerMark: offer.mark }} /> : null}
      {seen ? <Text style={styles.small}>{seen}</Text> : null}
      {stock ? <Text style={styles.small}>{stock}</Text> : null}
    </View>
  );
}

/** Une autre boutique : la ligne commune (son prix à droite, la date et le stock dessous), qui quitte l'app ; puis ses
 * mentions, hors du lien. */
function OtherShop({ offer, searchedOn }: { offer: LookOffer; searchedOn: string }) {
  const locale = getActiveLocale();
  const stock = lookStockText(offer, searchedOn, t.look, locale);
  const seen = lookSeenText(offer, searchedOn, t.look, locale);
  const link = lookShopLinkLabel(offer, searchedOn, t.look, locale);
  return (
    <View>
      <ActionLine
        label={offer.shop}
        value={offer.price !== null ? formatPrice(offer.price, offer.currency, locale) : undefined}
        detail={offer.price !== null ? [seen, stock].filter(Boolean).join("\n") : t.result.priceOnSite}
        sign="leave"
        accessibilityLabel={stock ? `${link}. ${stock}` : link}
        onPress={() => openShop(offer.url)}
      />
      {offer.mark || offer.affiliate ? (
        <View style={styles.mentions}>
          {offer.mark ? <OfferMarkNote piece={{ offerMark: offer.mark }} /> : null}
          <AffiliateMention isAffiliate={offer.affiliate} />
        </View>
      ) : null}
    </View>
  );
}

function LookFooter({ look, token, onDocument }: { look: PublicLook | null; token: string | null; onDocument: (path: "/conditions" | "/confidentialite" | "/aide") => void }) {
  const report = useCallback(() => {
    // Le lien de la page, reconstruit depuis le jeton (rien d'autre de l'adresse).
    const mailto = token ? lookReportMailto(CONTACT_EMAIL, `${PUBLIC_WEB_URL}/look?l=${token}`, t.look) : null;
    if (mailto) Linking.openURL(mailto).catch(() => onDocument("/aide"));
    else onDocument("/aide");
  }, [onDocument, token]);
  return (
    <View style={styles.footer}>
      {look ? <Text style={styles.small}>{t.look.footer(formatLongDate(look.expiresOn, getActiveLocale()))}</Text> : null}
      {/* De vrais liens (<a href> sur le site : nouvel onglet, adresse au survol ; revue « site web » du 16 décembre
          2026). Version 6 : signaler à gauche, les documents à droite, comme le pied de l'accueil. */}
      <View style={styles.footerRow}>
        {look ? (
          <Pressable onPress={report} accessibilityRole="link" style={withPressed(styles.footerPress)}>
            <Text style={styles.footerLink}>{t.look.report}</Text>
          </Pressable>
        ) : null}
        <View style={look ? styles.footerDocuments : styles.footerRow}>
          <Link href="/conditions" asChild>
            <LinkPressable accessibilityRole="link" accessibilityLabel={t.settings.terms} style={styles.footerPress}>
              <Text style={styles.footerLink}>{t.welcome.terms}</Text>
            </LinkPressable>
          </Link>
          <Link href="/confidentialite" asChild>
            <LinkPressable accessibilityRole="link" accessibilityLabel={t.settings.privacyPolicy} style={styles.footerPress}>
              <Text style={styles.footerLink}>{t.welcome.privacy}</Text>
            </LinkPressable>
          </Link>
        </View>
      </View>
    </View>
  );
}

// Une colonne, aucune largeur fixe : tout passe à la ligne sur 320 points et en grand texte.
const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { flexGrow: 1, paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.section, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Croquis 37 : les deux colonnes, centrées, 48 px sous la barre.
  contentWide: { maxWidth: SITE_TWO_COLUMNS_MAX_WIDTH + space.page * 2, paddingTop: space.xxl },
  columns: { flexDirection: "row", alignItems: "flex-start", gap: space.xxl },
  column: { flex: 1, minWidth: 0 },
  // La petite ligne grise au-dessus du nom (colonne de droite) ou de la photo (téléphone).
  eyebrow: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.sm },
  kicker: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.cell },
  block: { marginTop: space.section },
  // La forme de la page : la grande photo 4:5 (celle de PieceTile), le nom, le prix.
  skeletonHero: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.photo },
  skeletonHeroWide: { aspectRatio: 4 / 5, borderRadius: radius.photo },
  skeletonLines: { gap: space.cell, marginTop: space.md },
  identity: { marginTop: space.md },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  // Croquis 37 : le nom de la pièce en grand titre (la taille des grands titres de l'app).
  titleWide: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  brand: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  // Le prix comme au Résultat : 20 demi-gras, « chez … » en gris à sa suite ; puis les faits en 13.
  facts: { marginTop: space.sm, gap: space.xs },
  priceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space.sm },
  price: { fontSize: font.title, lineHeight: serifLineHeight.title, fontWeight: weight.semibold, color: color.encre },
  priceShop: { flexShrink: 1, maxWidth: "100%", fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.regular, color: color.acier },
  verdict: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: space.sm },
  affirmed: { fontWeight: weight.semibold },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary },
  small: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  sectionTitle: { marginBottom: space.xs },
  // Les mentions d'une boutique, sous sa ligne, avant le filet de la suivante.
  mentions: { gap: space.xs, paddingBottom: space.cell },
  note: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.md },
  // Le bouton principal commun (components/button.tsx) ; ici, seulement sa place.
  primary: { marginTop: space.md },
  findMine: { marginTop: space.cell },
  // Croquis 37 : le lien « Trouver la mienne », à gauche, sous les boutiques ; son texte sur l'axe de la colonne (le
  // texte seul du bouton commun a 8 pt de marge, rendus ici, comme ailleurs dans l'app).
  findMineLink: { alignSelf: "flex-start", marginLeft: -space.sm },
  // Le pied : en bas de l'écran quand la page est courte.
  footer: { marginTop: "auto", paddingTop: space.section },
  footerRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.page },
  footerDocuments: { maxWidth: "100%", flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.page, marginLeft: "auto" },
  // R13 : chaque lien du bas a 44 points de haut, sans grossir le texte.
  footerPress: { maxWidth: "100%", minHeight: size.touchTarget, justifyContent: "center" },
  footerLink: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
