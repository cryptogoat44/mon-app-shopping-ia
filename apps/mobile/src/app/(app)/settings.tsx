import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { Switch } from "@/components/switch";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { LEGAL_DOCUMENT_VERSIONS, type ConsentStatus } from "@monapp/shared-types";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { couleursInterrupteur } from "@/theme/accent";
import { withPressed } from "@/theme/pressed";
import { getActiveLocale, t } from "@/i18n";
import { SettingsChoice } from "@/components/settings-choice";
import { usePreferences } from "@/lib/preferences-context";
import { LOCALES, THEME_PREFERENCES } from "@/lib/preferences";
import { useAuth } from "@/lib/auth-context";
import { ApiError, exportMyData, fetchConsentStatus, recordAnalyticsChoice } from "@/lib/api";
import { exportFile, type ExportFile, type ExportFormat } from "@/lib/export-file";
import { useToast } from "@/lib/toast-context";
import { hasAnalyticsConsent } from "@/lib/policy-notice";
import { ErrorMessage } from "@/components/error-message";
import { LatestVideoSetting } from "@/components/latest-video-setting";
import { LatestScreenshotsSetting } from "@/components/latest-screenshots-setting";
import { PlayerConsentSetting } from "@/components/player-consent-setting";
import { ExtraDataSettings } from "@/components/extra-data-settings";
import { NamedPieceSetting } from "@/components/named-piece-setting";
import { PieceSendsSetting } from "@/components/piece-sends-setting";
import { PrivateAccountSetting } from "@/components/private-account-setting";
import { MentionsFromSetting } from "@/components/mentions-from-setting";
import { DiscoverableSetting } from "@/components/discoverable-setting";
import { FriendShelvesSetting } from "@/components/friend-shelves-setting";
import { MessagesFromSetting } from "@/components/messages-from-setting";
import { ReadReceiptsSetting } from "@/components/read-receipts-setting";
import { MessagePushSetting } from "@/components/message-push-setting";
import { WishAlertsSetting } from "@/components/wish-alerts-setting";
import { ActivityPushSetting } from "@/components/activity-push-setting";
import { DeleteAccountSection } from "@/components/delete-account-section";
import { ContactEntry } from "@/components/contact-entry";
import { CONTACT_EMAIL } from "@/lib/contact";
import { consentFor, pendingConsents } from "@/lib/legal";
import { formatLongDate } from "@/lib/format";
import { confirmDestructive } from "@/lib/confirm";
import { frameInnerWidth } from "@/lib/cell-width";
import type { MenuAction } from "@/lib/native-menus";
import { settingsGroup, settingsGroupValues, useSwitchRowTitleCap } from "@/components/settings-group";
import { SettingsDestructiveRow, SettingsGroup, SettingsLine, SettingsRow } from "@/components/settings-rows";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { ActionMenu } from "@/components/action-menu";
import { Button } from "@/components/button";
import { themedStyles } from "@/theme/themed-styles";
import { useLookPagesStatus } from "@/lib/look-pages";
import { HistoryEraseSetting } from "@/components/history-erase-setting";
import { MediaLibrarySetting } from "@/components/media-library-setting";
import { afterForeignScreen } from "@/lib/foreign-screen";
import {
  forgetSettingsPlace,
  keepSettingsPlace,
  keptSettingsPlace,
  restoredScrollY,
  SETTINGS_PLACE_TTL_MS,
  type SettingsAnchor,
} from "@/lib/settings-scroll";

// Le site ne garde le lien du fichier que le temps que le navigateur lance le
// téléchargement.
const REVOKE_DELAY_MS = 30_000;

/** Site : téléchargement direct. Le fichier n'est jamais ouvert dans un
 * onglet ni un cadre de l'app : on l'ouvre depuis ses téléchargements.
 * iPhone : écrit dans le cache, proposé par la feuille de partage, puis effacé. */
