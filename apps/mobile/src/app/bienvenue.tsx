import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView } from "@/components/safe-area";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { SegmentedChoice } from "@/components/segmented-choice";
import { WelcomeWater } from "@/components/welcome-water";
import { OnWater } from "@/lib/on-water";
import { Wordmark } from "@/components/wordmark";
import { openingAllowed, openingEnded, openingStarted } from "@/lib/opening";
import { usePreferences } from "@/lib/preferences-context";
import { sessionEndedNoticePending } from "@/lib/session-expiry";
import { isShareReading, peekSharedItem, subscribeSharedItem, subscribeShareReading } from "@/lib/shared-item";
import { LOCALES } from "@/lib/preferences";
import { welcomeTopMaxScale } from "@/lib/text-fit";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useScreenReader } from "@/lib/use-screen-reader";
import { holdFilm } from "@/lib/welcome-film";
import { waterPlace } from "@/lib/welcome-water";
import { Button } from "@/components/button";
import { easing, welcomeWater } from "@/theme/motion";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Premier écran : le « S » du logo dans l'eau (choix du fondateur, 25 décembre 2026 ; le mur de photos noir et blanc
// d'avant est parti). Les vagues couvrent tout le haut de l'écran, d'un bord à l'autre. La langue (« Français »,
// « English ») et « Aide » restent en haut (retour du fondateur sur la version 7 : « je préférais aide, anglais et français
// en haut comme avant »), chacune sur un fond plein. Dessous, le nom, une phrase, « Créer un compte », « J'ai déjà un
// compte » et les deux documents. « Aide » ouvre « Aide et contact », sans compte (l'adresse de contact n'est pas écrite ici).
//
// L'ouverture, un seul mouvement (au vrai démarrage de l'app, lib/opening.ts) : l'écran de démarrage, nu, a la couleur de la
// première image du film ; le « S » sort de l'eau à sa place, les vagues s'étendent, puis les mots se posent. Un toucher fait
// venir les mots tout de suite. Rien ne peut les retenir : film illisible ou en retard, « Réduire les animations »,
// VoiceOver, un partage qui attend, ils sont là.
//
// Texte très grand : rien n'est coupé ni hors d'atteinte. L'écran devient une page qui défile ; quand le « S » n'a plus la
// place, l'eau s'efface et la page reste nue. Tant que tout tient, rien ne défile.
// Changer de langue reconstruit l'écran : ses mesures d'avant servent dès la première image, sinon l'eau disparaissait le
// temps de mesurer à nouveau ; et le film continue où il en est (lib/welcome-film.ts).
let lastMeasures = { viewport: 0, contentHeight: 0, barBottom: 0, textTop: 0 };
/** Ce que les fonds pleins de la barre du haut prennent en plus des mots (la marge du bloc de la langue, celles d'« Aide »). */
const TOP_FRAMES = 6 + 28;
/** Le film, dans l'app elle-même, arrive en quelques images. Dernier recours, pour un iPhone très lent. */
const GIVE_UP_MS = 2000;
const useNativeDriver = Platform.OS !== "web";

/** Ce qui se pose après le nom, dans l'ordre du film. La barre du haut descend à peine ; le reste monte. */
const ARRIVALS = [
  { at: welcomeWater.sentence, from: welcomeWater.shift },
  { at: welcomeWater.top, from: -welcomeWater.shift / 2 },
  { at: welcomeWater.cta, from: welcomeWater.shift },
  { at: welcomeWater.login, from: welcomeWater.shift },
  { at: welcomeWater.foot, from: welcomeWater.shift },
] as const;

/** Quelqu'un arrive avec quelque chose à faire (un partage, une session finie) : on y va tout droit. */
const awaited = () => isShareReading() || peekSharedItem() !== null || sessionEndedNoticePending();

