import { type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useNavigation, useRouter } from "expo-router";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import type { SpotResult } from "@/api/types";
import { ActionButtons, type Action } from "@/components/spot-launch-views";
import { LinkNotice } from "@/components/link-notice";
import type { Correction, CorrectionContext } from "@/lib/spot-corrections";
import { getDraft } from "@/lib/spot-draft";
import { getSpotVideo } from "@/lib/spot-video";
import { textWidthEm } from "@/lib/letter-widths";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { returnToVideo, routeBelow, videoStepBelow } from "@/lib/spot-navigation";
import { useVideoImport } from "@/lib/use-video-import";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows } from "@/components/sheet";

/** Ce qui peut être corrigé sur l'écran Résultat, et comment (lot 4 ter). */
export function useCorrections(result: SpotResult | null, onMessage: (message: string | null) => void) {
  const router = useRouter();
  const navigation = useNavigation();
  const draft = getDraft();
  const video = getSpotVideo();
  const { importing, importVideo } = useVideoImport(onMessage);
  const context: CorrectionContext = {
    // Image effacée après la recherche (instantané du lecteur, capture de la recherche d'image d'iOS) : rien à recadrer.
    hasDraft: Boolean(draft?.localImageUri),
    hasVideo: Boolean(video),
    fromLink: Boolean(result?.sourceUrl),
  };

  /** Un autre moment de la même vidéo, choisi au curseur, puis entouré (décision du fondateur du 16 décembre 2026, au
   * soir : plus de moments proposés par l'IA ; le membre choisit toujours lui-même). Retours du fondateur sur le build 11
   * (16 décembre 2026, points 17 et 19 : « un vrai retour à l'étape précédente ») : le choix du moment resté dessous dans
   * la pile, au même moment, plutôt qu'un second par-dessus les résultats ; sinon (pile perdue), il s'ouvre. */
  function chooseMyself() {
    const below = videoStepBelow(navigation.getState());
    if (below?.step === "spot/video") return returnToVideo(router, below);
    router.push({ pathname: "/spot/video", params: {} });
  }

  /** Croquis 42 : « Entourer à nouveau » rouvre la même image avec le cercle de la recherche précédente (`again`).
   * Points 17 et 19 : l'écran où l'on a entouré est juste dessous (photo, image d'une vidéo) : on y revient, tel quel, le
   * cercle toujours là ; plus un second écran identique par-dessus, que « ‹ » ramenait au premier. */
  function reframe() {
    const below = routeBelow(navigation.getState());
    if (below === "spot/ciblage" || below === "spot/lancer") return router.back();
    router.replace({ pathname: "/spot/ciblage", params: { again: "1" } });
  }

  const actions: Record<Correction, Action> = {
    reframe: { label: t.result.reframe, onPress: reframe },
    choose_myself: { label: t.targeting.anotherMoment, onPress: chooseMyself },
    retry: { label: t.result.retry, onPress: () => router.replace({ pathname: "/spot/analysis", params: {} }) },
    add_video: { label: t.linkNotice.addVideo, onPress: () => void importVideo(), busy: importing },
  };
  return { context, actions, addVideo: () => void importVideo(), importing };
}

/** Corrections : la plus utile en bouton principal ; une ancienne recherche
 * par lien explique plutôt comment ajouter la vidéo. */
export function CorrectionButtons({ list, actions, onAddVideo, importing }: { list: Correction[]; actions: Record<Correction, Action>; onAddVideo: () => void; importing: boolean }) {
  if (list.length === 1 && list[0] === "add_video") return <LinkNotice style={styles.notice} onAddVideo={onAddVideo} busy={importing} />;
  const [first, ...rest] = list.map((correction) => actions[correction]);
  return <ActionButtons primary={first} secondary={rest} />;
}

/** Un seul lien discret, qui ouvre les corrections : sous la photo du Résultat (version 6), en texte seul, 44 points sous
 * le doigt ; il passe à la ligne au grand texte. `tight` (sous la moitié droite de la paire, à la suite des points) : en
 * plus court, sans hauteur ajoutée, les 44 points débordent autour. `short` : en plus court seulement (texte agrandi,
 * lib/seen-pair.ts, lineNotes). VoiceOver lit toujours la question entière. */
export function CorrectionsLink({ onPress, tight = false, short = tight }: { onPress: () => void; tight?: boolean; short?: boolean }) {
  return (
    <Pressable onPress={onPress} hitSlop={tight ? TIGHT_SLOP : undefined} style={withPressed(tight ? styles.linkTight : styles.link)} accessibilityRole="button" accessibilityLabel={t.result.notRight} testID="corrections-link">
      <Text style={[styles.linkLabel, tight ? styles.linkLabelTight : null]}>{short ? t.result.notRightShort : t.result.notRight}</Text>
    </Pressable>
  );
}

