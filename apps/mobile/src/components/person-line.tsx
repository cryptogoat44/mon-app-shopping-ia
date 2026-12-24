import { Text, View } from "react-native";
import { Avatar } from "@/components/avatar";
import { LockIcon } from "@/components/icons";
import { Skeleton } from "@/components/skeleton";
import { t } from "@/i18n";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// LA ligne d'une personne (version 6) : sa photo, son nom, son @nom. La même mesure dans toutes les listes : abonnés,
// demandes, recherche, « Envoyer à… », « Nouveau message », personnes identifiées. Une conversation a sa ligne à elle
// (components/conversation-row.tsx).

/** La photo : 44. */
export const PERSON_AVATAR = 44;
/** Entre la photo et le nom : 12. */
export const PERSON_GAP = space.cell;
/** La rangée, posée par l'écran sur ce qui se touche : 60 (44, et 8 au-dessus et au-dessous). En très grand texte, elle
 * grandit et garde cet air : deux personnes ne se touchent jamais. */
export const PERSON_ROW = { minHeight: 60, paddingVertical: space.sm, flexDirection: "row", alignItems: "center", gap: PERSON_GAP } as const;

interface Person {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
}

/** Le contenu d'une ligne, dans une rangée PERSON_ROW. `locked` : le cadenas d'un compte privé, après le nom.
 * `textMaxWidth` : sous un menu d'appui long, dont la case d'iOS n'a pas encore sa vraie largeur (lib/cell-width.ts). */
export function PersonLine({ person, locked = false, textMaxWidth }: { person: Person; locked?: boolean; textMaxWidth?: number }) {
  return (
    <>
      <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={PERSON_AVATAR} />
      <View style={[styles.text, textMaxWidth === undefined ? null : { maxWidth: Math.max(0, textMaxWidth) }]}>
        <View style={styles.nameLine}>
          <Text style={styles.name} numberOfLines={1}>
            {person.displayName}
          </Text>
          {locked ? (
            <View accessible accessibilityLabel={t.privateAccount.lockLabel}>
              <LockIcon size={14} tint={color.acier} />
            </View>
          ) : null}
        </View>
        <Text style={styles.handle} numberOfLines={1}>
          @{person.username}
        </Text>
      </View>
    </>
  );
}

/** La même ligne à venir (R25), dans la même rangée. */
export function PersonLineSkeleton() {
  return (
    <>
      <Skeleton style={styles.avatarSkeleton} />
      <View style={styles.text}>
        <Skeleton style={styles.nameSkeleton} />
        <Skeleton style={styles.handleSkeleton} />
      </View>
    </>
  );
}

const styles = themedStyles(() => ({
  text: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  handle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  avatarSkeleton: { width: PERSON_AVATAR, height: PERSON_AVATAR, borderRadius: radius.full },
  nameSkeleton: { width: "50%", height: 13, marginBottom: 6 },
  handleSkeleton: { width: "30%", height: 11 },
}));
