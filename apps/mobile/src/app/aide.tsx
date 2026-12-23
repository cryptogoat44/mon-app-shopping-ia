import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ActionLine, ActionLines } from "@/components/action-line";
import { WebTitle } from "@/components/web-title";
import { ContactEntry } from "@/components/contact-entry";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { SectionTitle } from "@/components/section-title";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { CONTACT_EMAIL } from "@/lib/contact";
import { keepDocumentTogether } from "@/lib/format";
import { helpContactText } from "@/lib/help";
import { splitPlaceholders } from "@/lib/legal";
import { headingLevel } from "@/lib/site-layout";
import { getActiveLocale, t } from "@/i18n";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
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
// Version 6 : le titre dans la barre, puis trois parties et leurs lignes, sans carte : nous écrire, les questions et
// leurs réponses, à lire d'un trait (rien à toucher : c'est aussi la page d'assistance publique), les documents.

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
  const { fontScale } = useWindowDimensions();
  return (
    <SafeAreaView style={styles.screen}>
      <WebTitle title={`${t.help.title} — ${APP_NAME_DISPLAY}`} />
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} title={t.help.title} scrolled={scrolled} maxWidth={size.contentMaxWidth} />
      <ScrollView contentContainerStyle={styles.content} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <Text style={styles.body}>{t.help.intro}</Text>

        <SectionTitle title={t.help.contactTitle} style={styles.tight} />
        <Text style={styles.body}>{t.help.contactBody}</Text>
        {CONTACT_EMAIL ? <ContactEntry asLine email={CONTACT_EMAIL} textStyle={styles.body} style={styles.contact} /> : <ContactAddress text={helpContactText(getActiveLocale())} />}

        <SectionTitle title={t.help.faqTitle} />
        <View style={styles.faq}>
          {t.help.faq.map((item) => (
            <View key={item.q}>
              <Text style={styles.question} accessibilityRole="header" {...headingLevel(3)}>
                {item.q}
              </Text>
              <Text style={styles.body}>{keepDocumentTogether(item.a, fontScale)}</Text>
            </View>
          ))}
        </View>

        <SectionTitle title={t.help.documentsTitle} style={styles.tight} />
        {/* De vrais liens (<a href> sur le site : nouvel onglet, adresse au survol ; revue « site web » du 16 décembre 2026). */}
        <ActionLines>
          <ActionLine label={t.settings.terms} href="/conditions" />
          <ActionLine label={t.settings.privacyPolicy} href="/confidentialite" />
        </ActionLines>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // R19 : 20 pt de marge. Site (revue « site web » du 16 décembre 2026) : la colonne de toutes les pages publiques
  // (connexion, inscription, documents, aide), sous sa barre alignée sur elle.
  content: { paddingHorizontal: space.page, paddingTop: space.cell, paddingBottom: space.section, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Une ligne de 48 centre déjà son mot : 4 pt suffisent sous le titre.
  tight: { marginBottom: space.xs },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary },
  faq: { gap: space.page },
  question: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, marginBottom: space.xs },
  contact: { marginTop: space.xs },
  // Un blanc à remplir de la page d'aide (« [À compléter : …] ») : en demi-gras, sans trait (recette du build 12 ; décision du
  // fondateur du 16 décembre 2026 : plus aucun texte souligné, nulle part).
  placeholder: { fontWeight: weight.semibold },
}));
