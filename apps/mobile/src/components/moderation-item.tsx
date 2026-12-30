import { useState } from "react";
import { Text, View } from "react-native";
import type {
  ModerationAuthor,
  ModerationCollectionItem,
  ModerationItem,
  ModerationLogEntry,
  ModerationPreview,
  ModerationStatus,
  ProfilePart,
  ReportReason,
} from "@monapp/shared-types";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formatLongDate, timeAgo } from "@/lib/format";
import { useNow } from "@/lib/use-clock";
import { applyModerationDecision, removeCopiedImage, removeProfilePart, undoModerationDecision } from "@/lib/api";
import { loadErrorMessage } from "@/lib/load-error";
import {
  collectionPreviewView,
  hideRestoreLabels,
  moderationActionLabel,
  moderationReasonLabel,
  mostReportedReason,
  profileRemovalActions,
  reasonsSummary,
} from "@/lib/moderation-labels";
import { useToast } from "@/lib/toast-context";
import { ErrorMessage } from "@/components/error-message";
import { ImageUnavailable } from "@/components/image-unavailable";
import { FadeInImage } from "@/components/fade-in-image";
import { Button } from "@/components/button";
import { BlockText, DecisionPanel, RemoveImagePanel, type DecisionKind } from "@/components/moderation-decision";
import { SettingsRow } from "@/components/settings-rows";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { TryonMessageImage } from "@/components/tryon-message-image";
import { fitFrame } from "@/lib/tryon-cabin";

// Un contenu signalé, vu par un administrateur (lot 5) : les signalements
// regroupés (jamais qui les a faits), l'aperçu du contenu, les décisions
// possibles et leur historique (qui, quoi, quand, motif). Lot modération des
// collections : une collection montre son nom, son auteur et ses dernières
// envies (titre et copie de l'image), chacune avec « Retirer l'image ».
// Lot « conformité Apple » (migration 0037) : un profil signalé propose
// « Retirer la bio » et « Retirer la photo de profil », si le serveur les
// annonce (lib/moderation-labels.ts, profileRemovalActions).
// Version 6 : un bloc blanc par signalement (sans filet autour) : ce qui est signalé et combien de fois, le contenu, les
// motifs, les décisions déjà prises, puis les décisions possibles, une ligne chacune comme dans les Réglages (en rouge
// celles qui retirent ou suspendent) ; les images, l'image commune (fond neutre, fondu, R27).

// Point 70 (le temps écoulé figé tant que l'écran reste affiché) : l'heure de l'affichage est passée (useNow, comme le
// Fil), jamais relue ici, où le compilateur React gardait le texte du premier affichage. Point 74 : c'est l'heure de
// l'horloge commune (lib/use-clock.ts), qui prévient l'écran quand elle change.
const ago = (iso: string, now: number) => timeAgo(iso, getActiveLocale(), now);

/** Côté des vignettes : une publication ou une pièce, l'envie d'une collection. */
const POST_IMAGE = 72;
const ITEM_IMAGE = 56;
/** La largeur d'une image d'essai : elle se juge en entier. */
const TRYON_IMAGE = 200;

/** Une décision : une ligne du bloc, en rouge pour ce qui retire ou suspend. */
function ActionButton({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled: boolean; danger?: boolean }) {
  return <SettingsRow title={label} onPress={onPress} sign="none" destructive={danger} busy={disabled} />;
}

function AuthorLine({ author }: { author: ModerationAuthor }) {
  return (
    <View style={styles.authorRow}>
      <Avatar uri={author.avatarUrl} userId={author.id} displayName={author.displayName} username={author.username} size={28} />
      <BlockText style={styles.authorName}>{author.displayName}</BlockText>
      <BlockText style={styles.meta}>@{author.username}</BlockText>
    </View>
  );
}

