import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { lienDansUnePhrase, lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import type { SpotResult } from "@/api/types";
import { ActionButtons, type Action } from "@/components/spot-launch-views";
import { LinkNotice } from "@/components/link-notice";
import type { Correction, CorrectionContext } from "@/lib/spot-corrections";
import { getDraft } from "@/lib/spot-draft";
import { getSpotVideo } from "@/lib/spot-video";
import { useVideoImport } from "@/lib/use-video-import";
import { lastTriedMoment, prepareMoment, remainingMoments } from "@/lib/video-auto";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows } from "@/components/sheet";

/** Ce qui peut être corrigé sur l'écran Résultat, et comment (lot 4 ter). */
export function useCorrections(result: SpotResult | null, onMessage: (message: string | null) => void) {
  const router = useRouter();
  const draft = getDraft();
  const video = getSpotVideo();
  const remaining = remainingMoments(video);
  const [preparing, setPreparing] = useState(false);
  const { importing, importVideo } = useVideoImport(onMessage);
  const context: CorrectionContext = {
    // Image effacée après la recherche (instantané du lecteur, capture de la recherche d'image d'iOS) : rien à recadrer.
    hasDraft: Boolean(draft?.localImageUri),
    hasVideo: Boolean(video),
    remainingMoments: remaining.length,
    fromLink: Boolean(result?.sourceUrl),
  };

  // Chaque autre moment est un geste de la personne : une identification consentie.
  async function tryAnother() {
    const rank = remaining[0];
    if (!video || rank === undefined) return;
    onMessage(null);
    setPreparing(true);
    try {
      await prepareMoment(video, rank);
      router.replace({ pathname: "/spot/analysis", params: {} });
    } catch {
      onMessage(t.video.frameError);
    } finally {
      setPreparing(false);
    }
  }

  /** Le curseur part du dernier moment essayé ; l'image choisie part seule, sans mots (petit lot). */
  function chooseMyself() {
    const start = lastTriedMoment(video);
    router.push({ pathname: "/spot/video", params: start === null ? {} : { start: String(start) } });
  }

  const actions: Record<Correction, Action> = {
    // Croquis 42 : « Entourer à nouveau » rouvre la même image avec le cercle de la recherche précédente (`again`).
    reframe: { label: t.result.reframe, onPress: () => router.replace({ pathname: "/spot/ciblage", params: { again: "1" } }) },
    try_another: { label: t.videoAuto.tryAnother(remaining.length), onPress: () => void tryAnother(), busy: preparing },
    choose_myself: { label: t.videoAuto.chooseMyself, onPress: chooseMyself },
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

/** Un seul lien discret, qui ouvre les corrections. Retours du build 5 : il est en haut de l'écran Résultat, dans la
 * rangée de « Votre pièce » (l'image montrée à Spotto, dont il parle), à la même place dans les trois tris. `trailing` :
 * à droite de « Votre pièce », texte calé à droite ; il peut rétrécir et passer sur deux lignes (320 points, grand
 * texte), avec le trait de chaque ligne. Sans « Votre pièce » : seul, à gauche. Une vraie boîte de 44 points au moins,
 * sans aucune marge négative. */
export function CorrectionsLink({ onPress, style, trailing = false }: { onPress: () => void; style?: StyleProp<ViewStyle>; trailing?: boolean }) {
  // Lot « soulignés » : passé sur deux lignes, un trait unique sous le bloc aurait la largeur de la plus longue ligne,
  // loin de la dernière : le trait d'iOS suit alors chaque ligne (lienDansUnePhrase, même hauteur de ligne).
  const [twoLines, setTwoLines] = useState(false);
  return (
    <Pressable onPress={onPress} style={[styles.link, trailing ? styles.linkTrailing : null, style]} accessibilityRole="button" testID="corrections-link">
      <Text
        style={[twoLines ? styles.linkLabelWrapped : styles.linkLabel, trailing ? styles.linkLabelTrailing : null]}
        onTextLayout={(event) => setTwoLines(event.nativeEvent.lines.length > 1)}
      >
        {t.result.notRight}
      </Text>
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
  /** En cours (un autre moment se prépare) : la ligne attend, une roue à la place du coût. */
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
  return (
    <Sheet visible={visible} onClose={onClose} onDismiss={onDismiss} style={styles.sheet} title={t.result.notRight}>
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
                // VoiceOver : la solution, sa précision et ce qu'elle coûte, d'un seul tenant.
                accessibilityLabel={[option.label, option.detail, cost].filter(Boolean).join(", ")}
                testID={`mauvais-resultat-${option.key}`}
              />
            );
          })}
        </SheetRows>
      ) : null}
      {children ? <View style={styles.sheetExtra}>{children}</View> : null}
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  notice: { marginTop: space.lg },
  // Dans la rangée de contexte (result.tsx) : boîte de 44 points, texte centré en hauteur, calé à gauche quand il est seul.
  link: { minHeight: 44, alignItems: "flex-start", justifyContent: "center", flexShrink: 1 },
  linkLabel: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: "400" },
  // À droite de « Votre pièce » : calé à droite, sur deux lignes s'il le faut (jamais sous la vignette).
  linkTrailing: { alignItems: "flex-end" },
  linkLabelTrailing: { textAlign: "right" },
  linkLabelWrapped: { ...lienDansUnePhrase, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: "400" },
  // Croquis 42 : les lignes portent leurs 16 pt de marge (SheetRow) ; l'air du bas sous la dernière.
  sheet: { paddingBottom: space.xl },
  sheetExtra: { paddingHorizontal: space.md },
  // Ce que coûte la solution, à droite de la ligne (12 pt, acier, croquis 42).
  cost: { fontSize: font.label, lineHeight: lineHeight.label, color: color.acier },
}));