async function saveExportFile(file: ExportFile) {
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(new Blob([file.content], { type: file.mimeType }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
    return;
  }
  const [{ File, Paths }, Sharing] = await Promise.all([import("expo-file-system"), import("expo-sharing")]);
  const cached = new File(Paths.cache, file.name);
  try {
    // Un fichier du même nom, resté d'un export interrompu, est remplacé.
    if (cached.exists) cached.delete();
    cached.write(file.content);
    await afterForeignScreen(Sharing.shareAsync(cached.uri, { mimeType: file.mimeType, UTI: file.uti, dialogTitle: t.settings.exportData }));
  } finally {
    // Le fichier contient toutes les données du compte : il ne reste pas dans le cache.
    try {
      if (cached.exists) cached.delete();
    } catch {
      // Déjà effacé par le système (dossier de cache) : rien à faire.
    }
  }
}

// Réglages. Charte d'homogénéité (16 décembre 2026 ; croquis 28 « Les lignes des réglages », validé par le fondateur
// le même jour : « Comme les Réglages d'iOS : groupes arrondis, lignes de 48 pt avec ›, choix affiché à droite (menu
// d'iOS). Se déconnecter → alerte au centre. ») :
// - la barre des écrans poussés, « ‹ » et le titre juste après lui (R11, croquis 28) ; un filet seulement quand la
//   page passe dessous (R32) ; 20 pt de marge (R19) ;
// - les blocs de cet écran (Compte, Préférences, Documents, Aide) : les lignes communes (components/settings-rows.tsx),
//   « › » pour ce qui ouvre un écran, un seul rôle (bouton) pour toutes ces lignes (R13) ;
// - Langue et Apparence (iPhone) : une ligne, le choix à droite, le menu d'iOS coché (R2) ; le site garde sa liste à
//   cocher dans la page ;
// - « Exporter mes données » (iPhone) : le menu d'iOS accroché à la ligne, avec les deux formats ; le choix lance
//   l'export ; le site garde son choix dans la page ;
// - « Se déconnecter » : seul dans sa carte, en rouge, après l'alerte au centre (R3), un seul départ.
// Les réglages posés par leurs propres composants (confidentialité, notifications, « Vos données ») gardent leurs cartes
// (components/settings-group.tsx) tant qu'ils ne sont pas passés aux lignes communes.
export default function SettingsScreen() {
  // Point 75 (recette du lot 8 : « Statistiques d'usage » coupé en deux) : le titre à côté de l'interrupteur ne coupe
  // aucun mot (components/settings-group.tsx).
  const titleCap = useSwitchRowTitleCap();
  const router = useRouter();
  const { locale, themePreference, chooseLocale, chooseTheme } = usePreferences();
  const { signOut, signOutAfterDeletion, profile } = useAuth();
  const { showToast } = useToast();
  const lookStatus = useLookPagesStatus();
  const [consents, setConsents] = useState<ConsentStatus[] | null>(null);
  const [consentsFailed, setConsentsFailed] = useState(false);
  // Export : le format se choisit à chaque fois ; seul le choix touché
  // affiche « Préparation de l'export… ».
  const [choosingExport, setChoosingExport] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [analyticsSaving, setAnalyticsSaving] = useState(false);
  const [analyticsError, setAnalyticsError] = useState(false);
  // Se déconnecter peut prendre quelques secondes (l'appareil est oublié pour les notifications) : un seul départ.
  const [signingOut, setSigningOut] = useState(false);
  const { scrolled, scrollProps } = useScrolledUnder();
  // Recette dans le simulateur (retours du fondateur sur le build 11, point 34, 17 décembre 2026) : la page était coupée
  // net au-dessus du bas de l'écran, une bande vide dessous (la zone du trait d'accueil était retirée de la page). Comme
  // les Réglages d'iOS, la page descend jusqu'au bas de l'écran et passe sous le trait d'accueil ; la zone sûre du bas
  // est ajoutée sous la dernière carte, qui remonte entièrement au-dessus de lui.
  const insets = useSafeAreaInsets();
  // Recette du lot 9 au simulateur (iOS 26, tailles d'accessibilité : « Exporter mes données » tranché, « Exporter mes
  // do », « données » disparu). Dans le menu d'iOS, la ligne est mise en page par React Native À L'INTÉRIEUR de la vue de
  // SwiftUI, une première fois sans largeur donnée : le texte y restait sur une seule ligne, plus large que la carte, qui
  // le rognait. Sa largeur maximale, CALCULÉE dès le premier rendu (comme les cases du point 41, lib/cell-width.ts) : la
  // largeur du bloc (marges de l'écran, 16 points de marge de chaque côté), au point près, vers le bas.
  // Le texte passe à la ligne entre ses mots ; à la taille normale, il tient sur une ligne : rien ne change.
  const { width: windowWidth } = useWindowDimensions();
  const exportMaxWidth = Math.max(0, Math.floor(frameInnerWidth(windowWidth, { sideMargin: space.page }) - 2 * EXPORT_CARD_PADDING));

  // Retours du build 5 : changer la langue ou l'apparence recrée l'écran (lib/settings-scroll.ts). La place notée
  // juste avant est lue une seule fois à la naissance ; le bloc touché est reposé à la même distance du haut de
  // l'écran, de nouveau à chaque carte arrivée au-dessus, jusqu'au premier geste du membre ou au bout de 3 s.
  const [place] = useState(() => keptSettingsPlace());
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(place?.scrollY ?? 0);
  const viewportHeight = useRef(0);
  const contentHeight = useRef(0);
  const anchorY = useRef<Record<SettingsAnchor, number | null>>({ language: null, appearance: null });
  const languageBlock = useRef<View>(null);
  const appearanceBlock = useRef<View>(null);
  const restoring = useRef(place !== null);

  function stopRestoring() {
    if (!restoring.current) return;
    restoring.current = false;
    forgetSettingsPlace();
  }

  /** Place du bloc dans la page, mesurée au moment voulu (comme spot/result.tsx) : sur le site, onLayout ne suit pas
   * un bloc qui se déplace sans changer de taille (une carte arrivée au-dessus) ; repli sur la dernière place connue. */
  function measureAnchor(anchor: SettingsAnchor, done: (y: number) => void) {
    const block = anchor === "language" ? languageBlock.current : appearanceBlock.current;
    const content = (scrollRef.current as unknown as { getInnerViewRef?: () => View | null } | null)?.getInnerViewRef?.();
    const fallback = () => {
      const y = anchorY.current[anchor];
      if (y !== null) done(y);
    };
    if (!block || !content) return fallback();
    block.measureLayout(content, (_x, y) => done(y), fallback);
  }

  function restore() {
    if (!restoring.current || !place) return;
    measureAnchor(place.anchor, (y) => {
      if (!restoring.current) return;
      const target = restoredScrollY(place, y, contentHeight.current, viewportHeight.current);
      scrollY.current = target;
      scrollRef.current?.scrollTo({ y: target, animated: false });
    });
  }

  useEffect(() => {
    if (!restoring.current) return;
    const timer = setTimeout(stopRestoring, SETTINGS_PLACE_TTL_MS);
    return () => clearTimeout(timer);
  }, []);

  // Écran refermé (« ‹ Retour », ou « Système » qui ne remonte rien) : la place est oubliée, la prochaine ouverture
  // commence en haut. Sans risque au remontage : le nouvel écran a lu la place pendant son rendu, avant ce nettoyage.
  useEffect(() => () => forgetSettingsPlace(), []);

  // Site : contentOffset y est ignoré et onLayout arrive après le premier dessin ; la position notée est posée avant,
  // pour ne pas montrer le haut de la page une image. restore() affine ensuite.
  useLayoutEffect(() => {
    if (place && Platform.OS === "web") scrollRef.current?.scrollTo({ y: place.scrollY, animated: false });
  }, []);

  /** Note la place du bloc PUIS applique le choix (qui recrée l'écran) : sur le site, la mesure répond un instant
   * plus tard. Le choix s'applique quoi qu'il arrive, au plus tard après 150 ms, avec la dernière place connue. */
  function keepPlaceThen(anchor: SettingsAnchor, apply: () => void) {
    let applied = false;
    const applyOnce = () => {
      if (applied) return;
      applied = true;
      apply();
    };
    const known = anchorY.current[anchor];
    if (known !== null) keepSettingsPlace(anchor, known, scrollY.current);
    const timer = setTimeout(applyOnce, 150);
    measureAnchor(anchor, (y) => {
      if (applied) return;
      clearTimeout(timer);
      keepSettingsPlace(anchor, y, scrollY.current);
      applyOnce();
    });
  }

  // Statistiques d'usage : chaque changement est un événement daté, effet immédiat.
  async function toggleAnalytics(granted: boolean) {
    setAnalyticsSaving(true);
    setAnalyticsError(false);
    try {
      await recordAnalyticsChoice(granted);
      setConsents(await fetchConsentStatus());
    } catch {
      setAnalyticsError(true);
    } finally {
      setAnalyticsSaving(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      setConsentsFailed(false);
      fetchConsentStatus()
        .then(setConsents)
        .catch(() => setConsentsFailed(true));
    }, [])
  );

  async function handleExport(format: ExportFormat) {
    setExportError(null);
    setExporting(format);
    try {
      // Nom du fichier daté au moment de l'export, dans la langue de l'app.
      const file = exportFile(format, await exportMyData(format));
      await saveExportFile(file);
      setChoosingExport(false);
      if (Platform.OS === "web") showToast(t.settings.exportDone);
    } catch (e) {
      setExportError(e instanceof ApiError ? e.message : t.settings.exportError);
    } finally {
      setExporting(null);
    }
  }

  function cancelExport() {
    setChoosingExport(false);
    setExportError(null);
  }

  /** « Se déconnecter » : l'alerte au centre d'abord (R3) ; seul le bouton rouge déconnecte, une fois. */
  function askSignOut() {
    if (signingOut) return;
    confirmDestructive({
      title: t.settings.signOutConfirm,
      confirmLabel: t.settings.signOut,
      onConfirm: () => {
        setSigningOut(true);
        void signOut().finally(() => setSigningOut(false));
      },
    });
  }

  // iPhone : les formats de l'export dans le menu d'iOS ; le choix lance l'export (une fois à la fois).
  const exportActions: MenuAction[] = [
    { key: "html", label: t.settings.exportReadable, disabled: exporting !== null, onPress: () => void handleExport("html") },
    { key: "json", label: t.settings.exportJson, disabled: exporting !== null, onPress: () => void handleExport("json") },
  ];
  // iPhone : Langue et Apparence, des menus d'iOS cochés sur le choix en cours (R2) ; le même choix ne refait rien.
  const languageActions: MenuAction[] = LOCALES.map((value) => ({
    key: value,
    label: t.preferences.languageNames[value],
    checked: value === locale,
    onPress: () => {
      if (value !== locale) keepPlaceThen("language", () => chooseLocale(value, "settings"));
    },
  }));
  const appearanceActions: MenuAction[] = THEME_PREFERENCES.map((value) => ({
    key: value,
    label: t.preferences.themeNames[value],
    checked: value === themePreference,
    onPress: () => {
      if (value !== themePreference) keepPlaceThen("appearance", () => chooseTheme(value));
    },
  }));

  function consentLine(type: "terms" | "privacy_policy"): string {
    if (consentsFailed) return t.settings.consentFailed;
    if (!consents) return t.settings.consentLoading;
    const consent = consentFor(consents, type);
    if (pendingConsents(consents, type).length > 0 || !consent?.grantedAt) return t.settings.notAccepted;
    const date = formatLongDate(consent.grantedAt, getActiveLocale());
    return consent.version === LEGAL_DOCUMENT_VERSIONS[type] ? t.settings.acceptedOn(date) : t.settings.acceptedEarlier(date);
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {/* Sans écran d'avant (ouvert par son adresse) : le Profil. « Retour » (jamais « Profil ») : l'écran s'ouvre aussi
          depuis le lecteur. */}
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/profile"))} title={t.settings.title} scrolled={scrolled} ground="groups" />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}
        // Build 11 (revue des champs, 14 décembre 2026) : le champ « Supprimer mon compte » est tout en bas ; au clavier,
        // la page le remonte au-dessus de lui en un seul mouvement (avant, on tapait le mot sans le voir), et le premier
        // toucher sur « Supprimer » agit sans d'abord fermer le clavier. Glisser la page range le clavier (R24).
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        // iOS pose cette position dès la création (aucune image en haut) ; le site l'ignore et passe par restore().
        contentOffset={place ? { x: 0, y: place.scrollY } : undefined}
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
          scrollProps.onScroll(e);
        }}
        onLayout={(e) => {
          viewportHeight.current = e.nativeEvent.layout.height;
          restore();
        }}
        onContentSizeChange={(_, height) => {
          contentHeight.current = height;
          restore();
        }}
        onScrollBeginDrag={stopRestoring}
        onTouchStart={stopRestoring}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {/* Lot « fidélité aux maquettes » (maquette « Écrin » 7) puis croquis 28 : des blocs groupés à la façon d'iOS.
            Ordre : Compte, confidentialité, notifications, Langue, Apparence, Vos données, Documents, Aide. */}
        <SettingsGroup first label={t.settings.account}>
          {/* Le nom d'utilisateur : une ligne à lire, pas un bouton (il se change dans « Modifier le profil »). */}
          {profile?.username ? <SettingsRow title={t.settings.usernameLabel} value={`@${profile.username}`} /> : null}
          <SettingsRow title={t.settings.editProfile} onPress={() => router.push("/edit-profile")} />
          <SettingsRow title={t.blockedUsers.title} onPress={() => router.push("/blocked-users")} />
        </SettingsGroup>

        {/* Lot « vie sociale » : bloc « Confidentialité du compte », caché tant que le serveur n'a pas le compte privé. */}
        <PrivateAccountSetting />
        {/* Migration 0046 : « Qui peut me mentionner », caché tant que le serveur n'a pas les mentions. */}
        <MentionsFromSetting />
        {/* Migration 0050 : « Proposer mon compte aux autres membres », caché tant que le serveur n'a pas le réglage. */}
        <DiscoverableSetting />
        {/* Migration 0058 : « Montrer mes Envies / mon Vault à mes amis », allumés au départ (rien n'est montré avant
            la carte d'information), une carte par réglage, cachés tant que le serveur ne les a pas. */}
        <FriendShelvesSetting />
        <PieceSendsSetting />
        <MessagesFromSetting />
        {/* Lot « messages vus » : « Confirmations de lecture », caché tant que le serveur ne le propose pas. */}
        <ReadReceiptsSetting />
        {/* Lot notifications : caché sur le site et tant que le serveur ne les propose pas. Pas de surtitre commun : chaque
            réglage de notification se cache séparément, il pourrait rester seul au-dessus de rien. */}
        <MessagePushSetting />
        {/* Lot 2 : « Alertes prix et stock », caché tant que le serveur n'a pas les alertes (site compris). */}
        <WishAlertsSetting />
        {/* Migration 0051 : « Notifications d'activité », sur l'iPhone seulement, caché tant que le serveur ne les propose pas. */}
        <ActivityPushSetting />

        {Platform.OS === "ios" ? (
          // iPhone (croquis 28) : une carte « Préférences », chaque choix sur sa ligne, ouvert par le menu d'iOS.
          <SettingsGroup label={t.settings.preferences}>
            <View
              ref={languageBlock}
              onLayout={(e) => {
                anchorY.current.language = e.nativeEvent.layout.y;
                if (place?.anchor === "language") restore();
              }}
            >
              <SettingsRow title={t.preferences.language} value={t.preferences.languageNames[locale]} menu={{ label: t.preferences.language, actions: languageActions }} />
            </View>
            <View
              ref={appearanceBlock}
              onLayout={(e) => {
                anchorY.current.appearance = e.nativeEvent.layout.y;
                if (place?.anchor === "appearance") restore();
              }}
            >
              <SettingsRow
                title={t.preferences.appearance}
                value={t.preferences.themeNames[themePreference]}
                footnote={t.preferences.appearanceHint}
                menu={{ label: t.preferences.appearance, actions: appearanceActions }}
              />
            </View>
          </SettingsGroup>
        ) : (
          <>
            <View
              ref={languageBlock}
              style={group.section}
              onLayout={(e) => {
                anchorY.current.language = e.nativeEvent.layout.y;
                if (place?.anchor === "language") restore();
              }}
            >
              <Text style={group.label}>{t.preferences.language}</Text>
              {/* Site : la même liste à cocher que les autres choix des Réglages, dans la page. */}
              <View style={group.card}>
                <SettingsChoice
                  label={t.preferences.language}
                  options={LOCALES.map((value) => ({ value, label: t.preferences.languageNames[value] }))}
                  value={locale}
                  onChange={(value) => keepPlaceThen("language", () => chooseLocale(value, "settings"))}
                />
              </View>
            </View>

            <View
              ref={appearanceBlock}
              style={group.section}
              onLayout={(e) => {
                anchorY.current.appearance = e.nativeEvent.layout.y;
                if (place?.anchor === "appearance") restore();
              }}
            >
              <Text style={group.label}>{t.preferences.appearance}</Text>
              <View style={group.card}>
                <SettingsChoice
                  label={t.preferences.appearance}
                  options={THEME_PREFERENCES.map((value) => ({ value, label: t.preferences.themeNames[value] }))}
                  value={themePreference}
                  onChange={(value) => keepPlaceThen("appearance", () => chooseTheme(value))}
                />
                <Text style={styles.sectionBody}>{t.preferences.appearanceHint}</Text>
              </View>
            </View>
          </>
        )}

        <View style={group.section}>
          <Text style={group.label}>{t.settings.dataSection}</Text>
          {/* Une seule carte : les statistiques, puis les lignes des composants (chacune précédée de son filet). */}
          <View style={group.card}>
            <View style={group.row}>
              <Text style={styles.analyticsTitle} maxFontSizeMultiplier={titleCap(t.settings.analyticsTitle)}>
                {t.settings.analyticsTitle}
              </Text>
              <Switch
                accessibilityLabel={t.settings.analyticsSwitchLabel}
                value={consents ? hasAnalyticsConsent(consents) : false}
                disabled={!consents || analyticsSaving}
                onValueChange={toggleAnalytics}
                {...couleursInterrupteur(consents ? hasAnalyticsConsent(consents) : false)}
              />
            </View>
            <Text style={styles.sectionBody}>
              {consentsFailed
                ? t.settings.consentFailed
                : !consents
                  ? t.settings.analyticsLoading
                  : hasAnalyticsConsent(consents)
                    ? t.settings.analyticsOn
                    : t.settings.analyticsOff}
            </Text>
            {analyticsError ? <ErrorMessage style={styles.sectionBody}>{t.settings.analyticsFailed}</ErrorMessage> : null}
            {/* Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique des vidéos est retirée, et sa ligne
                avec elle (plus rien à accepter ni à retirer ici ; les choix déjà enregistrés restent dans l'export des
                données). Lot 7B : l'accord « préciser la pièce avec l'IA » (rien sans fonction ni accord). */}
            <NamedPieceSetting consents={consents} onChange={setConsents} />
            <LatestVideoSetting />
            {/* Croquis 32 (16 décembre 2026) : « Afficher mes dernières captures », sur le modèle de la ligne au-dessus. */}
            <LatestScreenshotsSetting />
            <PlayerConsentSetting />
            {/* Lignes propres au site, rien sur iPhone (components/extra-data-settings). */}
            <ExtraDataSettings />
            {/* Lot « page look » : « Pages look partagées », caché tant que le serveur n'a pas la migration 0057. */}
            {lookStatus?.manage ? (
              <>
                <View style={group.divider} />
                <Pressable accessibilityRole="button" onPress={() => router.push("/looks-partages")} style={withPressed(group.linkRow)}>
                  <Text style={styles.link}>{t.look.settingsEntry}</Text>
                </Pressable>
              </>
            ) : null}
            {/* Lot « effacer l'historique » : caché tant que le serveur n'a pas la migration 0059 (filet compris). */}
            <HistoryEraseSetting />
            {/* Build 7, lot « garder » : « Retirer toutes les vidéos gardées », seulement s'il y en a (filet compris). */}
            <MediaLibrarySetting />
            <View style={group.divider} />
            {Platform.OS === "ios" ? (
              // iPhone (R2) : le menu d'iOS accroché à la ligne, les deux formats ; l'export part au choix.
              <>
                <ActionMenu label={t.settings.exportData} title={t.settings.exportData} actions={exportActions} style={[styles.exportTrigger, { maxWidth: exportMaxWidth }]} testID="reglages-exporter">
                  <View style={group.linkRow}>
                    <Text style={styles.link}>{exporting !== null ? t.settings.exporting : t.settings.exportData}</Text>
                  </View>
                </ActionMenu>
                <Text style={styles.sectionBody}>{t.settings.exportChoiceIntro}</Text>
                {exportError ? <ErrorMessage style={styles.sectionBody}>{exportError}</ErrorMessage> : null}
              </>
            ) : !choosingExport ? (
              <Pressable accessibilityRole="button" onPress={() => setChoosingExport(true)} style={withPressed(group.linkRow)}>
                <Text style={styles.link}>{t.settings.exportData}</Text>
              </Pressable>
            ) : (
              // Site : le choix dans la page (un fichier téléchargé, sans menu d'iOS).
              <View style={styles.exportChoice}>
                <Text style={styles.sectionBody}>{t.settings.exportChoiceIntro}</Text>
                <Pressable accessibilityRole="button" onPress={() => handleExport("html")} disabled={exporting !== null} style={withPressed(group.linkRow)}>
                  <Text style={styles.link}>{exporting === "html" ? t.settings.exporting : t.settings.exportReadable}</Text>
                </Pressable>
                <Text style={styles.sectionBody}>{t.settings.exportReadableHint}</Text>
                <Pressable accessibilityRole="button" onPress={() => handleExport("json")} disabled={exporting !== null} style={withPressed(group.linkRow)}>
                  <Text style={styles.link}>{exporting === "json" ? t.settings.exporting : t.settings.exportJson}</Text>
                </Pressable>
                <Text style={styles.sectionBody}>{t.settings.exportJsonHint}</Text>
                {exportError ? <ErrorMessage style={styles.sectionBody}>{exportError}</ErrorMessage> : null}
                {/* Charte (R9) : « Annuler », le lien d'action commun. */}
                <Button variant="tertiary" label={t.common.cancel} onPress={cancelExport} disabled={exporting !== null} style={styles.exportCancel} />
              </View>
            )}
          </View>
        </View>

        <SettingsGroup label={t.settings.documents}>
          <SettingsRow title={t.settings.terms} footnote={consentLine("terms")} onPress={() => router.push("/conditions")} />
          <SettingsRow title={t.settings.privacyPolicy} footnote={consentLine("privacy_policy")} onPress={() => router.push("/confidentialite")} />
        </SettingsGroup>

        {/* Aide : « Aide et contact » toujours (chantier 3) ; « Nous contacter » seulement avec une adresse réelle.
            Retour du fondateur du 15 décembre 2026 : une seule ligne « Nous contacter », comme ses voisines, sans
            l'adresse écrite dessous ; elle ouvre la messagerie comme avant (une autre app : pas de « › »). */}
        <SettingsGroup label={t.contact.settingsSection}>
          <SettingsRow title={t.help.entry} onPress={() => router.push("/aide")} />
          {CONTACT_EMAIL ? (
            <SettingsLine>
              <ContactEntry email={CONTACT_EMAIL} rowStyle={styles.contactRow} linkStyle={styles.contactLabel} textStyle={styles.contactError} />
            </SettingsLine>
          ) : null}
        </SettingsGroup>

        <SettingsDestructiveRow title={t.settings.signOut} onPress={askSignOut} testID="reglages-se-deconnecter" />

        <DeleteAccountSection onDeleted={signOutAfterDeletion} />

        {/* Lot 5 : entrée discrète, visible des seuls administrateurs (le
            serveur revérifie le rôle à chaque appel). */}
        {profile?.isAdmin ? (
          <SettingsGroup>
            <SettingsRow title={t.moderationQueue.settingsEntry} onPress={() => router.push("/moderation")} />
          </SettingsGroup>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => {
  const g = settingsGroupValues();
  return {
    // Version 6 : la page à peine plus grise que les autres, sous les blocs blancs.
    screen: { flex: 1, backgroundColor: color.fondGroupes },
    // La largeur du contenu gardée sur le site.
    content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
    analyticsTitle: g.rowTitle,
    // Explications et lignes d'acceptation : 13 pt acier, sous leur ligne, dans la carte, mot pour mot.
    sectionBody: g.hint,
    link: g.link,
    exportChoice: { paddingTop: 12 },
    // Le déclencheur du menu d'export : la ligne, calée à gauche comme ses voisines.
    exportTrigger: { alignItems: "flex-start", justifyContent: "center" },
    exportCancel: { alignSelf: "flex-start", marginLeft: -space.sm },
    // « Nous contacter » : une ligne de la carte (croquis 28 : 48 pt, 16 pt), sans « › » (elle ouvre la messagerie).
    contactRow: { minHeight: size.settingsRow, paddingHorizontal: space.md, justifyContent: "center" },
    contactLabel: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
    contactError: { fontSize: font.caption, lineHeight: lineHeight.caption, paddingHorizontal: space.md, paddingBottom: space.cell },
  };
});
const group = settingsGroup;
/** La marge de chaque côté d'une carte des Réglages (components/settings-group.tsx, `card`). */
const EXPORT_CARD_PADDING = space.md;
