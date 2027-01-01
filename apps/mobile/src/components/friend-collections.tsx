import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import type { SharedCollectionSummary } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { fetchUserCollections } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { canReportCollection, friendSectionVisible, withoutCollection } from "@/lib/collections";
import { knownFriendCollections, startedFriendCollections } from "@/lib/known-content";
import { keepUnchanged } from "@/lib/same-list";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import type { MenuAction } from "@/lib/native-menus";
import { MoreIcon } from "@/components/icons";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { ImageUnavailable } from "@/components/image-unavailable";
import { useReportBlock } from "@/components/report-block-menu";
import { PhotoEdge } from "@/components/photo-edge";
import { SectionTitle } from "@/components/section-title";
import { SpotImage } from "@/components/spot-image";
import { PROFILE_GRID_MAX_WIDTH, frameInnerWidth } from "@/lib/cell-width";
import { captionTextWidth } from "@/lib/piece-caption";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";

// Section « Collections » du profil d'un ami (lot collections) : les
// collections qu'il montre à ses amis — nom, couverture (copie Spotto de
// l'image de sa première envie), nombre d'envies. Rien pour les autres
// visiteurs, ni sans les collections sur le serveur. `refreshKey` : relue
// quand l'abonnement change (devenir amis, ou ne plus l'être). Lot modération
// des collections : « … » sur chaque collection pour la signaler (ou bloquer
// ce compte) ; signalée, elle disparaît aussitôt de la section.
// Charte d'homogénéité (16 décembre 2026, règles R2, R3, R4 ; croquis 24 « Publication », validé par le fondateur le
// même jour) : « ••• » ouvre le menu déroulant d'iOS (« Signaler cette collection › motif », « Bloquer ce compte » en
// rouge, confirmé par l'alerte au centre), sur une zone de 44 pt ; l'appui long sur la carte ouvre le même menu (menu
// contextuel d'iOS), et VoiceOver a les mêmes actions sur la carte. Ailleurs que sur l'iPhone, la feuille commune.
export function FriendCollections({ userId, displayName, refreshKey }: { userId: string; displayName: string; refreshKey: string }) {
  const router = useRouter();
  const status = useCollectionsStatus();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const { session } = useAuth();
  // Essai du build 17 (1er janvier 2027) : lues en même temps que le profil, ou déjà vues pendant cette session, elles sont là dès
  // la première image ; la grille n'est plus poussée une demi-seconde après. Seulement si l'abonnement n'a pas changé depuis.
  const viewerId = session?.user.id;
  const [collections, setCollections] = useState<SharedCollectionSummary[] | null>(() => {
    const known = knownFriendCollections.get(viewerId, userId);
    return known?.followed === refreshKey ? known.list : null;
  });
  const reportable = canReportCollection(status, userId, session?.user.id);
  // Signaler et Bloquer : les actions communes (components/report-block-menu.tsx), Bloquer confirmé au centre.
  const { actionsFor: reportBlockActions } = useReportBlock();

  useEffect(() => {
    if (!status.enabled) {
      setCollections(null);
      return;
    }
    const known = knownFriendCollections.get(viewerId, userId);
    // Lues à l'instant avec le profil : pas une deuxième demande.
    if (known?.fresh && known.followed === refreshKey) {
      knownFriendCollections.keep(viewerId, userId, { ...known, fresh: false });
      setCollections(known.list);
      return;
    }
    let cancelled = false;
    // Parties avec le profil et pas encore arrivées : la même lecture, pas une deuxième.
    (startedFriendCollections.take(viewerId, userId) ?? fetchUserCollections(userId))
      .then((list) => {
        knownFriendCollections.keep(viewerId, userId, { list, followed: refreshKey, fresh: false });
        if (!cancelled) setCollections((current) => keepUnchanged(current, list));
      })
      // En échec : la section reste cachée (le reste du profil s'affiche).
      .catch(() => {
        if (cancelled) return;
        knownFriendCollections.forget(userId);
        setCollections(null);
      });
    return () => {
      cancelled = true;
    };
  }, [status.enabled, userId, refreshKey, viewerId]);

  if (!friendSectionVisible(status, collections) || !collections) return null;

  /** Les actions d'une collection (les mêmes pour « ••• », l'appui long et VoiceOver) ; aucune sur la sienne. */
  function actionsFor(collection: SharedCollectionSummary): MenuAction[] {
    if (!reportable) return [];
    return reportBlockActions(
      { userId, collectionId: collection.id },
      {
        name: displayName,
        // Signalée : elle disparaît aussitôt de la section.
        onReported: () => {
          knownFriendCollections.forget(userId);
          setCollections((current) => withoutCollection(current, collection.id));
        },
        // Compte bloqué : plus aucune de ses collections.
        onBlocked: () => setCollections([]),
      }
    );
  }

  /** La largeur d'une carte : la couverture, ou le plus long mot de son nom (jamais coupé) ; connue d'avance, elle sert
   * aussi au menu d'iOS (point 41). */
  const textScale = Math.max(1, fontScale);
  const cardWidth = (name: string) => {
    const longestWord = Math.max(...name.split(/\s+/).map((word) => captionTextWidth(word, font.caption, textScale)));
    return Math.min(frameInnerWidth(windowWidth, { maxWidth: PROFILE_GRID_MAX_WIDTH }), Math.ceil(Math.max(COVER_WIDTH * textScale, longestWord)));
  };

  return (
    <View style={styles.section} testID="collections-ami">
      <SectionTitle title={t.collections.friendSection} style={styles.title} />
      <Text style={styles.hint}>{t.collections.friendSectionHint(displayName)}</Text>
      {/* Retours du build 4 : le toucher de l'heure remonte le profil, jamais cette rangée. */}
      <ScrollView horizontal scrollsToTop={false} showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.row} showsVerticalScrollIndicator={false}>
        {collections.map((collection) => {
          const actions = actionsFor(collection);
          const width = cardWidth(collection.name);
          return (
            // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la carte, donnée au menu
            // d'appui long d'iOS dès le premier rendu.
            <View key={collection.id} style={{ width }}>
              <ActionContextMenu actions={actions} width={width}>
                {(menu) => (
                  <Pressable
                    onPress={() => router.push({ pathname: "/collection-ami", params: { id: collection.id } })}
                    {...menu}
                    style={withPressed()}
                    accessibilityRole="button"
                    accessibilityLabel={t.collections.openCollection(collection.name, collection.itemCount)}
                  >
                    <View style={styles.cover}>
                      {collection.coverUrl ? (
                        <SpotImage hdUri={null} fallbackUri={collection.coverUrl} style={styles.fill} fit="cover" size="small" recyclingKey={collection.id} />
                      ) : (
                        <ImageUnavailable variant="thumb" accessible={false} />
                      )}
                      <PhotoEdge corner={radius.tile} />
                    </View>
                    <Text style={styles.name} numberOfLines={2}>
                      {collection.name}
                    </Text>
                    {/* Recette à la plus grande taille du texte (point 69 : « 5 en / vies ») : la carte garde sa largeur ; le
                        nombre (qui ne se coupe jamais) ne grandit que tant qu'il y tient (lib/text-fit.ts). */}
                    <Text style={styles.count} maxFontSizeMultiplier={wordSafeMaxScale(t.collections.itemCount(collection.itemCount), font.caption, width)}>
                      {t.collections.itemCount(collection.itemCount)}
                    </Text>
                  </Pressable>
                )}
              </ActionContextMenu>
              {/* Un bouton à part, jamais dans celui qui ouvre la collection : 44 pt sous le doigt. Version 6 : plus de disque
                  sur la photo, les points au bout de la ligne du nombre d'envies. */}
              {actions.length > 0 ? (
                <View style={[styles.moreSpot, { bottom: (lineHeight.caption * textScale - size.touchTarget) / 2 }]}>
                  <ActionMenu label={t.collections.optionsLabel(collection.name)} actions={actions} testID={`options-collection-${collection.id}`}>
                    <MoreIcon size={18} tint={color.acier} />
                  </ActionMenu>
                </View>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Version 6 : une couverture basse. Une seule photo : jamais plus large, elle reste nette et se reconnaît ; un nom long
 * passe sur deux lignes. */
const COVER_HEIGHT = 64;
const COVER_WIDTH = 112;

const styles = themedStyles(() => ({
  section: { alignSelf: "stretch" },
  title: { marginBottom: 0 },
  hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.cell },
  // D'un bord à l'autre de l'écran : une carte coupée à droite dit qu'il y en a d'autres.
  scroll: { marginHorizontal: -space.page },
  row: { alignItems: "flex-start", paddingHorizontal: space.page, gap: space.cell },
  // La zone de 44 pt au bout de la ligne du nombre, son dessin sur le bord de la couverture.
  moreSpot: { position: "absolute", right: -space.cell, width: size.touchTarget, height: size.touchTarget },
  cover: { width: COVER_WIDTH, height: COVER_HEIGHT, borderRadius: radius.tile, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  fill: { width: "100%", height: "100%" },
  name: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre, marginTop: space.sm },
  count: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
