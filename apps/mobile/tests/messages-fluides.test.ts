import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChatMessage, ConversationThread, SendMessageResponse } from "@monapp/shared-types";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { messageActionsFor, readMessagesStatus, withoutOwnDeleted } from "../src/lib/conversations";
import { endInView } from "../src/lib/message-thread";
import { canUnsend, threadAfterPoll, threadAfterSend, withReadReceipts } from "../src/lib/read-receipts";
import { typingLift } from "../src/lib/typing-lift";

// Retour du fondateur du 1er janvier 2027, trois enregistrements à l'appui (Spotto à côté d'Instagram) : « pour les messages je
// n'aime toujours pas […] manque de fluidité et pas assez beau », et « la possibilité de retirer le message avant que le
// destinataire le reçoive, que le message disparaisse sans trace, sinon ensuite on peut le supprimer ».

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const screen = read("src/app/(app)/conversation.tsx");

const at = (minute: number) => `2026-12-16T10:${String(minute).padStart(2, "0")}:00.123456+00:00`;
const message = (id: string, minute: number, mine: boolean, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id, mine, text: id, wish: null, createdAt: at(minute), ...extra });
const thread = (extra: Partial<ConversationThread> = {}): ConversationThread => ({
  id: "c1",
  other: { id: "u2", username: "camille", displayName: "Camille", avatarUrl: null },
  state: "open",
  sendMode: "direct",
  messages: [],
  hasOlder: false,
  readReceipts: { seenAt: null },
  ...extra,
});

