import { useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { PRIVACY_LEVELS, type PrivacyLevel } from "@monapp/shared-types";
import { t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { fetchMyLifestylePosts, publishTryonPost, updatePostPrivacy } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { confirmDestructive } from "@/lib/confirm";
import { noteOwnPost } from "@/lib/feed-focus-merge";
import { ACCESSIBILITY_TEXT_SCALE_FROM, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { useToast } from "@/lib/toast-context";
import { POST_CAPTION_MAX, TRYON_PHOTO_RATIO, mayHavePublished, noteConfirmedPost, publishErrorMessage, publishedAlready, rewordedSince, sameImages, tryonPhotoFit, type SentTryonPost, type TryonEntry } from "@/lib/tryon-publish";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { ActionLine, ActionLines } from "@/components/action-line";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { PhotoEdge } from "@/components/photo-edge";
import { PrivateAccountNote } from "@/components/private-account-note";
import { BAR_TEXT_MAX_SCALE, HeaderButton } from "@/components/screen-header";
import { Sheet } from "@/components/sheet";
import { SpotImage } from "@/components/spot-image";
import { Switch } from "@/components/switch";
import { TextField } from "@/components/text-field";
import { AiLine, AiPill, TryonFrame } from "@/components/tryon-photo";
import { couleursInterrupteur } from "@/theme/accent";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Nouvelle publication » d'un essai (croquis « publier », validé par le fondateur le 30 décembre 2026) : l'image, un texte
// prêt, la pièce, la question posée à ceux qui la verront, et qui peut la voir. Une feuille posée sur la cabine : « Annuler »,
// le glissé et le retour rendent le résultat, resté dessous ; un texte changé ne se perd pas sans une question.
// Une liste d'essais : la cabine en publie un, le miroir en donnera plusieurs.
// Jamais deux publications pour un seul geste : le bouton est fermé pendant l'envoi, et après un envoi resté sans réponse,
// « Publier » regarde d'abord si la publication est déjà là (lib/tryon-publish.ts), même après « Annuler ». Elle y est : sa
// visibilité devient celle choisie depuis, avant de dire « Publié » ; un texte changé depuis, lui, ne s'y met plus, et se dit.

export function TryonPublishSheet({
  entries,
  onClose,
  onPublished,
}: {
  /** Les essais à publier ; null : rien. Le même objet d'un rendu à l'autre. */
  entries: TryonEntry[] | null;
  onClose: () => void;
  /** La publication est dans le Fil : son identifiant. */
  onPublished: (postId: string) => void;
}) {
  // Gardés pendant que la feuille redescend ; chaque ouverture repart d'un texte neuf.
  const [opened, setOpened] = useState(entries);
  const [openings, setOpenings] = useState(0);
  if (entries !== null && entries !== opened) {
    setOpened(entries);
    setOpenings(openings + 1);
  }
  // Les envois restés sans réponse, et leurs images : gardés ici, donc d'une ouverture à l'autre. L'image d'un essai ne vit
  // que dans la cabine : rien à retenir au-delà.
  const [unanswered, setUnanswered] = useState<{ entries: TryonEntry[]; sent: SentTryonPost[] } | null>(null);
  if (!opened) return null;
  const sent = unanswered && sameImages(unanswered.entries, opened) ? unanswered.sent : [];
  return (
    <Composer
      key={openings}
      entries={opened}
      visible={entries !== null}
      onClose={onClose}
      onPublished={onPublished}
      unanswered={sent}
      onUnanswered={(last) => setUnanswered({ entries: opened, sent: [...sent, last] })}
    />
  );
}

function Composer({
  entries,
  visible,
  onClose,
  onPublished,
  unanswered,
  onUnanswered,
}: {
  entries: TryonEntry[];
  visible: boolean;
  onClose: () => void;
  onPublished: (postId: string) => void;
  /** Ce qui est parti sans réponse pour ces images : peut-être publié. */
  unanswered: readonly SentTryonPost[];
  onUnanswered: (sent: SentTryonPost) => void;
}) {
  const { publish } = tryonText;
  const { profile } = useAuth();
  const { showToast } = useToast();
  const { width, height, fontScale } = useWindowDimensions();
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const several = entries.length > 1;
  const question = several ? publish.questionWhich : tryonText.opinion.question;
  const [caption, setCaption] = useState<string>(question);
  const [ask, setAsk] = useState(true);
  const [privacy, setPrivacy] = useState<PrivacyLevel>(profile?.defaultPrivacy ?? "followers");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const captionTop = useRef(0);

  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const text = caption.trim();
    let postId: string;
    let reworded = false;
    try {
      const there = unanswered.length > 0 ? publishedAlready(await fetchMyLifestylePosts(), unanswered) : null;
      if (there) {
        if (there.post.privacy !== privacy) await updatePostPrivacy(there.post.id, privacy);
        reworded = rewordedSince(there.sent, { caption: text, ask });
        postId = there.post.id;
      } else {
        postId = await publishNow(text);
      }
    } catch (e) {
      setError(publishErrorMessage(e));
      setBusy(false);
      return;
    }
    // `busy` reste vrai : la feuille descend, son bouton ne publie plus.
    noteConfirmedPost(postId);
    noteOwnPost();
    onPublished(postId);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    showToast(reworded ? publish.firstVersion : t.publish.published);
    onClose();
  }

  /** L'envoi lui-même ; resté sans réponse, il est retenu avant de dire l'échec. */
  async function publishNow(text: string): Promise<string> {
    const at = Date.now();
    try {
      return (await publishTryonPost({ images: entries.map((entry) => entry.image), caption: text, privacy, ask })).id;
    } catch (e) {
      if (mayHavePublished(e)) onUnanswered({ caption: text, ask, images: entries.length, at });
      throw e;
    }
  }

  function leave() {
    if (busy) return;
    if (caption.trim() === "" || caption === question) return onClose();
    confirmDestructive({ title: t.publish.discardTitle, message: publish.discardLine, confirmLabel: t.publish.discard, onConfirm: onClose });
  }

  const title = (
    <View style={styles.nav}>
      <View style={large ? null : styles.navSide}>
        <HeaderButton label={t.publish.cancel} onPress={leave} disabled={busy} testID="annuler-publication-essai" />
      </View>
      <Text style={[styles.navTitle, large ? styles.navTitleLarge : null]} accessibilityRole="header" numberOfLines={large ? 2 : 1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
        {t.publish.title}
      </Text>
      {large ? null : <View style={styles.navSide} />}
    </View>
  );
  const note = <Text style={styles.note}>{publish.kept(several)}</Text>;

  const lines = entries.map(({ piece }, index) => (
    <View key={index} style={[styles.piece, large ? styles.pieceLarge : null]} accessible>
      <SpotImage hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} size="small" fit="cover" ground style={styles.thumb} />
      <View style={large ? null : styles.words}>
        <Text style={styles.text} numberOfLines={large ? 3 : 1} maxFontSizeMultiplier={wordSafeMaxScale(piece.name, font.secondary, contentWidth(width) - (large ? 0 : THUMB_WIDTH + space.cell))}>
          {piece.name}
        </Text>
        <Text style={styles.fact}>{publish.piece(piece.price)}</Text>
      </View>
    </View>
  ));

  return (
    <Sheet
      visible={visible}
      onClose={leave}
      closeViaVisible
      dismissible={!busy}
      avoidKeyboard
      style={styles.sheet}
      testID="feuille-publier-essai"
      footer={
        <View style={styles.foot}>
          {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
          <Button label={t.publish.publish} onPress={send} loading={busy} fullWidth testID="publier-essai" />
          {writing || large ? null : note}
        </View>
      }
    >
      {title}
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        contentContainerStyle={styles.body}
        alwaysBounceVertical={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        pointerEvents={busy ? "none" : "auto"}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        // Le clavier vient de prendre la place : le texte remonte au-dessus de lui.
        onLayout={() => {
          if (writing) scroll.current?.scrollTo({ y: captionTop.current, animated: !reduceMotionNow() });
        }}
      >
        {/* Assez haute pour que « Image générée par IA » y tienne sur une ligne, même dans une fenêtre très basse. */}
        <Pictures entries={entries} width={Math.min(width, size.contentMaxWidth) - 2 * space.page} tallest={Math.max(210, Math.min(300, height * 0.36))} />
        <View
          onLayout={(event) => {
            captionTop.current = event.nativeEvent.layout.y;
          }}
        >
          <TextField
            label={t.publish.captionPlaceholder}
            value={caption}
            onChangeText={setCaption}
            onFocus={() => setWriting(true)}
            onBlur={() => setWriting(false)}
            multiline
            bare
            // Le site part de deux lignes : une seule, comme sur « Nouvelle publication ».
            {...(Platform.OS === "web" ? { rows: 1 } : null)}
            maxLength={POST_CAPTION_MAX}
            autoCapitalize="sentences"
            textContentType="none"
            autoComplete="off"
          />
        </View>
        {/* Plusieurs pièces : la question et « Qui peut voir » passent avant elles, pour ne jamais se cacher sous « Publier ». */}
        {several ? null : lines}
        <View style={styles.ask}>
          <Text style={[styles.text, styles.words]}>{several ? publish.askWhich : publish.ask}</Text>
          <Switch value={ask} onValueChange={setAsk} accessibilityLabel={several ? publish.askWhich : publish.ask} {...couleursInterrupteur(ask)} testID="demander-avis" />
        </View>
        <View style={styles.visibility}>
          <ActionLines>
            <ActionLine
              label={t.publish.visibility}
              value={t.vaultLabels.privacy[privacy]}
              menu={{ title: t.publish.visibility, actions: PRIVACY_LEVELS.map((level) => ({ key: level, label: t.vaultLabels.privacy[level], checked: level === privacy, onPress: () => setPrivacy(level) })) }}
              testID="visibilite-essai"
            />
          </ActionLines>
        </View>
        <PrivateAccountNote />
        {several ? lines : null}
        {large ? note : null}
      </ScrollView>
    </Sheet>
  );
}

/** Les images, dans le cadre qu'elles auront dans le Fil (components/tryon-photo.tsx). Elles ne sont pas publiées : en
 * mémoire seulement, aucune copie sur le disque. */
function Pictures({ entries, width, tallest }: { entries: TryonEntry[]; width: number; tallest: number }) {
  const several = entries.length > 1;
  const [fit, setFit] = useState<"contain" | "cover">(several ? "cover" : "contain");
  const tile = (width - GAP * (entries.length - 1)) / entries.length;
  const frame = several ? { width: tile, height: Math.min(tallest, tile * 2) } : { width: tallest * TRYON_PHOTO_RATIO, height: tallest };
  return (
    <View style={styles.pictures} accessible accessibilityRole="image" accessibilityLabel={several ? tryonText.post.sideBySide(entries.map(({ piece }) => piece.name).join(", ")) : tryonText.message.imageLabel}>
      <View style={styles.row}>
        {entries.map(({ image }, index) => (
          <View key={index}>
            <TryonFrame style={[frame, several ? styles.tile : styles.single]}>
              <Image source={{ uri: image }} style={StyleSheet.absoluteFill} contentFit={fit} contentPosition="top" cachePolicy="memory" onLoad={several ? undefined : ({ source }) => setFit(tryonPhotoFit(source))} />
            </TryonFrame>
            {several ? null : <AiPill />}
            <PhotoEdge corner={several ? radius.vignette : radius.photo} />
          </View>
        ))}
      </View>
      {several ? <AiLine /> : null}
    </View>
  );
}

const GAP = 6;
const THUMB_WIDTH = 44;

const styles = themedStyles(() => ({
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  // Les deux côtés de la même largeur : le titre tombe au milieu, comme sur « Nouvelle publication ».
  nav: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.cell },
  navSide: { flex: 1, alignItems: "flex-start" },
  navTitle: { flexShrink: 1, fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre, textAlign: "center" },
  navTitleLarge: { flex: 1, marginRight: space.sm },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: space.page, paddingTop: space.xs, paddingBottom: space.sm },
  pictures: { alignItems: "center" },
  row: { flexDirection: "row", gap: GAP },
  single: { borderRadius: radius.photo, borderCurve: "continuous" },
  tile: { borderRadius: radius.vignette, borderCurve: "continuous" },
  piece: { flexDirection: "row", alignItems: "center", gap: space.cell, minHeight: 60, paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
  // Aux très grandes tailles de texte : la photo au-dessus des mots, comme sur la ligne d'une pièce du Fil.
  pieceLarge: { flexDirection: "column", alignItems: "flex-start", gap: space.xs, paddingVertical: space.sm },
  thumb: { width: THUMB_WIDTH, height: 52, borderRadius: radius.vignette, borderCurve: "continuous", overflow: "hidden" },
  words: { flex: 1, minWidth: 0 },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  fact: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  ask: { flexDirection: "row", alignItems: "center", gap: space.cell, minHeight: size.settingsRow, paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
  visibility: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
  foot: { gap: space.cell },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
}));
