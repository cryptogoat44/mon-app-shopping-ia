import { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import type { FollowState, MemberRow } from "@monapp/shared-types";
import { ApiError, fetchSuggestions, followUser, unfollowUser } from "@/lib/api";
import { followActionFor, followButton, followStateOf } from "@/lib/follow-state";
import { SUGGESTION_CARD, buttonLabelMaxScale, suggestionCardWidth } from "@/lib/text-fit";
import { useToast } from "@/lib/toast-context";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// « Comptes à découvrir » (lot « découverte ») : une rangée qui défile de
// côté, en haut de « Pour vous », dans le fil « Abonnements » vide et dans la
// recherche de profils tant que le champ est vide. Le serveur choisit seul qui
// y figure (10 comptes au plus : d'abord ceux que suivent vos abonnements, puis
// les comptes publics les plus actifs ; jamais un compte privé, bloqué,
// suspendu, déjà suivi ou qui a refusé d'être proposé). Une phrase dit d'où
// viennent les suggestions. Serveur d'avant ce lot ou sans la migration 0050
// (404), ou lecture impossible : la rangée ne s'affiche pas, l'écran reste
// utilisable.
// Charte d'homogénéité (16 décembre 2026) : le bouton d'abonnement est le bouton compact commun (R9 : « Suivre »
// plein, les autres encadrés), qui change tout de suite et revient en arrière avec un message si le serveur refuse
// (R26), sans vibrer (R17) ; 16 pt de marge (R19) ; la carte prend le rayon des cartes (R27).

/** `width` : la largeur de la carte (148 pt ; plus aux grandes tailles du texte : lib/text-fit.ts, suggestionCardWidth). */
function SuggestionCard({ member, width, onOpenProfile, onFollowed }: { member: MemberRow; width: number; onOpenProfile: () => void; onFollowed?: () => void }) {
  // Suivre, Demandé (compte privé) ou Suivi : les trois états du compte privé.
  const [state, setState] = useState<FollowState>(followStateOf(member));
  const busy = useRef(false);
  const { showToast } = useToast();

  async function handleToggle() {
    if (busy.current) return;
    busy.current = true;
    // R26 : le bouton change tout de suite (compte privé : « Demandé ») ; la réponse du serveur fait foi.
    const before = state;
    const follow = followActionFor(state) === "follow";
    setState(follow ? (member.isPrivate ? "requested" : "following") : "none");
    try {
      if (follow) {
        const next = await followUser(member.id, "suggestion");
        setState(next);
        // Analyse « premier lancement » (16 décembre 2026) : suivi pour de bon (pas une demande en attente) : le fil
        // « Abonnements » se relit tout de suite, plutôt que de rester « encore calme » jusqu'au prochain retour.
        if (next === "following") onFollowed?.();
      } else {
        await unfollowUser(member.id);
        setState("none");
      }
    } catch (e) {
      setState(before);
      showToast(e instanceof ApiError ? e.message : t.userProfile.followError);
    } finally {
      busy.current = false;
    }
  }

  const button = followButton(state, t.peopleSearch.following, member.displayName);
  return (
    <View style={[styles.card, width === SUGGESTION_CARD.width ? null : { width }]}>
      <Pressable onPress={onOpenProfile} style={withPressed(styles.person)} accessibilityRole="button" accessibilityLabel={t.common.viewProfile(member.displayName)}>
        <Avatar uri={member.avatarUrl} userId={member.id} displayName={member.displayName} username={member.username} size={56} />
        <Text style={styles.displayName} numberOfLines={1}>
          {member.displayName}
        </Text>
        <Text style={styles.username} numberOfLines={1}>
          @{member.username}
        </Text>
      </Pressable>
      {/* Recette du lot 9 (plus grande taille du texte : « Suivre » débordait de son bouton, sur celui de la carte voisine) :
          la carte s'élargit pour son libellé ; plus étroite qu'il ne faudrait, le libellé ne grandit que tant qu'il tient
          entier dans le bouton, sur la largeur de la carte moins ses marges (lib/text-fit.ts ; rien ne change à la taille
          normale). */}
      <Button
        variant={button.primary ? "primary" : "secondary"}
        size="compact"
        label={button.label}
        accessibilityLabel={button.accessibilityLabel}
        accessibilityHint={button.hint}
        onPress={() => void handleToggle()}
        fullWidth
        maxFontSizeMultiplier={buttonLabelMaxScale(button.label, width - 2 * SUGGESTION_CARD.padding, "compact")}
      />
    </View>
  );
}

/** `onFollowed` : un compte vient d'être suivi depuis la rangée (le Fil relit « Abonnements »). */
export function AccountSuggestions({ hiddenIds = [], onFollowed }: { hiddenIds?: readonly string[]; onFollowed?: () => void }) {
  const router = useRouter();
  // Recette du lot 9 : la largeur des cartes, assez pour le libellé le plus large de leur bouton (lib/text-fit.ts).
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const cardWidth = suggestionCardWidth(windowWidth, fontScale, [t.userProfile.follow, t.peopleSearch.following, t.privateAccount.requested]);
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSuggestions()
      .then((response) => {
        if (!cancelled) setMembers(response.members);
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (unavailable || members === null) return null;
  const shown = members.filter((member) => !hiddenIds.includes(member.id));
  return (
    <View style={styles.section}>
      <Text style={styles.title} accessibilityRole="header">
        {t.forYou.suggestionsTitle}
      </Text>
      <Text style={styles.how}>{t.forYou.suggestionsHow}</Text>
      {shown.length === 0 ? (
        <Text style={styles.empty}>{t.forYou.suggestionsEmpty}</Text>
      ) : (
        <FlatList
          horizontal
          // Retours du build 4 : le toucher de l'heure remonte le fil, jamais cette rangée.
          scrollsToTop={false}
          data={shown}
          keyExtractor={(member) => member.id}
          accessibilityRole="list"
          accessibilityLabel={t.forYou.suggestionsTitle}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.row}
          renderItem={({ item: member }) => (
            <SuggestionCard member={member} width={cardWidth} onOpenProfile={() => router.push({ pathname: "/profil", params: { id: member.id } })} onFollowed={onFollowed} />
          )}
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  );
}

const styles = themedStyles(() => ({
  section: { paddingVertical: space.md, gap: space.xs },
  title: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, paddingHorizontal: space.md },
  how: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, paddingHorizontal: space.md },
  empty: { fontSize: font.secondary, color: color.acier, paddingHorizontal: space.md, marginTop: space.xs },
  row: { gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm },
  card: {
    width: SUGGESTION_CARD.width,
    alignItems: "center",
    gap: space.sm,
    padding: SUGGESTION_CARD.padding,
    borderRadius: radius.card,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
  },
  person: { alignItems: "center", gap: 4, minHeight: 44, alignSelf: "stretch" },
  displayName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, textAlign: "center" },
  username: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
}));
