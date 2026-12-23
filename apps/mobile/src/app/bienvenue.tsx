import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { WelcomeWall } from "@/components/welcome-wall";
import { Wordmark } from "@/components/wordmark";
import { usePreferences } from "@/lib/preferences-context";
import { sessionEndedNoticePending } from "@/lib/session-expiry";
import { LOCALES } from "@/lib/preferences";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { Button } from "@/components/button";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Premier écran, version 6 : la vitrine. Le mur de photos noir et blanc monte jusqu'en haut de l'écran et rien n'est posé
// dessus, sauf un voile clair sous l'heure (components/welcome-wall.tsx) ; dessous, sur le fond plein, le nom, une phrase,
// « Créer un compte » (le seul bouton noir) et « J'ai déjà un compte » (texte). Tout le reste tient en une ligne au pied,
// calée sur les deux marges : la langue et l'aide à gauche, les documents à droite.
// L'autre langue est écrite dans sa langue : un toucher change tout de suite. « Aide » ouvre « Aide et contact », sans
// compte (l'adresse de contact n'est pas écrite ici).
// Texte très grand : rien n'est coupé ni hors d'atteinte. L'écran devient une page qui défile, le mur reste derrière, à sa
// place, et le voile s'épaissit partout ; la ligne du pied passe sur deux lignes. Tant que tout tient, rien ne défile.
// Changer de langue reconstruit l'écran : ses mesures d'avant servent dès la première image, sinon le voile couvrait tout
// le mur le temps de mesurer à nouveau.
let lastMeasures = { viewport: 0, contentHeight: 0, textTop: 0 };
/** La marge de chaque mot du pied : 20 entre deux mots, sans zone morte. */
const FOOT_PADDING = space.page / 2;

export default function BienvenueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { locale, chooseLocale } = usePreferences();
  const otherLocale = LOCALES.find((value) => value !== locale) ?? locale;
  // Ce que le mur doit savoir, mesuré : le haut du nom (dans la page), et si la page défile (texte très grand).
  const [viewport, setViewport] = useState(() => lastMeasures.viewport);
  const [contentHeight, setContentHeight] = useState(() => lastMeasures.contentHeight);
  const [textTop, setTextTop] = useState(() => lastMeasures.textTop);
  useEffect(() => {
    lastMeasures = { viewport, contentHeight, textTop };
  }, [viewport, contentHeight, textTop]);
  const measureText = (event: LayoutChangeEvent) => setTextTop(event.nativeEvent.layout.y);
  // Tailles d'accessibilité : un mot du pied par ligne, à la marge.
  const largeText = useWindowDimensions().fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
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
          {/* La place où le mur se voit, de l'heure au nom. */}
          <View style={styles.wallSpace} />

          <View style={styles.textBlock} onLayout={measureText}>
            {/* Logo « Maison » (2026-11-17) : le nom en capitales espacées, seul. */}
            <Wordmark size="large" heading />
            <Text style={styles.explain}>{t.welcome.explain}</Text>
          </View>

          <View style={styles.actions}>
            <Button fullWidth label={t.welcome.cta} onPress={() => router.push("/sign-up")} />
            <Button variant="tertiary" fullWidth label={t.welcome.login} onPress={() => router.push("/sign-in")} />
          </View>

          <View style={[styles.foot, largeText ? styles.footLines : null, insets.bottom > 0 ? null : styles.footNoInset]}>
            <View style={[styles.footSide, largeText ? styles.footSideLines : null]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t.preferences.language}, ${t.preferences.languageNames[otherLocale]}`}
                onPress={() => chooseLocale(otherLocale, "welcome")}
                style={withPressed(styles.footPress)}
                testID="changer-de-langue"
              >
                <Text style={styles.footLabel}>{t.preferences.languageNames[otherLocale]}</Text>
              </Pressable>
              {/* Chantier 3 : aide et contact, sans compte. Le nom lu dit aussi « contact ». */}
              <Pressable accessibilityRole="link" accessibilityLabel={t.help.entry} onPress={() => router.push("/aide")} style={withPressed(styles.footPress)}>
                <Text style={styles.footLabel}>{t.welcome.help}</Text>
              </Pressable>
            </View>
            <View style={[styles.footSide, largeText ? styles.footSideLines : null]}>
              <Pressable accessibilityRole="link" accessibilityLabel={t.settings.terms} onPress={() => router.push("/conditions")} style={withPressed(styles.footPress)}>
                <Text style={styles.footLabel}>{t.welcome.terms}</Text>
              </Pressable>
              <Pressable accessibilityRole="link" onPress={() => router.push("/confidentialite")} style={withPressed(styles.footPress)}>
                <Text style={styles.footLabel}>{t.welcome.privacy}</Text>
              </Pressable>
            </View>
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
  wallSpace: { flexGrow: 1, minHeight: space.xxl },
  textBlock: { alignItems: "center", alignSelf: "stretch", paddingHorizontal: space.page, gap: space.sm },
  // Deux lignes sur tous les iPhone.
  explain: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "center", maxWidth: 310 },
  actions: { paddingHorizontal: space.page, paddingTop: space.section, gap: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Le pied : chaque mot fait 44 pt sous le doigt ; la marge intérieure (10) est rendue au bord, les mots tombent pile
  // sur les marges de l'écran.
  foot: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingHorizontal: space.page - FOOT_PADDING, paddingTop: space.md, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Sans barre d'accueil (iPhone SE).
  footNoInset: { paddingBottom: space.sm },
  footSide: { flexDirection: "row", flexWrap: "wrap", flexShrink: 1, maxWidth: "100%" },
  footLines: { flexDirection: "column", flexWrap: "nowrap", alignItems: "flex-start" },
  footSideLines: { flexDirection: "column", flexWrap: "nowrap", alignItems: "flex-start" },
  footPress: { minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: FOOT_PADDING, justifyContent: "center" },
  footLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
