import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { FadeInImage } from "@/components/fade-in-image";
import { useAnnounce } from "@/lib/accessibility";
import { useAuth } from "@/lib/auth-context";
import { loadLatestScreenshots, saveScreenshotsChoice } from "@/lib/latest-screenshots";
import { screenshotJustNow, type LatestScreenshot, type LatestScreenshotsState } from "@/lib/latest-screenshots-state";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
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
  allowedRef.current = state.kind === "ready" || state.kind === "none";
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
    try {
      await saveScreenshotsChoice(userId, choice === "yes" ? { kind: "yes" } : { kind: "later", at: Date.now() });
    } catch {
      return setAnswer("failed");
    }
    await load();
    setAnswer("answered");
  }

  // Juste après « Afficher » qui ne peut rien montrer : on dit pourquoi (et, sans l'accès, où le donner).
  const note = answer !== "answered" ? null : state.kind === "no_access" ? t.spotter.screenshotsNoAccess : state.kind === "none" ? t.spotter.screenshotsEmpty : null;
  return {
    state,
    loadedAt,
    refresh,
    choose: (choice: "yes" | "later") => void choose(choice),
    saving: answer === "saving",
    failed: answer === "failed",
    /** Répondu pendant cette visite : la place de l'aide reste prise jusqu'à la visite suivante (une aide par visite). */
    answeredThisVisit: answer === "answered",
    note,
    noteOpensSettings: answer === "answered" && state.kind === "no_access",
  };
}

/** La question, posée une fois (puis une semaine après « Plus tard »). */
export function LatestScreenshotsQuestion({ onAnswer, saving, failed }: { onAnswer: (choice: "yes" | "later") => void; saving: boolean; failed: boolean }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">
        {t.spotter.screenshotsAsk}
      </Text>
      <Text style={styles.askBody}>{t.spotter.screenshotsAskBody}</Text>
      {failed ? <ErrorMessage style={styles.notice}>{t.spotter.latestVideoChoiceFailed}</ErrorMessage> : null}
      <View style={styles.answers}>
        <Button label={t.spotter.screenshotsShow} onPress={() => onAnswer("yes")} loading={saving} style={styles.answer} />
        <Button variant="tertiary" label={t.spotter.screenshotsLater} onPress={() => onAnswer("later")} disabled={saving} style={styles.answer} />
      </View>
    </View>
  );
}

/** La rangée « Vos dernières captures ». `onOpen` ouvre « Entourez la pièce » (la vignette touchée attend sa fin). */
export function LatestScreenshotsStrip({ shots, now, onOpen }: { shots: LatestScreenshot[]; now: number; onOpen: (shot: LatestScreenshot) => Promise<void> }) {
  const [opening, setOpening] = useState<string | null>(null);

  async function open(shot: LatestScreenshot) {
    setOpening(shot.id);
    try {
      await onOpen(shot);
    } finally {
      setOpening(null);
    }
  }

  return (
    <View style={styles.strip}>
      <Text style={styles.stripTitle} accessibilityRole="header">
        {t.spotter.screenshotsTitle}
      </Text>
      {/* La rangée va jusqu'au bord droit de l'écran (croquis) : elle reprend la marge de la page et la rend dedans. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stripScroll} contentContainerStyle={styles.stripRow}>
        {shots.map((shot, index) => {
          const recent = screenshotJustNow(shot, now);
          return (
            <Pressable
              key={shot.id}
              onPress={() => void open(shot)}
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
                  <Text style={styles.badgeLabel}>{t.spotter.screenshotJustNow}</Text>
                </View>
              ) : null}
              {opening === shot.id ? (
                <View style={styles.busy}>
                  <ActivityIndicator color={color.surImage} />
                </View>
              ) : null}
            </Pressable>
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
  strip: { marginTop: space.lg },
  // Le surtitre des groupes (components/settings-rows.tsx) : petites capitales acier.
  stripTitle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: space.sm },
  stripScroll: { marginHorizontal: -space.md },
  stripRow: { paddingHorizontal: space.md, gap: space.sm },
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
