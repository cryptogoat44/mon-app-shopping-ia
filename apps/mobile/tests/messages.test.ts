import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MESSAGE_MAX_LENGTH, type ChatMessage, type ConversationSendMode, type ConversationSummary, type ModerationNotice } from "@monapp/shared-types";
import { setActiveLocale, t } from "../src/i18n";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import {
  INITIAL_POLL,
  POLL_BASE_MS,
  POLL_ERROR_MAX_MS,
  POLL_IDLE_MAX_MS,
  activityUnread,
  canSend,
  draftAfterSend,
  canWrite,
  composerNotice,
  conversationPreview,
  hasNewFromOther,
  mergeMessages,
  messagesEntry,
  messagesStatus,
  newestCreatedAt,
  nextPoll,
  onMessagesStatus,
  readMessagesStatus,
  setMessagesStatus,
  unreadBadge,
  messageSpokenLabel,
  wishCardPrice,
} from "../src/lib/conversations";
import { moderationNoticeLines, systemNotificationLines } from "../src/lib/moderation-labels";

// Lot messages : messages privés entre membres. La logique des écrans, sans
// rendu (entrée « Messages » cachée sans la messagerie, liste et non-lus,
// invitations, envie jointe, relecture), et les textes FR / EN.

afterEach(() => {
  setActiveLocale("fr");
  setMessagesStatus({ enabled: false, unreadCount: 0 });
});

const summary = (overrides: Partial<ConversationSummary>): ConversationSummary => ({
  id: "c1",
  other: { id: "u2", username: "alexis", displayName: "Alexis", avatarUrl: null },
  state: "open",
  lastMessage: { text: "Bonjour", hasWish: false, mine: false, hidden: false, createdAt: "2026-11-08T10:00:00.000000+00:00" },
  lastMessageAt: "2026-11-08T10:00:00.000000+00:00",
  unread: false,
  ...overrides,
});

const message = (id: string, createdAt: string, mine = false): ChatMessage => ({ id, mine, text: id, wish: null, createdAt });

