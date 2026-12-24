import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { SegmentedChoice } from "@/components/segmented-choice";
import { WelcomeWall } from "@/components/welcome-wall";
import { Wordmark } from "@/components/wordmark";
import { usePreferences } from "@/lib/preferences-context";
import { sessionEndedNoticePending } from "@/lib/session-expiry";
import { LOCALES } from "@/lib/preferences";
import { welcomeTopMaxScale } from "@/lib/text-fit";
import { Button } from "@/components/button";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Premier écran : la vitrine. Le mur de photos noir et blanc monte jusqu'en haut de l'écran ; posées dessus, la langue
// (« Français », « English ») et « Aide », en haut comme dans l'app d'aujourd'hui (retour du fondateur sur la version 7 :
// « je préférais aide, anglais et français en haut comme avant »), chacune sur un fond plein : le texte ne se lit jamais
// sur une photo. Dessous, sur le fond plein, le nom, une phrase, « Créer un compte », « J'ai déjà un compte » et les deux
// documents. « Aide » ouvre « Aide et contact », sans compte (l'adresse de contact n'est pas écrite ici).
// Texte très grand : rien n'est coupé ni hors d'atteinte. L'écran devient une page qui défile, le mur reste derrière, à sa
// place, et le voile s'épaissit partout. Tant que tout tient, rien ne défile.
// Changer de langue reconstruit l'écran : ses mesures d'avant servent dès la première image, sinon le voile couvrait tout
// le mur le temps de mesurer à nouveau.
let lastMeasures = { viewport: 0, contentHeight: 0, textTop: 0 };
/** Ce que les fonds pleins de la barre du haut prennent en plus des mots (la marge du bloc de la langue, celles d'« Aide »). */
const TOP_FRAMES = 6 + 28;

export default function BienvenueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { locale, chooseLocale } = usePreferences();
  // La langue et « Aide » ne grandissent que tant qu'elles tiennent toutes, en entier, sur la barre du haut (point 69).
  const topCap = welcomeTopMaxScale(useWindowDimensions().width - TOP_FRAMES, LOCALES.map((value) => t.preferences.languageNames[value]), t.welcome.help);
  // Ce que le mur doit savoir, mesuré : le haut du nom (dans la page), et si la page défile (texte très grand).
  const [viewport, setViewport] = useState(() => lastMeasures.viewport);
  const [contentHeight, setContentHeight] = useState(() => lastMeasures.contentHeight);
  const [textTop, setTextTop] = useState(() => lastMeasures.textTop);
  useEffect(() => {
    lastMeasures = { viewport, contentHeight, textTop };
  }, [viewport, contentHeight, textTop]);
  const measureText = (event: LayoutChangeEvent) => setTextTop(event.nativeEvent.layout.y);
  const scrolls = viewport > 0 && contentHeight > viewport + 1;
  // Build 11 (erreurs, lib/session-expiry.ts) : la session vient de finir sans que le membre l'ait choisi : la
  // connexion s'ouvre aussitôt, avec la raison et son e-mail ; « ‹ » ramène ici.
  useEffect(() => {
    if (sessionEndedNoticePending()) router.push("/sign-in");
  }, [router]);

  return (
    <View style={styles.screen}>
      {/* Le mur, derrière tout l'écran (barre d'état comprise) ; les mesures de la page sont comptées depuis le haut de
          l'écran (la page commence sous la zone sûre du haut). */}
      <WelcomeWall clearFrom={insets.top} solidFrom={textTop > 0 ? insets.top + textTop - space.md : 0} dense={scrolls} />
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
          <View style={styles.top}>
            <SegmentedChoice
              compact
              block
              label={t.preferences.language}
              options={LOCALES.map((value) => ({ value, label: t.preferences.languageNames[value] }))}
              value={locale}
              onChange={(value) => chooseLocale(value, "welcome")}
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
          </View>

          {/* La place où le mur se voit, de la barre du haut au nom. */}
          <View style={styles.wallSpace} />

          <View style={styles.textBlock} onLayout={measureText}>
            {/* Logo « Maison » (2026-11-17) : le nom en capitales espacées, seul. */}
            <Wordmark size="large" heading rising />
            <Text style={styles.explain}>{t.welcome.explain}</Text>
          </View>

          <View style={styles.actions}>
            <Button fullWidth label={t.welcome.cta} onPress={() => router.push("/sign-up")} />
            <Button variant="secondary" fullWidth label={t.welcome.login} onPress={() => router.push("/sign-in")} />
          </View>

          <View style={[styles.foot, insets.bottom > 0 ? null : styles.footNoInset]}>
            <Pressable accessibilityRole="link" accessibilityLabel={t.settings.terms} onPress={() => router.push("/conditions")} style={withPressed(styles.footPress)}>
              <Text style={styles.footLabel}>{t.welcome.terms}</Text>
            </Pressable>
            <Pressable accessibilityRole="link" onPress={() => router.push("/confidentialite")} style={withPressed(styles.footPress)}>
              <Text style={styles.footLabel}>{t.welcome.privacy}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Transparente : le mur se voit dessous.
  safe: { flex: 1 },
  page: { flex: 1 },
  // Toute la hauteur de l'écran quand tout tient (la place du mur prend ce qui reste) ; plus haut, la page défile.
  pageContent: { flexGrow: 1 },
  // En haut, sur le mur : la langue à gauche, « Aide » à droite, sur leurs fonds pleins.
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
  help: { minHeight: 38, justifyContent: "center", paddingHorizontal: 14, borderRadius: 19, borderCurve: "continuous", backgroundColor: color.surface, boxShadow: `0 0 0 0.5px ${color.filet}, 0 4px 14px ${color.ombreDouce}` },
  helpLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, fontWeight: weight.semibold },
  wallSpace: { flexGrow: 1, minHeight: space.xxl },
  textBlock: { alignItems: "center", alignSelf: "stretch", paddingHorizontal: space.page, gap: space.sm },
  // Deux lignes sur tous les iPhone.
  explain: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "center", maxWidth: 310 },
  actions: { paddingHorizontal: space.page, paddingTop: space.section, gap: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Le pied : les deux documents, centrés ; chaque mot fait 44 pt sous le doigt.
  foot: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", paddingHorizontal: space.page, paddingTop: space.xs, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Sans barre d'accueil (iPhone SE).
  footNoInset: { paddingBottom: space.sm },
  footPress: { minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: space.page / 2 + 2, justifyContent: "center" },
  footLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
