import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Analyse VoiceOver du 16 décembre 2026 (VoiceOver, Contrôle de sélection, Commande vocale ; règle R13 de la charte) :
// ce que l'iPhone dit, et où va son curseur. Deux faits de React Native 0.86 l'expliquent : `accessibilityLiveRegion` ne
// parle que sur Android (l'iPhone a besoin d'une annonce), et le rôle « tab » ne donne aucun trait sur l'iPhone. Les
// écrans sont lus comme du texte, sans rendu.

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

describe("le lien commun (lib/accessibility.ts)", () => {
  const lib = read("lib/accessibility.ts");

  it("annonce sur l'iPhone seulement, en file ; déplace le curseur une fois l'élément posé ; rien sur le site", () => {
    expect(lib).toContain('if (!text || Platform.OS !== "ios") return;');
    expect(lib).toContain("AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });");
    expect(lib).toContain('if (Platform.OS === "web") return () => {};');
    expect(lib).toContain("if (tag) AccessibilityInfo.setAccessibilityFocus(tag);");
    expect(lib).toContain('export const TAB_ROLE: AccessibilityRole = Platform.OS === "ios" ? "button" : "tab";');
  });
});

describe("les chargements disent « Chargement… » (silhouettes, R25)", () => {
  it("un seul élément occupé, lu comme une barre de progression", () => {
    const skeleton = read("components/skeleton.tsx");
    expect(skeleton).toContain('return { accessible: true, accessibilityRole: "progressbar", accessibilityLabel: label, accessibilityState: { busy: true } };');
    expect(fr.common.loading).toBe("Chargement…");
    expect(en.common.loading).toBe("Loading…");
  });

  it("sur chaque liste chargée du serveur, jamais une silhouette muette", () => {
    // Retours du build 11 (point 9, décision du fondateur du 16 décembre 2026 : un seul indicateur de chargement, celui de
    // Spotter) : ces écrans n'ont plus de silhouettes ; leur chargement est la bande commune, et l'élément « Chargement… »
    // de components/refresh-control.tsx (FirstLoadPlaceholder dans la liste, LoadingIndicator à sa place).
    const refresh = read("components/refresh-control.tsx");
    expect(refresh).toContain("<View style={style} {...loadingAccessibility(label)} testID=\"premier-chargement\">");
    expect(refresh).toContain("<View style={style} {...loadingAccessibility(label ?? t.common.loading)}>");
    for (const file of [
      "app/(app)/(tabs)/activite.tsx",
      "app/(app)/(tabs)/feed/index.tsx",
      "app/(app)/(tabs)/profile/index.tsx",
      "app/(app)/profil.tsx",
      "components/saved-posts-grid.tsx",
      "components/member-list.tsx",
    ]) {
      expect(read(file), file).toContain("<FirstLoadPlaceholder");
    }
    expect(read("components/wishlist-panel.tsx")).toContain("<LoadingIndicator style={styles.firstLoader} />");
    // 1er janvier 2027 (essai du build 16) : les Messages sont lus d'avance ; s'il faut attendre, « Chargement… » se lit tout de suite, la roue ne se
    // montre qu'après un instant (LateLoading).
    expect(refresh).toMatch(/export function LateLoading[\s\S]*?\{\.\.\.loadingAccessibility\(label \?\? t\.common\.loading\)\}/);
    expect(read("app/(app)/(tabs)/messages.tsx")).toContain("<LateLoading style={styles.late} />");
    expect(read("app/(app)/conversation.tsx")).toContain("<LateLoading style={styles.late} label={t.messages.loadingConversation} />");
    for (const file of [
      "app/(app)/looks-partages.tsx",
      "app/(app)/blocked-users.tsx",
      "app/(app)/moderation.tsx",
      "app/(app)/vault-item/[id].tsx",
      "components/received-pieces.tsx",
      "components/wish-picker.tsx",
    ]) {
      expect(read(file), file).toContain("{...loadingAccessibility()}");
    }
    // L'étiquette du résultat en chargement était posée sur une vue non accessible : jamais lue.
    expect(read("app/(app)/spot/result.tsx")).toContain("<View style={styles.content} {...loadingAccessibility(t.result.loading)}>");
  });
});

