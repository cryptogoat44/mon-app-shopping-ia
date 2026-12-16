import { useEffect, useState } from "react";
import { Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { CloseIcon } from "@/components/icons";
import { dismissProfileCompletion, profileCompletion, profileCompletionDismissed } from "@/lib/profile-completion";
import { themedStyles } from "@/theme/themed-styles";

// « Compléter votre profil » (croquis 34 « Profil : onglets et premier jour », validé par le fondateur le 16 décembre
// 2026 ; analyse « premier lancement ») : pour un nouveau membre, une ligne discrète au-dessus des onglets du profil,
// « 1 sur 2 · Ajoutez une photo », puis la bio. La toucher ouvre ce qui manque (la photo, ou « Modifier le profil »
// pour la bio) ; sa croix la range pour de bon (sur ce téléphone, pour ce compte) ; elle part d'elle-même une fois le
// profil complet. Règles : lib/profile-completion.ts. Rien tant que le choix rangé n'est pas relu (aucun saut).

/** Le choix relu, gardé pour la session (par compte) : le Profil redessine son en-tête dans la liste de chaque onglet ;
 * la ligne ne doit pas disparaître le temps d'une nouvelle lecture à chaque changement d'onglet. */
const dismissedFor = new Map<string, boolean>();

export function ProfileCompletionRow({
  profile,
  onAddPhoto,
  onAddBio,
  style,
}: {
  profile: { id: string; avatarUrl: string | null; bio: string | null; createdAt: string } | null | undefined;
  onAddPhoto: () => void;
  onAddBio: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const userId = profile?.id;
  // null : pas encore relu ; la ligne attend la réponse du téléphone.
  const [dismissed, setDismissed] = useState<boolean | null>(() => (userId ? (dismissedFor.get(userId) ?? null) : null));
  // L'heure de l'ouverture de l'écran (« nouveau membre » : moins de 30 jours), lue une fois.
  const [now] = useState(() => Date.now());

  useEffect(() => {
    if (!userId) return;
    const known = dismissedFor.get(userId);
    setDismissed(known ?? null);
    if (known !== undefined) return;
    let alive = true;
    void profileCompletionDismissed(AsyncStorage, userId).then((value) => {
      dismissedFor.set(userId, value);
      if (alive) setDismissed(value);
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  const completion = profileCompletion(profile, now);
  if (!userId || dismissed !== false || !completion) return null;
  const detail = `${t.profile.completeStep(completion.step, completion.total)} · ${completion.next === "photo" ? t.profile.completePhoto : t.profile.completeBio}`;

  function dismiss() {
    if (!userId) return;
    dismissedFor.set(userId, true);
    setDismissed(true);
    void dismissProfileCompletion(AsyncStorage, userId);
  }

  return (
    <View style={[styles.row, style]} testID="completer-profil">
      <Pressable
        style={withPressed(styles.main)}
        onPress={completion.next === "photo" ? onAddPhoto : onAddBio}
        accessibilityRole="button"
        accessibilityLabel={`${t.profile.completeTitle}, ${detail}`}
      >
        {/* Le rond en pointillés : la place d'une photo qui manque (décoratif). */}
        <View style={styles.ring} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <View style={styles.text}>
          <Text style={styles.title}>{t.profile.completeTitle}</Text>
          <Text style={styles.detail}>{detail}</Text>
        </View>
      </Pressable>
      <Pressable onPress={dismiss} style={withPressed(styles.close)} accessibilityRole="button" accessibilityLabel={t.profile.completeDismiss}>
        <CloseIcon size={18} tint={color.acier} />
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Croquis 34 : 56 pt au moins (le texte agrandi la fait grandir), le rayon des encadrés (R27), le fond des cartes.
  row: { flexDirection: "row", alignItems: "center", minHeight: size.sheetRow, borderRadius: radius.card, borderCurve: "continuous", backgroundColor: color.surface, paddingLeft: space.sm + space.xs },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm + space.xs, paddingVertical: space.sm },
  ring: { width: 32, height: 32, borderRadius: radius.full, borderWidth: 1.5, borderStyle: "dashed", borderColor: color.acier },
  text: { flex: 1 },
  title: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  detail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // La croix : 44 pt sous le doigt (R13).
  close: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
}));
