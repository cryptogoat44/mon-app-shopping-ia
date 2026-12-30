import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { Link, useNavigation, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MembershipOffer } from "@monapp/shared-types";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { CloseIcon } from "@/components/icons";
import { LinkPressable } from "@/components/link-pressable";
import { FirstLoadPlaceholder, LoadingIndicator } from "@/components/refresh-control";
import { SafeAreaView } from "@/components/safe-area";
import { SubscriptionAgeSheet } from "@/components/subscription-age-sheet";
import { HEADER_HEIGHT, HEADER_ICON_SIZE, HeaderButton, HeaderHairline, LARGE_TITLE_MAX_SCALE, ScreenTitle, useScrolledUnder } from "@/components/screen-header";
import { getActiveLocale } from "@/i18n";
import { formulesText } from "@/i18n/formules";
import { formatDayMonth } from "@/lib/format";
import { firstChoice, hasSubscription, isRunning, mirrorRules, offerLines, outcomeNotice, type OutcomeNotice } from "@/lib/formulas";
import { refreshMembership } from "@/lib/membership";
import type { PurchaseOutcome, StorePrices } from "@/lib/purchase-flow";
import { buyFormula, loadPrices, manageSubscription, restorePurchases } from "@/lib/store-purchase";
import { ACCESSIBILITY_TEXT_SCALE_FROM, asOneWord, blockWidth, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { useToast } from "@/lib/toast-context";
import { rewardGain } from "@/lib/rewards";
import { useFreshMembership } from "@/lib/use-fresh-membership";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { lienSouligne } from "@/theme/accent";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Essayez avant d'acheter » (croquis « formules » validé par le fondateur le 30 décembre 2026) : deux formules, un seul bouton.
// - Les nombres viennent du serveur, les prix de l'App Store, dans la monnaie du pays. Sans prix, pas de bouton d'achat.
// - On n'arrive ici que si les formules sont en vente (lib/formulas-for-sale.ts) ; ouvert par son adresse sans cela, l'écran le dit
//   et n'annonce rien d'autre.
// - L'achat lui-même : lib/purchase-flow.ts. L'écran ne fait que dire ce qu'il a donné ; refermer la feuille d'Apple ne dit rien.

export default function FormulasScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const { scrolled, scrollProps } = useScrolledUnder();
  const { status, forSale, asked } = useFreshMembership();
  const { offers: text, outcome: said, names } = formulesText;

  const sold = forSale ? status : null;
  const productIds = sold ? sold.offers.map((offer) => offer.productId).join(" ") : "";
  // undefined : en chemin ; null : l'App Store n'en a donné aucun.
  const [prices, setPrices] = useState<StorePrices | null | undefined>(undefined);
  const [picked, setPicked] = useState<string | null>(null);
  const [notice, setNotice] = useState<OutcomeNotice | null>(null);
  const [restoring, setRestoring] = useState(false);

  const readPrices = useCallback(async () => {
    if (productIds === "") return;
    setPrices(undefined);
    setPrices(await loadPrices(productIds.split(" ")));
  }, [productIds]);
  useEffect(() => {
    void readPrices();
  }, [readPrices]);

  const chosen = sold ? (sold.offers.find((offer) => offer.productId === picked && !isRunning(sold, offer.formula)) ?? firstChoice(sold)) : null;
  const price = chosen ? prices?.[chosen.productId] : undefined;
  const resetDay = sold ? asOneWord(formatDayMonth(sold.resetsOn, getActiveLocale())) : "";
  // Ce qu'un achat ajoute, dit seulement si le serveur a ouvert les récompenses (`purchaseBonus`). « Si vous activez » : la phrase
  // vaut aussi pour qui ne les a pas encore activées.
  const gain = rewardGain(sold);
  const more = gain && gain.searches > 0 ? text.searchesMore(gain.searches) : null;
  const rules = sold ? mirrorRules(sold, formulesText) : null;
  // Où la recherche s'arrête : dit avant de payer, avec le nombre de la formule choisie.
  const paidSearches = (chosen ?? sold?.offers[0])?.fairUseSearches ?? 0;
  const stop = paidSearches > 0 ? text.searchesStop(paidSearches) : null;
  const freeNow = sold?.formula === "gratuit" && sold.searches && sold.photos ? text.freeNow(sold.searches.limit, sold.photos.limit, resetDay) : null;

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace("/settings");
  }

  /** Ce qu'a donné un achat (`bought`) ou « Restaurer ». */
  function tell(outcome: PurchaseOutcome, bought: MembershipOffer | null) {
    if (outcome.kind !== "active") return setNotice(outcomeNotice(outcome, said, bought ? "buy" : "restore"));
    if (outcome.formula === "gratuit") return setNotice({ text: said.ended, failed: false, manage: false });
    // Passer à une formule moins chère : Apple la fait commencer à la fin du mois payé (jamais à la fin d'une formule offerte).
    if (bought && bought.formula !== outcome.formula && sold && hasSubscription(sold))
      return setNotice({ text: said.later(names[outcome.formula], resetDay, names[bought.formula]), failed: false, manage: false });
    showToast(said.active(names[outcome.formula]));
    // Écran déjà refermé pendant l'enregistrement : ne pas quitter celui d'après.
    if (navigation.isFocused()) close();
  }

  // 18 ans partout : la date de naissance d'abord, si le serveur ne la connaît pas encore. Le bouton attend la réponse ; la feuille
  // d'Apple ne s'ouvre qu'une fois celle-ci partie.
  const [askingAge, setAskingAge] = useState(false);
  const answerAge = useRef<((adult: boolean) => void) | null>(null);
  const askAge = () =>
    new Promise<boolean>((resolve) => {
      answerAge.current = resolve;
      setAskingAge(true);
    });

  async function buy(offer: MembershipOffer) {
    setNotice(null);
    if (sold?.subscriptionAge === "unknown") {
      const adult = await askAge();
      // La réponse est au serveur : elle n'est pas redemandée si la feuille d'Apple est refermée sans acheter.
      void refreshMembership().catch(() => undefined);
      if (!adult) return;
    }
    tell(await buyFormula(offer.productId), offer);
  }

  async function restore() {
    if (!sold || restoring) return;
    setNotice(null);
    setRestoring(true);
    const outcome = await restorePurchases();
    setRestoring(false);
    tell(outcome, null);
  }

  // Le bouton reste sous les yeux, sauf s'il cache une phrase : aux tailles d'accessibilité et sur un petit écran, il suit alors les
  // formules. Les trois hauteurs ne dépendent pas de sa place : il ne va pas et vient.
  const [heights, setHeights] = useState({ room: 0, body: 0, footer: 0 });
  const measure = (part: keyof typeof heights, { nativeEvent }: LayoutChangeEvent) => {
    const height = Math.ceil(nativeEvent.layout.height);
    setHeights((known) => (known[part] === height ? known : { ...known, [part]: height }));
  };
  const footerInPage = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM || (heights.room > 0 && space.xs + heights.body + space.lg + heights.footer > heights.room);
  // « Restaurer » se touche en haut : sa réponse, avec le bouton dans la page, peut être plus bas que l'écran.
  const reduceMotion = useReduceMotion();
  const page = useRef<ScrollView>(null);
  const footerTop = useRef(0);
  useEffect(() => {
    if (notice && footerInPage) page.current?.scrollTo({ y: footerTop.current, animated: !reduceMotion });
  }, [notice, footerInPage, reduceMotion]);
  const cap = (words: string, room = contentWidth(width)) => wordSafeMaxScale(words, font.caption, room);
  const footer = sold ? (
    <View
      style={[styles.footer, footerInPage ? null : styles.footerPinned, { paddingBottom: Math.max(insets.bottom, space.sm) }]}
      onLayout={(event) => {
        footerTop.current = event.nativeEvent.layout.y;
        // Une phrase de passage ne déplace pas le bouton.
        if (!notice) measure("footer", event);
      }}
    >
      {notice ? (
        <ErrorMessage tone={notice.failed ? "error" : "plain"} style={styles.notice}>
          {notice.text}
        </ErrorMessage>
      ) : null}
      {notice?.manage ? <Button variant="tertiary" label={formulesText.mine.manage} accessibilityHint={formulesText.mine.manageHint} onPress={() => void manageSubscription()} testID="gerer-chez-apple" /> : null}
      {chosen === null ? null : prices === undefined ? (
        <LoadingIndicator style={styles.priceRoom} />
      ) : price === undefined ? (
        <>
          <Text style={styles.small} maxFontSizeMultiplier={cap(text.pricesFailed)}>
            {text.pricesFailed}
          </Text>
          <Button variant="tertiary" label={text.retry} onPress={readPrices} testID="recharger-les-prix" />
        </>
      ) : (
        <>
          <Button label={text.subscribe(price)} accessibilityLabel={text.subscribeSpoken(names[chosen.formula], price)} onPress={() => buy(chosen)} disabled={restoring} fullWidth testID="s-abonner" />
          <Text style={styles.small} maxFontSizeMultiplier={cap(text.terms(price))}>
            {text.terms(price)}
          </Text>
        </>
      )}
      <View style={styles.links}>
        <LegalLink href="/conditions" label={text.conditions} />
        <LegalLink href="/confidentialite" label={text.privacy} />
      </View>
    </View>
  ) : null;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <View style={styles.bar}>
        <HeaderButton label={text.close} icon={<CloseIcon size={HEADER_ICON_SIZE} tint={color.encre} />} onPress={close} testID="fermer-les-formules" />
        {sold ? <HeaderButton label={text.restore} accessibilityLabel={text.restoreLabel} onPress={() => void restore()} disabled={restoring} testID="restaurer-mes-achats" /> : null}
        <HeaderHairline scrolled={scrolled} />
      </View>
      <View style={styles.page} onLayout={(event) => measure("room", event)}>
        <ScrollView ref={page} style={styles.page} contentContainerStyle={styles.content} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          {sold ? (
            <>
              <View onLayout={(event) => measure("body", event)}>
                <ScreenTitle>{text.title}</ScreenTitle>
                <View style={styles.cards} accessibilityRole="radiogroup" accessibilityLabel={text.choice}>
                  {sold.offers.map((offer) => (
                    <OfferCard
                      key={offer.productId}
                      offer={offer}
                      price={prices?.[offer.productId]}
                      more={more}
                      current={sold.formula === offer.formula}
                      running={isRunning(sold, offer.formula)}
                      selected={offer === chosen}
                      onPress={() => {
                        setNotice(null);
                        setPicked(offer.productId);
                      }}
                    />
                  ))}
                </View>
                {rules ? (
                  <Text style={styles.note} maxFontSizeMultiplier={cap(rules)} testID="regles-du-miroir">
                    {rules}
                  </Text>
                ) : null}
                {stop ? (
                  <Text style={styles.note} maxFontSizeMultiplier={cap(stop)}>
                    {stop}
                  </Text>
                ) : null}
                {freeNow ? (
                  <Text style={styles.note} maxFontSizeMultiplier={cap(freeNow)}>
                    {freeNow}
                  </Text>
                ) : null}
              </View>
              {footerInPage ? footer : null}
            </>
          ) : !asked ? (
            <FirstLoadPlaceholder />
          ) : (
            <EmptyState title={text.unavailable} />
          )}
        </ScrollView>
        {footerInPage ? null : footer}
      </View>
      <SubscriptionAgeSheet
        visible={askingAge}
        onClose={() => setAskingAge(false)}
        onAnswer={(adult) => {
          answerAge.current?.(adult);
          answerAge.current = null;
        }}
      />
    </SafeAreaView>
  );
}

