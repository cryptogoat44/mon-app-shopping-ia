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
import { lienSouligne, RETRAIT_DU_TRAIT } from "@/theme/accent";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Premier écran (build 11, croquis 16 « Premier écran », validé par le fondateur le 14 décembre 2026) : la langue et
// « Aide » en haut, le mot-symbole et la phrase, puis les deux entrées en bas, « Créer un compte » pleine et « J'ai
// déjà un compte » encadrée, avec une seule petite ligne pour les documents. L'adresse de contact n'est plus écrite
// ici : « Aide » ouvre « Aide et contact », sans compte.
// Croquis 55 « Écran d'accueil », piste C (validée par le fondateur le 16 décembre 2026, version simple ; retour du
// build 11 n° 15 : les trois cartes illustrées, « très laides », à refaire, le reste de l'écran va) : derrière tout
// l'écran, un mur de tuiles unies (gris, noir, blanc), toujours en mouvement, sous un voile de la couleur du fond
// (components/welcome-wall.tsx) ; les tuiles se voient entre la barre du haut et le nom ; le nom, la phrase et les
// deux entrées sont posés sur le fond plein, en bas. Tout le reste est inchangé.
// Charte d'homogénéité (R9, 16 décembre 2026) : les deux entrées sont LE bouton commun (components/button.tsx), à la
// même hauteur que ceux de la connexion et de l'inscription (50 pt) ; tout ce qui se touche pâlit (R23).
// Charte (R18, R20) : avec un texte très grand, rien n'est coupé ni hors d'atteinte : l'écran devient une page qui
// défile, le mur reste derrière (à sa place) et le voile s'épaissit partout. Tant que tout tient, rien ne défile.
// Retour du fondateur sur le build 12 (« dès que je change de langue, ça se remet à 0 ») : l'écran est alors reconstruit ;
// ses mesures d'avant servent dès la première image, sinon le voile couvrait tout le mur le temps de mesurer à nouveau.
let lastMeasures = { viewport: 0, contentHeight: 0, topBottom: 0, textTop: 0 };

export default function BienvenueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Recette à la plus grande taille du texte (point 69 : « English » sortait de l'écran) : les pastilles de langue et
  // « Aide » ne grandissent que tant qu'elles tiennent toutes, en entier, sur la barre du haut (lib/text-fit.ts ; jamais
  // sous 1,4, aucun effet à la taille normale).
  const { width: windowWidth } = useWindowDimensions();
  const topCap = welcomeTopMaxScale(windowWidth, LOCALES.map((value) => t.preferences.languageNames[value]), t.welcome.help);
  const { locale, chooseLocale } = usePreferences();
  // Ce que le mur doit savoir, mesuré : le bas de la barre du haut, le haut du nom (dans la page), et si la page
  // défile (texte très grand).
  const [viewport, setViewport] = useState(() => lastMeasures.viewport);
  const [contentHeight, setContentHeight] = useState(() => lastMeasures.contentHeight);
  const [marks, setMarks] = useState(() => ({ topBottom: lastMeasures.topBottom, textTop: lastMeasures.textTop }));
  useEffect(() => {
    lastMeasures = { viewport, contentHeight, ...marks };
  }, [viewport, contentHeight, marks]);
  const measureTop = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    setMarks((current) => (current.topBottom === y + height ? current : { ...current, topBottom: y + height }));
  };
  const measureText = (event: LayoutChangeEvent) => {
    const { y } = event.nativeEvent.layout;
    setMarks((current) => (current.textTop === y ? current : { ...current, textTop: y }));
  };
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
      <WelcomeWall
        clearFrom={insets.top + marks.topBottom}
        solidFrom={marks.textTop > 0 ? insets.top + marks.textTop - space.lg : 0}
        dense={scrolls}
      />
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
          <View style={styles.top} onLayout={measureTop}>
            <SegmentedChoice
              compact
              label={t.preferences.language}
              options={LOCALES.map((value) => ({ value, label: t.preferences.languageNames[value] }))}
              value={locale}
              onChange={(value) => chooseLocale(value, "welcome")}
              maxFontSizeMultiplier={topCap}
            />
            {/* Chantier 3 : aide et contact, sans compte. Le nom lu dit aussi « contact ». */}
            <Pressable accessibilityRole="link" accessibilityLabel={t.help.entry} onPress={() => router.push("/aide")} style={withPressed(styles.help)}>
              <Text style={styles.helpLabel} maxFontSizeMultiplier={topCap}>
                {t.welcome.help}
              </Text>
            </Pressable>
          </View>

          {/* Croquis 55 : la place où les tuiles se voient, entre la barre du haut et le nom. */}
          <View style={styles.wallSpace} />

          <View style={styles.textBlock} onLayout={measureText}>
            {/* Logo « Maison » (2026-11-17) : le nom en capitales espacées, seul — plus de cercle fin autour. */}
            <Wordmark size="large" heading />
            <Text style={styles.explain}>{t.welcome.explain}</Text>
          </View>

          <View style={styles.footer}>
            <Button fullWidth label={t.welcome.cta} onPress={() => router.push("/sign-up")} />
            <Button variant="secondary" fullWidth label={t.welcome.login} onPress={() => router.push("/sign-in")} />
            <View style={styles.legalRow}>
              <Pressable accessibilityRole="link" onPress={() => router.push("/conditions")} style={withPressed(styles.legalPress)}>
                <Text style={styles.legal}>{t.welcome.terms}</Text>
              </Pressable>
              <Text style={styles.legalDot} importantForAccessibility="no">·</Text>
              <Pressable accessibilityRole="link" onPress={() => router.push("/confidentialite")} style={withPressed(styles.legalPress)}>
                <Text style={styles.legal}>{t.welcome.privacy}</Text>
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
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: space.sm,
    paddingHorizontal: space.md,
    gap: space.sm,
    maxWidth: size.contentMaxWidth,
    alignSelf: "center",
    width: "100%",
  },
  // « Aide » est rangé dans la barre du haut, comme une action de barre : demi-gras, sans trait ; 44 pt sous le doigt.
  help: { minHeight: size.touchTarget, minWidth: size.touchTarget, justifyContent: "center", alignItems: "flex-end" },
  helpLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, fontWeight: weight.semibold },
  // Croquis 55 : les tuiles se voient ici ; elle prend la place libre (au moins un peu de mur, sinon la page défile).
  wallSpace: { flexGrow: 1, minHeight: space.xxl },
  // Le mot-symbole et la phrase, sur le fond plein, au-dessus des deux entrées (le croquis : environ 96 pt d'air).
  textBlock: { alignItems: "center", alignSelf: "stretch", paddingHorizontal: space.xl, paddingBottom: space.xxl + space.xl, gap: space.md },
  explain: { fontSize: font.body, color: color.encre, textAlign: "center", lineHeight: lineHeight.body, maxWidth: 330 },
  footer: { paddingHorizontal: space.md, paddingBottom: space.md, gap: space.sm + 2, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  legalRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: space.sm },
  // Deux liens côte à côte, chacun 44 pt sous le doigt, sans déborder l'un sur l'autre (R13).
  legalPress: { minHeight: size.touchTarget, justifyContent: "center" },
  // Sans trait (décision du fondateur du 16 décembre 2026) : la marge haute gardée, rien ne bouge.
  legal: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, borderBottomColor: color.acier, paddingTop: space.xs, marginBottom: space.xs + RETRAIT_DU_TRAIT },
  legalDot: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
