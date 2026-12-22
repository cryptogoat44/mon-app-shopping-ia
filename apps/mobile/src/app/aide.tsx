import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link, useRouter } from "expo-router";
import { LinkPressable } from "@/components/link-pressable";
import { WebTitle } from "@/components/web-title";
import { ContactEntry } from "@/components/contact-entry";
import { PushedHeader, ScreenTitle, useScrolledUnder } from "@/components/screen-header";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { CONTACT_EMAIL } from "@/lib/contact";
import { helpContactText } from "@/lib/help";
import { splitPlaceholders } from "@/lib/legal";
import { headingLevel } from "@/lib/site-layout";
import { getActiveLocale, t } from "@/i18n";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { themedStyles } from "@/theme/themed-styles";

// « Aide et contact » (chantier 3, point 6 de la feuille de route V1) :
// lisible connecté ou non (hors des groupes protégés du layout racine),
// adresse publique « /aide ». Sert d'adresse d'assistance pour l'App Store.
// L'adresse de contact est celle de l'éditeur (lib/contact.ts) ; tant
// qu'elle n'est pas fournie, l'emplacement « [À compléter : …] » s'affiche,
// comme dans les documents juridiques, et aucun lien n'est proposé.
// Retour du fondateur du 15 décembre 2026 : avec une adresse réelle, seul le
// lien « Nous contacter » est montré (il ouvre la messagerie, comme avant) ;
// l'adresse n'est plus écrite dessous. Le moyen de nous joindre que demande
// Apple (ici, l'adresse d'assistance de l'App Store) reste ce lien.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») : la barre commune des écrans poussés (« ‹ » de 44 pt, « Retour » pour VoiceOver, un
// filet quand la page passe dessous ; R11, R32), le grand titre dans la page (comme Messages, croquis 3), 16 pt de
// marge (R19) ; les titres de rubrique dans la police du système (R21 : la police éditoriale reste aux grands titres) ;
// la carte « Nous écrire » aux coins des cartes (R27) ; les deux documents, chacun 44 pt sous le doigt, sans se
// chevaucher (R13).

/** Sans adresse réelle : le « [À compléter : …] » mis en évidence, et rien d'autre. Une valeur saisie mais refusée
 * (adresse mal formée) n'est pas écrite non plus : jamais d'adresse à l'écran (15 décembre 2026). */
function ContactAddress({ text }: { text: string }) {
  const parts = splitPlaceholders(text);
  if (!parts.some((part) => part.placeholder)) return null;
  return (
    <Text selectable style={styles.body}>
      {parts.map((part, index) =>
        part.placeholder ? (
          <Text key={index} style={styles.placeholder}>
            {part.text}
          </Text>
        ) : (
          part.text
        )
      )}
    </Text>
  );
}

export default function HelpScreen() {
  const router = useRouter();
  const { scrolled, scrollProps } = useScrolledUnder();
  return (
    <SafeAreaView style={styles.screen}>
      <WebTitle title={`${t.help.title} — ${APP_NAME_DISPLAY}`} />
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} scrolled={scrolled} maxWidth={size.contentMaxWidth} />
      <ScrollView contentContainerStyle={styles.content} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <ScreenTitle>{t.help.title}</ScreenTitle>
        <Text style={styles.intro}>{t.help.intro}</Text>

        <View style={styles.card}>
          <Text style={styles.sectionTitle} accessibilityRole="header" {...headingLevel(2)}>
            {t.help.contactTitle}
          </Text>
          <Text style={styles.body}>{t.help.contactBody}</Text>
          {CONTACT_EMAIL ? (
            <ContactEntry email={CONTACT_EMAIL} linkStyle={styles.link} textStyle={styles.body} />
          ) : (
            <ContactAddress text={helpContactText(getActiveLocale())} />
          )}
        </View>

        <Text style={[styles.sectionTitle, styles.spaced]} accessibilityRole="header" {...headingLevel(2)}>
          {t.help.faqTitle}
        </Text>
        {t.help.faq.map((item) => (
          <View key={item.q} style={styles.question}>
            <Text style={styles.questionTitle} accessibilityRole="header" {...headingLevel(3)}>
              {item.q}
            </Text>
            <Text style={styles.body}>{item.a}</Text>
          </View>
        ))}

        <Text style={[styles.sectionTitle, styles.spaced]} accessibilityRole="header" {...headingLevel(2)}>
          {t.help.documentsTitle}
        </Text>
        {/* De vrais liens (<a href> sur le site : nouvel onglet, adresse au survol ; revue « site web » du 16 décembre
            2026), comme « Mot de passe oublié ? ». */}
        <Link href="/conditions" asChild>
          <LinkPressable accessibilityRole="link" style={styles.docLink}>
            <Text style={styles.link}>{t.settings.terms}</Text>
          </LinkPressable>
        </Link>
        <Link href="/confidentialite" asChild>
          <LinkPressable accessibilityRole="link" style={styles.docLink}>
            <Text style={styles.link}>{t.settings.privacyPolicy}</Text>
          </LinkPressable>
        </Link>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // R19 : 20 pt de marge. Site (revue « site web » du 16 décembre 2026) : la colonne de toutes les pages publiques
  // (connexion, inscription, documents, aide), sous sa barre alignée sur elle : le cadre ne saute plus d'une page à
  // l'autre (avant, 640 px ici, 480 ailleurs). Environ 60 signes par ligne : une bonne largeur de lecture.
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  intro: { fontSize: font.secondary, color: color.acier, marginTop: space.xs, lineHeight: lineHeight.secondary },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
    borderRadius: radius.card,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    padding: space.md,
    marginTop: space.lg,
  },
  sectionTitle: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, marginBottom: space.sm },
  spaced: { marginTop: space.xl },
  question: { marginBottom: space.md },
  questionTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, marginBottom: space.xs },
  body: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginBottom: space.xs },
  // Un blanc à remplir de la page d'aide (« [À compléter : …] ») : en demi-gras, sans trait (recette du build 12 ; décision du
  // fondateur du 16 décembre 2026 : plus aucun texte souligné, nulle part).
  placeholder: { fontWeight: weight.semibold },
  link: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: weight.semibold, alignSelf: "flex-start" },
  // Un document par ligne, 44 pt sous le doigt (R13).
  docLink: { minHeight: size.touchTarget, justifyContent: "center", alignSelf: "flex-start" },
}));