describe("ce qui change sur place est dit aussi sur l'iPhone", () => {
  it("les zones annoncées (Android, site) ont leur annonce iPhone", () => {
    expect(read("components/connecting.tsx")).toContain("useAnnounce(body ? `${title}. ${body}` : null);");
    expect(read("components/robot-check.tsx")).toContain('useAnnounce(status === "loading" ? t.robotCheck.checking : null);');
    expect(read("app/(app)/post-item/new.tsx")).toContain("useAnnounce(progress);");
    expect(read("components/result-complement.tsx")).toContain("useAnnounce(t.result.shopsPending);");
    expect(read("components/link-entry.tsx")).toContain('useAnnounce(detection.kind === "supported" ? t.spotter.detected[detection.platform] : null);');
    expect(read("components/trace-layer.tsx")).toContain("useAnnounce(message === t.targeting.tooSmall ? message : null);");
    expect(read("components/profile-search.tsx")).toContain("useAnnounce(results?.length === 0 && !loading ? t.peopleSearch.empty : null);");
  });

  it("un contenu remplacé sur place reçoit le curseur (inscription, mot de passe oublié, question de partage)", () => {
    expect(read("app/sign-up.tsx")).toContain("useAccessibilityFocus(confirmTitleRef, confirmationSentAt !== null);");
    expect(read("app/mot-de-passe-oublie.tsx")).toContain("useAccessibilityFocus(sentTitleRef, sentTo !== null);");
    expect(read("components/collection-settings-sheet.tsx")).toContain("useAccessibilityFocus(confirmTitleRef, confirmShare);");
  });

  it("ce qui est caché derrière sort du parcours : le Fil sous la recherche de profils, Spotter pendant un partage", () => {
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toContain('const hiddenBehindSearch = profileSearch.active ? ({ accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const) : {};');
    // Retours du fondateur sur le build 11 (point 9) : le titre et le choix du fil sont en tête de chaque liste ; les
    // deux corps du fil (Abonnements, Pour vous) sortent du parcours avec tout ce qu'ils contiennent, haut compris.
    expect(feed.match(/\{\.\.\.hiddenBehindSearch\}/g)).toHaveLength(2);
    expect(feed.match(/<View style=\{\[styles\.segmentBody, [^\]]+\]\} \{\.\.\.hiddenBehindSearch\}>/g)).toHaveLength(2);
    const home = read("app/(app)/(tabs)/index.tsx");
    expect(home).toContain("accessibilityElementsHidden={searchMode.isOpen || hiddenForShare}");
    expect(home).toContain("useAnnounce(hiddenForShare ? t.share.opening : null);");
  });

  it("le menu en verre d'un message commence par la première réaction ou action, pas par « Annuler »", () => {
    const menu = read("components/message-actions-sheet.tsx");
    expect(menu).toContain("return moveAccessibilityFocus(firstChoice, MENU_FOCUS_DELAY_MS);");
    expect(menu).toContain("ref={index === 0 ? firstChoice : undefined}");
  });
});

describe("une ligne, une phrase qui dit tout (qui, quand, prix, non lu)", () => {
  it("activité : le temps en mots entiers et « non lu » ; une conversation : l'heure du dernier message", () => {
    const activity = read("app/(app)/(tabs)/activite.tsx");
    // Point 70 (retours du build 11) : le temps lu suit l'heure de l'affichage (useNow), comme le temps écrit.
    expect(activity).toContain("const line = `${actor.displayName} ${actionText(notification)}`;");
    expect(activity).toContain("[line, timeAgoSpoken(notification.createdAt, getActiveLocale(), now), unread ? t.notifications.unread : null].filter(Boolean)");
    expect(activity).toContain("{unread ? <UnreadDot /> : null}");
    // Point 74 (retours du build 12) : le jour en cours de l'horloge commune (lib/use-clock.ts), lu comme l'heure écrite.
    expect(read("components/conversation-row.tsx")).toContain("conversationTimeSpoken(summary.lastMessageAt, getActiveLocale(), today)");
  });

  it("les compteurs du profil, d'un seul arrêt ; « Achat vérifié » nommé dans le Fil", () => {
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    // Nouveau look (version 8) : les compteurs communs des deux profils (components/profile-count.tsx) ; chacun, son nombre
    // et son mot, un seul arrêt.
    // Essai du build 16 (30 décembre 2026) : pas encore lu (hors ligne), jamais « 0 achat » : le mot seul (tests/essai-build-16.test.ts).
    expect(profile).toContain("{ value: vaultTotal, label: t.profile.purchases, accessibilityLabel: vaultTotal === null ? t.profile.purchases : t.profile.purchasesCount(vaultTotal) },");
    expect(profile).toContain("{ value: profile?.postsCount ?? 0, label: t.profile.posts, accessibilityLabel: t.profile.postsCount(profile?.postsCount ?? 0) },");
    const stats = read("components/profile-count.tsx");
    expect(stats).toContain("<View key={item.label} style={styles.item} accessible accessibilityLabel={item.accessibilityLabel} testID={item.testID}>");
    expect(stats).toContain('accessibilityRole="link" accessibilityLabel={item.accessibilityLabel} testID={item.testID}>');
    expect(fr.profile.purchasesCount(1)).toBe("1 achat");
    expect(en.profile.postsCount(3)).toBe("3 posts");
    // Les mots « Achat vérifié », écrits sous la pièce ; la coche, elle, est sur la photo et se tait (30 décembre 2026).
    expect(read("components/post-card.tsx")).toContain("{verified ? <Text style={styles.verified}>{t.profile.verified}</Text> : null}");
  });

  it("les actions d'un commentaire disent lequel ; la grande photo d'un résultat ne répète pas le nom", () => {
    const comments = read("components/comments-section.tsx");
    expect(comments).toContain("accessibilityLabel={t.commentThreads.replyLabel(comment.author.displayName)}");
    // Retours du fondateur sur le build 11 (point 31) : « Supprimer » n'est plus écrit sous le commentaire (il passait seul
    // à la ligne) ; il reste dans le « ••• », nommé pour VoiceOver, et dans l'appui long, avec l'alerte au centre.
    expect(comments).toContain('if (comment.canDelete) actions.push({ key: "delete", label: t.comments.delete, systemImage: "trash", destructive: true, onPress: () => askDelete(comment) });');
    expect(comments).toContain("<ActionMenu label={t.comments.more} actions={actions} style={styles.more}>");
    // Ménage avant le build 16 : la rangée a pris un second style (aux grandes tailles) ; l'ancien repère n'existait plus,
    // le morceau était vide et ne vérifiait rien. Il doit contenir « Répondre ».
    const meta = comments.slice(comments.indexOf("<View style={[styles.commentMeta, "), comments.indexOf("</ActionContextMenu>"));
    expect(meta).toContain('testID="repondre-commentaire"');
    expect(meta).not.toContain("askDelete");
    expect(fr.commentThreads.replyLabel("Marie")).toBe("Répondre à Marie");
    expect(read("app/(app)/spot/result.tsx")).toContain("label={t.result.heroPhotoLabel}");
  });
});

