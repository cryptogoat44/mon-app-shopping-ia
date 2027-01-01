import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { messageActionsFor } from "../src/lib/conversations";
import { SWIPE_REPLY, replySwipeOffset, replySwipeReached, startsReplySwipe } from "../src/lib/swipe-reply";

// Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience », point
// 22) : le crayon « Nouveau message » en haut à droite de la liste des conversations, qui ouvre le choix de la personne
// (la recherche de profils de choisir-conversation) ; glisser un message vers la droite pour y répondre (le petit retour
// haptique au seuil, la barre « Réponse à … » au-dessus du champ, le message envoyé avec sa référence) ; « Répondre »
// reste une action de VoiceOver sur chaque bulle. La logique du geste sans rendu, puis les écrans lus comme du texte.

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

describe("le glissé pour répondre (lib/swipe-reply.ts)", () => {
  it("ne commence que vers la droite, franchement plus horizontal que vertical, après quelques points", () => {
    expect(startsReplySwipe(SWIPE_REPLY.start + 1, 0)).toBe(true);
    expect(startsReplySwipe(30, 10)).toBe(true);
    // Un défilement de la conversation, un geste vers la gauche, un toucher qui tremble : rien.
    expect(startsReplySwipe(30, 20)).toBe(false);
    expect(startsReplySwipe(-40, 0)).toBe(false);
    expect(startsReplySwipe(SWIPE_REPLY.start, 0)).toBe(false);
    expect(startsReplySwipe(Number.NaN, 0)).toBe(false);
  });

  it("la bulle suit le doigt (sans le saut du début) jusqu'au seuil, puis résiste, jamais au-delà de son maximum", () => {
    expect(replySwipeOffset(0)).toBe(0);
    expect(replySwipeOffset(-50)).toBe(0);
    expect(replySwipeOffset(SWIPE_REPLY.start)).toBe(0);
    expect(replySwipeOffset(SWIPE_REPLY.start + 20)).toBe(20);
    expect(replySwipeOffset(SWIPE_REPLY.start + SWIPE_REPLY.threshold)).toBe(SWIPE_REPLY.threshold);
    const beyond = replySwipeOffset(SWIPE_REPLY.start + SWIPE_REPLY.threshold + 30);
    expect(beyond).toBeGreaterThan(SWIPE_REPLY.threshold);
    expect(beyond).toBeLessThan(SWIPE_REPLY.threshold + 30);
    expect(replySwipeOffset(1000)).toBe(SWIPE_REPLY.max);
    expect(replySwipeOffset(Number.NaN)).toBe(0);
  });

  it("le seuil : atteint seulement à sa valeur ; le croquis (la bulle avance d'environ 44 points) reste en deçà du maximum", () => {
    expect(replySwipeReached(SWIPE_REPLY.threshold - 1)).toBe(false);
    expect(replySwipeReached(SWIPE_REPLY.threshold)).toBe(true);
    expect(SWIPE_REPLY.threshold).toBeLessThan(SWIPE_REPLY.max);
    expect(SWIPE_REPLY.threshold).toBeGreaterThanOrEqual(44);
  });
});

describe("le geste dans l'écran (components/swipe-to-reply.tsx)", () => {
  const swipe = read("components/swipe-to-reply.tsx");

  it("PanResponder et Animated seulement ; le doigt gardé une fois pris ; repris, la bulle revient sans répondre", () => {
    expect(swipe).toContain('import { Animated, PanResponder, Platform, type StyleProp, type ViewStyle } from "react-native";');
    expect(swipe).not.toMatch(/react-native-reanimated|react-native-gesture-handler/);
    expect(swipe).toContain("onMoveShouldSetPanResponder: (_event, gesture) => latest.current.onReply !== undefined && startsReplySwipe(gesture.dx, gesture.dy),");
    expect(swipe).toContain("onPanResponderTerminationRequest: () => false,");
    expect(swipe).toContain("onPanResponderRelease: () => settle(true),");
    expect(swipe).toContain("onPanResponderTerminate: () => settle(false),");
    expect(swipe).toContain("const reply = released && reached.current;");
  });

  it("le petit retour haptique, une seule fois, au moment où le seuil est franchi", () => {
    expect(swipe).toContain("if (now && !reached.current) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});");
    expect(swipe.match(/Haptics\.\w+Async/g)).toHaveLength(1);
  });

  it("le retour à sa place : le ressort commun ; « Réduire les animations » : un mouvement court, sans rebond", () => {
    expect(swipe).toMatch(
      /const back = reduceMotionNow\(\)\s+\? Animated\.timing\(offset, \{ toValue: 0, duration: duration\.quick, easing: easing\.standard, useNativeDriver \}\)\s+: Animated\.spring\(offset, \{ toValue: 0, \.\.\.spring\.settle, useNativeDriver \}\);/
    );
  });

  it("la flèche « Répondre » : de la famille des icônes, d'une couleur de la charte, cachée à VoiceOver, jamais touchable", () => {
    expect(swipe).toContain("<ReplyIcon size={ARROW_SIZE} tint={color.acier} />");
    expect(swipe).toContain('<Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"');
  });
});

