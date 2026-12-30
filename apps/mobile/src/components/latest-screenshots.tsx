import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { t } from "@/i18n";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { FadeInImage } from "@/components/fade-in-image";
import { MoreIcon } from "@/components/icons";
import { useAnnounce } from "@/lib/accessibility";
import { withFinally } from "@/lib/attempt";
import { useAuth } from "@/lib/auth-context";
import { hideScreenshot, loadLatestScreenshots, saveScreenshotsChoice, showHiddenScreenshots } from "@/lib/latest-screenshots";
import { screenshotJustNow, type LatestScreenshot, type LatestScreenshotsState } from "@/lib/latest-screenshots-state";
import type { MenuAction } from "@/lib/native-menus";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { buttonLabelMaxScale, buttonRowStacked, contentWidth, groupLabelMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 32 « Vos dernières captures » (validé par le fondateur le 16 décembre 2026), app iPhone seulement : sur
// Spotter, la carte « Vos dernières captures, ici ? » (« Afficher » / « Plus tard »), puis, avec l'accord et l'accès
// complet aux photos, une rangée des 10 dernières captures d'écran, la plus récente d'abord (celle faite pendant un
// lien Instagram refusé arrive donc en premier, « À l'instant »). Un toucher : l'écran « Entourez la pièce » avec
// elle, le chemin d'une photo choisie. Rien ne part de l'iPhone avant : les aperçus sont lus sur l'appareil.
// Logique et lecture de la galerie : lib/latest-screenshots-state.ts, lib/latest-screenshots.ts (rien sur le site).
// - La carte : celle de « Proposer automatiquement ma dernière vidéo ? » (components/spot-entry.tsx), une aide à la
//   fois sur Spotter (la même place dans la file, avant la question sur la dernière vidéo) ; « Afficher », le bouton
//   plein commun, « Plus tard », le bouton texte (croquis) : la question revient une semaine après.
// - La rangée : le surtitre des groupes (petites capitales acier, comme Réglages), des vignettes au rayon commun
//   (R27, plinthe puis fondu), chacune un bouton nommé pour VoiceOver (« Capture d'écran 1 sur 10, à l'instant »).
// - Accès limité ou refusé, juste après « Afficher » : la phrase et « Ouvrir les Réglages de l'iPhone » (R29).
// Retours du fondateur sur le build 11 (16 décembre 2026, point 1 : « impossible de retirer une capture de la rangée,
// ni de masquer la rangée. Gros souci. ») :
// - l'appui long sur une capture ouvre le menu d'iOS (R4, components/action-menu.tsx) : « Masquer cette capture »,
//   sous la ligne grise « Masquée sur cet iPhone seulement : elle reste dans vos photos. » ; elle quitte la rangée tout
//   de suite (R26), la suivante prend sa place ; gardé sur l'appareil, pour ce compte (lib/latest-screenshots.ts) ;
// - un « ••• » discret à droite du surtitre (ActionMenu, R2) : « Réafficher les captures masquées » (s'il y en a) et
//   « Ne plus afficher » — le même effet que l'interrupteur de Réglages › Vos données, qui la rend ;
// - VoiceOver : « Masquer cette capture » est une action de chaque vignette (balayer vers le haut ou le bas) ; le
//   « ••• » est un bouton nommé « Options de vos dernières captures ». Rien n'est jamais supprimé de la photothèque.

/** Les captures de Spotter, relues à chaque retour sur l'écran. L'accès aux photos n'est demandé qu'après « Afficher ». */
export function useLatestScreenshots() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<LatestScreenshotsState>({ kind: "off" });
  // L'heure de la lecture : « À l'instant » se décide par rapport à elle (jamais une horloge lue pendant le rendu).
  const [loadedAt, setLoadedAt] = useState(0);
  const [answer, setAnswer] = useState<"idle" | "saving" | "failed" | "answered">("idle");
  const load = useCallback(async () => {
    try {
      const next = await loadLatestScreenshots(userId);
      setLoadedAt(Date.now());
      setState(next);
    } catch {
      // Galerie ou réponse illisible : rien (« Photo » reste là).
      setState({ kind: "off" });
    }
  }, [userId]);
  // Retour dans l'app (une capture faite dans Instagram après un lien refusé, par exemple) : la rangée est relue tout
  // de suite, la nouvelle capture arrive en premier. Seulement une rangée déjà permise : jamais une demande d'accès
  // aux photos au retour dans l'app.
  const allowedRef = useRef(false);
  useEffect(() => {
    allowedRef.current = state.kind === "ready" || state.kind === "none";
  }, [state.kind]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active" && allowedRef.current) void load();
    });
    return () => subscription.remove();
  }, [load]);
  // Retour sur Spotter : la note d'après la réponse a été lue ; une nouvelle visite commence.
  const refresh = useCallback(() => {
    setAnswer((current) => (current === "saving" ? current : "idle"));
    return load();
  }, [load]);

  async function choose(choice: "yes" | "later") {
    if (!userId) return;
    setAnswer("saving");
    const saved = choice === "yes" ? ({ kind: "yes" } as const) : ({ kind: "later", at: Date.now() } as const);
    try {
      await saveScreenshotsChoice(userId, saved);
    } catch {
      return setAnswer("failed");
    }
    await load();
    setAnswer("answered");
  }

  /** « Masquer cette capture » : elle part de la rangée tout de suite, puis la rangée est relue (la capture suivante
   * prend sa place). L'enregistrement a échoué : la relecture la rend, rien n'est perdu. */
  async function hide(shot: LatestScreenshot) {
    if (!userId) return;
    setState((current) => {
      if (current.kind !== "ready") return current;
      const shots = current.shots.filter((other) => other.id !== shot.id);
      return shots.length > 0 ? { kind: "ready", shots, hiddenCount: current.hiddenCount + 1 } : { kind: "none" };
    });
    try {
      await hideScreenshot(userId, shot.id);
    } catch {
      // Relue telle qu'elle est gardée.
    }
    await load();
  }

  /** « Réafficher les captures masquées » : la liste des captures masquées est vidée, la rangée relue. */
  async function showHidden() {
    if (!userId) return;
    try {
      await showHiddenScreenshots(userId);
    } catch {
      // Rien de changé : la rangée reste comme elle est.
    }
    await load();
  }

  /** « Ne plus afficher » : la réponse « non », comme l'interrupteur de Réglages (qui la rend). La rangée part tout de
   * suite ; l'enregistrement a échoué : la relecture la rend. */
  async function hideRow() {
    if (!userId) return;
    setState({ kind: "off" });
    try {
      await saveScreenshotsChoice(userId, { kind: "no" });
    } catch {
      // Relue telle qu'elle est gardée.
    }
    await load();
  }

  // Juste après « Afficher » qui ne peut rien montrer : on dit pourquoi (et, sans l'accès, où le donner).
  const note = answer !== "answered" ? null : state.kind === "no_access" ? t.spotter.screenshotsNoAccess : state.kind === "none" ? t.spotter.screenshotsEmpty : null;
  return {
    state,
    loadedAt,
    refresh,
    choose: (choice: "yes" | "later") => void choose(choice),
    hide: (shot: LatestScreenshot) => void hide(shot),
    showHidden: () => void showHidden(),
    hideRow: () => void hideRow(),
    saving: answer === "saving",
    failed: answer === "failed",
    /** Répondu pendant cette visite : la place de l'aide reste prise jusqu'à la visite suivante (une aide par visite). */
    answeredThisVisit: answer === "answered",
    note,
    noteOpensSettings: answer === "answered" && state.kind === "no_access",
  };
}

