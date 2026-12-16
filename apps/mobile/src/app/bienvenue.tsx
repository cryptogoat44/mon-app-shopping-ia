import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View, type LayoutChangeEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { SegmentedChoice } from "@/components/segmented-choice";
import { WelcomeVisual } from "@/components/welcome-visual";
import { Wordmark } from "@/components/wordmark";
import { usePreferences } from "@/lib/preferences-context";
import { sessionEndedNoticePending } from "@/lib/session-expiry";
import { LOCALES } from "@/lib/preferences";
import { welcomeVisualHeight } from "@/lib/welcome-layout";
import { Button } from "@/components/button";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { lienSouligne, RETRAIT_DU_TRAIT } from "@/theme/accent";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Premier écran (build 11, croquis 16 « Premier écran », validé par le fondateur le 14 décembre 2026) : la langue et
// « Aide » en haut, l'image (tuiles empilées, une pièce entourée d'or) et le mot-symbole au milieu, puis les deux
// entrées en bas, « Créer un compte » pleine et « J'ai déjà un compte » encadrée, avec une seule petite ligne pour
// les documents. L'adresse de contact n'est plus écrite ici : « Aide » ouvre « Aide et contact », sans compte.
// Charte d'homogénéité (R9, 16 décembre 2026) : les deux entrées sont LE bouton commun (components/button.tsx), à la
// même hauteur que ceux de la connexion et de l'inscription (50 pt) ; tout ce qui se touche pâlit (R23).
// Charte (R18, R20 ; analyse « premier lancement » du 16 décembre 2026) : avec un texte très grand, rien n'est plus
// coupé ni hors d'atteinte : l'écran devient une page qui défile. Tant que tout tient, il garde son dessin (l'image
// cède d'abord sa hauteur, jusqu'à la moitié : lib/welcome-layout.ts) et ne défile pas.
export default function BienvenueScreen() {
  const router = useRouter();
  const { locale, chooseLocale } = usePreferences();
  // Ce qui entoure l'image, mesuré : la hauteur de la page, le haut, le texte et le bas.
  const [viewport, setViewport] = useState(0);
  const [parts, setParts] = useState({ top: 0, text: 0, footer: 0 });
  const measure = (part: keyof typeof parts) => (event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    setParts((current) => (current[part] === height ? current : { ...current, [part]: height }));
  };
  const visualHeight = welcomeVisualHeight(viewport, parts.top + parts.text + parts.footer + CENTER_PADDING * 2);
  // Build 11 (erreurs, lib/session-expiry.ts) : la session vient de finir sans que le membre l'ait choisi : la
  // connexion s'ouvre aussitôt, avec la raison et son e-mail ; « ‹ » ramène ici.
  useEffect(() => {
    if (sessionEndedNoticePending()) router.push("/sign-in");
  }, [router]);

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.page}
        contentContainerStyle={styles.pageContent}
        onLayout={(event) => setViewport(event.nativeEvent.layout.height)}
        // Rien à faire défiler tant que tout tient : pas de rebond pour rien.
        alwaysBounceVertical={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        <View style={styles.top} onLayout={measure("top")}>
          <SegmentedChoice
            compact
            label={t.preferences.language}
            options={LOCALES.map((value) => ({ value, label: t.preferences.languageNames[value] }))}
            value={locale}
            onChange={(value) => chooseLocale(value, "welcome")}
          />
          {/* Chantier 3 : aide et contact, sans compte. Le nom lu dit aussi « contact ». */}
          <Pressable accessibilityRole="link" accessibilityLabel={t.help.entry} onPress={() => router.push("/aide")} style={withPressed(styles.help)}>
            <Text style={styles.helpLabel}>{t.welcome.help}</Text>
          </Pressable>
        </View>

        <View style={styles.center}>
          <WelcomeVisual height={visualHeight} />
          <View style={styles.textBlock} onLayout={measure("text")}>
            {/* Logo « Maison » (2026-11-17) : le nom en capitales espacées, seul — plus de cercle fin autour. */}
            <View style={styles.wordmark}>
              <Wordmark size="large" heading />
            </View>
            <Text style={styles.explain}>{t.welcome.explain}</Text>
          </View>
        </View>

        <View style={styles.footer} onLayout={measure("footer")}>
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
  );
}

/** Les marges haute et basse du milieu (autour de l'image et du texte), comptées dans la mesure. */
const CENTER_PADDING = space.md;

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  page: { flex: 1 },
  // Toute la hauteur de l'écran quand tout tient (le milieu prend la place libre) ; plus haut, la page défile.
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
  // Sur un petit écran, l'image cède sa hauteur la première (components/welcome-visual.tsx).
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg, paddingVertical: CENTER_PADDING },
  // Le mot-symbole et la phrase, mesurés ensemble (leurs marges comprises).
  textBlock: { alignItems: "center", alignSelf: "stretch" },
  wordmark: { marginTop: space.md },
  explain: { fontSize: font.body, color: color.encre, marginTop: space.md, textAlign: "center", lineHeight: lineHeight.body, maxWidth: 330 },
  footer: { paddingHorizontal: space.md, paddingBottom: space.md, gap: space.sm + 2, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  legalRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: space.sm },
  // Deux liens côte à côte, chacun 44 pt sous le doigt, sans déborder l'un sur l'autre (R13).
  legalPress: { minHeight: size.touchTarget, justifyContent: "center" },
  // Le trait (iPhone) se pose sous le texte : marge haute gardée, la hauteur ajoutée rendue en bas (rien ne bouge).
  legal: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, borderBottomColor: color.acier, paddingTop: space.xs, marginBottom: space.xs + RETRAIT_DU_TRAIT },
  legalDot: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