describe("la conversation : glisser pour répondre, et VoiceOver", () => {
  const conversation = read("app/(app)/conversation.tsx");

  it("chaque bulle est posée dans le geste ; la copie soulevée au-dessus du menu ne glisse jamais", () => {
    // 1er janvier 2027 : ni l'original, pendant que sa copie est au-dessus du menu (le doigt qui l'a ouvert glisse vers les émojis).
    expect(conversation).toMatch(/<SwipeToReply style=\{\[styles\.bubbleWrap, [^\n]*covered \? styles\.covered : null\]\} onReply=\{lifted \|\| covered \? undefined : onSwipeReply\} onSwiping=\{onSwiping\}>/);
    // Fluidité (30 décembre 2026) : chaque ligne est mémorisée (ThreadRow, dans le même fichier) et reçoit des gestes qui ne changent
    // jamais d'identité ; le glissé passe par eux.
    expect(conversation).toContain("() => gestures.reply(message) : undefined}");
    expect(conversation).toMatch(/    reply: \(message\) => \{\s*if \(!menuOpen\) replyNow\(message\);\s*\},/);
    expect(conversation).toContain("onSwiping={gestures.swiping}");
    expect(conversation).toContain("    swiping: setSwiping,");
  });

  it("seulement là où « Répondre » est proposé, jamais sur le site ; la barre « Réponse à … », puis le champ prend le clavier", () => {
    expect(conversation).toContain('onSwipeReply={Platform.OS !== "web" && actions.includes("reply") ? () => gestures.reply(message) : undefined}');
    expect(conversation).toMatch(/setReplyTo\(replyTargetOf\(message, thread\?\.other\.displayName \?\? ""\)\);\s+inputRef\.current\?\.focus\(\);/);
    expect(conversation).toMatch(/<TextInput\s+ref=\{inputRef\}/);
    // Pendant le glissé, la conversation ne défile pas ; derrière un menu ouvert non plus (1er janvier 2027).
    expect(conversation).toContain("scrollEnabled={!swiping && !menuOpen}");
  });

  it("« Répondre » du menu en verre : la barre « Réponse à … » tout de suite, puis le champ prend le clavier une fois le menu replié (point 44) ; VoiceOver : tout de suite", () => {
    // Retours du build 12 dans le simulateur (17 décembre 2026) : le champ n'était pas actif, le clavier ne venait pas.
    const handle = conversation.slice(conversation.indexOf("function handleAction("), conversation.indexOf("async function handleAccept("));
    expect(handle).toMatch(/else if \(action === "reply"\) \{[^}]*setReplyTo\(replyTargetOf\(message, thread\?\.other\.displayName \?\? ""\)\);\s+afterSheet\.schedule\(\(\) => inputRef\.current\?\.focus\(\)\);\s+\}/);
    // Le délai commun après un menu : la fin signalée par le menu en verre (onDismissed), avec son secours.
    expect(conversation).toContain("onDismissed={afterSheet.flush}");
    // Fluidité (30 décembre 2026) : le glissé et VoiceOver partagent le même geste (replyNow), sans attente.
    const bubble = conversation.slice(conversation.indexOf("function handleBubbleAction("), conversation.indexOf("async function handleAccept("));
    expect(bubble).toMatch(/\} else if \(action === "reply"\) \{[^}]*replyNow\(message\);\s+\}/);
    expect(conversation).toMatch(/function replyNow\(message: ChatMessage\) \{\s+setReplyTo\(replyTargetOf\(message, thread\?\.other\.displayName \?\? ""\)\);\s+inputRef\.current\?\.focus\(\);\s+\}/);
  });

  it("la réponse part avec la référence du message (le serveur a les réponses : migration 0044)", () => {
    expect(conversation).toContain("...(replyTo ? { replyToId: replyTo.id } : {})");
  });

  it("« Répondre » ne dépend pas des réactions ; il suit le serveur et le droit d'écrire", () => {
    const received = { mine: false, deleted: false, liked: { mine: false, theirs: false }, post: null };
    expect(messageActionsFor(received, { actions: true, open: true, canWrite: true, reactions: true })).toContain("reply");
    expect(messageActionsFor(received, { actions: true, open: true, canWrite: false })).not.toContain("reply");
    expect(messageActionsFor(received, { actions: false, open: true, canWrite: true })).not.toContain("reply");
  });

  it("VoiceOver ne glisse pas : « Répondre » reste une action de chaque bulle où l'on peut répondre", () => {
    // 30 décembre 2026 : une action par pièce d'un essai envoyé, avant les réactions.
    expect(conversation).toContain("accessibilityActions={lifted ? undefined : [...triedPieces.map((piece, index) => ({ name: pieceActionName(index), label: triedPieceLabel(piece) })), ...reactionActions, ...actions.map((action) => ({ name: action, label: actionLabel(action) }))]}");
    expect(read("components/message-actions-sheet.tsx")).toContain("reply: t.messageActions.reply,");
    expect(fr.messageActions.reply).toBe("Répondre");
    expect(en.messageActions.reply).toBe("Reply");
  });
});

