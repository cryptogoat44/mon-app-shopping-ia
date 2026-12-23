import { useRef, useState } from "react";
import { Animated, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { getActiveLocale, t } from "@/i18n";
import { Button } from "@/components/button";
import { ExamplePiecePhoto, ExampleScenePhoto } from "@/components/example-photo";
import { currentDevice } from "@/components/link-notice";
import { LARGE_TITLE_MAX_SCALE, PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { SectionTitle } from "@/components/section-title";
import { TraceLayer } from "@/components/trace-layer";
import { useAccessibilityFocus, useAnnounce } from "@/lib/accessibility";
import { EXAMPLE_IMAGE, exampleOffers, exampleZoneFits } from "@/lib/example-guide";
import { formatPrice } from "@/lib/format";
import type { PieceZone } from "@/lib/piece-trace";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing } from "@/theme/motion";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { ACCESSIBILITY_TEXT_SCALE_FROM, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 49 « Un exemple guidé au premier lancement » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience », n° 5), ouvert par « Essayez sur cet exemple », le bout du guide de la première recherche
// (components/first-run-guide.tsx). Le nouveau membre voit ce que fait l'app sans la quitter ni dépenser une recherche :
// 1. « Essayez sur cet exemple » : la photo de l'app (components/example-photo.tsx, version 6 : une écharpe),
//    dans la couche commune où l'on entoure une pièce (components/trace-layer.tsx : le même geste, la même
//    poudre, la même consigne que pour une vraie recherche). Un tracé qui manque l'écharpe le dit, sans bloquer ;
//    « Voir le résultat », gris tant que rien n'est entouré, reste toujours touchable (VoiceOver, clavier du site : jamais d'impasse) ; « Passer » revient.
// 2. Le résultat PRÉPARÉ, rangé dans l'app (lib/example-guide.json) : aucune demande au serveur, aucune recherche
//    comptée, aucun lien (les lignes des boutiques ne s'ouvrent pas : ni boutique réelle, ni lien affilié). L'écran dit
//    deux fois que c'est un exemple (en haut et sous les boutiques), avec des boutiques et des prix fictifs.
// 3. « À vous » : retour à Spotter, sur ses trois façons d'entrer (le champ du lien, Vidéo, Photo, Appareil photo :
//    décision du fondateur du 16 décembre 2026, aucune n'est mise en avant).
// Le retour « ‹ » et le geste du bord gauche (R6) reviennent aussi à Spotter. Couleurs du thème, clair et sombre.

const useNativeDriver = Platform.OS !== "web";
/** La hauteur du cadre où l'on entoure (version 6 : toute la largeur sur un iPhone courant) : une part de l'écran, le
 * bouton reste visible ; la photo garde sa forme (components/trace-layer.tsx). */
const FRAME_SHARE = 0.54;

type Phase = "circle" | "result";

export default function ExampleScreen() {
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const { width, height, fontScale } = useWindowDimensions();
  const largeText = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const [phase, setPhase] = useState<Phase>("circle");
  const [zone, setZone] = useState<PieceZone | null>(null);
  // Pendant le tracé, la page ne défile pas sous le doigt (iPhone ; components/trace-layer.tsx).
  const [tracing, setTracing] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const resultTitle = useRef<Text>(null);
  const reveal = useRef(new Animated.Value(1)).current;
  // R32 : le filet sous la barre seulement quand le contenu passe dessous.
  const { scrolled, scrollProps } = useScrolledUnder();

  const missed = zone !== null && !exampleZoneFits(zone.crop);
  // Un tracé qui manque l'écharpe : dit aussi par VoiceOver sur l'iPhone (le texte paraît sous le cadre).
  useAnnounce(missed ? t.exampleGuide.miss : null);
  // Le résultat remplace l'essai sur place : VoiceOver part de son titre (lib/accessibility.ts).
  useAccessibilityFocus(resultTitle, phase === "result");

  // Spotter, avec ses trois façons d'entrer ; une adresse ouverte directement (site) le remplace simplement.
  const leave = () => router.dismissTo("/");

  function showResult() {
    setTracing(false);
    setPhase("result");
    scroll.current?.scrollTo({ y: 0, animated: false });
    // Le résultat paraît en fondu court (aucun avec « Réduire les animations »).
    if (reduceMotion) return;
    reveal.setValue(0);
    Animated.timing(reveal, { toValue: 1, duration: duration.standard, easing: easing.standard, useNativeDriver }).start();
  }

  const mouse = currentDevice() === "computer";
  const frameHeight = Math.round(height * FRAME_SHARE);
  const locale = getActiveLocale();
  const shops = t.exampleGuide.shops;
  const offers = exampleOffers(shops.length);
  const best = offers[0] ?? null;

  return (
    <SafeAreaView style={styles.screen}>
      {/* Le titre de la barre dit l'étape ; au résultat, que c'est un exemple préparé. */}
      <PushedHeader onBack={leave} title={phase === "circle" ? t.exampleGuide.title : t.exampleGuide.resultTop} scrolled={scrolled} />
      <ScrollView
        ref={scroll}
        {...scrollProps}
        scrollEnabled={!tracing}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {phase === "circle" ? (
          <>
            {/* Le geste est écrit sur la photo ; VoiceOver lit la consigne entière ici. */}
            <Text style={styles.body} accessibilityLabel={mouse ? t.exampleGuide.bodyMouse : t.exampleGuide.body}>
              {t.exampleGuide.notCounted}
            </Text>
            <View style={styles.frame}>
              <TraceLayer
                mediaSize={EXAMPLE_IMAGE}
                zone={zone}
                onChange={setZone}
                onDragChange={setTracing}
                height={frameHeight}
                instruction={mouse ? t.exampleGuide.instructionMouse : t.exampleGuide.instruction}
                accessibilityLabel={t.exampleGuide.imageLabel}
                accessibilityHint={t.exampleGuide.imageHint}
              >
                <ExampleScenePhoto />
              </TraceLayer>
            </View>
            {missed ? (
              <Text style={styles.miss} accessibilityLiveRegion="polite">
                {t.exampleGuide.miss}
              </Text>
            ) : null}
            <Button label={t.exampleGuide.seeResult} onPress={showResult} accessibilityHint={t.exampleGuide.seeResultHint} fullWidth testID="exemple-voir" variant={zone ? "primary" : "secondary"} style={styles.mainAction} />
            <Button variant="tertiary" label={t.exampleGuide.skip} onPress={leave} accessibilityHint={t.exampleGuide.skipHint} fullWidth testID="exemple-passer" style={styles.skip} />
          </>
        ) : (
          <Animated.View style={{ opacity: reveal }}>
            <ExamplePiecePhoto label={t.exampleGuide.pieceName} />
            {/* Plus grande taille du texte (retours du build 11, point 69) : le nom de la pièce, mots entiers. */}
            <Text ref={resultTitle} style={styles.name} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
              {t.exampleGuide.pieceName}
            </Text>
            {best ? (
              <View style={styles.priceRow} accessible>
                <Text style={styles.price}>{formatPrice(best.price, best.currency, locale)}</Text>
                <Text style={styles.priceShop}>{t.exampleGuide.atShop(shops[best.shop] ?? "")}</Text>
              </View>
            ) : null}
            <Text style={styles.best} maxFontSizeMultiplier={wordSafeMaxScale(t.exampleGuide.best, font.caption, contentWidth(width))}>
              {t.exampleGuide.best}
            </Text>
            {offers.length > 1 ? (
              <>
                <SectionTitle title={t.exampleGuide.otherShops} style={styles.sectionTitle} />
                {/* Des lignes de simple lecture : rien ne s'ouvre (boutiques fictives, aucun lien). */}
                {offers.slice(1).map((offer, index) => {
                  const price = formatPrice(offer.price, offer.currency, locale);
                  return (
                    <View key={offer.shop} style={[styles.offer, largeText ? styles.offerLines : null, index === 0 ? null : styles.offerNext]} accessible accessibilityLabel={`${shops[offer.shop]}, ${price}`}>
                      <Text style={[styles.offerName, largeText ? styles.offerNameLine : null]} numberOfLines={largeText ? undefined : 2}>
                        {shops[offer.shop]}
                      </Text>
                      <Text style={styles.offerPrice}>{price}</Text>
                    </View>
                  );
                })}
              </>
            ) : null}
            <Text style={styles.note}>{t.exampleGuide.resultNote}</Text>
            <Button label={t.exampleGuide.yourTurn} onPress={leave} accessibilityHint={t.exampleGuide.yourTurnHint} fullWidth testID="exemple-a-vous" style={styles.mainAction} />
          </Animated.View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Les marges communes (R19), la colonne du site ; l'action principale en bas du contenu, au-dessus du bord.
  content: { paddingHorizontal: space.page, paddingTop: space.xs, paddingBottom: space.page, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  frame: { marginTop: space.md },
  miss: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: space.sm },
  mainAction: { marginTop: space.md },
  skip: { marginTop: space.xs },
  // Le résultat : la forme du vrai Résultat (version 6) : la photo, le nom, le prix et sa boutique, un fait en petit.
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, marginTop: space.md, color: color.encre },
  priceRow: { marginTop: space.xs, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space.sm },
  price: { fontSize: font.title, lineHeight: serifLineHeight.title, fontWeight: weight.semibold, color: color.encre },
  priceShop: { flexShrink: 1, maxWidth: "100%", fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.regular, color: color.acier },
  best: { marginTop: space.xs, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  sectionTitle: { marginBottom: space.xs },
  // La hauteur et le filet des lignes d'action (components/action-line.tsx), sans signe : rien ne s'ouvre.
  offer: { minHeight: size.settingsRow, flexDirection: "row", alignItems: "center", gap: space.cell, paddingVertical: space.sm },
  // Tailles d'accessibilité : le prix sous la boutique, aucun mot coupé.
  offerLines: { flexDirection: "column", alignItems: "flex-start", gap: 0 },
  offerNameLine: { flex: 0 },
  offerNext: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
  offerName: { flex: 1, minWidth: 0, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  offerPrice: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  // L'exemple dit encore ce qu'il est, sous les boutiques.
  note: { marginTop: space.cell, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
