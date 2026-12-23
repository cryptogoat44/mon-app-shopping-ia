import { useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";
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
import { DecisionPanel, RemoveImagePanel, type DecisionKind } from "@/components/moderation-decision";
import { SettingsRow } from "@/components/settings-rows";
import { blockWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";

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

/** Une décision : une ligne du bloc, en rouge pour ce qui retire ou suspend. */
function ActionButton({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled: boolean; danger?: boolean }) {
  return <SettingsRow title={label} onPress={onPress} sign="none" destructive={danger} busy={disabled} />;
}

function AuthorLine({ author }: { author: ModerationAuthor }) {
  return (
    <View style={styles.authorRow}>
      <Avatar uri={author.avatarUrl} userId={author.id} displayName={author.displayName} username={author.username} size={28} />
      <Text style={styles.authorName}>{author.displayName}</Text>
      <Text style={styles.meta}>@{author.username}</Text>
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
        <Text key={label} style={styles.badge}>
          {label}
        </Text>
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
      <ImageUnavailable variant="thumb" />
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
      <Text style={styles.collectionName}>{view.name}</Text>
      <Text style={styles.meta}>{view.visibility}</Text>
      <Text style={styles.sectionLabel}>{view.itemsTitle}</Text>
      {view.items.map((entry, index) => (
        <View key={entry.id} style={styles.collectionItem}>
          {entry.imageUrl ? (
            <FadeInImage source={{ uri: entry.imageUrl }} corner="vignette" style={styles.itemImage} label={entry.title} />
          ) : (
            <View style={styles.itemImage}>
              <ImageUnavailable variant="thumb" />
            </View>
          )}
          <View style={styles.postText}>
            <Text style={styles.body} numberOfLines={2}>
              {entry.title}
            </Text>
            {entry.removedLabel ? <Text style={styles.badge}>{entry.removedLabel}</Text> : null}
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
  if (preview.kind === "missing") return <Text style={styles.missing}>{t.moderationQueue.missing}</Text>;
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
              {preview.caption ? <Text style={styles.body}>{preview.caption}</Text> : null}
              <Text style={styles.meta}>{t.vaultLabels.privacy[preview.privacy]}</Text>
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
            <Text style={styles.body}>{preview.title}</Text>
            <Text style={styles.meta}>{t.moderationQueue.target.piece}</Text>
          </View>
        </View>
      ) : preview.kind === "comment" ? (
        <Text style={styles.body}>{t.common.quoted(preview.body)}</Text>
      ) : preview.kind === "message" ? (
        <MessageExtract preview={preview} />
      ) : preview.kind === "collection" ? (
        <CollectionExtract preview={preview} busy={busy} onRemoveImage={onRemoveItemImage} />
      ) : preview.bio || preview.linkUrl ? (
        <>
          {preview.bio ? <Text style={styles.body}>{preview.bio}</Text> : null}
          {/* Lien en bio (migration 0049) : en texte, jamais un lien qui s'ouvre. « Retirer la bio » le
              retire aussi ; sans bio, le bouton s'appelle « Retirer le lien » (profileRemovalActions). */}
          {preview.linkUrl ? (
            <View style={styles.profileLink} testID="lien-du-profil-signale">
              <Text style={styles.meta}>{t.profilePins.moderationLink}</Text>
              <Text style={styles.body} selectable>
                {preview.linkUrl}
              </Text>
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
      <Text style={styles.sectionLabel}>{t.moderationQueue.messageContext}</Text>
      {preview.context.map((entry, index) => (
        <View key={`${entry.createdAt}-${index}`} style={[styles.extractEntry, entry.reported ? styles.extractReported : null]}>
          <Text style={styles.meta}>
            <Text style={styles.extractAuthor}>@{entry.authorUsername}</Text>, {ago(entry.createdAt, now)}
          </Text>
          {entry.reported || entry.hidden ? (
            <Text style={styles.badge}>
              {[entry.reported ? t.moderationQueue.messageReported : null, entry.hidden ? t.moderationQueue.hidden : null].filter((part): part is string => part !== null).join(", ")}
            </Text>
          ) : null}
          {entry.text ? <Text style={styles.body}>{t.common.quoted(entry.text)}</Text> : null}
          {entry.wishTitle ? <Text style={styles.meta}>{t.moderationQueue.messageWish(entry.wishTitle)}</Text> : null}
          {/* Lot « messages, plus de confort » : une publication envoyée n'est jamais décrite ici ;
              un message supprimé par son auteur le dit. Le message signalé garde son contenu s'il
              avait été signalé avant d'être supprimé ; les messages autour ne le montrent jamais. */}
          {entry.sharedPost ? <Text style={styles.meta}>{t.messageActions.previewPost}</Text> : null}
          {entry.deleted ? (
            <Text style={styles.meta}>
              {entry.reported && preview.deletedAt ? t.messageActions.deletedByAuthorOn(formatLongDate(preview.deletedAt, getActiveLocale())) : t.messageActions.deleted}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function ReportDetails({ item }: { item: ModerationItem }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{t.moderationQueue.reasons}</Text>
      {/* Version 6 : des virgules, jamais de point médian. */}
      <Text style={styles.body}>{reasonsSummary(item.reasons).replaceAll(" · ", ", ")}</Text>
      {item.notes.length > 0 ? (
        <>
          <Text style={[styles.sectionLabel, styles.spaced]}>{t.moderationQueue.notes}</Text>
          {item.notes.map((note, index) => (
            <Text key={index} style={styles.note}>
              {t.common.quoted(note)}
            </Text>
          ))}
        </>
      ) : null}
    </View>
  );
}

/** Sous la décision : comment, pourquoi, par qui, quand. */
function historyLine(entry: ModerationLogEntry, now: number): string {
  return [
    // Chantier 3 : masquage automatique, après plusieurs signalements.
    entry.automatic ? t.accountSafety.automatic : null,
    entry.reason ? moderationReasonLabel(entry.reason) : null,
    entry.adminUsername ? t.moderationQueue.by(entry.adminUsername) : null,
    ago(entry.createdAt, now),
  ]
    .filter((part): part is string => part !== null)
    .join(", ");
}

function ItemHistory({ history }: { history: ModerationLogEntry[] }) {
  const now = useNow();
  if (history.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{t.moderationQueue.history}</Text>
      {history.map((entry, index) => (
        <View key={entry.id} style={index > 0 ? styles.historyNext : null}>
          <Text style={styles.body}>{moderationActionLabel(entry.action)}</Text>
          <Text style={styles.meta}>{historyLine(entry, now)}</Text>
          {entry.note ? <Text style={styles.note}>{t.common.quoted(entry.note)}</Text> : null}
        </View>
      ))}
    </View>
  );
}

function useDecisions(item: ModerationItem, onChanged: () => void) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<void>, success: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await task();
      showToast(success);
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
      t.moderationQueue.saved
    );
  const undo = (actionId: string, kind: DecisionKind) => run(() => undoModerationDecision(actionId, kind), t.moderationQueue.undone);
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
      {pendingAutoHide ? <Text style={[styles.meta, styles.hint]}>{t.accountSafety.autoHiddenHint}</Text> : null}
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
  const { width } = useWindowDimensions();
  const kind = t.moderationQueue.target[item.targetType];
  const count = t.moderationQueue.reportCount(item.reportCount);
  return (
    <View style={styles.card} testID={`moderation-${item.targetType}-${item.targetId}`}>
      <View style={styles.content}>
        <View style={styles.heading}>
          <Text style={styles.title} maxFontSizeMultiplier={wordSafeMaxScale(kind, font.button, blockWidth(width))}>
            {kind}
          </Text>
          <Text style={styles.count} maxFontSizeMultiplier={wordSafeMaxScale(count, font.secondary, blockWidth(width))}>
            {count}
          </Text>
        </View>
        <Text style={styles.meta}>{t.moderationQueue.lastReport(ago(item.lastReportedAt, now))}</Text>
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
  heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: space.cell },
  title: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
  count: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  meta: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  preview: { marginTop: space.md, gap: space.sm },
  authorRow: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  authorName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  postRow: { flexDirection: "row", gap: space.cell },
  morePhotos: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  postImage: { width: 72, height: 72, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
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
  extractAuthor: { fontWeight: weight.semibold, color: color.encre },
  // Le message signalé, posé sur le gris neutre et marqué en rouge ; les autres restent sur le bloc.
  extractReported: { padding: space.cell, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.pose },
  collectionName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  collectionItem: { flexDirection: "row", gap: space.cell },
  itemImage: { width: 56, height: 56, borderRadius: radius.vignette, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  itemAction: { alignSelf: "flex-start", paddingHorizontal: 0 },
  hint: { paddingHorizontal: space.md, paddingBottom: space.cell },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, paddingHorizontal: space.md, paddingVertical: space.cell },
}));