describe("contrôles faits maison : rôle et état", () => {
  it("les onglets en mots : « bouton, sélectionné » sur l'iPhone ; l'onglet choisi a son icône pleine", () => {
    // Nouveau look : la rangée de mots commune (Fil, Messages, Enregistrements…) porte ce rôle, plus les puces.
    expect(read("components/text-tabs.tsx")).toContain('accessibilityRole={heading ? "header" : TAB_ROLE}');
    const layout = read("app/(app)/(tabs)/_layout.tsx");
    for (const icon of ["SearchIcon", "FeedIcon", "BellIcon", "PersonIcon"]) {
      expect(layout, icon).toContain(`tabBarIcon: ({ color: tint, focused }) => <${icon} tint={String(tint)} filled={focused} />`);
    }
  });

  it("les réglages déjà passés à la règle de settings-rows : le titre et l'aide ne sont plus lus deux fois", () => {
    for (const file of ["components/discoverable-setting.tsx", "components/private-account-setting.tsx", "components/friend-shelves-setting.tsx"]) {
      const source = read(file);
      // Nouveau look (version 6) : la ligne commune à interrupteur ; refusé : un titre ou un interrupteur à lui.
      expect(source, file).toMatch(/<SettingsRow\s[^>]*?switchValue=\{/);
      expect(source, file).not.toMatch(/<Switch\b|<Text\b/);
      expect(source, file).not.toContain("accessibilityHint={");
    }
    // Un seul arrêt, sur l'interrupteur, qui porte le libellé ; le titre dessiné est caché à VoiceOver.
    const rows = read("components/settings-rows.tsx");
    const switchRow = rows.slice(rows.indexOf("if (props.switchValue !== undefined) {"), rows.indexOf("if (props.menu !== undefined)"));
    expect(switchRow).toContain('<Text style={styles.title} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"');
    expect(switchRow).toContain("<Switch accessibilityLabel={props.switchLabel ?? props.title}");
    expect(switchRow).not.toContain("accessibilityHint");
  });

  it("le lecteur : la page de TikTok ou d'Instagram sort du parcours sous nos commandes, sauf lecture refusée", () => {
    expect(read("app/(app)/spot/lecteur.tsx")).toContain("hiddenFromAccessibility={hasOurControls && !autoplayRefused}");
  });

  it("les fenêtres plein écran se ferment par le geste d'échappement de VoiceOver", () => {
    expect(read("components/image-viewer.tsx")).toContain("onAccessibilityEscape={onClose}");
    expect(read("components/avatar-crop.tsx")).toContain("onAccessibilityEscape={busy ? undefined : onCancel}");
  });
});