function Badges({ hidden, autoHidden, suspended, imageRemoved }: { hidden: boolean; autoHidden: boolean; suspended: boolean; imageRemoved: boolean }) {
  const labels = [
    hidden ? (autoHidden ? t.accountSafety.autoHidden : t.moderationQueue.hidden) : null,
    imageRemoved ? t.moderationQueue.imageRemoved : null,
    suspended ? t.moderationQueue.suspended : null,
  ].filter((label): label is string => label !== null);
  return labels.length > 0 ? (
    <View>
      {labels.map((label) => (
        <BlockText key={label} style={styles.badge}>
          {label}
        </BlockText>
      ))}
    </View>
  ) : null;
}

/** Vignette du contenu ; « Image indisponible » si la modération l'a retirée (lot 5, partie B). */
function PreviewImage({ uri, removed, label }: { uri: string | null; removed: boolean; label: string }) {
  if (uri) return <FadeInImage source={{ uri }} style={styles.postImage} label={label} />;
  if (!removed) return null;
  return (
    <View style={styles.postImage}>
      <ImageUnavailable variant="thumb" ground="block" />
    </View>
  );
}

/** Lot modération des collections : les dernières envies d'une collection
 * signalée, comme les amis les voient (titre, copie de l'image). */
function CollectionExtract({
  preview,
  busy,
  onRemoveImage,
}: {
  preview: Extract<ModerationPreview, { kind: "collection" }>;
  busy: boolean;
  onRemoveImage: (item: ModerationCollectionItem) => void;
}) {
  const view = collectionPreviewView(preview);
  return (
    <View style={styles.extract} testID="apercu-collection">
      <BlockText style={styles.collectionName}>{view.name}</BlockText>
      <BlockText style={styles.meta}>{view.visibility}</BlockText>
      <BlockText style={styles.sectionLabel}>{view.itemsTitle}</BlockText>
      {view.items.map((entry, index) => (
        <View key={entry.id} style={styles.collectionItem}>
          {entry.imageUrl ? (
            <FadeInImage source={{ uri: entry.imageUrl }} corner="vignette" style={styles.itemImage} label={entry.title} />
          ) : (
            <View style={styles.itemImage}>
              <ImageUnavailable variant="thumb" ground="block" />
            </View>
          )}
          <View style={styles.postText}>
            <BlockText style={styles.body} numberOfLines={2} beside={ITEM_IMAGE + space.cell}>
              {entry.title}
            </BlockText>
            {entry.removedLabel ? <BlockText style={styles.badge} beside={ITEM_IMAGE + space.cell}>{entry.removedLabel}</BlockText> : null}
            {entry.removeLabel ? (
              <Button
                variant="destructive"
                size="compact"
                label={t.moderationQueue.removeImage}
                accessibilityLabel={entry.removeLabel}
                onPress={() => onRemoveImage(preview.items[index]!)}
                disabled={busy}
                style={styles.itemAction}
              />
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function ItemPreview({
  preview,
  autoHidden,
  busy,
  onRemoveItemImage,
}: {
  preview: ModerationPreview;
  autoHidden: boolean;
  busy: boolean;
  onRemoveItemImage: (item: ModerationCollectionItem) => void;
}) {
  if (preview.kind === "missing") return <BlockText style={styles.missing}>{t.moderationQueue.missing}</BlockText>;
  // La seule photo d'une publication est à côté de son texte ; à plusieurs, elles sont dessous.
  const beside = preview.kind === "post" && !(preview.images && preview.images.length > 1) ? POST_IMAGE + space.cell : 0;
  return (
    <View style={styles.preview}>
      <AuthorLine author={preview.author} />
      {preview.kind === "post" ? (
        <>
          <View style={styles.postRow}>
            {/* Plusieurs photos : toutes dans la rangée dessous, la première comprise. */}
            {preview.images && preview.images.length > 1 ? null : (
              <PreviewImage uri={preview.imageUrl} removed={preview.imageRemoved} label={t.post.photoBy(preview.author.displayName)} />
            )}
            <View style={styles.postText}>
              {preview.caption ? <BlockText style={styles.body} beside={beside}>{preview.caption}</BlockText> : null}
              <BlockText style={styles.meta} beside={beside}>{t.vaultLabels.privacy[preview.privacy]}</BlockText>
            </View>
          </View>
          {/* Plusieurs photos (migration 0047) : toutes, la photo en cause peut être la troisième. */}
          {preview.images && preview.images.length > 1 ? (
            <View style={styles.morePhotos}>
              {preview.images.map((uri, index) => (
                <FadeInImage key={`${index}-${uri}`} source={{ uri }} style={styles.postImage} label={t.carousel.position(index + 1, preview.images!.length)} />
              ))}
            </View>
          ) : null}
        </>
      ) : preview.kind === "piece" ? (
        <View style={styles.postRow}>
          <PreviewImage uri={preview.imageUrl} removed={preview.imageRemoved} label={preview.title} />
          <View style={styles.postText}>
            <BlockText style={styles.body} beside={POST_IMAGE + space.cell}>{preview.title}</BlockText>
            <BlockText style={styles.meta}>{t.moderationQueue.target.piece}</BlockText>
          </View>
        </View>
      ) : preview.kind === "comment" ? (
        <BlockText style={styles.body}>{t.common.quoted(preview.body)}</BlockText>
      ) : preview.kind === "message" ? (
        <MessageExtract preview={preview} />
      ) : preview.kind === "collection" ? (
        <CollectionExtract preview={preview} busy={busy} onRemoveImage={onRemoveItemImage} />
      ) : preview.bio || preview.linkUrl ? (
        <>
          {preview.bio ? <BlockText style={styles.body}>{preview.bio}</BlockText> : null}
          {/* Lien en bio (migration 0049) : en texte, jamais un lien qui s'ouvre. « Retirer la bio » le
              retire aussi ; sans bio, le bouton s'appelle « Retirer le lien » (profileRemovalActions). */}
          {preview.linkUrl ? (
            <View style={styles.profileLink} testID="lien-du-profil-signale">
              <BlockText style={styles.meta}>{t.profilePins.moderationLink}</BlockText>
              <BlockText style={styles.body} selectable>
                {preview.linkUrl}
              </BlockText>
            </View>
          ) : null}
        </>
      ) : null}
      <Badges
        hidden={preview.kind !== "user" && preview.hidden}
        autoHidden={autoHidden}
        suspended={preview.author.suspended}
        imageRemoved={(preview.kind === "post" || preview.kind === "piece") && preview.imageRemoved}
      />
    </View>
  );
}

/** Lot messages : le message signalé et quelques messages autour, jamais toute la conversation. */
function MessageExtract({ preview }: { preview: Extract<ModerationPreview, { kind: "message" }> }) {
  const now = useNow();
  return (
    <View style={styles.extract}>
      <BlockText style={styles.sectionLabel}>{t.moderationQueue.messageContext}</BlockText>
      {preview.context.map((entry, index) => (
        <View key={`${entry.createdAt}-${index}`} style={styles.extractEntry}>
          {entry.reported || entry.hidden ? (
            <BlockText style={styles.badge}>
              {[entry.reported ? t.moderationQueue.messageReported : null, entry.hidden ? t.moderationQueue.hidden : null].filter((part): part is string => part !== null).join(", ")}
            </BlockText>
          ) : null}
          <BlockText style={styles.meta}>
            <Text style={entry.reported ? styles.extractReportedAuthor : styles.extractAuthor}>@{entry.authorUsername}</Text>, {ago(entry.createdAt, now)}
          </BlockText>
          {entry.text ? <BlockText style={entry.reported ? styles.body : styles.extractAround}>{t.common.quoted(entry.text)}</BlockText> : null}
          {/* « Avis » : l'image d'essai que porte le message signalé, telle que son destinataire l'a reçue. */}
          {entry.reported && preview.tryonImage ? (
            <TryonMessageImage messageId={preview.tryonImage.messageId} {...fitFrame(preview.tryonImage, { width: TRYON_IMAGE, height: TRYON_IMAGE * 2 })} moderation />
          ) : null}
          {entry.wishTitle ? <BlockText style={styles.meta}>{t.moderationQueue.messageWish(entry.wishTitle)}</BlockText> : null}
          {/* Lot « messages, plus de confort » : une publication envoyée n'est jamais décrite ici ;
              un message supprimé par son auteur le dit. Le message signalé garde son contenu s'il
              avait été signalé avant d'être supprimé ; les messages autour ne le montrent jamais. */}
          {entry.sharedPost ? <BlockText style={styles.meta}>{t.messageActions.previewPost}</BlockText> : null}
          {entry.deleted ? (
            <BlockText style={styles.meta}>
              {entry.reported && preview.deletedAt ? t.messageActions.deletedByAuthorOn(formatLongDate(preview.deletedAt, getActiveLocale())) : t.messageActions.deleted}
            </BlockText>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function ReportDetails({ item }: { item: ModerationItem }) {
  return (
    <View style={styles.section}>
      <BlockText style={styles.sectionLabel}>{t.moderationQueue.reasons}</BlockText>
      {/* Version 6 : des virgules, jamais de point médian. */}
      <BlockText style={styles.body}>{reasonsSummary(item.reasons).replaceAll(" · ", ", ")}</BlockText>
      {item.notes.length > 0 ? (
        <>
          <BlockText style={[styles.sectionLabel, styles.spaced]}>{t.moderationQueue.notes}</BlockText>
          {item.notes.map((note, index) => (
            <BlockText key={index} style={styles.note}>
              {t.common.quoted(note)}
            </BlockText>
          ))}
        </>
      ) : null}
    </View>
  );
}

/** Sous la décision : comment, pourquoi, par qui, quand. */
function historyLine(entry: ModerationLogEntry, now: number): string {
  const line = [
    // Chantier 3 : masquage automatique, après plusieurs signalements.
    entry.automatic ? t.accountSafety.automatic : null,
    entry.reason ? moderationReasonLabel(entry.reason) : null,
    entry.adminUsername ? t.moderationQueue.by(entry.adminUsername) : null,
    ago(entry.createdAt, now),
  ]
    .filter((part): part is string => part !== null)
    .join(", ");
  return line.charAt(0).toLocaleUpperCase(getActiveLocale()) + line.slice(1);
}

function ItemHistory({ history }: { history: ModerationLogEntry[] }) {
  const now = useNow();
  if (history.length === 0) return null;
  return (
    <View style={styles.section}>
      <BlockText style={styles.sectionLabel}>{t.moderationQueue.history}</BlockText>
      {history.map((entry, index) => (
        <View key={entry.id} style={index > 0 ? styles.historyNext : null}>
          <BlockText style={styles.body}>{moderationActionLabel(entry.action)}</BlockText>
          <BlockText style={styles.meta}>{historyLine(entry, now)}</BlockText>
          {entry.note ? <BlockText style={styles.note}>{t.common.quoted(entry.note)}</BlockText> : null}
        </View>
      ))}
    </View>
  );
}

function useDecisions(item: ModerationItem, onChanged: () => void) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** `task` rend vrai quand une photo n'a pas encore bougé : `pending` le dit à la place de `success`. */
  async function run(task: () => Promise<boolean>, success: string, pending: string = t.moderationQueue.photoStillPublic): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const photoPending = await task();
      showToast(photoPending ? pending : success);
      onChanged();
      return true;
    } catch (e) {
      setError(loadErrorMessage(e, t.moderationQueue.saveError));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const decide = (action: "dismiss" | DecisionKind, reason?: ReportReason, note?: string) =>
    run(
      () => applyModerationDecision({ targetType: item.targetType, targetId: item.targetId, action, ...(reason ? { reason } : {}), ...(note ? { note } : {}) }),
      t.moderationQueue.saved,
      action === "dismiss" ? t.moderationQueue.photoComingBack : undefined
    );
  const undo = (actionId: string, kind: DecisionKind) => run(() => undoModerationDecision(actionId, kind), t.moderationQueue.undone, t.moderationQueue.photoComingBack);
  // Lot 5, partie B : seulement pour une copie faite par Spotto (item.canRemoveImage) ;
  // une collection : la copie d'une de ses envies (`itemId`).
  const removeImage = async (note: string, itemId?: string) => {
    const targetType = item.targetType;
    const extra = note ? { note } : {};
    if (targetType === "collection") {
      if (!itemId) return false;
      return run(() => removeCopiedImage({ targetType, targetId: item.targetId, itemId, ...extra }), t.moderationQueue.imageRemovedSaved);
    }
    if (targetType !== "post" && targetType !== "piece") return false;
    return run(() => removeCopiedImage({ targetType, targetId: item.targetId, ...extra }), t.moderationQueue.imageRemovedSaved);
  };
  // Lot « conformité Apple » : la bio ou la photo du profil signalé (motif obligatoire).
  const removePart = (part: ProfilePart, reason: ReportReason, note: string, saved: string) =>
    run(() => removeProfilePart({ userId: item.targetId, part, reason, ...(note ? { note } : {}) }), saved);
  return { busy, error, decide, undo, removeImage, removePart };
}

function ItemDecisions({
  item,
  status,
  decisions,
  itemToClear,
  onItemPanelClose,
}: {
  item: ModerationItem;
  status: ModerationStatus;
  decisions: ReturnType<typeof useDecisions>;
  /** Lot modération des collections : l'envie dont on retire la copie de l'image. */
  itemToClear: ModerationCollectionItem | null;
  onItemPanelClose: () => void;
}) {
  const [panel, setPanel] = useState<DecisionKind | "remove_image" | null>(null);
  const [partToRemove, setPartToRemove] = useState<ProfilePart | null>(null);
  const { busy, error, decide, undo, removeImage, removePart } = decisions;
  const removals = profileRemovalActions(item);
  const removal = removals.find((entry) => entry.part === partToRemove) ?? null;
  const { preview, activeHideActionId, activeSuspendActionId } = item;
  // Chantier 3 : masqué automatiquement, signalements encore à traiter.
  // « Masquer » confirme le masquage, « Classer sans suite » le lève (le
  // serveur rétablit le contenu) : « Rétablir » ferait doublon.
  const pendingAutoHide = status === "open" && item.activeHideAutomatic && activeHideActionId !== null;
  const content = preview.kind !== "user" && preview.kind !== "missing" ? preview : null;
  const { hide: hideLabel, restore: restoreLabel } = hideRestoreLabels(content?.kind ?? "comment");
  const errorView = error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null;

  if (itemToClear) {
    return (
      <>
        <RemoveImagePanel
          warning={t.moderationQueue.removeItemImageWarning}
          subject={itemToClear.title}
          busy={busy}
          onCancel={onItemPanelClose}
          onConfirm={(note) => void removeImage(note, itemToClear.id).then((done) => done && onItemPanelClose())}
        />
        {errorView}
      </>
    );
  }

  if (removal) {
    return (
      <>
        <DecisionPanel
          kind="hide"
          removal={{ warning: removal.warning, label: removal.label }}
          initialReason={mostReportedReason(item.reasons)}
          busy={busy}
          onCancel={() => setPartToRemove(null)}
          onConfirm={(reason, note) => void removePart(removal.part, reason, note, removal.saved).then((done) => done && setPartToRemove(null))}
        />
        {errorView}
      </>
    );
  }

  if (panel === "remove_image") {
    return (
      <>
        <RemoveImagePanel busy={busy} onCancel={() => setPanel(null)} onConfirm={(note) => void removeImage(note).then((done) => done && setPanel(null))} />
        {errorView}
      </>
    );
  }
  if (panel) {
    return (
      <>
        <DecisionPanel
          kind={panel}
          initialReason={mostReportedReason(item.reasons)}
          busy={busy}
          onCancel={() => setPanel(null)}
          onConfirm={(reason, note) => void decide(panel, reason, note).then((done) => done && setPanel(null))}
        />
        {errorView}
      </>
    );
  }
  return (
    <View>
      {pendingAutoHide ? <BlockText style={[styles.meta, styles.hint]}>{t.accountSafety.autoHiddenHint}</BlockText> : null}
      {status === "open" ? (
        <ActionButton label={pendingAutoHide ? t.accountSafety.dismissAndRestore : t.moderationQueue.dismiss} onPress={() => void decide("dismiss")} disabled={busy} />
      ) : null}
      {content && !content.hidden ? (
        <ActionButton label={hideLabel} onPress={() => setPanel("hide")} disabled={busy} />
      ) : null}
      {pendingAutoHide ? <ActionButton label={t.accountSafety.confirmAutoHide} onPress={() => setPanel("hide")} disabled={busy} /> : null}
      {item.canRemoveImage ? <ActionButton label={t.moderationQueue.removeImage} onPress={() => setPanel("remove_image")} disabled={busy} danger /> : null}
      {removals.map((entry) => (
        <ActionButton key={entry.part} label={entry.label} onPress={() => setPartToRemove(entry.part)} disabled={busy} danger />
      ))}
      {preview.kind !== "missing" && !preview.author.suspended ? (
        <ActionButton label={t.moderationQueue.suspend} onPress={() => setPanel("suspend")} disabled={busy} danger />
      ) : null}
      {activeHideActionId && content && !pendingAutoHide ? (
        <ActionButton
          label={restoreLabel}
          onPress={() => void undo(activeHideActionId, "hide")}
          disabled={busy}
        />
      ) : null}
      {activeSuspendActionId ? <ActionButton label={t.moderationQueue.unsuspend} onPress={() => void undo(activeSuspendActionId, "suspend")} disabled={busy} /> : null}
      {errorView}
    </View>
  );
}

export function ModerationItemCard({ item, status, onChanged }: { item: ModerationItem; status: ModerationStatus; onChanged: () => void }) {
  const decisions = useDecisions(item, onChanged);
  const [itemToClear, setItemToClear] = useState<ModerationCollectionItem | null>(null);
  const now = useNow();
  return (
    <View style={styles.card} testID={`moderation-${item.targetType}-${item.targetId}`}>
      <View style={styles.content}>
        <BlockText style={styles.title}>{t.moderationQueue.target[item.targetType]}</BlockText>
        <BlockText style={styles.meta}>{t.moderationQueue.reports(item.reportCount, ago(item.lastReportedAt, now))}</BlockText>
        <ItemPreview preview={item.preview} autoHidden={item.activeHideAutomatic} busy={decisions.busy} onRemoveItemImage={setItemToClear} />
        <ReportDetails item={item} />
        <ItemHistory history={item.history} />
      </View>
      <ItemDecisions item={item} status={status} decisions={decisions} itemToClear={itemToClear} onItemPanelClose={() => setItemToClear(null)} />
    </View>
  );
}

const styles = themedStyles(() => ({
  card: { backgroundColor: color.surface, borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden", marginBottom: space.md },
  content: { padding: space.md },
  title: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
  meta: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  preview: { marginTop: space.md, gap: space.sm },
  authorRow: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  authorName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  postRow: { flexDirection: "row", gap: space.cell },
  morePhotos: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  postImage: { width: POST_IMAGE, height: POST_IMAGE, borderRadius: radius.tileSmall, borderCurve: "continuous", backgroundColor: color.poseBloc, overflow: "hidden" },
  postText: { flex: 1, gap: space.xs },
  body: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  profileLink: { marginTop: space.xs },
  badge: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.danger },
  missing: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.md },
  section: { marginTop: space.md },
  sectionLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.xs },
  spaced: { marginTop: space.cell },
  note: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  historyNext: { marginTop: space.sm },
  extract: { gap: space.cell },
  extractEntry: { gap: 2 },
  // Le message signalé seul est à l'encre, sous son étiquette rouge ; ceux d'autour restent gris. Ni cadre, ni trait.
  extractAuthor: { fontWeight: weight.semibold },
  extractReportedAuthor: { fontWeight: weight.semibold, color: color.encre },
  extractAround: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary },
  collectionName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  collectionItem: { flexDirection: "row", gap: space.cell },
  itemImage: { width: ITEM_IMAGE, height: ITEM_IMAGE, borderRadius: radius.vignette, borderCurve: "continuous", backgroundColor: color.poseBloc, overflow: "hidden" },
  itemAction: { alignSelf: "flex-start", paddingHorizontal: 0 },
  hint: { paddingHorizontal: space.md, paddingBottom: space.cell },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, paddingHorizontal: space.md, paddingVertical: space.cell },
}));
