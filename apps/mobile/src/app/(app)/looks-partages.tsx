import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useFocusEffect, useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import type { SharedLookSummary } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { ApiError } from "@/lib/api-error";
import { formatLongDate } from "@/lib/format";
import { listLooks, stopLook } from "@/lib/look-pages";
import { loadErrorMessage } from "@/lib/load-error";
import { confirmDestructive } from "@/lib/confirm";
import type { MenuAction } from "@/lib/native-menus";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { useToast } from "@/lib/toast-context";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { Button } from "@/components/button";
import { EmptyState, EMPTY_ICON_SIZE } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { ActionContextMenu } from "@/components/action-menu";
import { AppRefreshControl } from "@/components/refresh-control";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { LinkIcon } from "@/components/icons";
import { themedStyles } from "@/theme/themed-styles";
import { rowWidth } from "@/lib/cell-width";

// « Pages look partagées » (lot « page look », Réglages → Vos données) :
// chaque page active, avec le nom de la pièce, ses dates, « Copier le lien »
// et « Arrêter le partage » (confirmé : le lien ne marchera plus pour personne).
// Charte d'homogénéité (16 décembre 2026) : la barre des écrans poussés, titre compris (R11) ; « Arrêter le partage »
// demande d'abord, au centre (R3 : « Arrêter ce partage ? », une ligne, « Arrêter » en rouge) ; les deux actions sont
// les boutons communs (R9 : le texte seul, 44 pt), et l'appui long sur une page les propose aussi (R4) ; échec de
// chargement avec « Réessayer », liste vide commune (R16) ; tirer pour rafraîchir (R24) ; 16 pt de marge (R19).
// Version 6 : du vide entre deux pages, sans filet ; « Copier le lien » en gris plein, « Arrêter le partage » en texte.

function LookRow({ look, onStopped }: { look: SharedLookSummary; onStopped: (id: string) => void }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const locale = getActiveLocale();
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la ligne dans le menu d'appui
  // long d'iOS, calculée dès le premier rendu (lib/cell-width.ts : marges de 16 pt, 480 pt au plus).
  const { width: windowWidth } = useWindowDimensions();

  async function copy() {
    await Clipboard.setStringAsync(look.url).catch(() => undefined);
    showToast(t.look.linkCopied);
  }

  async function stop() {
    setBusy(true);
    try {
      await stopLook(look.id);
      onStopped(look.id);
    } catch (e) {
      // Déjà arrêtée ou expirée : elle disparaît de la liste.
      if (e instanceof ApiError && e.status === 404) onStopped(look.id);
      else showToast(e instanceof ApiError ? e.message : t.common.genericError);
    }
    // Plus de `finally` (le compilateur React ne sait pas le lire) ; l'erreur ne relance rien, rendu aux mêmes moments.
    setBusy(false);
  }

  /** « Arrêter le partage » : la question au centre ; seul « Arrêter » arrête. */
  function askStop() {
    confirmDestructive({ title: t.look.stopConfirm, message: t.look.stopConfirmLine, confirmLabel: t.look.stopConfirmCta, onConfirm: () => void stop() });
  }

  const actions: MenuAction[] = [
    { key: "copy", label: t.look.copyLink, systemImage: "link", onPress: () => void copy() },
    { key: "stop", label: t.look.stop, systemImage: "trash", destructive: true, disabled: busy, onPress: askStop },
  ];
  return (
    <View style={styles.row}>
      <ActionContextMenu actions={actions} width={rowWidth(windowWidth)}>
        {(menu) => (
          // Rien à ouvrir : le titre ne porte que l'appui long (et ses actions pour VoiceOver).
          <Pressable {...menu} style={styles.rowText} accessibilityLabel={`${look.title}. ${t.look.createdExpires(formatLongDate(look.createdAt, locale), formatLongDate(look.expiresAt, locale))}`}>
            <Text style={styles.name}>{look.title}</Text>
            <Text style={styles.dates}>{t.look.createdExpires(formatLongDate(look.createdAt, locale), formatLongDate(look.expiresAt, locale))}</Text>
          </Pressable>
        )}
      </ActionContextMenu>
      <View style={styles.actions}>
        <Button variant="secondary" size="compact" label={t.look.copyLink} onPress={copy} style={styles.action} />
        <Button variant="destructive" size="compact" label={t.look.stop} onPress={askStop} loading={busy} style={styles.action} />
      </View>
    </View>
  );
}

export default function SharedLooksScreen() {
  const router = useRouter();
  const [looks, setLooks] = useState<SharedLookSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { scrolled, scrollProps } = useScrolledUnder();

  const load = useCallback(
    (): Promise<RefreshOutcome> =>
      listLooks()
        .then((data) => {
          setLooks(data.looks);
          setError(null);
          return "done" as const;
        })
        .catch((e) => {
          setError(loadErrorMessage(e, t.common.genericError));
          return "failed" as const;
        }),
    []
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} title={t.look.settingsEntry} scrolled={scrolled} />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<AppRefreshControl onRefresh={load} />} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {looks === null && !error ? (
          // VoiceOver : un seul élément « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
          <View {...loadingAccessibility()}>
            {[0, 1].map((i) => (
              <Skeleton key={i} style={styles.skeleton} />
            ))}
          </View>
        ) : error && looks === null ? (
          <LoadFailure message={error} onRetry={() => void load()} />
        ) : looks?.length === 0 ? (
          <EmptyState icon={<LinkIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={0.9} />} title={t.look.empty} />
        ) : (
          looks?.map((look) => <LookRow key={look.id} look={look} onStopped={(id) => setLooks((prev) => (prev ? prev.filter((item) => item.id !== id) : prev))} />)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  skeleton: { height: 64, marginBottom: space.section, borderRadius: radius.tileSmall },
  row: { marginBottom: space.section },
  rowText: { gap: space.xs },
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  dates: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, marginTop: space.cell },
  // Très grand texte : un bouton ne dépasse jamais la page, son libellé passe à la ligne.
  action: { maxWidth: "100%" },
}));