/** Une formule : son nom, son prix, ce qu'elle ouvre. Toute la carte se touche ; celle du membre (`current`) se lit seulement, sauf
 * s'il l'a résiliée : elle peut se reprendre. */
function OfferCard({ offer, price, more, current, running, selected, onPress }: { offer: MembershipOffer; price: string | undefined; more: string | null; current: boolean; running: boolean; selected: boolean; onPress: () => void }) {
  const { width } = useWindowDimensions();
  const { offers: text, names } = formulesText;
  const lines = offerLines(offer, text);
  const cap = (words: string) => wordSafeMaxScale(words, font.secondary, blockWidth(width));
  return (
    <Pressable
      onPress={onPress}
      disabled={running}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled: running }}
      aria-checked={selected}
      accessibilityLabel={[names[offer.formula], current ? text.current : null, price ? text.priceSpoken(price) : null, ...lines, more].filter(Boolean).join(", ")}
      testID={`formule-${offer.formula}`}
      style={withPressed(styles.card)}
    >
      <View style={styles.cardHead}>
        <Text style={styles.name} maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
          {names[offer.formula]}
        </Text>
        {price ? (
          <Text style={styles.price} maxFontSizeMultiplier={cap(price)}>
            {price}
            <Text style={styles.perMonth}> {text.perMonth}</Text>
          </Text>
        ) : null}
      </View>
      {lines.map((line) => (
        <Text key={line} style={styles.line} maxFontSizeMultiplier={cap(line)}>
          {line}
        </Text>
      ))}
      {more ? (
        <Text style={styles.more} maxFontSizeMultiplier={wordSafeMaxScale(more, font.caption, blockWidth(width))}>
          {more}
        </Text>
      ) : null}
      {current ? <Text style={styles.current}>{text.current}</Text> : null}
      <View pointerEvents="none" style={[styles.edge, selected ? styles.edgeSelected : null]} />
    </Pressable>
  );
}