/** Recette du lot 8 au simulateur (point 75 : « Affi / cher » au très grand texte) : la largeur des deux réponses,
 * calculée : le contenu de Spotter (16 points des bords, 480 au plus), moins le filet (1) et les marges (16) de la carte. */
export function screenshotsAnswersWidth(windowWidth: number): number {
  return contentWidth(windowWidth) - 2 * (1 + space.md);
}

/** La question, posée une fois (puis une semaine après « Plus tard »). */
export function LatestScreenshotsQuestion({ onAnswer, saving, failed }: { onAnswer: (choice: "yes" | "later") => void; saving: boolean; failed: boolean }) {
  // Point 75 : les deux réponses côte à côte tant que chaque mot tient dans sa moitié, à la taille du texte de
  // l'appareil ; sinon l'une sous l'autre, sur toute la largeur (lib/text-fit.ts, buttonRowStacked). Leurs libellés ne
  // grandissent que tant que leurs mots tiennent dans leur bouton. À la taille normale, rien ne change.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const answersWidth = screenshotsAnswersWidth(windowWidth);
  const stacked = buttonRowStacked([{ label: t.spotter.screenshotsShow }, { label: t.spotter.screenshotsLater, kind: "text" }], answersWidth, fontScale);
  const answerWidth = stacked ? answersWidth : (answersWidth - space.sm) / 2;
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">
        {t.spotter.screenshotsAsk}
      </Text>
      <Text style={styles.askBody}>{t.spotter.screenshotsAskBody}</Text>
      {failed ? <ErrorMessage style={styles.notice}>{t.spotter.latestVideoChoiceFailed}</ErrorMessage> : null}
      <View style={stacked ? styles.answersStacked : styles.answers}>
        <Button label={t.spotter.screenshotsShow} onPress={() => onAnswer("yes")} loading={saving} style={stacked ? null : styles.answer} maxFontSizeMultiplier={buttonLabelMaxScale(t.spotter.screenshotsShow, answerWidth)} />
        <Button
          variant="tertiary"
          label={t.spotter.screenshotsLater}
          onPress={() => onAnswer("later")}
          disabled={saving}
          style={stacked ? null : styles.answer}
          maxFontSizeMultiplier={buttonLabelMaxScale(t.spotter.screenshotsLater, answerWidth, "text")}
        />
      </View>
    </View>
  );
}