describe("« Retirer » un message que l'autre membre n'a pas ouvert", () => {
  const all = { actions: true, open: true, canWrite: true, reactions: true };

  it("prend la place de « Supprimer », pour un de vos messages, dans une conversation ouverte ; jamais les deux", () => {
    expect(messageActionsFor(message("A", 1, true), { ...all, unsend: true })).toEqual(["reply", "copy", "forward", "unsend"]);
    expect(messageActionsFor(message("A", 1, true), { ...all, unsend: false })).toEqual(["reply", "copy", "forward", "delete"]);
    expect(messageActionsFor(message("A", 1, true), { ...all, open: false, unsend: true })).toContain("delete");
    expect(messageActionsFor(message("B", 1, false), { ...all, unsend: true })).not.toContain("unsend");
    expect(messageActionsFor(message("A", 1, true, { deleted: true, text: null }), { ...all, unsend: true })).not.toContain("unsend");
  });

  it("seulement quand le serveur en est sûr : à partir de `unsendFrom` ; « Envoyé » ne suffit pas", () => {
    const sure = { unsendFrom: at(5) };
    expect([4, 5, 6].map((minute) => canUnsend(sure, at(minute)))).toEqual([false, true, true]);
    expect(canUnsend({}, at(5))).toBe(false);
    expect(canUnsend(null, at(5))).toBe(false);
    expect(canUnsend({ unsendFrom: "illisible" }, at(5))).toBe(false);
  });

  it("suit chaque réponse du serveur : lecture, relecture, envoi ; absent ou illisible, rien", () => {
    expect(withReadReceipts(thread({ unsendFrom: at(5) })).unsendFrom).toBe(at(5));
    expect(withReadReceipts(thread({ unsendFrom: 12 as never })).unsendFrom).toBeUndefined();
    const current = withReadReceipts(thread({ unsendFrom: at(5) }));
    // Rien de nouveau : la même conversation, l'écran ne se redessine pas.
    expect(threadAfterPoll(current, thread({ unsendFrom: at(5) }))).toBe(current);
    // L'autre membre vient de l'ouvrir : on ne le propose plus.
    expect(threadAfterPoll(current, thread({ readReceipts: { seenAt: at(5) } })).unsendFrom).toBeUndefined();
    const sent: SendMessageResponse = { conversationId: "c1", message: message("C", 6, true), state: "open", sendMode: "direct", readReceipts: { seenAt: null }, unsendFrom: at(6) };
    expect(threadAfterSend(thread(), sent).unsendFrom).toBe(at(6));
  });

  it("un serveur plus ancien ne l'a pas : la question d'avant", () => {
    expect(readMessagesStatus({ enabled: true, unreadCount: 0, actions: true }).unsend).toBe(false);
    expect(readMessagesStatus({ enabled: true, unreadCount: 0, actions: true, unsend: true }).unsend).toBe(true);
    expect(readMessagesStatus({ enabled: true, unreadCount: 0, unsend: true }).unsend).toBe(false);
    expect(screen).toContain('const told = unsendEnabled && thread?.state === "open";');
    expect(screen).toContain("title: told ? t.messageActions.deleteOwnConfirm : t.messageActions.deleteConfirm,");
  });

  it("la question dit ce qui va se passer ; « Supprimer » ne dit jamais si le message a été ouvert", () => {
    expect(fr.messageActions.unsendLine("Camille")).toMatch(/^Camille ne l'a pas encore ouvert\s: il disparaît pour vous deux, sans laisser de trace\.$/);
    expect(en.messageActions.unsendLine("Camille")).toBe("Camille hasn't opened it yet: it disappears for both of you, without a trace.");
    expect(fr.messageActions.deleteOwnLine("Camille")).toMatch(/^Il disparaît de votre côté\. Si Camille l'a déjà ouvert, «\sMessage supprimé\s» le remplace dans sa conversation\.$/);
    // Le bouton rouge n'est jamais « Annuler », que l'alerte de l'iPhone a déjà.
    expect([fr.messageActions.unsend, en.messageActions.unsend]).toEqual(["Retirer", "Unsend"]);
  });

  it("la question suit ce que l'autre membre vient d'ouvrir ; déjà parti, le message quitte l'écran au lieu d'une erreur sans fin", () => {
    expect(screen).toContain("if (unsend && canUnsend(thread, message.createdAt)) {");
    expect(screen).toContain("if (message.mine) void poll().catch(() => {});");
    const removal = screen.slice(screen.indexOf("async function handleDelete("), screen.indexOf("function openPost("));
    expect(removal).toContain("if (!(e instanceof ApiError && e.body.error === MESSAGE_ACTIONS_ERRORS.messageNotFound)) {");
    // « Envoyé » ne passe pas sous le message d'avant, peut-être déjà vu (tests/read-receipts.test.ts).
    expect(removal).toContain("setThread((current) => threadAfterRemoval(current, shown, message.id));");
    expect(removal).toContain("kick();");
  });

  it("il quitte l'écran aussitôt, sans attendre le serveur ; refusé, il reprend sa place et on le dit ; une relecture ne le ramène pas", () => {
    const removal = screen.slice(screen.indexOf("async function handleDelete("), screen.indexOf("function openPost("));
    const gone = removal.indexOf("setGoing((current) => [...current, message.id]);");
    expect(gone).toBeGreaterThan(0);
    expect(gone).toBeLessThan(removal.indexOf("await deleteMessage(message.id);"));
    const refused = removal.slice(removal.indexOf("MESSAGE_ACTIONS_ERRORS.messageNotFound"), removal.indexOf("return;"));
    expect(refused).toMatch(/settle\(\);\s*arrive\(\);\s*showToast\(/);
    expect(removal.slice(removal.indexOf("return;"))).toMatch(/withoutContent\(current, message\.id, true\)\);\s*arrive\(\);/);
    // Ce qui est à l'écran se lit sans lui, même si `messages` le porte encore ; « Envoyé » ne glisse pas sous le message d'avant.
    expect(screen).toContain("withOutgoing(withoutOwnDeleted(staying), outgoing)");
    expect(screen).toContain("receiptMention(withOutgoing(staying, arrived), receipts, other.displayName)");
  });

  it("vos messages supprimés quittent votre conversation ; ceux de l'autre membre gardent leur ligne", () => {
    const list = [message("A", 1, true), message("B", 2, true, { deleted: true, text: null }), message("C", 3, false, { deleted: true, text: null })];
    expect(withoutOwnDeleted(list).map((one) => one.id)).toEqual(["A", "C"]);
    // Rien à retirer : la même liste, rien n'est recalculé.
    const plain = [message("A", 1, true), message("B", 2, false)];
    expect(withoutOwnDeleted(plain)).toBe(plain);
    expect(screen).toContain("withOutgoing(withoutOwnDeleted(staying), outgoing)");
  });
});

describe("la zone d'écriture suit le clavier", () => {
  it("le soulèvement : la hauteur du clavier, moins ce qu'elle garde de moins sous elle ; jamais négatif, rien d'illisible", () => {
    expect(typingLift(336, 26)).toBe(310);
    expect(typingLift(0, 26)).toBe(0);
    expect(typingLift(20, 26)).toBe(0);
    expect(typingLift(Number.NaN, 26)).toBe(0);
  });

  it("la fin est en vue à 24 points près, ou tant qu'elle n'est pas mesurée", () => {
    expect([1300, 1276, 1275, 0].map((offset) => endInView(offset, 1300))).toEqual([true, true, false, false]);
    expect(endInView(0, null)).toBe(true);
  });

  it("le module de l'iPhone est complet, trouvé par Expo, et suivi par Git (.gitignore écarte certains noms)", () => {
    const files = ["expo-module.config.json", "ios/TypingDock.podspec", "ios/TypingDockModule.swift", "ios/TypingDockView.swift", "ios/TypingWatch.swift"].map((file) => `modules/typing-dock/${file}`);
    for (const file of files) expect(existsSync(join(root, file)), file).toBe(true);
    // 0 : au moins un fichier écarté ; 1 : aucun.
    const ignored = (() => {
      try {
        return execFileSync("git", ["check-ignore", "--no-index", ...files], { cwd: root, encoding: "utf8" });
      } catch {
        return "";
      }
    })();
    expect(ignored).toBe("");
    expect(JSON.parse(read(files[0]!))).toEqual({ platforms: ["apple"], apple: { modules: ["TypingDockModule"] } });
    const native = read(files[2]!);
    expect(native).toContain('Name("TypingDock")');
    for (const prop of ["part", "gap", "settled"]) expect(native).toContain(`Prop("${prop}"`);
    expect(read("src/components/typing-dock.tsx")).toContain('requireOptionalNativeModule("TypingDock")');
  });

  it("l'iPhone anime lui-même les deux, sur la durée et la courbe de son clavier ; l'app ne fait que les poser à la fin", () => {
    const view = read("modules/typing-dock/ios/TypingDockView.swift");
    expect(view).toContain("UIView.AnimationOptions(rawValue: UInt(curve) << 16), .allowUserInteraction");
    expect(view).not.toMatch(/options:.*beginFromCurrentState/);
    const dock = read("src/components/typing-dock.tsx");
    expect(dock).not.toMatch(/LayoutAnimation|Animated\./);
    expect(dock).toContain('Keyboard.addListener("keyboardDidShow", place)');
    // Écran ouvert pendant que le clavier d'un autre se ferme : la fin de la conversation revient à sa place.
    expect(dock).toMatch(/const gone = \(\) => \{\s+beyond\.current = 0;/);
    expect(screen).toContain("const openedOverKeyboard = useRef(dock.settled > 0);");
    expect(screen).not.toMatch(/KeyboardAvoidingView|useKeyboardShown/);
  });

  it("seul le doigt décide si la conversation suit sa fin ; sur le site, défiler ne ferme jamais le champ", () => {
    expect(screen).toContain('if (dragged.current || Platform.OS === "web") stickToEnd.current = endInView(offset.current, threadEnd());');
    expect(screen).toContain('keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}');
  });
});

describe("le petit portrait à côté des messages reçus", () => {
  it("au pied de chaque groupe ; sa place est gardée pour les autres, et dans la copie soulevée ; jamais lu deux fois", () => {
    expect(screen).toContain('const foot = position === "last" || position === "alone";');
    expect(screen).toMatch(/\{message\.mine \? aside : <View style=\{styles\.face\}[^>]*>\{face && foot \? <Avatar /);
    // Le menu d'un message reçu s'aligne sur sa bulle, pas sur le portrait à côté d'elle.
    expect(screen).toContain("const FACE_ROOM = FACE + space.sm;");
    expect(screen).toContain("face: { width: FACE_ROOM },");
    expect(screen).toContain("const lead = message.mine ? 0 : FACE_ROOM;");
    const sheet = read("src/components/message-actions-sheet.tsx");
    // 1er janvier 2027 : la bulle gagne le bord de l'écran, sans la place du portrait ; le menu s'y aligne.
    expect(sheet).toContain("edge - anchor.x - (anchor.lead ?? 0)");
    expect(sheet).toContain("const side = anchor ? (mine ? { right: edge } : { left: edge }) :");
    expect(screen).toContain("faceId={message.mine ? null : other.id}");
  });
});
