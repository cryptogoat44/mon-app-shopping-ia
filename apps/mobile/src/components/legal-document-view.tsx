import { WebTitle } from "@/components/web-title";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions, type StyleProp, type TextStyle } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useRouter } from "expo-router";
import { LEGAL_DOCUMENT_VERSIONS, isProfileComplete, type ConsentStatus, type VersionedConsentType } from "@monapp/shared-types";
import { acceptConsents, fetchConsentStatus } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useCountryRules } from "@/lib/use-app-country";
import { useToast } from "@/lib/toast-context";
import { formatLongDate, keepDocumentTogether } from "@/lib/format";
import { consentFor, parseLegalVersion, pendingConsents, splitPlaceholders } from "@/lib/legal";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import type { LegalDocument } from "@/legal/types";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { getActiveLocale, t } from "@/i18n";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { ErrorMessage } from "@/components/error-message";
import { CheckboxRow } from "@/components/checkbox-row";
import { Button } from "@/components/button";
import { LoadFailure } from "@/components/load-failure";
import { SectionTitle } from "@/components/section-title";
import { Skeleton } from "@/components/skeleton";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { themedStyles } from "@/theme/themed-styles";

// Affiche un document juridique (Lot Q, bloc 5). Lisible par tous, connecté
// ou non (lien depuis l'inscription, adresse publique du site). Pour une
// personne connectée au profil complet : état de son acceptation et bouton
// « J'accepte cette version » si la version en vigueur n'est pas acceptée.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») : la barre commune des écrans poussés, le titre du document dedans (version 6), un filet
// quand la page passe dessous (R11, R32), 16 pt de marge (R19), le titre de partie commun (SectionTitle). L'état de l'acceptation : une ligne grisée
// pendant la lecture (R25), l'état d'erreur commun et « Réessayer » (R16), puis LE bouton plein commun (R9), occupé
// pendant l'envoi, grisé tant que la case de l'âge n'est pas cochée (la case, juste au-dessus, dit pourquoi).

function Paragraph({ text, style, maxScale }: { text: string; style: StyleProp<TextStyle>; maxScale: number }) {
  const { fontScale } = useWindowDimensions();
  return (
    <Text style={style} maxFontSizeMultiplier={maxScale}>
      {splitPlaceholders(text).map((part, index) =>
        part.placeholder ? (
          <Text key={index} style={styles.placeholder}>
            {part.text}
          </Text>
        ) : (
          keepDocumentTogether(part.text, fontScale)
        )
      )}
    </Text>
  );
}

type AcceptanceState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; consent: ConsentStatus | null; pending: VersionedConsentType[] };