// Croquis 21 « Messages en haut à droite » (validé par le fondateur le 15 décembre 2026, comme Instagram), puis croquis
// 53, variante A (validé le 16 décembre 2026 : « Messages devient l'onglet central ») : l'entrée des messages est
// l'onglet Messages, au milieu de la barre du bas, avec le nombre de non lus ; plus d'icône en haut du Fil ni du
// Spotter ; l'onglet Activité ne garde que les notifications.
describe("l'onglet Messages de la barre du bas (avant : l'icône en haut du Fil et du Spotter, une ligne de l'Activité)", () => {
  it("cachée quand la messagerie n'est pas disponible (serveur sans 0032, ancien serveur, réponse illisible)", () => {
    for (const body of [{ enabled: false, unreadCount: 3 }, null, "Not Found", { error: "messages_unavailable" }, { enabled: "oui", unreadCount: 2 }]) {
      const status = readMessagesStatus(body);
      expect(status).toEqual({ enabled: false, unreadCount: 0, push: false, actions: false, reactions: false, reactionEmojis: false, activityPush: false });
      expect(messagesEntry(status)).toBeNull();
    }
  });

  it("visible avec le nombre de conversations non lues ; VoiceOver : « Messages, 3 non lus » (le croquis)", () => {
    expect(messagesEntry(readMessagesStatus({ enabled: true, unreadCount: 0 }))).toEqual({ label: "Messages", badge: null });
    expect(messagesEntry(readMessagesStatus({ enabled: true, unreadCount: 3 }))).toEqual({ label: "Messages, 3\u00a0non lus", badge: "3" });
    expect(messagesEntry(readMessagesStatus({ enabled: true, unreadCount: 1 }))?.label).toBe("Messages, 1\u00a0non lu");
    expect(unreadBadge(120)).toBe("99+");
    expect(readMessagesStatus({ enabled: true, unreadCount: -2 })).toEqual({ enabled: true, unreadCount: 0, push: false, actions: false, reactions: false, reactionEmojis: false, activityPush: false });
  });

  it("la pastille de l'onglet Activité ne compte plus les messages (ils ont leur compteur sur l'onglet Messages) ; les notifications toujours", () => {
    expect(activityUnread(2, { enabled: true, unreadCount: 3 })).toBe(2);
    expect(activityUnread(2, { enabled: false, unreadCount: 3 })).toBe(2);
    expect(activityUnread(0, { enabled: true, unreadCount: 3 })).toBe(0);
    expect(activityUnread(4)).toBe(4);
  });

  it("l'état est partagé entre les écrans : prévenus seulement s'il change", () => {
    const seen: number[] = [];
    const stop = onMessagesStatus((status) => seen.push(status.unreadCount));
    setMessagesStatus({ enabled: true, unreadCount: 2 });
    setMessagesStatus({ enabled: true, unreadCount: 2 });
    setMessagesStatus({ enabled: true, unreadCount: 0 });
    stop();
    setMessagesStatus({ enabled: true, unreadCount: 9 });
    expect(seen).toEqual([2, 0]);
    expect(messagesStatus()).toEqual({ enabled: true, unreadCount: 9 });
  });

  it("l'onglet suit messagesEntry : « Messages, 3 non lus » et le compteur ; plus d'icône des messages en haut du Fil ni du Spotter", () => {
    const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
    const layout = read("app/(app)/(tabs)/_layout.tsx");
    const tab = layout.slice(layout.indexOf('name="messages"'), layout.indexOf('name="activite"'));
    expect(layout).toContain("const messagesTab = messagesEntry(messages);");
    // VoiceOver : le nombre est dans le libellé, comme « Activité, 2 non lues » ; la pastille : seulement s'il y a du
    // non-lu (« 99+ » au-delà de 99).
    expect(tab).toContain("tabBarAccessibilityLabel: messagesTab?.label ?? t.messages.title,");
    expect(tab).toContain("tabBarBadge: messagesTab?.badge ?? undefined,");
    // L'icône déjà utilisée pour les messages (la bulle), pleine quand l'onglet est choisi.
    expect(tab).toContain("<MessagesIcon size={TAB_ICON_SIZE} strokeWidth={TAB_ICON_STROKE} tint={String(tint)} filled={focused} />");
    // Le compteur dessiné par la barre commune, sans recevoir le doigt ni être relu par VoiceOver (il est dans le libellé).
    const bar = read("components/tab-bar.tsx");
    expect(bar).toContain('count={typeof badge === "number" ? String(badge) : badge || undefined}');
    expect(bar).toMatch(/\{badge && count \? \(\s*<Pop active atMount from=\{0\.4\} style=\{styles\.count\}>\s*<NoticeFill \/>\s*<Text style=\{styles\.countText\} allowFontScaling=\{false\} numberOfLines=\{1\} accessible=\{false\}>/);
    // Version 8 : le fond en dégradé (components/notice-fill.tsx), caché à VoiceOver et sans recevoir le doigt.
    expect(read("components/notice-fill.tsx")).toContain('<View style={styles.fill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">');
    // Refusé : l'ancienne icône en haut à droite (croquis 21), sur le Fil, le Spotter ou ailleurs.
    expect(existsSync(join(__dirname, "../src/components/messages-button.tsx"))).toBe(false);
    for (const file of ["app/(app)/(tabs)/feed/index.tsx", "app/(app)/(tabs)/index.tsx"]) {
      expect(read(file), file).not.toMatch(/MessagesButton|entree-messages|spotter-messages|"\/messages"/);
    }
  });

  it("refusé : la ligne « Messages » dans l'onglet Activité, qui ne montre plus que les notifications", () => {
    const source = readFileSync(join(__dirname, "../src/app/(app)/(tabs)/activite.tsx"), "utf8");
    expect(source).not.toMatch(/MessagesEntry|messagesEntry|entree-messages|"\/messages"/);
    // Les notifications et les demandes d'abonnement restent.
    // Analyse « fluidité » du 16 décembre 2026 : une liste qui ne monte que les lignes à l'écran.
    // Fluidité (30 décembre 2026) : les lignes de l'Activité sont mémorisées ; leurs gestes ne changent jamais d'identité.
    expect(source).toContain("renderItem={renderItem}");
    expect(source).toContain("<NotificationRow notification={item} actor={item.actor} gestures={gestures} />");
    expect(source).toContain("<RequestsEntry count={requestsCount}");
  });
});

describe("liste des conversations", () => {
  it("aperçu : le texte, « Vous : » pour son propre message, une envie seule, un message indisponible", () => {
    expect(conversationPreview(summary({}))).toBe("Bonjour");
    expect(conversationPreview(summary({ lastMessage: { text: "Regarde", hasWish: true, mine: true, hidden: false, createdAt: "x" } }))).toBe("Vous : Regarde");
    expect(conversationPreview(summary({ lastMessage: { text: null, hasWish: true, mine: false, hidden: false, createdAt: "x" } }))).toBe("Envie partagée");
    expect(conversationPreview(summary({ lastMessage: { text: null, hasWish: false, mine: false, hidden: true, createdAt: "x" } }))).toBe("Message indisponible");
  });

  it("invitation envoyée : « en attente de réponse », jamais si elle a été refusée (rien ne le dit)", () => {
    const sent = summary({ state: "invitation_sent", lastMessage: { text: "Bonjour", hasWish: false, mine: true, hidden: false, createdAt: "x" } });
    expect(conversationPreview(sent)).toBe("Invitation envoyée, en attente de réponse");
  });

  it("libellé lu par VoiceOver : le nom, « non lu », l'aperçu", () => {
    expect(t.messages.rowLabel("Alexis", "Bonjour", true)).toBe("Alexis, non lu. Bonjour");
    expect(t.messages.rowLabel("Alexis", "Bonjour", false)).toBe("Alexis. Bonjour");
  });
});

describe("invitations : accepter, refuser, bloquer", () => {
  const modes: ConversationSendMode[] = ["direct", "invitation", "waiting", "answer", "not_allowed"];

  it("on n'écrit que dans une conversation ouverte, ou pour envoyer l'invitation", () => {
    expect(modes.filter(canWrite)).toEqual(["direct", "invitation"]);
  });

  it("chaque situation est expliquée sous la conversation", () => {
    expect(composerNotice("direct", "Alexis")).toBeNull();
    expect(composerNotice("invitation", "Alexis")).toBe(
      "Ce premier message est une invitation : Alexis pourra l'accepter ou la refuser. Vous ne pourrez plus écrire avant sa réponse."
    );
    expect(composerNotice("waiting", "Alexis")).toBe("Invitation envoyée. Vous pourrez écrire de nouveau quand Alexis l'aura acceptée.");
    expect(composerNotice("answer", "Alexis")).toBe("Alexis vous invite à discuter. Acceptez pour lui répondre.");
    expect(composerNotice("not_allowed", "Alexis")).toBe("Alexis ne reçoit pas de messages de votre part pour le moment.");
  });

  it("l'écran d'une invitation reçue propose Accepter, Refuser (confirmé) et Bloquer", () => {
    const source = readFileSync(join(__dirname, "../src/app/(app)/conversation.tsx"), "utf8");
    for (const text of ["t.messages.accept", "t.messages.decline", "t.messages.block", "t.messages.declineConfirm", "acceptInvitation(", "declineInvitation("]) {
      expect(source).toContain(text);
    }
    // Charte d'homogénéité (R3, 16 décembre 2026) : l'alerte au centre, la question et une ligne, « Refuser » en rouge.
    expect(t.messages.declineConfirm).toBe("Refuser cette invitation\u00a0?");
    expect(t.messages.declineConfirmLine).toBe("Cette personne n'en sera pas prévenue.");
    expect(t.messages.declineConfirmCta).toBe("Refuser");
    expect(source).toContain("confirmDestructive({\n      title: t.messages.declineConfirm,\n      message: t.messages.declineConfirmLine,\n      confirmLabel: t.messages.declineConfirmCta,\n      onConfirm: () => void handleDecline(),");
  });

  it("signaler un message reçu passe par le menu « Signaler / Bloquer » existant", () => {
    const menu = readFileSync(join(__dirname, "../src/components/report-block-menu.tsx"), "utf8");
    expect(menu).toContain("await reportContent(reportRequest(target, reason));");
    // La demande elle-même : lib/report-target.ts (lot modération des collections).
    const target = readFileSync(join(__dirname, "../src/lib/report-target.ts"), "utf8");
    expect(target).toContain('{ targetType: "message", targetId: messageId, reason }');
    expect(t.messages.reportMessage).toBe("Signaler ce message");
  });

  // Règle 1.2 d'Apple : le signalement ne doit pas dépendre d'un geste caché.
  // Build 11 (croquis « Conversation » validé par le fondateur le 14 décembre 2026) : plus de bouton « ••• » à côté
  // des bulles. L'appui long ouvre le menu en verre ; VoiceOver garde chaque action sur la bulle elle-même (rotor) ;
  // « Signaler ou bloquer » la personne reste toujours visible dans l'en-tête.
  it("plus de « ••• » à côté des bulles : l'appui long ouvre le menu des actions, VoiceOver les garde toutes sur la bulle, l'en-tête garde « Signaler ou bloquer »", () => {
    const screen = readFileSync(join(__dirname, "../src/app/(app)/conversation.tsx"), "utf8");
    const bubble = screen.slice(screen.indexOf("function Bubble("), screen.indexOf("// Une conversation (lot messages)"));
    // Refusé : le retour d'un bouton « ••• » dans la bulle.
    expect(bubble).not.toContain("<MoreIcon");
    expect(screen).not.toContain("bubbleMore");
    // L'appui long, pour CE message : seulement s'il y a une action à proposer, jamais sur la copie soulevée au-dessus du menu.
    expect(bubble).toContain("const longPress = actions.length > 0 && !lifted ? handleLongPress : undefined;");
    expect(bubble).toContain("onLongPress={longPress}");
    // Une publication seule n'a pas de bulle autour d'elle : la carte, qui capte le doigt, transmet l'appui long.
    expect(bubble).toContain("<MessagePostCard card={message.post} onOpen={onOpenPost} onLongPress={longPress} />");
    // Il mesure le message, pour poser le menu juste dessous.
    expect(bubble).toContain("node.measureInWindow((x, y, width, height) => {");
    // Recette du lot 8 (point 77) : et son texte (sa hauteur, celle d'une ligne), pour n'en montrer que le début au menu.
    expect(bubble).toContain("text.measureInWindow((_textX, _textY, _textWidth, textHeight) => onOptions({ x, y, width, height, text: textHeight > 0 ? { height: textHeight, line: textLine } : undefined }));");
    // VoiceOver : chaque action du menu, avec le même libellé, sur la bulle elle-même (rotor « Actions »). Lot réactions
    // (build 11) : une action par réaction avant elles, comme la capsule est au-dessus du menu.
    // « Avis » (30 décembre 2026) : sur un essai envoyé, une action par pièce essayée, avant elles.
    expect(bubble).toContain(
      "accessibilityActions={lifted ? undefined : [...triedPieces.map((piece, index) => ({ name: pieceActionName(index), label: triedPieceLabel(piece) })), ...reactionActions, ...actions.map((action) => ({ name: action, label: actionLabel(action) }))]}"
    );
    expect(bubble).toContain("onAccessibilityAction={handleAccessibilityAction}");
    // Analyse VoiceOver du 16 décembre 2026 : la bulle dit qui l'a écrite, son contenu et l'heure, en une phrase.
    expect(bubble).toContain("accessibilityLabel={messageSpokenLabel(message, otherName, getActiveLocale())}");
    // Rendu sans condition de plateforme.
    // Fluidité (30 décembre 2026) : la bulle s'arrête à sa ligne mémorisée (ThreadRow), qui, elle, choisit ce qui n'est que du site.
    expect(bubble.slice(0, bubble.indexOf("type ThreadGestures"))).not.toContain("Platform.OS");
    // Les actions de VoiceOver : « Supprimer » passe par la confirmation ; « Signaler » par le menu existant, à l'étape
    // des raisons (aucun menu à attendre : rien ne se ferme) ; « Copier » et « Transférer » (croquis 59) tout de suite ;
    // le reste comme depuis le menu.
    const voice = screen.slice(screen.indexOf("function handleBubbleAction("), screen.indexOf("async function handleAccept("));
    expect(voice).toContain('if (action === "delete") {');
    // Charte d'homogénéité (R3) : l'alerte au centre, tout de suite.
    expect(voice).toContain("askDelete(message);");
    expect(voice).toContain('} else if (action === "report") {');
    expect(voice).toContain('setMenuStep("report");');
    expect(voice).toContain('} else if (action === "copy") {\n      copyMessage(message, false);');
    expect(voice).toContain('} else if (action === "forward") {\n      setForwardOf(message);');
    expect(voice).toContain("handleAction(message, action);");
    // L'en-tête : « Signaler ou bloquer » la personne, toujours visible, sans condition de plateforme.
    // Charte d'homogénéité (R2, croquis 24) : le menu d'iOS accroché au « ••• » (la feuille commune sur le site).
    expect(screen).toMatch(/<ActionMenu label=\{t\.messages\.more\} actions=\{profileActions\} testID="conversation-options">\s*<MoreIcon size=\{HEADER_ICON_SIZE\} tint=\{color\.encre\} \/>/);
    // (Lot « messages vus » : chaque message est dans un bloc qui porte sa clé, avec sa mention « Vu » ou « Envoyé ».
    // Version 9 : ce bloc est celui qui monte à sa place quand on vient d'envoyer, components/rise.tsx.)
    // Fluidité (30 décembre 2026) : ce bloc est la ligne mémorisée ThreadRow, qui porte la clé ; ses gestes ne changent jamais d'identité.
    expect(screen).toMatch(/<ThreadRow\s+key=\{message\.id\}\s+message=\{message\}/);
    expect(screen).toContain("rising={message.id === risingId}");
    expect(screen).toMatch(/<Rise active=\{rising\} shift=\{SENT_SHIFT\}>\s*<Bubble\s+message=\{message\}/);
    expect(screen).toContain("onOptions={(anchor) => gestures.options(message, anchor, position)}");
    expect(screen).toContain("options: openOptions,");
    expect(screen).toContain("onAction={(action) => gestures.action(message, action)}");
    expect(screen).toContain("action: handleBubbleAction,");
    // Deux bulles : celle de chaque message, et sa copie soulevée au-dessus du menu, sans actions.
    expect(screen.match(/<Bubble\s/g)).toHaveLength(2);
    const preview = screen.slice(screen.indexOf("preview={"), screen.indexOf("onClose={() => setSheetFor(null)}"));
    expect(preview).toContain("actions={[]}");
    expect(preview).toContain("lifted");
    // Un message reçu a toujours « Signaler » (lib/conversations.ts, messageActionsFor) : seul, le menu existant
    // (« Signaler » et « Bloquer ») s'ouvre directement, comme avant ; sinon le menu des actions lui passe la main.
    // Lot réactions (build 11) : quand on peut réagir, toujours le menu en verre (sa capsule des réactions).
    const open = screen.slice(screen.indexOf("function openOptions("), screen.indexOf("async function toggleLike("));
    expect(open).toContain('if (!reacting && list.every((action) => action === "report")) {');
    expect(open).toContain("setMenuFor(message);");
    expect(screen).toContain('setMenuStep("report");');
    expect(screen).toContain("messageId={menuFor?.id}");
    expect(screen).toContain("initialStep={menuStep}");
    // Le message signalé quitte l'écran (et une réponse qui le citait ne le montre plus).
    expect(screen).toContain("setMessages((current) => withoutContent(current, reportedId, true));");
  });

  // Après la revue du build 11 : react-native-web ignore accessibilityActions, et l'appui long ne se voit pas. Sur le
  // site seulement, un bouton « ••• » nommé, atteint au clavier, ouvre le même menu ; l'iPhone garde le croquis.
  it("sur le site seulement : un « ••• » nommé à côté de la bulle ouvre le même menu (clavier, lecteur d'écran)", () => {
    const screen = readFileSync(join(__dirname, "../src/app/(app)/conversation.tsx"), "utf8");
    const bubble = screen.slice(screen.indexOf("function Bubble("), screen.indexOf("// Une conversation (lot messages)"));
    const button = screen.slice(screen.indexOf("function WebMessageOptions("), screen.indexOf("// Un message. Lot « messages, plus de confort »"));
    // Un vrai bouton, nommé, avec ce qu'il permet (comme l'ancien « ••• »).
    expect(button).toContain('accessibilityRole="button"');
    expect(button).toContain("accessibilityLabel={t.messages.messageOptions}");
    expect(button).toContain("accessibilityHint={message.mine ? t.messageActions.optionsHint : t.messages.messageOptionsHint}");
    expect(button).toContain("<MoreIcon size={16} tint={color.acier} />");
    expect(button).toContain("testID={`message-options-${message.id}`}");
    // Seulement sur le site, et seulement s'il y a une action ; il ouvre le menu des actions de CE message.
    // Fluidité (30 décembre 2026) : choisi dans la ligne mémorisée (ThreadRow), plus dans l'écran.
    expect(screen).toContain('aside={Platform.OS === "web" && actions.length > 0 ? <WebMessageOptions message={message} onPress={() => gestures.options(message, null, position)} /> : null}');
    expect(screen.match(/<WebMessageOptions /g)).toHaveLength(1);
    // La bulle le pose à côté d'elle, côté milieu de l'écran, sans rien savoir de la plateforme ; la copie soulevée n'en a pas.
    expect(bubble).toContain("{message.mine ? aside : null}");
    expect(bubble).toContain("{message.mine ? null : aside}");
    const preview = screen.slice(screen.indexOf("preview={"), screen.indexOf("onClose={() => setSheetFor(null)}"));
    expect(preview).not.toContain("aside");
  });

  it("le bouton dit à quoi il sert, en français et en anglais", () => {
    expect(fr.messages.messageOptions).toBe("Options pour ce message");
    // Croquis 59 : ce que le menu d'un message reçu propose maintenant (« Bloquer » est dans le « ••• » de l'en-tête).
    expect(fr.messages.messageOptionsHint).toBe("Répondre à ce message, le copier, le transférer ou le signaler");
    expect(fr.messageActions.optionsHint).toBe("Répondre à ce message, le copier, le transférer ou le supprimer");
    expect(en.messages.messageOptions).toBe("Options for this message");
    expect(en.messages.messageOptionsHint).toBe("Reply to this message, copy, forward or report it");
    expect(en.messageActions.optionsHint).toBe("Reply to this message, copy, forward or delete it");
    expect(en.messages.reportMessage).toBe("Report this message");
  });
});

describe("envoi et envie jointe", () => {
  it("un texte non vide, ou une envie seule ; jamais au-delà de 1 000 caractères", () => {
    expect(canSend("   ", null, MESSAGE_MAX_LENGTH)).toBe(false);
    expect(canSend("   ", "envie-1", MESSAGE_MAX_LENGTH)).toBe(true);
    expect(canSend(" Bonjour ", null, MESSAGE_MAX_LENGTH)).toBe(true);
    expect(canSend("a".repeat(MESSAGE_MAX_LENGTH + 1), null, MESSAGE_MAX_LENGTH)).toBe(false);
    expect(canSend(` ${"a".repeat(MESSAGE_MAX_LENGTH)} `, null, MESSAGE_MAX_LENGTH)).toBe(true);
  });

  // Ménage d'avant le build 16 (erreurs-4) : le champ se vidait en entier à la réponse du serveur ; sur un réseau lent, le
  // message suivant, déjà commencé, était perdu.
  it("message parti : seul son texte quitte le champ, ce qui a été écrit pendant l'envoi reste", () => {
    // Rien d'écrit pendant l'envoi : vidé, comme avant.
    expect(draftAfterSend("Bonjour", "Bonjour")).toBe("");
    expect(draftAfterSend("Bonjour ", "Bonjour ")).toBe("");
    expect(draftAfterSend("Bonjour", " Bonjour ")).toBe("");
    // La suite, sans l'espace ni le retour à la ligne qui la séparait du message parti.
    expect(draftAfterSend("Bonjour tu viens", "Bonjour")).toBe("tu viens");
    expect(draftAfterSend("Bonjour \ntu viens ? ", "Bonjour ")).toBe("tu viens ? ");
    // Effacé puis remplacé pendant l'envoi : rien n'est retiré.
    expect(draftAfterSend("Tu viens ?", "Bonjour")).toBe("Tu viens ?");
    expect(draftAfterSend("", "Bonjour")).toBe("");
    // Relecture du ménage : iOS pose sa correction automatique en fermant le clavier, le dernier mot change ; le message est
    // parti, son texte ne doit pas rester dans le champ. Un seul mot, ou autre chose qui change : gardé.
    expect(draftAfterSend("à demain pour le bonjour", "à demain pour le bonjout")).toBe("");
    expect(draftAfterSend("à demain pour le bonjour ", "à demain  pour le bonjout")).toBe("");
    expect(draftAfterSend("Non", "Oui")).toBe("Non");
    expect(draftAfterSend("à lundi pour le bonjour", "à demain pour le bonjour")).toBe("à lundi pour le bonjour");
    // Essai du build 16 (4 fois sur 4) : la suite collée au dernier mot passait pour une correction d'iOS, et se perdait.
    expect(draftAfterSend("tu viensheu", "tu viens")).toBe("heu");
    expect(draftAfterSend("tu viens heu", "tu viens")).toBe("heu");
    expect(draftAfterSend("tu viensheu tu ", "tu viens")).toBe("heu tu ");
    expect(draftAfterSend("tu viens?", "tu  viens")).toBe("?");
    expect(draftAfterSend("tu viens", "tu  viens")).toBe("");
    expect(draftAfterSend("tu viensheu", " tu viens ")).toBe("heu");
    // Une pièce envoyée sans un mot : ce qui a été écrit pendant l'envoi reste tel quel ; des espaces seuls, non.
    expect(draftAfterSend(" Regarde", "")).toBe(" Regarde");
    expect(draftAfterSend("  ", "")).toBe("");
  });

  it("l'écran : le champ et le brouillon gardé suivent cette règle, à l'envoi comme pour un message déjà arrivé", () => {
    const screen = readFileSync(join(__dirname, "../src/app/(app)/conversation.tsx"), "utf8");
    const send = screen.slice(screen.indexOf("async function handleSend("), screen.indexOf("// ---- Lot « messages, plus de confort » ----"));
    // Le curseur suit la fin de ce qui reste ; une lettre tapée entre-temps l'annule.
    expect(screen).toContain("caretToEnd.current = false;\n    setDraftText(text);");
    expect(screen).toContain("inputRef.current.setSelection(draft.length, draft.length)");
    // Le texte ACTUEL du champ (et non celui du début de l'envoi).
    expect(screen).toContain("setDraftText((current) => draftAfterSend(current, sent));");
    expect(screen).toContain('const left = draftAfterSend(drafts.get(draftFor) ?? "", sent);');
    expect(send.match(/removeSentDraft\(draft\);/g)).toHaveLength(2);
    expect(send.match(/removeSentText\(draft\);/g)).toHaveLength(2);
    expect(send).not.toContain('setDraft("")');
    expect(send).not.toContain("drafts.delete(");
  });

  it("prix de la carte de l'envie, dans la langue de l'app", () => {
    expect(wishCardPrice({ priceMin: 129, currency: "EUR" }, "fr")).toBe("129 €");
    expect(wishCardPrice({ priceMin: 129.5, currency: "EUR" }, "en")).toBe("€129.50");
    expect(wishCardPrice({ priceMin: null, currency: "EUR" }, "fr")).toBeNull();
  });

  it("la carte montre la copie de Spotto (jamais l'image du marchand) et le lien de la boutique, mention affiliée comprise", () => {
    const card = readFileSync(join(__dirname, "../src/components/message-wish-card.tsx"), "utf8");
    // Version 6 : la vignette d'abord, puis l'image nette ; les deux sont la copie de Spotto (le serveur ne donne jamais
    // celle du marchand : tests/messagerie.test.ts du serveur).
    expect(card).toContain("<MessagePhoto hdUri={card.imageUrl} uri={card.imageThumbUrl} label={t.messages.wishLabel(card.title)} />");
    expect(card).not.toMatch(/merchantImage|originalImage|Uri=\{card\.merchant/);
    // La photo du partage passe ces deux adresses telles quelles à l'image, avec son libellé pour VoiceOver.
    const photo = readFileSync(join(__dirname, "../src/components/message-photo.tsx"), "utf8");
    expect(photo).toMatch(/<SpotImage hdUri=\{hdUri\} fallbackUri=\{uri\} [^>]*accessibilityLabel=\{label\} \/>/);
    // La boutique : dans son lien ; écrite en gris quand il n'y a pas de lien.
    expect(card).toContain("url={card.merchantUrl}");
    expect(card).toContain("merchantName={card.merchantName}");
    expect(card).toMatch(/\) : card\.merchantName \? \(\s*<Text style=\{styles\.shop\} numberOfLines=\{1\}>\s*\{card\.merchantName\}/);
    // La mention « Lien affilié » : affichée par le bouton lui-même (affiliate-mention.test.ts).
    expect(card).toContain("isAffiliate={card.isAffiliate}");
    expect(card).not.toContain("t.result.affiliateDisclosure");
  });
});

describe("relecture (pas de temps réel)", () => {
  it("toutes les 5 s, puis plus lentement quand rien ne bouge (30 s au plus), et en cas d'échec (60 s au plus)", () => {
    expect(INITIAL_POLL.delay).toBe(POLL_BASE_MS);
    let state = INITIAL_POLL;
    const delays: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      state = nextPoll(state, "same");
      delays.push(state.delay);
    }
    expect(delays.slice(0, 2)).toEqual([5_000, 5_000]);
    expect(delays[2]).toBe(7_500);
    expect(Math.max(...delays)).toBe(POLL_IDLE_MAX_MS);
    expect(nextPoll(state, "new")).toEqual(INITIAL_POLL);
    let failing = INITIAL_POLL;
    for (let i = 0; i < 8; i += 1) failing = nextPoll(failing, "error");
    expect(failing.delay).toBe(POLL_ERROR_MAX_MS);
  });

  it("messages réunis sans doublon, dans l'ordre ; curseur de relecture ; nouveau message de l'autre", () => {
    const a = message("a", "2026-11-08T10:00:00.100000+00:00", true);
    const b = message("b", "2026-11-08T10:00:01.000000+00:00");
    const c = message("c", "2026-11-08T10:00:02.000000+00:00");
    const merged = mergeMessages([a, b], [b, c]);
    expect(merged.map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(mergeMessages([c], [a]).map((m) => m.id)).toEqual(["a", "c"]);
    expect(newestCreatedAt(merged)).toBe(c.createdAt);
    expect(newestCreatedAt([])).toBeNull();
    expect(hasNewFromOther([a, b], merged)).toBe(true);
    expect(hasNewFromOther([a, b], [a, b, message("d", "2026-11-08T10:00:03Z", true)])).toBe(false);
  });
});

describe("textes FR / EN", () => {
  it("les deux catalogues ont les mêmes clés pour les messages", () => {
    expect(Object.keys(en.messages)).toEqual(Object.keys(fr.messages));
  });

  it("en anglais", () => {
    setActiveLocale("en");
    expect(t.messages.title).toBe("Messages");
    expect(messagesEntry({ enabled: true, unreadCount: 2 })?.label).toBe("Messages, 2 unread");
    expect(composerNotice("waiting", "Alexis")).toBe("Invitation sent. You'll be able to write again once Alexis accepts it.");
    expect(conversationPreview(summary({ lastMessage: { text: "Hi", hasWish: false, mine: true, hidden: false, createdAt: "x" } }))).toBe("You: Hi");
    expect(t.settings.messagesFromTitle).toBe("Who can write to me");
  });

  it("vouvoiement en français", () => {
    const texts = Object.values(fr.messages).map((value) => (typeof value === "function" ? (value as (...args: unknown[]) => string)("Alexis", "Bonjour", 2) : value));
    for (const text of texts) expect(String(text)).not.toMatch(/\b(tu|toi|ton|ta|tes|t')\b/i);
  });

  it("modération : message masqué ou rétabli, signalement d'un message traité", () => {
    const notice = (action: ModerationNotice["action"]): ModerationNotice => ({ action, targetType: "message", reason: "harassment", note: null });
    expect(moderationNoticeLines(notice("hide"))[0]).toBe("Un message que vous avez envoyé a été masqué par la modération.");
    expect(moderationNoticeLines(notice("restore"))[0]).toBe("Un message que vous avez envoyé a été rétabli.");
    expect(
      systemNotificationLines({ id: "n", type: "report_handled", actor: null, createdAt: "x", read: false, postId: null, moderation: null, reportedType: "message" })
    ).toEqual(["Votre signalement d'un message a été traité. Merci."]);
    setActiveLocale("en");
    expect(moderationNoticeLines(notice("hide"))[0]).toBe("A message you sent was hidden by moderation.");
  });
});

// Analyse VoiceOver du 16 décembre 2026 (WCAG 1.3.1) : une bulle dit qui l'a écrite et à quelle heure ; à l'écran, seuls
// le côté, la couleur et la ligne de date le disaient.
describe("ce que VoiceOver lit pour un message", () => {
  const base: ChatMessage = { id: "m1", mine: false, text: "Salut", wish: null, createdAt: new Date(2026, 11, 16, 14, 28).toISOString() };

  it("l'auteur (« Vous » ou le prénom), le contenu, puis l'heure", () => {
    expect(messageSpokenLabel(base, "Marie", "fr")).toBe("Marie\u00a0: Salut. 14 h 28");
    expect(messageSpokenLabel({ ...base, mine: true }, "Marie", "fr")).toBe("Vous\u00a0: Salut. 14 h 28");
    setActiveLocale("en");
    expect(messageSpokenLabel({ ...base, mine: true }, "Marie", "en")).toBe("You: Salut. 2:28 pm");
  });

  it("le message cité, la publication, l'envie avec sa boutique et son prix, ou « Message supprimé »", () => {
    const reply = { ...base, replyTo: { id: "q", mine: true, kind: "text" as const, excerpt: "On se voit ?" } };
    expect(messageSpokenLabel(reply, "Marie", "fr")).toBe("Marie\u00a0: En réponse à votre message\u00a0: On se voit ?. Salut. 14 h 28");
    const theirs = { ...base, mine: true, replyTo: { id: "q", mine: false, kind: "text" as const, excerpt: "Oui" } };
    expect(messageSpokenLabel(theirs, "Marie", "fr")).toContain("En réponse à Marie\u00a0: Oui");
    expect(messageSpokenLabel({ ...base, replyTo: { id: "q", mine: false, kind: "unavailable", excerpt: null } }, "Marie", "fr")).toContain("En réponse à un message indisponible");
    expect(messageSpokenLabel({ ...base, text: null, deleted: true }, "Marie", "fr")).toBe("Marie\u00a0: Message supprimé. 14 h 28");
    const label = messageSpokenLabel({ ...base, text: null, post: { available: false } } as ChatMessage, "Marie", "fr");
    expect(label).toBe("Marie\u00a0: Publication indisponible. 14 h 28");
  });
});
