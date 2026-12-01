import { Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { SegmentedChoice } from "@/components/segmented-choice";
import { ContactEntry } from "@/components/contact-entry";
import { Wordmark } from "@/components/wordmark";
import { CONTACT_EMAIL } from "@/lib/contact";
import { usePreferences } from "@/lib/preferences-context";
import { LOCALES } from "@/lib/preferences";
import { color, font, radius, space } from "@/theme/tokens";
import { lienSouligne, RETRAIT_DU_TRAIT } from "@/theme/accent";
import { themedStyles } from "@/theme/themed-styles";

export default function BienvenueScreen() {
  const router = useRouter();
  const { locale, chooseLocale } = usePreferences();

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.language}>
        <SegmentedChoice
          label={t.preferences.language}
          options={LOCALES.map((value) => ({ value, label: t.preferences.languageNames[value] }))}
          value={locale}
          onChange={(value) => chooseLocale(value, "welcome")}
        />
      </View>
      <View style={styles.center}>
        {/* Logo « Maison » (2026-11-17) : le nom en capitales espacées, seul — plus de cercle fin autour. */}
        <Wordmark size="large" heading />
        <Text style={styles.baseline}>{t.welcome.baseline}</Text>
        <Text style={styles.explain}>{t.welcome.explain}</Text>
      </View>

      <View style={styles.footer}>
        <Pressable accessibilityRole="button" style={styles.cta} onPress={() => router.push("/sign-up")}>
          <Text style={styles.ctaLabel}>{t.welcome.cta}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push("/sign-in")} hitSlop={12}>
          <Text style={styles.loginLink}>{t.welcome.login}</Text>
        </Pressable>
        <View style={styles.legalRow}>
          <Pressable accessibilityRole="link" onPress={() => router.push("/conditions")} hitSlop={12}>
            <Text style={styles.legal}>{t.welcome.terms}</Text>
          </Pressable>
          <Text style={styles.legalDot} importantForAccessibility="no">·</Text>
          <Pressable accessibilityRole="link" onPress={() => router.push("/confidentialite")} hitSlop={12}>
            <Text style={styles.legal}>{t.welcome.privacy}</Text>
          </Pressable>
          <Text style={styles.legalDot} importantForAccessibility="no">·</Text>
          {/* Chantier 3 : aide et contact, sans compte. */}
          <Pressable accessibilityRole="link" onPress={() => router.push("/aide")} hitSlop={12}>
            <Text style={styles.legal}>{t.help.entry}</Text>
          </Pressable>
        </View>
        {/* « Nous contacter », sans compte (site et iPhone) : masqué sans adresse réelle. */}
        {CONTACT_EMAIL ? (
          <ContactEntry email={CONTACT_EMAIL} style={styles.contact} linkStyle={styles.legal} textStyle={styles.contactText} />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  language: { alignItems: "center", paddingTop: space.md, paddingHorizontal: space.xl },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xl },
  baseline: { fontSize: font.secondary, color: color.acier, marginTop: 12, textAlign: "center", lineHeight: 22, maxWidth: 260 },
  explain: { fontSize: font.caption, color: color.acier, marginTop: 22, textAlign: "center", lineHeight: 19, maxWidth: 270 },
  footer: { paddingHorizontal: space.xl, paddingBottom: space.lg, alignItems: "center" },
  cta: { alignSelf: "stretch", backgroundColor: color.vert, borderRadius: radius.md, paddingVertical: 16, alignItems: "center" },
  ctaLabel: { color: color.blanc, fontSize: font.body, fontWeight: "600" },
  loginLink: { fontSize: font.secondary, color: color.acier, fontWeight: "600", marginTop: space.lg },
  legalRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space.sm, marginTop: space.xl },
  // Le trait (iPhone) se pose sous le texte : marge haute gardée, la hauteur ajoutée rendue en bas (rien ne bouge).
  legal: { ...lienSouligne, fontSize: font.caption, color: color.acier, borderBottomColor: color.acier, paddingTop: space.xs, marginBottom: space.xs + RETRAIT_DU_TRAIT },
  legalDot: { fontSize: font.caption, color: color.acier, paddingVertical: space.xs },
  contact: { alignItems: "center", marginTop: space.xs },
  contactText: { fontSize: font.caption, color: color.acier, textAlign: "center", lineHeight: 19 },
}));