function Acceptance({ document }: { document: LegalDocument }) {
  const { showToast } = useToast();
  const [state, setState] = useState<AcceptanceState>({ kind: "loading" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  // L'âge coché : celui demandé dans ce pays ; s'il change, la case est à cocher de nouveau.
  const rules = useCountryRules();
  const [certified, setCertified] = useState<number | null>(null);
  const ageChecked = certified === rules.minimumAge;

  const load = useCallback(() => {
    setState({ kind: "loading" });
    fetchConsentStatus()
      .then((statuses) =>
        setState({ kind: "ready", consent: consentFor(statuses, document.type), pending: pendingConsents(statuses, document.type) })
      )
      .catch(() => setState({ kind: "failed" }));
  }, [document.type]);

  useEffect(load, [load]);

  async function accept(pending: VersionedConsentType[]) {
    setSaving(true);
    setSaveError(false);
    try {
      await acceptConsents(pending);
      showToast(t.legal.acceptedToast);
      load();
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  if (state.kind === "loading") {
    return (
      <View style={styles.acceptance} accessibilityLabel={t.settings.consentLoading} accessibilityRole="progressbar">
        <Skeleton style={styles.skeletonLine} />
      </View>
    );
  }
  if (state.kind === "failed") {
    return (
      <View style={styles.acceptance}>
        <LoadFailure message={t.legal.statusFailed} onRetry={load} />
      </View>
    );
  }
  if (state.pending.length === 0 && state.consent?.grantedAt) {
    const date = formatLongDate(state.consent.grantedAt, getActiveLocale());
    const label = state.consent.version === LEGAL_DOCUMENT_VERSIONS[document.type] ? t.legal.accepted(date) : t.legal.acceptedEarlier(date);
    return <Text style={[styles.body, styles.acceptance]}>{label}</Text>;
  }
  const pending = state.pending;
  const needsAge = pending.includes("age_declaration");
  const disabled = needsAge && !ageChecked;
  return (
    <View style={styles.acceptance}>
      {saveError ? <ErrorMessage style={styles.body}>{t.legal.acceptFailed}</ErrorMessage> : null}
      {needsAge ? (
        <CheckboxRow style={styles.ageRow} label={t.legal.ageDeclaration(rules.minimumAge)} checked={ageChecked} onToggle={() => setCertified(ageChecked ? null : rules.minimumAge)} />
      ) : null}
      {/* Occupé : la roue à la place du libellé ; VoiceOver lit « Enregistrement… ». */}
      <Button
        fullWidth
        label={t.legal.accept}
        accessibilityLabel={saving ? t.legal.accepting : undefined}
        loading={saving}
        disabled={disabled}
        onPress={() => accept(pending)}
      />
    </View>
  );
}

export function LegalDocumentView({ document }: { document: LegalDocument }) {
  const router = useRouter();
  const { profile } = useAuth();
  const { scrolled, scrollProps } = useScrolledUnder();
  const { width } = useWindowDimensions();
  // Texte très grand : une seule taille pour tout le document, celle qui garde entier son mot le plus long, même dans une
  // liste (16 : la puce et son écart).
  const words = document.sections.flatMap((section) => section.blocks.flat()).join(" ");
  const maxScale = wordSafeMaxScale(words, font.secondary, contentWidth(width) - space.md);
  const version = parseLegalVersion(LEGAL_DOCUMENT_VERSIONS[document.type]);
  const versionLabel = version.day
    ? version.isDraft
      ? t.legal.draftVersion(formatLongDate(version.day, getActiveLocale()))
      : formatLongDate(version.day, getActiveLocale())
    : LEGAL_DOCUMENT_VERSIONS[document.type];

  return (
    <SafeAreaView style={styles.screen}>
      <WebTitle title={`${document.title} — ${APP_NAME_DISPLAY}`} />
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} title={document.title} scrolled={scrolled} maxWidth={size.contentMaxWidth} />
      <ScrollView contentContainerStyle={styles.content} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <Text style={styles.meta}>{t.legal.version(versionLabel)}</Text>
        {version.isDraft ? <Text style={styles.draft}>{t.legal.draftBanner}</Text> : null}

        {document.sections.map((section) => (
          <View key={section.title}>
            <SectionTitle title={section.title} style={styles.sectionTitle} />
            {section.blocks.map((block, index) =>
              typeof block === "string" ? (
                <Paragraph key={index} text={block} style={styles.body} maxScale={maxScale} />
              ) : (
                <View key={index} style={styles.list}>
                  {block.map((item) => (
                    <View key={item} style={styles.listItem}>
                      {/* La puce est un dessin : VoiceOver lit chaque point de la liste d'un seul arrêt (analyse VoiceOver
                          du 16 décembre 2026 : chaque « • » était un arrêt). */}
                      <Text style={styles.body} aria-hidden>
                        •
                      </Text>
                      <Paragraph text={item} style={[styles.body, styles.listText]} maxScale={maxScale} />
                    </View>
                  ))}
                </View>
              )
            )}
          </View>
        ))}

        {profile && isProfileComplete(profile) ? <Acceptance document={document} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // R19 : 16 pt de marge. Site (revue « site web » du 16 décembre 2026) : la colonne de toutes les pages publiques
  // (connexion, inscription, documents, aide), sous sa barre alignée sur elle : le cadre ne saute plus d'une page à
  // l'autre (avant, 640 px ici, 480 ailleurs). Environ 60 signes par ligne : une bonne largeur de lecture.
  content: { paddingHorizontal: space.page, paddingTop: space.cell, paddingBottom: space.section, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  meta: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Le projet se dit en demi-gras, à l'encre, sans encadré.
  draft: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre, marginTop: space.xs },
  // Le dernier paragraphe garde 8 dessous : 28 en tout entre deux parties.
  sectionTitle: { marginTop: space.page, marginBottom: space.sm },
  body: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginBottom: space.sm },
  // Un blanc à remplir d'un document (« [À compléter : …] ») : en demi-gras, sans trait (recette du build 12 ; décision du
  // fondateur du 16 décembre 2026 : plus aucun texte souligné, nulle part).
  placeholder: { fontWeight: weight.semibold },
  list: { marginBottom: space.sm },
  listItem: { flexDirection: "row", gap: space.sm },
  listText: { flex: 1, minWidth: 0 },
  acceptance: { marginTop: space.section },
  // La ligne grisée de « J'accepte… » / « Acceptée le… » pendant la lecture (R25).
  skeletonLine: { width: "70%", height: 15, borderRadius: radius.sm },
  ageRow: { marginBottom: space.cell },
}));