/** Une solution de la feuille « Ce n'est pas la bonne pièce ? » (croquis 42) : son libellé, sa précision, ce qu'elle
 * coûte (« Gratuit », « 1 recherche ») et son geste. */
export interface CorrectionsSheetOption {
  key: string;
  label: string;
  detail?: string;
  cost: "free" | "search";
  onPress: () => void;
  /** En cours (la vidéo s'ouvre, par exemple) : la ligne attend, une roue à la place du coût. */
  busy?: boolean;
}

/** La feuille « Ce n'est pas la bonne pièce ? ». `options` : les solutions, déjà rangées de la moins chère à la plus
 * chère (lib/spot-corrections.ts, successSheetActions). `children` : ce qui ne tient pas en une ligne (ancienne
 * recherche par lien : comment ajouter la vidéo). `onDismiss` : la feuille a fini de se fermer (sur le site, le lien qui
 * l'a ouverte vient de reprendre le focus, ce qui fait remonter la page jusqu'à lui). */
export function CorrectionsSheet({
  visible,
  onClose,
  onDismiss,
  options,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  options: readonly CorrectionsSheetOption[];
  children?: ReactNode;
}) {
  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer ; `onDismiss` arrive toujours quand elle a fini de partir.
  // Charte d'homogénéité (croquis 27 « La feuille type », validé le 16 décembre 2026) : le titre passé à la feuille
  // commune (centré, 17 pt demi-gras, un en-tête pour VoiceOver).
  // Croquis 42 « Mauvais résultat : un seul endroit » (validé par le fondateur le 16 décembre 2026) : plus de phrases
  // d'introduction ni de boutons empilés : les lignes communes de la feuille (SheetRow), le libellé et sa précision à
  // gauche, ce que coûte la solution à droite ; VoiceOver lit les trois d'un seul tenant.
  // Très grand texte : le coût passe sous le libellé, sur toutes les lignes, dès qu'un mot serait coupé à côté de lui.
  const { width, fontScale } = useWindowDimensions();
  const costBelow = options.some(({ label, cost }) => {
    const beside = textWidthEm(cost === "free" ? t.result.notRightFree : t.result.notRightOneSearch) * font.caption * fontScale;
    return wordSafeMaxScale(label, font.button, Math.max(1, contentWidth(width) - space.cell - beside)) < fontScale;
  });
  return (
    <Sheet visible={visible} onClose={onClose} onDismiss={onDismiss} style={styles.sheet} title={t.result.notRight}>
      {/* Version 6 : au très grand texte, les lignes défilent sous le titre. Quand tout tient, glisser vers le bas ferme
          toujours la feuille (pas de rebond). */}
      <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetContent} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {options.length > 0 ? (
          <SheetRows>
            {options.map((option) => {
              const cost = option.cost === "free" ? t.result.notRightFree : t.result.notRightOneSearch;
              return (
                <SheetRow
                  key={option.key}
                  label={option.label}
                  detail={option.detail}
                  onPress={option.onPress}
                  disabled={option.busy}
                  trailing={option.busy ? <ActivityIndicator color={color.acier} /> : <Text style={styles.cost}>{cost}</Text>}
                  trailingBelow={costBelow}
                  // VoiceOver : la solution, sa précision et ce qu'elle coûte, d'un seul tenant.
                  accessibilityLabel={[option.label, option.detail, cost].filter(Boolean).join(", ")}
                  testID={`mauvais-resultat-${option.key}`}
                />
              );
            })}
          </SheetRows>
        ) : null}
        {children ? <View style={styles.sheetExtra}>{children}</View> : null}
      </ScrollView>
    </Sheet>
  );
}

/** Une ligne de 13 : 44 points sous le doigt, qui débordent sur le bas de la photo et dessous. */
const TIGHT_SLOP = { top: (size.touchTarget - lineHeight.caption) / 2, bottom: (size.touchTarget - lineHeight.caption) / 2 };

const styles = themedStyles(() => ({
  notice: { marginTop: space.lg },
  link: { minHeight: size.touchTarget, justifyContent: "center", flexShrink: 1 },
  linkTight: { justifyContent: "center", flexShrink: 1 },
  linkLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: "600", color: color.encre },
  linkLabelTight: { textAlign: "right" },
  // Croquis 42 : les lignes portent leurs 20 pt de marge (SheetRow) ; l'air du bas sous la dernière. Comme les feuilles
  // de texte, jamais plus de 85 % de la hauteur.
  sheet: { maxHeight: "85%" },
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  sheetContent: { paddingBottom: space.xl },
  sheetExtra: { paddingHorizontal: space.page },
  // Ce que coûte la solution, à droite de la ligne (13 pt, acier, croquis 42).
  cost: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