/** La rangée « Vos dernières captures ». `onOpen` ouvre « Entourez la pièce » (la vignette touchée attend sa fin).
 * `onHide` (appui long, « Masquer cette capture »), `onShowHidden` et `onHideRow` (le « ••• » de la rangée) : retours
 * du build 11, point 1. */
export function LatestScreenshotsStrip({
  shots,
  now,
  hiddenCount,
  onOpen,
  onHide,
  onShowHidden,
  onHideRow,
}: {
  shots: LatestScreenshot[];
  now: number;
  hiddenCount: number;
  onOpen: (shot: LatestScreenshot) => Promise<void>;
  onHide: (shot: LatestScreenshot) => void;
  onShowHidden: () => void;
  onHideRow: () => void;
}) {
  const [opening, setOpening] = useState<string | null>(null);
  // Plus grande taille du texte (retours du build 11, point 69) : le titre (à côté du « ••• »
  // qui prend 32 pt et 8 d'écart) et « À l'instant » (sur la vignette, qui ne grandit pas) ne grandissent que tant que
  // chacun de leurs mots tient (lib/text-fit.ts ; aucun effet à la taille normale).
  const { width } = useWindowDimensions();
  const titleCap = groupLabelMaxScale(t.spotter.screenshotsTitle, contentWidth(width) - (44 - 12) - space.sm);
  const badgeCap = wordSafeMaxScale(t.spotter.screenshotJustNow, font.label, SHOT_WIDTH - 2 * (space.xs + 2) - 2 * (space.sm - 2));
  // Le « ••• » de la rangée (R2) : « Réafficher les captures masquées » seulement s'il y en a, puis « Ne plus afficher ».
  const rowActions: MenuAction[] = [];
  if (hiddenCount > 0) rowActions.push({ key: "show-hidden", label: t.spotter.screenshotsShowHidden, systemImage: "eye", onPress: onShowHidden });
  rowActions.push({ key: "hide-row", label: t.spotter.screenshotsHideRow, systemImage: "eye.slash", onPress: onHideRow });

  async function open(shot: LatestScreenshot) {
    setOpening(shot.id);
    // Le `try … finally` d'avant, écrit hors du composant (lib/attempt.ts) : le compilateur React sait le lire.
    await withFinally(() => onOpen(shot), () => setOpening(null));
  }

  return (
    <View style={styles.strip}>
      <View style={styles.stripHeader}>
        <Text style={styles.stripTitle} accessibilityRole="header" maxFontSizeMultiplier={titleCap}>
          {t.spotter.screenshotsTitle}
        </Text>
        {/* La ligne grise en tête du menu dit que rien n'est supprimé, et où réafficher la rangée. */}
        <ActionMenu label={t.spotter.screenshotsOptions} title={t.spotter.screenshotsMenuNote} actions={rowActions} style={styles.more} testID="captures-options">
          <MoreIcon size={20} tint={color.acier} />
        </ActionMenu>
      </View>
      {/* La rangée va jusqu'au bord droit de l'écran (croquis) : elle reprend la marge de la page et la rend dedans. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stripScroll} contentContainerStyle={styles.stripRow} showsVerticalScrollIndicator={false}>
        {shots.map((shot, index) => {
          const recent = screenshotJustNow(shot, now);
          // Une seule liste pour l'appui long et VoiceOver (R4) : « Masquer cette capture ».
          const actions: MenuAction[] = [{ key: "hide", label: t.spotter.screenshotHide, systemImage: "eye.slash", onPress: () => onHide(shot) }];
          return (
            // La place de la vignette ; sur l'iPhone, le menu d'appui long reçoit sa largeur fixe dès le premier rendu
            // (retours du build 12 dans le simulateur, point 41, 17 décembre 2026).
            <View key={shot.id} style={styles.shotCell}>
              <ActionContextMenu actions={actions} title={t.spotter.screenshotHideNote} width={SHOT_WIDTH}>
                {(menu) => (
                  <Pressable
                    onPress={() => void open(shot)}
                    {...menu}
                    disabled={opening !== null}
                    accessibilityRole="button"
                    accessibilityLabel={t.spotter.screenshotLabel(index + 1, shots.length, recent)}
                    accessibilityHint={t.spotter.screenshotHint}
                    accessibilityState={{ busy: opening === shot.id, disabled: opening !== null }}
                    style={({ pressed }) => [styles.shot, pressed ? pressedStyle : null]}
                  >
                    <FadeInImage source={{ uri: shot.id }} style={styles.shotImage} corner="thumb" />
                    {recent ? (
                      <View style={styles.badge}>
                        <Text style={styles.badgeLabel} maxFontSizeMultiplier={badgeCap}>
                          {t.spotter.screenshotJustNow}
                        </Text>
                      </View>
                    ) : null}
                    {opening === shot.id ? (
                      <View style={styles.busy}>
                        <ActivityIndicator color={color.surImage} />
                      </View>
                    ) : null}
                  </Pressable>
                )}
              </ActionContextMenu>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Juste après « Afficher », sans capture ou sans l'accès complet : la raison, et le chemin vers les Réglages. */
export function LatestScreenshotsNote({ message, openSettings }: { message: string; openSettings: boolean }) {
  useAnnounce(message);
  return (
    <View>
      <Text style={styles.note} accessibilityLiveRegion="polite">
        {message}
      </Text>
      {openSettings ? <Button variant="tertiary" label={t.push.openSettings} onPress={() => void Linking.openSettings().catch(() => {})} style={styles.openSettings} /> : null}
    </View>
  );
}

/** Une vignette : la proportion d'une capture d'iPhone (croquis : 92 × 164). */
const SHOT_WIDTH = 92;
const SHOT_HEIGHT = 164;

const styles = themedStyles(() => ({
  // La carte de la question : celle de la question sur la dernière vidéo (components/spot-entry.tsx).
  card: { marginTop: space.lg, borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md },
  cardTitle: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  askBody: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.secondary },
  notice: { marginTop: space.md },
  answers: { flexDirection: "row", gap: space.sm, marginTop: space.md },
  answer: { flex: 1 },
  // Point 75 : l'une sous l'autre, sur toute la largeur de la carte, dans le même ordre.
  answersStacked: { gap: space.sm, marginTop: space.md },
  strip: { marginTop: space.lg },
  // Le surtitre et, à sa droite, le « ••• » discret de la rangée (retours du build 11, point 1).
  stripHeader: { flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.sm },
  // Le titre des groupes (nouveau look ; components/settings-rows.tsx) : 15 demi-gras à l'encre.
  stripTitle: { flex: 1, minWidth: 0, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  // « ••• » : sa zone de 44 pt (ActionMenu) déborde dans la marge de droite et autour du surtitre, sans le pousser ;
  // l'icône s'aligne sur le bord du contenu.
  more: { marginRight: -12, marginVertical: -10 },
  stripScroll: { marginHorizontal: -space.page },
  stripRow: { paddingHorizontal: space.page, gap: space.sm },
  shotCell: { width: SHOT_WIDTH },
  shot: { width: SHOT_WIDTH, height: SHOT_HEIGHT, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden" },
  shotImage: { width: SHOT_WIDTH, height: SHOT_HEIGHT },
  // « À l'instant » : la pastille posée sur une photo (voile et texte toujours clair).
  badge: {
    position: "absolute",
    left: space.xs + 2,
    bottom: space.xs + 2,
    borderRadius: radius.full,
    backgroundColor: color.voileImage,
    paddingHorizontal: space.sm - 2,
    paddingVertical: 2,
  },
  badgeLabel: { fontSize: font.label, lineHeight: lineHeight.label, color: color.surImage },
  busy: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: color.voileImage },
  note: { fontSize: font.secondary, color: color.acier, marginTop: space.md, lineHeight: lineHeight.secondary },
  openSettings: { alignSelf: "flex-start", marginLeft: -space.sm },
}));
