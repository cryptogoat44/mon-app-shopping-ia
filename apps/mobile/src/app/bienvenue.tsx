import { Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { SegmentedChoice } from "@/components/segmented-choice";
import { WelcomeVisual } from "@/components/welcome-visual";
import { Wordmark } from "@/components/wordmark";
import { usePreferences } from "@/lib/preferences-context";
import { LOCALES } from "@/lib/preferences";
import { color, font, radius, size, space } from "@/theme/tokens";
import { lienSouligne, RETRAIT_DU_TRAIT } from "@/theme/accent";
import { themedStyles } from "@/theme/themed-styles";

// Premier écran (build 11, croquis 16 « Premier écran », validé par le fondateur le 14 décembre 2026) : la langue et
// « Aide » en haut, l'image (tuiles empilées, une pièce entourée d'or) et le mot-symbole au milieu, puis les deux
// entrées en bas, « Créer un compte » pleine et « J'ai déjà un compte » encadrée, avec une seule petite ligne pour
// les documents. L'adresse de contact n'est plus écrite ici : « Aide » ouvre « Aide et contact », sans compte.
export default function BienvenueScreen() {
  const router = useRouter();
  const { locale, chooseLocale } = usePreferences();

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <SegmentedChoice
          compact
          label={t.preferences.language}
          options={LOCALES.map((value) => ({ value, label: t.preferences.languageNames[value] }))}
          value={locale}
          onChange={(value) => chooseLocale(value, "welcome")}
        />
        {/* Chantier 3 : aide et contact, sans compte. Le nom lu dit aussi « contact ». */}
        <Pressable accessibilityRole="link" accessibilityLabel={t.help.entry} onPress={() => router.push("/aide")} style={styles.help}>
          <Text style={styles.helpLabel}>{t.welcome.help}</Text>
        </Pressable>
      </View>

      <View style={styles.center}>
        <WelcomeVisual />
        {/* Logo « Maison » (2026-11-17) : le nom en capitales espacées, seul — plus de cercle fin autour. */}
        <View style={styles.wordmark}>
          <Wordmark size="large" heading />
        </View>
        <Text style={styles.explain}>{t.welcome.explain}</Text>
      </View>

      <View style={styles.footer}>
        <Pressable accessibilityRole="button" style={styles.cta} onPress={() => router.push("/sign-up")}>
          <Text style={styles.ctaLabel}>{t.welcome.cta}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => router.push("/sign-in")}>
          <Text style={styles.secondaryLabel}>{t.welcome.login}</Text>
        </Pressable>
        <View style={styles.legalRow}>
          <Pressable accessibilityRole="link" onPress={() => router.push("/conditions")} hitSlop={12}>
            <Text style={styles.legal}>{t.welcome.terms}</Text>
          </Pressable>
          <Text style={styles.legalDot} importantForAccessibility="no">·</Text>
          <Pressable accessibilityRole="link" onPress={() => router.push("/confidentialite")} hitSlop={12}>
            <Text style={styles.legal}>{t.welcome.privacy}</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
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
  helpLabel: { fontSize: font.secondary, color: color.acier, fontWeight: "600" },
  // Sur un petit écran, l'image cède sa hauteur la première (components/welcome-visual.tsx).
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg, paddingVertical: space.md },
  wordmark: { marginTop: space.md },
  explain: { fontSize: font.body, color: color.encre, marginTop: space.md, textAlign: "center", lineHeight: 24, maxWidth: 330 },
  footer: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: 10, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  cta: { backgroundColor: color.vert, borderRadius: radius.md, minHeight: 52, paddingVertical: space.sm, alignItems: "center", justifyContent: "center" },
  ctaLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
  // Bouton encadré (filet) : le libellé à l'encre, jamais souligné.
  secondary: { borderRadius: radius.md, minHeight: 52, paddingVertical: space.sm, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  secondaryLabel: { color: color.encre, fontSize: font.body, fontWeight: "600" },
  legalRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space.sm, marginTop: space.xs },
  // Le trait (iPhone) se pose sous le texte : marge haute gardée, la hauteur ajoutée rendue en bas (rien ne bouge).
  legal: { ...lienSouligne, fontSize: font.caption, color: color.acier, borderBottomColor: color.acier, paddingTop: space.xs, marginBottom: space.xs + RETRAIT_DU_TRAIT },
  legalDot: { fontSize: font.caption, color: color.acier, paddingVertical: space.xs },
}));
