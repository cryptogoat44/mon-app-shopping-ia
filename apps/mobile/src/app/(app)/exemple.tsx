import { useRef, useState } from "react";
import { Animated, Platform, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useRouter } from "expo-router";
import { getActiveLocale, t } from "@/i18n";
import { Button } from "@/components/button";
import { ExampleBagArt, ExampleLookArt } from "@/components/example-art";
import { EXAMPLE_LIGHT } from "@/components/example-light";
import { currentDevice } from "@/components/link-notice";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { TraceLayer } from "@/components/trace-layer";
import { useAccessibilityFocus, useAnnounce } from "@/lib/accessibility";
import { EXAMPLE_IMAGE, EXAMPLE_PIECE, exampleOffers, exampleZoneFits } from "@/lib/example-guide";
import { formatPrice } from "@/lib/format";
import type { PieceZone } from "@/lib/piece-trace";
import { badgeScaleFor } from "@/lib/trace-light";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing } from "@/theme/motion";
import { surtitre } from "@/theme/surtitre";
import { color, font, getActiveScheme, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { contentWidth, overlineMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 49 « Un exemple guidé au premier lancement » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience », n° 5), ouvert par « Essayez sur cet exemple », le bout du guide de la première recherche
// (components/first-run-guide.tsx). Le nouveau membre voit ce que fait l'app sans la quitter ni dépenser une recherche :
// 1. « Essayez sur cet exemple » : le look dessiné par l'app (components/example-art.tsx ; aucune photo, aucune image
//    d'un tiers), dans la couche commune où l'on entoure une pièce (components/trace-layer.tsx : le même geste, la même
//    lumière, la même consigne que pour une vraie recherche). Un tracé qui manque le sac le dit, sans bloquer ;
//    « Voir le résultat » reste toujours touchable (VoiceOver, clavier du site : jamais d'impasse) ; « Passer » revient.
// 2. Le résultat PRÉPARÉ, rangé dans l'app (lib/example-guide.json) : aucune demande au serveur, aucune recherche
//    comptée, aucun lien (les lignes des boutiques ne s'ouvrent pas : ni boutique réelle, ni lien affilié). L'écran dit
//    deux fois que c'est un exemple (en haut et sous les boutiques), avec des boutiques et des prix fictifs.
// 3. « À vous » : retour à Spotter, sur ses trois façons d'entrer (le champ du lien, Vidéo, Photo, Appareil photo :
//    décision du fondateur du 16 décembre 2026, aucune n'est mise en avant).
// Le retour « ‹ » et le geste du bord gauche (R6) reviennent aussi à Spotter. Couleurs du thème, clair et sombre.

const useNativeDriver = Platform.OS !== "web";
/** La hauteur du cadre où l'on entoure : celle du croquis, moins sur un petit iPhone (le bouton reste à l'écran). */
const FRAME_MAX = 380;
const FRAME_SHARE = 0.45;

type Phase = "circle" | "result";

export default function ExampleScreen() {
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const { width, height } = useWindowDimensions();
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
  // Un tracé qui manque le sac : dit aussi par VoiceOver sur l'iPhone (le texte paraît sous le cadre).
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

  const frameHeight = Math.min(FRAME_MAX, Math.round(height * FRAME_SHARE));
  const heroHeight = Math.round(Math.min(width - 2 * space.page, size.contentMaxWidth) * 0.62);
  const locale = getActiveLocale();
  const shops = t.exampleGuide.shops;
  const offers = exampleOffers(shops.length);
  const best = offers[0] ?? null;

  return (
    <SafeAreaView style={styles.screen}>
      <PushedHeader onBack={leave} scrolled={scrolled} />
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
            <Text style={styles.surtitle}>{t.exampleGuide.surtitle}</Text>
            <Text style={styles.title} accessibilityRole="header">
              {t.exampleGuide.title}
            </Text>
            <Text style={styles.body}>{currentDevice() === "computer" ? t.exampleGuide.bodyMouse : t.exampleGuide.body}</Text>
            <View style={styles.frame}>
              <TraceLayer
                mediaSize={EXAMPLE_IMAGE}
                zone={zone}
                onChange={setZone}
                onDragChange={setTracing}
                height={frameHeight}
                // Le « S » à la mesure du sac : sur un petit iPhone, il le cachait.
                badgeScale={badgeScaleFor(((frameHeight * EXAMPLE_IMAGE.width) / EXAMPLE_IMAGE.height) * EXAMPLE_PIECE.width)}
                prepared={zone !== null && !missed ? EXAMPLE_LIGHT[getActiveScheme()] : null}
                accessibilityLabel={t.exampleGuide.imageLabel}
                accessibilityHint={t.exampleGuide.imageHint}
              >
                <ExampleLookArt />
              </TraceLayer>
            </View>
            {missed ? (
              <Text style={styles.miss} accessibilityLiveRegion="polite">
                {t.exampleGuide.miss}
              </Text>
            ) : null}
            <Button label={t.exampleGuide.seeResult} onPress={showResult} accessibilityHint={t.exampleGuide.seeResultHint} fullWidth testID="exemple-voir" style={styles.mainAction} />
            <Button variant="tertiary" label={t.exampleGuide.skip} onPress={leave} accessibilityHint={t.exampleGuide.skipHint} testID="exemple-passer" style={styles.skip} />
          </>
        ) : (
          <Animated.View style={{ opacity: reveal }}>
            <Text style={styles.surtitle}>{t.exampleGuide.resultTop}</Text>
            <View style={[styles.hero, { height: heroHeight }]} accessible accessibilityRole="image" accessibilityLabel={t.exampleGuide.pieceName}>
              <ExampleBagArt />
            </View>
            {/* Plus grande taille du texte (retours du build 11, point 69) : surtitres et nom de la pièce, mots entiers. */}
            <Text style={styles.best} maxFontSizeMultiplier={overlineMaxScale(t.exampleGuide.best, contentWidth(width))}>
              {t.exampleGuide.best}
            </Text>
            <Text ref={resultTitle} style={styles.name} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(t.exampleGuide.pieceName, font.title, contentWidth(width), "serif")}>
              {t.exampleGuide.pieceName}
            </Text>
            {best ? (
              <Text style={styles.price}>
                {formatPrice(best.price, best.currency, locale)}
                <Text style={styles.priceShop}> · {shops[best.shop]}</Text>
              </Text>
            ) : null}
            {offers.length > 1 ? (
              <>
                <Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={overlineMaxScale(t.exampleGuide.otherShops, contentWidth(width))}>
                  {t.exampleGuide.otherShops}
                </Text>
                {/* Des lignes de simple lecture : rien ne s'ouvre (boutiques fictives, aucun lien). */}
                {offers.slice(1).map((offer) => {
                  const price = formatPrice(offer.price, offer.currency, locale);
                  return (
                    <View key={offer.shop} style={styles.offer} accessible accessibilityLabel={`${shops[offer.shop]}, ${price}`}>
                      <Text style={styles.offerName} numberOfLines={2}>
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
  content: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.lg, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // « Exemple » : la petite ligne grise du croquis, au-dessus du titre.
  surtitle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Charte (R21) : la police éditoriale pour le titre de l'écran (pas de titre dans la barre).
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, marginTop: space.xs },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.sm },
  frame: { marginTop: space.lg },
  miss: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: space.sm, textAlign: "center" },
  mainAction: { marginTop: space.lg },
  skip: { alignSelf: "center", marginTop: space.xs },
  // Le résultat : la forme de la page d'une pièce (spot/piece-video.tsx), la plinthe derrière la pièce.
  hero: {
    marginTop: space.sm,
    borderRadius: radius.piece,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
    borderWidth: 0.5,
    borderColor: color.filet,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: space.md,
  },
  best: { ...surtitre, marginTop: space.md, color: color.acier },
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, marginTop: space.xs, color: color.encre },
  price: { marginTop: space.xs, fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  priceShop: { fontSize: font.secondary, fontWeight: weight.regular, color: color.acier },
  sectionTitle: { ...surtitre, marginTop: space.lg, marginBottom: space.xs, color: color.acier },
  offer: { minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", gap: space.sm + 2, borderTopWidth: 1, borderTopColor: color.filet, paddingVertical: space.xs },
  offerName: { flex: 1, minWidth: 0, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  offerPrice: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  // L'exemple dit encore ce qu'il est, sous les boutiques.
  note: { marginTop: space.md, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