describe("le crayon « Nouveau message »", () => {
  const list = read("app/(app)/(tabs)/messages.tsx");
  const choose = read("app/(app)/choisir-conversation.tsx");

  it("en haut à droite de la liste : 44 points, nommé pour VoiceOver, il ouvre le choix de la personne sans rien de joint", () => {
    // Nouveau look (version 6) : le bouton de barre commun (components/screen-header.tsx).
    const button = /right=\{\s*<HeaderButton([\s\S]*?)\/>\s*\}\s*\/>/.exec(list);
    expect(button).not.toBeNull();
    expect(button![1]).toContain("icon={<ComposeIcon size={HEADER_ICON_SIZE} tint={color.encre} />}");
    expect(button![1]).toContain('onPress={() => router.push("/choisir-conversation")}');
    expect(button![1]).toContain("label={t.messages.newMessage}");
    const header = read("components/screen-header.tsx");
    const common = header.slice(header.indexOf("export function HeaderButton({"), header.indexOf("const styles = "));
    expect(common).toContain('accessibilityRole="button"');
    expect(common).toContain("accessibilityLabel = label,");
    expect(common).toContain("accessibilityLabel={accessibilityLabel}");
    expect(common).toContain("style={withPressed(icon ? [styles.side, edge ? barIconEdge(edge) : null] : styles.word)}");
    expect(header).toContain('\n  side: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },');
    // Croquis 53 : racine de l'onglet, sa zone de 44 pt dépasse dans la marge (le bord du crayon sur celui du contenu).
    expect(button![1]).toContain('edge="compose"');
    expect(header).toContain("return { marginRight: space.page - BAR_RIGHT - (size.touchTarget - iconSize) / 2 - iconEdge(icon, iconSize) };");
    expect(read("components/message-icons.tsx")).toContain("export function ComposeIcon(");
  });

  it("le choix sans carte jointe : « Nouveau message », le champ en premier, les lignes « Écrire à … », retour aux messages", () => {
    expect(choose).toContain("const compose = !wishId && !matchId && !postId;");
    expect(choose).toContain("title={compose ? t.messages.newMessage : t.messages.chooseTitle}");
    expect(choose).toContain("(compose ? t.messages.messageButtonLabel(name) : t.messages.chooseLabel(name))");
    expect(choose).toContain('else if (compose) router.replace("/messages");');
    // Le même champ (la même recherche, la même montée en haut de l'écran), au-dessus des conversations. Nouveau look
    // (version 6) : avec une carte jointe aussi (avant : dessous, loin après une longue liste) ; « Écrire à une autre
    // personne », qui était le titre au-dessus du champ, reste dit par VoiceOver.
    expect(choose.match(/<SearchField\b/g)).toHaveLength(1);
    expect(choose).not.toMatch(/<TextInput\b/);
    expect(choose.match(/\{searchField\}/g)).toHaveLength(1);
    expect(choose.indexOf("{searchField}")).toBeGreaterThan(-1);
    expect(choose.indexOf("{searchField}")).toBeLessThan(choose.indexOf("{searching ? null : (\n          <>"));
    expect(choose).toContain("accessibilityHint={compose ? undefined : t.messages.chooseSomeoneElse}");
    // Rien de joint : la conversation choisie s'ouvre telle quelle (`attached` est vide).
    expect(choose).toContain('router.replace({ pathname: "/conversation", params: { userId: person.id, ...attached } })');
  });

  it("textes FR / EN : la même clé, à la fin de la section des messages, dans les deux catalogues", () => {
    expect(fr.messages.newMessage).toBe("Nouveau message");
    expect(en.messages.newMessage).toBe("New message");
    expect(Object.keys(fr.messages).at(-1)).toBe("newMessage");
    expect(Object.keys(en.messages).at(-1)).toBe("newMessage");
    expect(fr.messages.messageButtonLabel("nora.b")).toBe("Écrire à nora.b");
    expect(en.messages.messageButtonLabel("nora.b")).toBe("Write to nora.b");
  });
});
