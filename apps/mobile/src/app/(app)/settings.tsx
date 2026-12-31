import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView } from "@/components/safe-area";
import { useFocusEffect, useRouter } from "expo-router";
import { LEGAL_DOCUMENT_VERSIONS, type ConsentStatus } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { usePreferences } from "@/lib/preferences-context";
import { LOCALES, THEME_PREFERENCES } from "@/lib/preferences";
import { useAuth } from "@/lib/auth-context";
import { useCountryRules } from "@/lib/use-app-country";
import { ApiError, exportMyData, fetchConsentStatus, recordAnalyticsChoice } from "@/lib/api";
import { exportFile, type ExportFile, type ExportFormat } from "@/lib/export-file";
import { useToast } from "@/lib/toast-context";
import { hasAnalyticsConsent } from "@/lib/policy-notice";
import { Avatar } from "@/components/avatar";
import { LatestVideoSetting } from "@/components/latest-video-setting";
import { LatestScreenshotsSetting } from "@/components/latest-screenshots-setting";
import { PlayerConsentSetting } from "@/components/player-consent-setting";
import { ExtraDataSettings, extraDataTitles } from "@/components/extra-data-settings";
import { TryonSettings } from "@/components/tryon-settings";
import { RewardsSetting } from "@/components/rewards-setting";
import { MyFormulaRow } from "@/components/my-formula-row";
import { NamedPieceSetting } from "@/components/named-piece-setting";
import { PieceTrendsSetting } from "@/components/piece-trends-setting";
import { PieceSendsSetting } from "@/components/piece-sends-setting";
import { PrivateAccountSetting } from "@/components/private-account-setting";
import { MentionsFromSetting } from "@/components/mentions-from-setting";
import { DiscoverableSetting } from "@/components/discoverable-setting";
import { FriendShelvesNotice } from "@/components/friend-shelves-notice";
import { FriendShelvesSetting } from "@/components/friend-shelves-setting";
import { MessagesFromSetting } from "@/components/messages-from-setting";
import { ReadReceiptsSetting } from "@/components/read-receipts-setting";
import { MessagePushSetting } from "@/components/message-push-setting";
import { HelpOthersSetting, WishAlertsSetting } from "@/components/wish-alerts-setting";
import { ActivityPushSetting } from "@/components/activity-push-setting";
import { DeleteAccountSection } from "@/components/delete-account-section";
import { ContactEntry } from "@/components/contact-entry";
import { CONTACT_EMAIL } from "@/lib/contact";
import { supportReachable, supportUnread } from "@/lib/support";
import { useSupport } from "@/lib/use-support";
import { consentFor, pendingConsents } from "@/lib/legal";
import { formatLongDate } from "@/lib/format";
import { confirmDestructive } from "@/lib/confirm";
import type { MenuAction } from "@/lib/native-menus";
import { ACCOUNT_AVATAR, choiceActions, SettingsAccountRow, SettingsDestructiveRow, SettingsError, SettingsGroup, SettingsLine, SettingsRow } from "@/components/settings-rows";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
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
//   page passe dessous (R32) ; 16 pt de marge (R19) ;
// - Langue, Apparence, « Qui peut… », l'export : une ligne, le choix à droite, le menu d'iOS coché (R2) ; sur le site,
//   la même ligne ouvre la feuille commune des menus ;
// - « Se déconnecter » : seul dans sa carte, en rouge, après l'alerte au centre (R3), un seul départ.
// Version 6 : le compte en tête (photo, nom, @nom) ; chaque réglage est une ligne ; une note courte par bloc et UN « En
// savoir plus », qui ouvre les textes complets, mot pour mot (chaque ligne montrée donne le sien : settings-rows.tsx).
// Quatre signes : « › » ouvre un écran, « ⌄ » un menu, un interrupteur, et rien pour ce qui se fait tout de suite.
export default function SettingsScreen() {
  const router = useRouter();
  const { locale, themePreference, chooseLocale, chooseTheme } = usePreferences();
  const { signOut, signOutAfterDeletion, profile } = useAuth();
  const { overview: support } = useSupport();
  const { showToast } = useToast();
  const lookStatus = useLookPagesStatus();
  const [consents, setConsents] = useState<ConsentStatus[] | null>(null);
  const [consentsUnread, setConsentsUnread] = useState(false);
  // Une relecture ratée garde les accords affichés ; « indisponible » seulement si aucun n'est encore connu.
  const consentsFailed = consentsUnread && consents === null;
  // Export : le format se choisit à chaque fois, dans le menu de la ligne.
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const { usageStats } = useCountryRules();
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
      setConsentsUnread(false);
      fetchConsentStatus()
        .then(setConsents)
        .catch(() => setConsentsUnread(true));
    }, [])
  );

  async function handleExport(format: ExportFormat) {
    setExportError(null);
    setExporting(format);
    try {
      // Nom du fichier daté au moment de l'export, dans la langue de l'app.
      const file = exportFile(format, await exportMyData(format));
      await saveExportFile(file);
      if (Platform.OS === "web") showToast(t.settings.exportDone);
    } catch (e) {
      setExportError(e instanceof ApiError ? e.message : t.settings.exportError);
    } finally {
      setExporting(null);
    }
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

  // Les formats de l'export, dans le menu de la ligne ; le choix lance l'export (une fois à la fois).
  const exportActions: MenuAction[] = [
    { key: "html", label: t.settings.exportReadable, disabled: exporting !== null, onPress: () => void handleExport("html") },
    { key: "json", label: t.settings.exportJson, disabled: exporting !== null, onPress: () => void handleExport("json") },
  ];
  // Langue et Apparence : cochés sur le choix en cours (R2) ; le même choix ne refait rien.
  const languages = LOCALES.map((value) => ({ value, label: t.preferences.languageNames[value] }));
  const appearances = THEME_PREFERENCES.map((value) => ({ value, label: t.preferences.themeNames[value] }));
  const languageActions = choiceActions(languages, locale, (value) => keepPlaceThen("language", () => chooseLocale(value, "settings")));
  const appearanceActions = choiceActions(appearances, themePreference, (value) => keepPlaceThen("appearance", () => chooseTheme(value)));

  function consentLine(type: "terms" | "privacy_policy"): string {
    if (consentsFailed) return t.settings.consentFailed;
    if (!consents) return t.settings.consentLoading;
    const consent = consentFor(consents, type);
    if (pendingConsents(consents, type).length > 0 || !consent?.grantedAt) return t.settings.notAccepted;
    const date = formatLongDate(consent.grantedAt, getActiveLocale());
    return consent.version === LEGAL_DOCUMENT_VERSIONS[type] ? t.settings.acceptedOn(date) : t.settings.acceptedEarlier(date);
  }

  // L'acceptation des deux documents : écrite une fois quand elle est la même (en cours, indisponible, ou les deux
  // versions en vigueur acceptées le même jour), sinon chacune sous sa ligne.
  const termsLine = consentLine("terms");
  const policyLine = consentLine("privacy_policy");
  const accepted = consents ? consentFor(consents, "terms") : undefined;
  const documentsNote =
    termsLine !== policyLine
      ? undefined
      : consentsFailed || !consents
        ? termsLine
        : accepted?.grantedAt && accepted.version === LEGAL_DOCUMENT_VERSIONS.terms && pendingConsents(consents, "terms").length === 0
          ? t.settings.bothAcceptedOn(formatLongDate(accepted.grantedAt, getActiveLocale()))
          : undefined;
  const analyticsOn = consents ? hasAnalyticsConsent(consents) : false;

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
        {/* Ordre : le compte, sa confidentialité, « Qui peut… », les notifications, les préférences, la galerie, « Vos
            données » (deux blocs), les documents, l'aide, la modération, puis se déconnecter et supprimer le compte. */}
        <SettingsGroup first>
          {profile ? (
            <SettingsAccountRow
              avatar={<Avatar uri={profile.avatarUrl} userId={profile.id} displayName={profile.displayName} username={profile.username} size={ACCOUNT_AVATAR} />}
              name={profile.displayName || profile.username || t.settings.account}
              handle={profile.username ? `@${profile.username}` : undefined}
              detail={t.settings.editProfile}
              onPress={() => router.push("/edit-profile")}
              testID="reglages-modifier-profil"
            />
          ) : (
            <SettingsRow title={t.settings.editProfile} onPress={() => router.push("/edit-profile")} />
          )}
        </SettingsGroup>

        {/* Migration 0058 : « Ce que vos amis peuvent voir », tant que le membre n'y a pas répondu (rien n'est montré avant). */}
        <FriendShelvesNotice ground="block" style={styles.notice} />
        {/* Chaque réglage se cache seul tant que le serveur ne l'a pas (compte privé 0045, proposer mon compte 0050,
            étagères des amis 0058, « messages vus »). */}
        <SettingsGroup
          label={t.privateAccount.sectionTitle}
          note={t.settings.privacyNote}
          more={{ order: [t.privateAccount.settingTitle, t.forYou.settingTitle, t.friendShelves.settingWishesTitle, t.friendShelves.settingVaultTitle, t.settings.readReceiptsTitle] }}
        >
          <PrivateAccountSetting />
          <DiscoverableSetting />
          <FriendShelvesSetting />
          <ReadReceiptsSetting />
          <SettingsRow title={t.blockedUsers.title} onPress={() => router.push("/blocked-users")} />
        </SettingsGroup>

        {/* Les mentions (0046) et la messagerie se cachent tant que le serveur ne les a pas. */}
        <SettingsGroup label={t.settings.whoCanTitle} note={t.settings.whoCanNote} more={{ order: [t.settings.whoCanMention, t.settings.whoCanSend, t.settings.whoCanWrite] }}>
          <MentionsFromSetting />
          <PieceSendsSetting />
          <MessagesFromSetting />
        </SettingsGroup>

        {/* Messages et activité : sur l'iPhone seulement. Alertes (lot 2) : partout. Aucune ligne : ni titre, ni bloc. */}
        <SettingsGroup
          optional
          label={t.settings.notificationsTitle}
          note={Platform.OS === "ios" ? t.settings.notificationsNote : t.wishAlerts.iphoneOnly}
          more={{ order: [t.push.settingTitle, t.wishAlerts.settingTitle, t.wishAlerts.helpOthersTitle, t.activityPush.title] }}
        >
          <MessagePushSetting />
          <WishAlertsSetting />
          {/* Juste dessous, comme le dit la politique de confidentialité (« Réglages → Alertes prix et stock »). */}
          <HelpOthersSetting />
          <ActivityPushSetting />
        </SettingsGroup>

        <SettingsGroup label={t.settings.preferences} note={t.preferences.appearanceHint}>
          <View
            ref={languageBlock}
            onLayout={(e) => {
              anchorY.current.language = e.nativeEvent.layout.y;
              if (place?.anchor === "language") restore();
            }}
          >
            <SettingsRow title={t.preferences.language} value={t.preferences.languageNames[locale]} menu={{ label: t.preferences.language, title: t.preferences.language, actions: languageActions }} />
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
              menu={{ label: t.preferences.appearance, title: t.preferences.appearance, actions: appearanceActions }}
            />
          </View>
        </SettingsGroup>

        {/* La galerie du téléphone (iPhone) : ce que Spotter y lit. Croquis 32 : « Afficher mes dernières captures ». */}
        <SettingsGroup optional label={t.settings.galleryTitle} note={t.settings.galleryNote} more={{ order: [t.settings.latestVideoTitle, t.settings.screenshotsTitle] }}>
          <LatestVideoSetting />
          <LatestScreenshotsSetting />
        </SettingsGroup>

        {/* « Vos données », premier bloc : ce que l'app envoie ou charge, et les accords retirables. */}
        <SettingsGroup
          label={t.settings.dataSection}
          note={usageStats ? t.settings.dataNote : undefined}
          more={{ order: [...(usageStats ? [t.settings.analyticsTitle] : []), t.settings.namedPieceTitle, t.player.settings.title, ...extraDataTitles()] }}
        >
          {/* Statistiques éteintes dans le pays du membre (les États-Unis : lib/app-country.ts) : ni ligne, ni question. */}
          {usageStats ? (
            <SettingsRow
              title={t.settings.analyticsTitle}
              detail={consentsFailed ? t.settings.consentFailed : !consents ? t.settings.analyticsLoading : analyticsOn ? [t.settings.analyticsOn, t.settings.analyticsWhenOff] : [t.settings.analyticsOff, t.settings.analyticsWhenOn]}
              switchLabel={t.settings.analyticsSwitchLabel}
              switchValue={analyticsOn}
              onSwitchChange={(granted) => void toggleAnalytics(granted)}
              switchDisabled={!consents || analyticsSaving}
              // L'interrupteur vaut accord : le texte accepté reste écrit dessous, mot pour mot.
              footnote={consentsFailed ? t.settings.latestVideoUnavailable : t.legal.analyticsPrompt}
            />
          ) : null}
          {analyticsError ? <SettingsError>{t.settings.analyticsFailed}</SettingsError> : null}
          <PieceTrendsSetting consents={consents} onChange={setConsents} />
          {/* Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique des vidéos est retirée, et sa ligne
              avec elle (plus rien à accepter ni à retirer ici ; les choix déjà enregistrés restent dans l'export des
              données). Lot 7B : l'accord « préciser la pièce avec l'IA » (rien sans fonction ni accord). */}
          <NamedPieceSetting consents={consents} onChange={setConsents} />
          <PlayerConsentSetting />
          {/* Site : l'accord de l'essayage, sur sa ligne (iPhone : TryonSettings, plus bas). */}
          <ExtraDataSettings />
        </SettingsGroup>

        {/* Second bloc : ce que vous avez partagé (0057), la copie de vos données, puis effacer : l'historique (0059), et
            « Mes vidéos et photos » s'il y en a. La politique de confidentialité les situe tous dans « Vos données ». */}
        <SettingsGroup
          close
          note={t.settings.exportNote}
          more={{
            title: t.settings.exportData,
            sections: [
              { text: t.settings.exportChoiceIntro },
              { title: t.settings.exportReadable, text: t.settings.exportReadableHint },
              { title: t.settings.exportJson, text: t.settings.exportJsonHint },
            ],
          }}
        >
          {lookStatus?.manage ? <SettingsRow title={t.look.settingsEntry} onPress={() => router.push("/looks-partages")} /> : null}
          <SettingsRow
            title={exporting !== null ? t.settings.exporting : t.settings.exportData}
            menu={{ label: exporting !== null ? t.settings.exporting : t.settings.exportData, title: t.settings.exportData, actions: exportActions }}
            testID="reglages-exporter"
          />
          {exportError ? <SettingsError>{exportError}</SettingsError> : null}
          <HistoryEraseSetting />
          <MediaLibrarySetting />
        </SettingsGroup>

        {/* L'essayage virtuel (iPhone) : l'accord d'un geste, et la photo gardée sur l'appareil. */}
        <TryonSettings />

        {/* « Vos achats » : les liens affiliés, d'un geste ; rien du tout tant qu'aucune ligne ne se montre. */}
        <SettingsGroup optional label={t.rewards.settingsGroup} more={{ order: [t.rewards.settingTitle] }}>
          <RewardsSetting consents={consents} onChange={setConsents} />
          <MyFormulaRow />
        </SettingsGroup>

        <SettingsGroup label={t.settings.documents} note={documentsNote}>
          <SettingsRow title={t.settings.terms} footnote={documentsNote ? undefined : termsLine} onPress={() => router.push("/conditions")} />
          <SettingsRow title={t.settings.privacyPolicy} footnote={documentsNote ? undefined : policyLine} onPress={() => router.push("/confidentialite")} />
        </SettingsGroup>

        {/* Aide : « Aide et contact » toujours (chantier 3) ; « Nous contacter » seulement avec une adresse réelle.
            Retour du fondateur du 15 décembre 2026 : une seule ligne « Nous contacter », comme ses voisines, sans
            l'adresse écrite dessous ; elle ouvre la messagerie comme avant (une autre app : pas de « › »).
            31 décembre 2026 : « Nous écrire » dans l'app, dès que le serveur l'ouvre (lib/support.ts). */}
        <SettingsGroup label={t.contact.settingsSection}>
          <SettingsRow title={t.help.entry} onPress={() => router.push("/aide")} />
          {supportReachable(support) ? (
            <SettingsRow title={t.contact.link} value={supportUnread(support) ? t.support.newReply : undefined} onPress={() => router.push("/nous-ecrire")} testID="nous-ecrire" />
          ) : CONTACT_EMAIL ? (
            <SettingsLine>
              <ContactEntry email={CONTACT_EMAIL} rowStyle={styles.contactRow} linkStyle={styles.contactLabel} textStyle={styles.contactError} />
            </SettingsLine>
          ) : null}
        </SettingsGroup>

        {/* Lot 5 : entrée discrète, visible des seuls administrateurs (le
            serveur revérifie le rôle à chaque appel). */}
        {profile?.isAdmin ? (
          <SettingsGroup>
            <SettingsRow title={t.moderationQueue.settingsEntry} onPress={() => router.push("/moderation")} />
          </SettingsGroup>
        ) : null}

        <SettingsDestructiveRow title={t.settings.signOut} onPress={askSignOut} testID="reglages-se-deconnecter" />

        <DeleteAccountSection onDeleted={signOutAfterDeletion} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  // Version 6 : la page à peine plus grise que les autres, sous les blocs blancs.
  screen: { flex: 1, backgroundColor: color.fondGroupes },
  // La largeur du contenu gardée sur le site.
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  notice: { marginTop: space.section, padding: space.md, borderRadius: radius.photo, borderCurve: "continuous", backgroundColor: color.surface },
  // « Nous contacter » : une ligne de la carte (croquis 28 : 48 pt, 16 pt), sans « › » (elle ouvre la messagerie tout de suite).
  contactRow: { minHeight: size.settingsRow, paddingHorizontal: space.md, justifyContent: "center" },
  contactLabel: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
  contactError: { fontSize: font.caption, lineHeight: lineHeight.caption, paddingHorizontal: space.md, paddingBottom: space.cell },
}));
