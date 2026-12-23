import type { ReactNode } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import type { MemberRow } from "@monapp/shared-types";
import { color, font, lineHeight, space, size, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { Avatar } from "@/components/avatar";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { EmptyState, type EmptyStateAction } from "@/components/empty-state";
import { Button } from "@/components/button";
import { AppRefreshControl, FirstLoadPlaceholder } from "@/components/refresh-control";
import { ActionContextMenu } from "@/components/action-menu";
import { LockIcon } from "@/components/icons";
import { MEMBER_NAME_MIN_WIDTH, MEMBER_ROW_GAP } from "@/lib/member-lists";
import { rowWidth } from "@/lib/cell-width";
import type { MenuAction } from "@/lib/native-menus";
import { listRowPress, withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Une liste de membres (lot « vie sociale ») : demandes d'abonnement reçues,
// abonnés, abonnements, « Aimé par ». Le serveur décide seul de qui
// y figure (lib/memberRows.ts) : une page peut être plus courte que prévu, ou
// vide, alors qu'il en reste — seul `hasMore` dit s'il y a une suite. Jamais
// de date dans une ligne. La liste occupe l'écran et défile elle-même.
// Charte d'homogénéité (16 décembre 2026) : 20 pt de marge (R19) ; l'appui long sur une ligne ouvre le menu d'iOS
// avec ses actions (R4, `rowActions`), que VoiceOver garde ; la liste vide est l'écran vide commun (R16, croquis 26 :
// une icône fine, une phrase, au plus une action) ; « Afficher la suite » est le bouton encadré commun (R9) ; tirer
// pour rafraîchir a la roue aux couleurs du thème (R24).
// Retours du build 11 (point 9, décision du fondateur du 16 décembre 2026 : un seul indicateur de chargement, celui de
// Spotter) : le premier chargement est cette même roue, en haut de la liste déjà posée (components/refresh-control.tsx),
// plus des lignes grisées. Point 12 : la liste se laisse filtrer par le champ « Rechercher » de l'écran (le clavier se
// range en faisant défiler, un toucher sur une ligne passe).

export interface MemberListProps {
  /** null : premier chargement en cours. */
  members: MemberRow[] | null;
  /** Échec du premier chargement (avec « Réessayer »). */
  error: string | null;
  onRetry: () => void;
  /** Phrase affichée quand il n'y a personne (et plus rien à charger). */
  emptyText: string;
  hasMore: boolean;
  loadingMore: boolean;
  /** Échec du chargement de la suite. */
  moreError: string | null;
  onLoadMore: () => void;
  loadMoreLabel: string;
  onOpenProfile: (member: MemberRow) => void;
  /** Boutons propres à la liste, à droite de chaque ligne (Accepter / Refuser…). */
  renderActions?: (member: MemberRow) => ReactNode;
  /** Le menu de l'appui long d'une ligne (R4) : les mêmes gestes que ses boutons, et Signaler / Bloquer. */
  rowActions?: (member: MemberRow) => readonly MenuAction[];
  /** L'action unique d'une liste vide (par exemple « Rechercher des profils »). */
  emptyAction?: EmptyStateAction;
  /** La fin de la liste est atteinte en défilant : charger la suite, si l'écran le veut. */
  onEndReached?: () => void;
  /** Tirer pour rafraîchir. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Une phrase sous la liste (« Aimé par » : certains comptes n'apparaissent pas). */
  footerNote?: string | null;
  /** Le défilement suivi par la barre de l'écran (R32 : son filet quand la liste passe dessous). */
  scrollProps?: { onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number };
}

export function MemberList({
  members,
  error,
  onRetry,
  emptyText,
  hasMore,
  loadingMore,
  moreError,
  onLoadMore,
  loadMoreLabel,
  onOpenProfile,
  renderActions,
  rowActions,
  emptyAction,
  onEndReached,
  refreshing,
  onRefresh,
  footerNote,
  scrollProps,
}: MemberListProps) {
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la case du menu d'appui long
  // d'iOS, calculée dès le premier rendu (lib/cell-width.ts) : toute la ligne sans boutons ; avec des boutons (leur
  // largeur suit leur texte, et ils passent à la ligne au grand texte), la largeur minimale de la case, jamais plus
  // large qu'elle (SwiftUI l'élargit ensuite à sa vraie place). Le texte : au plus la ligne moins la photo.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const line = rowWidth(windowWidth);
  // Le grand texte demande plus de place au nom : les boutons passent dessous avant qu'il ne soit coupé.
  const nameMinWidth = Math.min(line, Math.round(MEMBER_NAME_MIN_WIDTH * Math.max(1, fontScale)));
  const personWidth = renderActions ? nameMinWidth : line;
  if (members === null && error) {
    return (
      <View style={styles.content}>
        <LoadFailure message={error} onRetry={onRetry} />
      </View>
    );
  }
  const loading = members === null;

  return (
    <FlatList
      data={members ?? []}
      keyExtractor={(member) => member.id}
      contentContainerStyle={styles.content}
      renderItem={({ item: member }) => (
        <View style={styles.row}>
          <View style={[styles.person, renderActions ? { minWidth: nameMinWidth } : null]}>
            <ActionContextMenu actions={rowActions?.(member) ?? []} width={personWidth}>
              {(menu) => (
                <Pressable
                  {...listRowPress}
                  onPress={() => onOpenProfile(member)}
                  {...menu}
                  style={withPressed(styles.personLink)}
                  accessibilityRole="link"
                  accessibilityLabel={t.common.viewProfile(member.displayName)}
                >
                  <Avatar uri={member.avatarUrl} userId={member.id} displayName={member.displayName} username={member.username} size={44} />
                  <View style={[styles.rowText, { maxWidth: Math.max(0, line - 44 - space.sm - space.xs) }]}>
                    <View style={styles.nameLine}>
                      <Text style={styles.displayName} numberOfLines={1}>
                        {member.displayName}
                      </Text>
                      {member.isPrivate ? (
                        <View accessible accessibilityLabel={t.privateAccount.lockLabel}>
                          <LockIcon size={14} tint={color.acier} />
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.username} numberOfLines={1}>
                      @{member.username}
                    </Text>
                  </View>
                </Pressable>
              )}
            </ActionContextMenu>
          </View>
          {renderActions ? <View style={styles.actions}>{renderActions(member)}</View> : null}
        </View>
      )}
      // Personne à montrer, et plus rien à charger : l'écran vide commun (croquis 26).
      ListEmptyComponent={
        loading ? (
          <FirstLoadPlaceholder />
        ) : hasMore ? null : (
          <EmptyState title={emptyText} action={emptyAction} />
        )
      }
      ListFooterComponent={
        loading ? null : (
        <View>
          {moreError ? <ErrorMessage style={styles.moreError}>{moreError}</ErrorMessage> : null}
          {/* Occupé : la roue dans le bouton, qui garde sa largeur (R25). */}
          {hasMore || loadingMore ? <Button variant="secondary" label={loadMoreLabel} onPress={onLoadMore} loading={loadingMore} style={styles.more} /> : null}
          {footerNote ? <Text style={styles.footerNote}>{footerNote}</Text> : null}
        </View>
        )
      }
      onEndReached={loading ? undefined : onEndReached}
      onEndReachedThreshold={0.4}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={onRefresh || loading ? <AppRefreshControl refreshing={refreshing === true} loading={loading} onRefresh={onRefresh} /> : undefined}
      {...scrollProps}
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
    />
  );
}

const styles = themedStyles(() => ({
  content: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Écran étroit ou texte agrandi : les boutons passent sous le nom, alignés à
  // droite, plutôt que de l'écraser (lib/member-lists.ts).
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: MEMBER_ROW_GAP, paddingVertical: space.sm },
  person: { flex: 1, minWidth: MEMBER_NAME_MIN_WIDTH },
  personLink: { flexDirection: "row", alignItems: "center", gap: space.sm + space.xs, minHeight: size.touchTarget },
  rowText: { flex: 1 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  displayName: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  username: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Recette à la plus grande taille du texte (point 69) : plus large que la ligne, la rangée des boutons passe à la ligne
  // (un bouton sous l'autre) au lieu de sortir de l'écran ; à la taille normale, elle tient à côté du nom, comme avant.
  // 16 entre la pastille et le mot gris, qui finit sur la marge.
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md, marginLeft: "auto", flexShrink: 1, maxWidth: "100%" },
  moreError: { fontSize: font.secondary, marginTop: space.md },
  more: { alignSelf: "center", marginTop: space.md },
  footerNote: { fontSize: font.caption, color: color.acier, textAlign: "center", marginTop: space.section, lineHeight: lineHeight.caption },
}));
