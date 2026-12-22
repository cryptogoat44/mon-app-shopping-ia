import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { LinkPressable } from "@/components/link-pressable";
import Head from "expo-router/head";
import type { LookOffer, PublicLook } from "@monapp/shared-types";
import { getActiveLocale, t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { CONTACT_EMAIL } from "@/lib/contact";
import { formatLongDate } from "@/lib/format";
import {
  lookDateNote,
  lookPriceText,
  lookReportMailto,
  lookShopLinkLabel,
  lookStockText,
  lookTokenFrom,
  lookVerdictSentence,
  markSignupFromLook,
} from "@/lib/look-page";
import { fetchPublicLook, wakeServer } from "@/lib/look-public";
import { WAKING_NOTICE_AFTER_MS } from "@/lib/root-route";
import { PieceTile } from "@/components/piece-tile";
import { AffiliateMention } from "@/components/affiliate-mention";
import { OfferMarkNote } from "@/components/offer-mark";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { ConnectingNotice } from "@/components/connecting";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { Skeleton } from "@/components/skeleton";
import { LARGE_TITLE_MAX_SCALE, PushedHeader } from "@/components/screen-header";
import { SiteHeader, useSiteLayout } from "@/components/site-header";
import { SITE_TWO_COLUMNS_MAX_WIDTH, headingLevel } from "@/lib/site-layout";
import { color, font, lineHeight, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { surtitre } from "@/theme/surtitre";
import { lienSouligne } from "@/theme/accent";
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
// les autres boutiques, puis « Trouver la mienne » en simple lien (deux boutons noirs identiques, avant). Plus étroit,
// et sur l'iPhone : la page d'aujourd'hui, inchangée. Toujours rien du membre.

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

  return (
    <SafeAreaView style={styles.screen}>
      <LookHead />
      {canGoBack ? <PushedHeader onBack={() => router.back()} title={t.look.pageTitle} /> : twoColumns ? <SiteHeader /> : null}
      <ScrollView contentContainerStyle={[styles.content, twoColumns ? styles.contentWide : null]} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {canGoBack || twoColumns ? null : <Text style={styles.kicker}>{t.look.pageTitle}</Text>}
        {state.kind === "loading" ? (
          <View accessibilityLiveRegion="polite" style={styles.block}>
            {waking ? (
              <ConnectingNotice state="waking" />
            ) : (
              // R25 : la forme de la page (l'image, le nom, une ligne), et « Chargement de la page… » pour VoiceOver.
              // Sur deux colonnes : l'image à gauche, les lignes à droite.
              <View accessible accessibilityLabel={t.look.loading} style={twoColumns ? styles.columns : styles.skeleton}>
                <Skeleton style={twoColumns ? [styles.column, styles.skeletonHeroWide] : styles.skeletonHero} />
                <View style={twoColumns ? [styles.column, styles.skeleton] : styles.skeleton}>
                  <Skeleton style={{ width: "60%", height: 20 }} />
                  <Skeleton style={{ width: "40%", height: 14 }} />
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
  const [shared, ...others] = look.offers;
  if (!shared) return null;
  const verdict = look.verdict ? lookVerdictSentence(look.verdict, look.searchedOn, t, locale) : null;
  const verdictLine = verdict ? <Text style={[styles.verdict, look.verdict?.level === "identified" ? styles.affirmed : null]}>{verdict}</Text> : null;
  const hero = look.piece.image ? (
    <PieceTile variant="hero" fallbackUri={look.piece.image} accessibilityLabel={look.piece.name} style={twoColumns ? null : styles.hero} />
  ) : null;
  const identity = (
    <>
      <Text style={twoColumns ? styles.titleWide : styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
        {look.piece.name}
      </Text>
      {look.piece.brand ? <Text style={styles.brand}>{look.piece.brand}</Text> : null}
    </>
  );
  const sharedOffer = (
    <>
      <OfferLines offer={shared} searchedOn={look.searchedOn} />
      <Button
        label={t.result.viewAt(shared.shop)}
        accessibilityLabel={lookShopLinkLabel(shared, look.searchedOn, t.look, locale)}
        onPress={() => openShop(shared.url)}
        fullWidth
        style={styles.primary}
      />
      <AffiliateMention isAffiliate={shared.affiliate} explain centered />
    </>
  );
  const otherShops =
    others.length > 0 ? (
      <View style={styles.block}>
        <Text style={styles.sectionTitle} accessibilityRole="header" {...headingLevel(2)}>
          {t.result.complementTitleAi}
        </Text>
        {others.map((offer, index) => (
          <View key={`${offer.url}-${index}`} style={styles.row}>
            <Pressable onPress={() => openShop(offer.url)} accessibilityRole="link" accessibilityLabel={lookShopLinkLabel(offer, look.searchedOn, t.look, locale)} style={withPressed(styles.linkPress)}>
              <Text style={styles.link}>{t.result.viewAt(offer.shop)}</Text>
            </Pressable>
            <OfferLines offer={offer} searchedOn={look.searchedOn} />
            <AffiliateMention isAffiliate={offer.affiliate} />
          </View>
        ))}
      </View>
    ) : null;
  const note = <Text style={styles.note}>{lookDateNote(look.searchedOn, t.look, locale)}</Text>;
  // Croquis 37 : sur l'ordinateur, « Trouver la mienne » est un simple lien, sous les boutiques ; « Voir chez … » reste
  // le seul bouton plein.
  const findMine = (
    <View style={styles.block}>
      <Button
        variant={twoColumns ? "tertiary" : "primary"}
        label={t.look.findMine}
        accessibilityHint={t.look.findMineHint}
        onPress={onFindMine}
        fullWidth={!twoColumns}
        style={twoColumns ? styles.findMineLink : styles.primary}
      />
      <Text style={styles.body}>{t.look.findMineExplain}</Text>
    </View>
  );

  if (twoColumns) {
    return (
      <View accessibilityLiveRegion="polite" style={styles.columns}>
        <View style={styles.column}>{hero}</View>
        <View style={styles.column}>
          {kicker ? <Text style={styles.eyebrow}>{t.look.pageTitle}</Text> : null}
          {identity}
          {verdictLine ? <View style={styles.verdictWide}>{verdictLine}</View> : null}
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
      {verdictLine}
      <View style={styles.card}>
        {hero}
        {identity}
        {sharedOffer}
      </View>
      {otherShops}
      {note}
      {findMine}
    </View>
  );
}

/** Boutique, prix daté, mention, stock daté : jamais un prix sans sa date. */
function OfferLines({ offer, searchedOn }: { offer: LookOffer; searchedOn: string }) {
  const locale = getActiveLocale();
  const stock = lookStockText(offer, searchedOn, t.look, locale);
  return (
    <View style={styles.lines}>
      <Text style={styles.body}>
        {offer.shop} · {lookPriceText(offer, searchedOn, t.look, t.result.priceOnSite, locale)}
      </Text>
      {/* La mention, touchable comme sur le résultat (même feuille d'explication). */}
      {offer.mark ? <OfferMarkNote piece={{ offerMark: offer.mark }} /> : null}
      {stock ? <Text style={styles.small}>{stock}</Text> : null}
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
      {look ? (
        <Pressable onPress={report} accessibilityRole="link" style={withPressed(styles.footerPress)}>
          <Text style={styles.footerLink}>{t.look.report}</Text>
        </Pressable>
      ) : null}
      {/* De vrais liens (<a href> sur le site : nouvel onglet, adresse au survol ; revue « site web » du 16 décembre
          2026), comme « Mot de passe oublié ? ». */}
      <View style={styles.footerRow}>
        <Link href="/conditions" asChild>
          <LinkPressable accessibilityRole="link" style={styles.footerPress}>
            <Text style={styles.footerLink}>{t.settings.terms}</Text>
          </LinkPressable>
        </Link>
        <Text style={styles.small}> · </Text>
        <Link href="/confidentialite" asChild>
          <LinkPressable accessibilityRole="link" style={styles.footerPress}>
            <Text style={styles.footerLink}>{t.settings.privacyPolicy}</Text>
          </LinkPressable>
        </Link>
      </View>
    </View>
  );
}

// Une colonne, aucune largeur fixe : tout passe à la ligne sur 320 points et en grand texte.
const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Croquis 37 : les deux colonnes, centrées, 48 px sous la barre.
  contentWide: { maxWidth: SITE_TWO_COLUMNS_MAX_WIDTH + space.page * 2, paddingTop: space.xxl },
  columns: { flexDirection: "row", alignItems: "flex-start", gap: space.xxl },
  column: { flex: 1, minWidth: 0 },
  // Le surtitre commun (comme les sections), au-dessus du nom.
  eyebrow: { ...surtitre, color: color.acier, marginBottom: space.sm },
  kicker: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  block: { marginTop: space.lg },
  skeleton: { gap: space.sm },
  skeletonHero: { width: "100%", aspectRatio: 1, borderRadius: radius.piece },
  // La forme de la grande image de la colonne de gauche (4:5, celle de PieceTile).
  skeletonHeroWide: { aspectRatio: 4 / 5, borderRadius: radius.piece },
  card: { borderWidth: StyleSheet.hairlineWidth, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, gap: space.xs },
  hero: { marginBottom: space.sm },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  // Croquis 37 : le nom de la pièce en grand titre (la taille des grands titres de l'app).
  titleWide: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  verdictWide: { marginTop: space.md },
  brand: { fontSize: font.secondary, color: color.acier },
  verdict: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginBottom: space.md },
  affirmed: { fontWeight: weight.semibold },
  lines: { gap: 2 },
  body: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  small: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  // Charte (R21) : la police éditoriale seulement pour les grands titres ; un titre de section prend le surtitre commun
  // (comme « Autres propositions » des résultats, croquis 10, et les sections des Messages).
  sectionTitle: { ...surtitre, color: color.acier, marginBottom: space.sm },
  row: { borderTopWidth: 1, borderTopColor: color.filet, paddingVertical: space.sm, gap: 2 },
  // R13 : 44 points sous le doigt, portés par la zone de toucher ; le trait reste sous les mots.
  linkPress: { minHeight: size.touchTarget, justifyContent: "center", alignSelf: "flex-start" },
  link: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: weight.semibold, alignSelf: "flex-start" },
  note: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.lg },
  // Le bouton principal commun (components/button.tsx) ; ici, seulement sa place.
  primary: { marginTop: space.sm },
  // Croquis 37 : le lien « Trouver la mienne », à gauche, sous les boutiques ; son texte sur l'axe de la colonne (le
  // texte seul du bouton commun a 8 pt de marge, rendus ici, comme ailleurs dans l'app).
  findMineLink: { alignSelf: "flex-start", marginLeft: -space.sm },
  footer: { marginTop: space.xl, gap: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet, paddingTop: space.sm },
  footerRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  // R13 : chaque lien du bas a 44 points de haut, sans grossir le texte.
  footerPress: { minHeight: size.touchTarget, justifyContent: "center" },
  footerLink: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: weight.semibold, alignSelf: "flex-start" },
}));