export default function BienvenueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { locale, chooseLocale } = usePreferences();
  // La langue et « Aide » ne grandissent que tant qu'elles tiennent toutes, en entier, sur la barre du haut (point 69).
  const topCap = welcomeTopMaxScale(width - TOP_FRAMES, LOCALES.map((value) => t.preferences.languageNames[value]), t.welcome.help);
  // Ce que l'eau doit savoir, mesuré : le bas de la barre du haut, le haut du nom (dans la page), et si la page défile.
  const [viewport, setViewport] = useState(() => lastMeasures.viewport);
  const [contentHeight, setContentHeight] = useState(() => lastMeasures.contentHeight);
  const [barBottom, setBarBottom] = useState(() => lastMeasures.barBottom);
  const [textTop, setTextTop] = useState(() => lastMeasures.textTop);
  useEffect(() => {
    lastMeasures = { viewport, contentHeight, barBottom, textTop };
  }, [viewport, contentHeight, barBottom, textTop]);
  const measureTop = (event: LayoutChangeEvent) => setBarBottom(event.nativeEvent.layout.y + event.nativeEvent.layout.height);
  const measureText = (event: LayoutChangeEvent) => setTextTop(event.nativeEvent.layout.y);
  const scrolls = viewport > 0 && contentHeight > viewport + 1;
  const measured = viewport > 0 && contentHeight > 0 && barBottom > 0 && textTop > 0;
  const place = measured && !scrolls ? waterPlace({ width, maxWidth: size.contentMaxWidth, barBottom: insets.top + barBottom, nameTop: insets.top + textTop }) : null;

  // L'ouverture : `opening` tant que les mots attendent.
  const [opening, setOpening] = useState(() => openingAllowed() && !awaited());
  const [arrivals] = useState(() => ARRIVALS.map(() => new Animated.Value(opening ? 0 : 1)));
  const waiting = useRef(opening);
  const still = [useReduceMotion(), useScreenReader(), measured && !place].includes(true);

  /** Les mots se posent : à leur tour (`inTurn`), ou tous ensemble. Le nom part de lui-même (components/wordmark.tsx). */
  function showWords(inTurn: boolean) {
    if (!waiting.current) return;
    waiting.current = false;
    setOpening(false);
    openingEnded();
    Animated.parallel(
      arrivals.map((value, index) => Animated.timing(value, { toValue: 1, delay: inTurn ? ARRIVALS[index]!.at : 0, duration: welcomeWater.arrive, easing: easing.standard, useNativeDriver }))
    ).start();
  }
  const showWordsRef = useRef(showWords);
  useEffect(() => {
    showWordsRef.current = showWords;
  });

  // Avant les effets du nom (`useLayoutEffect`) : il sait ainsi qu'il doit attendre. Sans ouverture, elle compte quand même
  // comme jouée : elle ne viendra pas plus tard, au retour d'une déconnexion.
  useLayoutEffect(() => {
    openingStarted(() => showWordsRef.current(false));
    if (!waiting.current) openingEnded();
    return openingEnded;
  }, []);
  useEffect(() => {
    if (still) showWordsRef.current(false);
  }, [still]);
  useEffect(() => {
    const check = () => {
      if (awaited()) showWordsRef.current(false);
    };
    const stops = [subscribeShareReading(check), subscribeSharedItem(check)];
    return () => stops.forEach((stop) => stop());
  }, []);
  // Le film se compte de son départ, pas de son chargement ; sans lui, l'écran ne reste jamais vide.
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => showWordsRef.current(started), started ? welcomeWater.words : GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [started]);

  // Build 11 (erreurs, lib/session-expiry.ts) : la session vient de finir sans que le membre l'ait choisi : la
  // connexion s'ouvre aussitôt, avec la raison et son e-mail ; « ‹ » ramène ici.
  useEffect(() => {
    if (sessionEndedNoticePending()) router.push("/sign-in");
  }, [router]);

  const [sentence, top, cta, login, foot] = arrivals.map((value, index) => ({
    opacity: value,
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [ARRIVALS[index]!.from, 0] }) }],
  }));

  return (
    <OnWater.Provider value>
      <View style={styles.screen}>
        {/* L'eau, derrière tout l'écran (barre d'état comprise) ; les mesures de la page sont comptées depuis le haut de
            l'écran (la page commence sous la zone sûre du haut). */}
        {place ? <WelcomeWater place={place} opening={opening} onStarted={() => setStarted(true)} onFailed={() => showWordsRef.current(false)} /> : null}
        <SafeAreaView style={styles.safe}>
          <ScrollView
            style={styles.page}
            contentContainerStyle={styles.pageContent}
            onLayout={(event) => setViewport(event.nativeEvent.layout.height)}
            onContentSizeChange={(_width, height) => setContentHeight(height)}
            // Rien à faire défiler tant que tout tient : pas de rebond pour rien.
            alwaysBounceVertical={false}
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
          >
            <Animated.View style={[styles.top, top]} onLayout={measureTop}>
              <SegmentedChoice
                compact
                block
                label={t.preferences.language}
                options={LOCALES.map((value) => ({ value, label: t.preferences.languageNames[value] }))}
                value={locale}
                onChange={(value) => void (value === locale ? null : holdFilm().then(() => chooseLocale(value, "welcome")))}
                maxFontSizeMultiplier={topCap}
              />
              {/* Chantier 3 : aide et contact, sans compte. Le nom lu dit aussi « contact ». */}
              <Pressable accessibilityRole="link" accessibilityLabel={t.help.entry} onPress={() => router.push("/aide")} style={withPressed(styles.helpZone)}>
                <View style={styles.help}>
                  <Text style={styles.helpLabel} maxFontSizeMultiplier={topCap}>
                    {t.welcome.help}
                  </Text>
                </View>
              </Pressable>
            </Animated.View>

            {/* La place de l'eau, de la barre du haut au nom. */}
            <View style={styles.waterSpace} />

            <View style={styles.textBlock} onLayout={measureText}>
              {/* Logo « Maison » (2026-11-17) : le nom en capitales espacées, seul. */}
              <Wordmark size="large" heading rising onWater />
              <Animated.Text style={[styles.explain, sentence]}>{t.welcome.explain}</Animated.Text>
            </View>

            <View style={styles.actions}>
              <Animated.View style={cta}>
                <Button fullWidth label={t.welcome.cta} onPress={() => router.push("/sign-up")} />
              </Animated.View>
              <Animated.View style={login}>
                <Button variant="secondary" fullWidth label={t.welcome.login} onPress={() => router.push("/sign-in")} />
              </Animated.View>
            </View>

            <Animated.View style={[styles.foot, insets.bottom > 0 ? null : styles.footNoInset, foot]}>
              <Pressable accessibilityRole="link" accessibilityLabel={t.settings.terms} onPress={() => router.push("/conditions")} style={withPressed(styles.footPress)}>
                <Text style={styles.footLabel}>{t.welcome.terms}</Text>
              </Pressable>
              <Pressable accessibilityRole="link" onPress={() => router.push("/confidentialite")} style={withPressed(styles.footPress)}>
                <Text style={styles.footLabel}>{t.welcome.privacy}</Text>
              </Pressable>
            </Animated.View>
          </ScrollView>
        </SafeAreaView>
        {/* Pendant l'ouverture, rien d'invisible ne se touche : un toucher fait venir les mots. */}
        {opening ? <Pressable style={StyleSheet.absoluteFill} onPress={() => showWords(false)} accessible={false} testID="ouverture-accueil" /> : null}
      </View>
    </OnWater.Provider>
  );
}