function LegalLink({ href, label }: { href: "/conditions" | "/confidentialite"; label: string }) {
  const { width } = useWindowDimensions();
  return (
    <Link href={href} asChild>
      <LinkPressable accessibilityRole="link" style={styles.link}>
        <Text style={styles.linkLabel} maxFontSizeMultiplier={wordSafeMaxScale(label, font.caption, contentWidth(width) - 2 * space.sm)}>
          {label}
        </Text>
      </LinkPressable>
    </Link>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // « × » et « Restaurer » finissent sur la marge de la page.
  bar: { minHeight: HEADER_HEIGHT + StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingRight: space.sm, paddingBottom: StyleSheet.hairlineWidth },
  page: { flex: 1 },
  content: { paddingHorizontal: space.page, paddingTop: space.xs, paddingBottom: space.lg, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  cards: { marginTop: space.cell, gap: space.cell },
  card: { padding: space.md, borderRadius: radius.photo, borderCurve: "continuous", backgroundColor: color.surface },
  // Le nom et le prix sur une ligne ; en grand texte, le prix passe dessous.
  cardHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.sm, marginBottom: space.xs },
  name: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.part, lineHeight: serifLineHeight.part, color: color.encre },
  price: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  perMonth: { color: color.acier },
  line: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  more: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  current: { marginTop: space.sm, fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.signeMot },
  // Le tour, posé par-dessus : choisir une carte ne bouge rien.
  edge: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.photo, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: color.filet },
  edgeSelected: { borderWidth: 2, borderColor: color.encre },
  note: { marginTop: space.cell, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  footer: { paddingTop: space.cell },
  footerPinned: { paddingHorizontal: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  notice: { marginBottom: space.cell, fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center" },
  priceRoom: { minHeight: size.button, justifyContent: "center" },
  small: { marginTop: space.cell, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: space.md },
  link: { minHeight: size.touchTarget, paddingHorizontal: space.sm, justifyContent: "center" },
  linkLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
}));