const styles = themedStyles(() => ({
  // L'ivoire du logo le jour, le noir la nuit : la couleur du film et de l'écran de démarrage.
  screen: { flex: 1, backgroundColor: color.eau },
  // Transparente : l'eau se voit dessous.
  safe: { flex: 1 },
  page: { flex: 1 },
  // Toute la hauteur de l'écran quand tout tient (la place de l'eau prend ce qui reste) ; plus haut, la page défile.
  pageContent: { flexGrow: 1 },
  // En haut, sur l'eau : la langue à gauche, « Aide » à droite, sur leurs fonds pleins.
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    paddingTop: space.sm,
    paddingHorizontal: space.page,
    maxWidth: size.contentMaxWidth,
    alignSelf: "center",
    width: "100%",
  },
  // La même hauteur, le même fond et la même ombre que le bloc de la langue (components/segmented-choice.tsx).
  // Et 44 pt sous le doigt, sur l'iPhone comme sur le site.
  helpZone: { minHeight: size.touchTarget, marginVertical: -3, justifyContent: "center" },
  help: { minHeight: 38, justifyContent: "center", paddingHorizontal: 14, borderRadius: 19, borderCurve: "continuous", backgroundColor: color.eauSurface, boxShadow: `0 0 0 0.5px ${color.filet}, 0 4px 14px ${color.ombreDouce}` },
  helpLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, fontWeight: weight.semibold },
  waterSpace: { flexGrow: 1, minHeight: space.xxl },
  textBlock: { alignItems: "center", alignSelf: "stretch", paddingHorizontal: space.page, gap: space.sm },
  // Deux lignes sur tous les iPhone.
  explain: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.eauAcier, textAlign: "center", maxWidth: 310 },
  actions: { paddingHorizontal: space.page, paddingTop: space.section, gap: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Le pied : les deux documents, centrés ; chaque mot fait 44 pt sous le doigt.
  foot: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", paddingHorizontal: space.page, paddingTop: space.xs, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Sans barre d'accueil (iPhone SE).
  footNoInset: { paddingBottom: space.sm },
  footPress: { minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: space.page / 2 + 2, justifyContent: "center" },
  footLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.eauAcier },
}));
