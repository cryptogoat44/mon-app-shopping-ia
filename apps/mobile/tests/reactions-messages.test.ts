import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MESSAGE_ACTIONS_ERRORS, MESSAGE_REACTION_EMOJI_GROUPS, MESSAGE_REACTION_KINDS, reactionOfEmoji, type ChatMessage, type MessageReaction } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import {
  REACTION_GLYPHS,
  canReact,
  capsuleReactions,
  likeLabel,
  messageActionsFor,
  nextReaction,
  reactionActionLabel,
  reactionActionName,
  reactionGlyph,
  reactionGlyphs,
  reactionLabel,
  reactionName,
  reactionOfAction,
  reactionsOf,
  readMessagesStatus,
  withLike,
  withReaction,
} from "../src/lib/conversations";

// Build 11, lot réactions (migration 0060 ; croquis 12 « Réactions », validé
// par le fondateur le 14 décembre 2026, après « on ne peut pas react aux
// msg » d'une personne qui teste l'app) : six réactions, comme sur
// Instagram. La logique sans écran (lib/conversations.ts), puis les écrans
// lus comme du texte et les textes FR / EN. Le serveur et ses règles :
// apps/backend/tests (réactions, migration 0060).

afterEach(() => setActiveLocale("fr"));

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

const message = (extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "m1",
  mine: false,
  text: "Elle existe aussi en noir.",
  wish: null,
  createdAt: "2026-12-14T14:28:00.000Z",
  liked: { mine: false, theirs: false },
  reactions: { mine: null, theirs: null },
  replyTo: null,
  post: null,
  ...extra,
});

describe("les six réactions, dans l'ordre du croquis", () => {
  it("❤️ 😂 😮 😢 😡 👍, une par clé du serveur, et un nom dans chaque langue", () => {
    expect(MESSAGE_REACTION_KINDS.map((kind) => REACTION_GLYPHS[kind])).toEqual(["❤️", "😂", "😮", "😢", "😡", "👍"]);
    // Glossaire (16 décembre 2026) : des noms, pour que « Réagir : cœur » se lise bien.
    expect(MESSAGE_REACTION_KINDS.map(reactionName)).toEqual(["Cœur", "Rire", "Surprise", "Tristesse", "Colère", "Pouce levé"]);
    setActiveLocale("en");
    expect(MESSAGE_REACTION_KINDS.map(reactionName)).toEqual(["Love", "Laugh", "Wow", "Sad", "Angry", "Thumbs up"]);
  });
});

describe("la réaction de chacun (reactionsOf)", () => {
  it("celle du serveur ; absente (serveur plus ancien), les « j'aime » sont des cœurs ; une clé inconnue : un cœur", () => {
    expect(reactionsOf(message({ reactions: { mine: "laugh", theirs: "wow" } }))).toEqual({ mine: "laugh", theirs: "wow" });
    const { reactions: _none, ...old } = message({ liked: { mine: true, theirs: false } });
    expect(reactionsOf(old)).toEqual({ mine: "heart", theirs: null });
    expect(reactionsOf({})).toEqual({ mine: null, theirs: null });
    // Une réaction ajoutée plus tard, inconnue de cette app : le message est aimé, comme le dit le serveur.
    expect(reactionsOf(message({ reactions: { mine: null, theirs: "fire" as never } }))).toEqual({ mine: null, theirs: "heart" });
    // Une réponse illisible : les « j'aime ».
    expect(reactionsOf(message({ reactions: "oui" as never, liked: { mine: false, theirs: true } }))).toEqual({ mine: null, theirs: "heart" });
  });
});

describe("choisir, changer, retirer", () => {
  it("la même une seconde fois la retire ; une autre la remplace", () => {
    expect(nextReaction(null, "laugh")).toBe("laugh");
    expect(nextReaction("laugh", "laugh")).toBeNull();
    expect(nextReaction("laugh", "heart")).toBe("heart");
    // Deux appuis : le cœur, posé ou retiré.
    expect(nextReaction(null, "heart")).toBe("heart");
    expect(nextReaction("heart", "heart")).toBeNull();
  });

  it("votre réaction est montrée tout de suite ; celle de l'autre membre ne bouge pas ; `liked` suit, comme le serveur", () => {
    const theirs = message({ liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "sad" } });
    expect(withReaction(theirs, "wow")).toMatchObject({ liked: { mine: true, theirs: true }, reactions: { mine: "wow", theirs: "sad" } });
    expect(withReaction(withReaction(theirs, "wow"), null)).toMatchObject({ liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "sad" } });
  });

  it("serveur sans les six réactions : « Aimer » garde votre réaction si vous en aviez une, sinon pose un cœur ; « Ne plus aimer » la retire", () => {
    expect(withLike(message(), true).reactions).toEqual({ mine: "heart", theirs: null });
    expect(withLike(message({ liked: { mine: true, theirs: false }, reactions: { mine: "laugh", theirs: null } }), true).reactions).toEqual({ mine: "laugh", theirs: null });
    expect(withLike(message({ liked: { mine: true, theirs: true }, reactions: { mine: "laugh", theirs: "heart" } }), false)).toMatchObject({
      liked: { mine: false, theirs: true },
      reactions: { mine: null, theirs: "heart" },
    });
  });
});

describe("qui peut réagir, et ce que devient « Aimer »", () => {
  const all = { actions: true, open: true, canWrite: true };

  it("avec les six réactions : plus de « Aimer » ni de « Ne plus aimer » dans le menu, le cœur de la capsule les remplace", () => {
    // Croquis 59 (validé le 18 décembre 2026) : Répondre, Copier, Transférer, puis Signaler ou Supprimer.
    expect(messageActionsFor(message(), { ...all, reactions: true })).toEqual(["reply", "copy", "forward", "report"]);
    expect(messageActionsFor(message({ mine: true, liked: { mine: true, theirs: false } }), { ...all, reactions: true })).toEqual(["reply", "copy", "forward", "delete"]);
    // Sans elles (serveur sans 0060), « Aimer » reste, en tête du menu (pas de capsule).
    expect(messageActionsFor(message(), { ...all, reactions: false })).toEqual(["like", "reply", "copy", "forward", "report"]);
    expect(messageActionsFor(message(), all)).toEqual(["like", "reply", "copy", "forward", "report"]);
  });

  it("réagir : le serveur a les actions et les six réactions, la conversation est ouverte, le message n'est pas supprimé", () => {
    const on = { actions: true, reactions: true, open: true };
    expect(canReact(message(), on)).toBe(true);
    expect(canReact(message(), { ...on, reactions: false })).toBe(false);
    expect(canReact(message(), { ...on, actions: false })).toBe(false);
    expect(canReact(message(), { ...on, open: false })).toBe(false);
    expect(canReact(message({ deleted: true }), on)).toBe(false);
  });

  it("`reactions` : vrai seulement si le serveur le dit exactement, avec les actions ; absent ou faux, le cœur seul", () => {
    expect(readMessagesStatus({ enabled: true, unreadCount: 0, actions: true, reactions: true }).reactions).toBe(true);
    for (const reactions of [undefined, false, "true", 1, null]) expect(readMessagesStatus({ enabled: true, unreadCount: 0, actions: true, reactions }).reactions, String(reactions)).toBe(false);
    // La route des réactions fait partie des actions (0044) : sans elles, jamais de réactions.
    expect(readMessagesStatus({ enabled: true, unreadCount: 0, actions: false, reactions: true }).reactions).toBe(false);
    expect(readMessagesStatus({ enabled: false, unreadCount: 0, actions: true, reactions: true }).reactions).toBe(false);
    expect(readMessagesStatus(null).reactions).toBe(false);
  });
});

describe("VoiceOver : une action par réaction, la pastille dit qui a réagi", () => {
  it("« Réagir : Rire » ; la vôtre, « Retirer votre réaction : Rire » ; une espace insécable avant les deux-points", () => {
    expect(reactionActionLabel("laugh", null)).toBe("Réagir : Rire");
    expect(reactionActionLabel("laugh", "laugh")).toBe("Retirer votre réaction : Rire");
    expect(reactionActionLabel("heart", "laugh")).toBe("Réagir\u00a0: Cœur");
    setActiveLocale("en");
    expect(reactionActionLabel("thumbs", null)).toBe("React: Thumbs up");
    expect(reactionActionLabel("thumbs", "thumbs")).toBe("Remove your reaction: Thumbs up");
  });

  it("le nom des actions sur la bulle se relit en réaction ; les actions du menu n'en sont pas", () => {
    for (const kind of MESSAGE_REACTION_KINDS) expect(reactionOfAction(reactionActionName(kind))).toBe(kind);
    for (const name of ["like", "reply", "report", "block", "reaction-", "reaction-fire", "activate"]) expect(reactionOfAction(name), name).toBeNull();
  });

  it("la pastille : l'émoji de chacun des deux membres, lu « Vous avez réagi : J'adore, Camille a réagi : Rire » ; personne : rien", () => {
    const both = message({ liked: { mine: true, theirs: true }, reactions: { mine: "heart", theirs: "laugh" } });
    expect(reactionGlyphs(both)).toEqual(["😂", "❤️"]);
    expect(reactionLabel(both, "Camille")).toBe("Vous avez réagi\u00a0: Cœur, Camille a réagi\u00a0: Rire");
    expect(reactionLabel(message({ liked: { mine: false, theirs: true }, reactions: { mine: null, theirs: "angry" } }), "Camille")).toBe("Camille a réagi\u00a0: Colère");
    expect(reactionGlyphs(message())).toEqual([]);
    expect(reactionLabel(message(), "Camille")).toBeNull();
    setActiveLocale("en");
    expect(reactionLabel(both, "Camille")).toBe("You reacted: Love, Camille reacted: Laugh");
    // Sans les six réactions : le libellé d'avant (« Aimé par vous et Camille »), toujours vrai pour des cœurs.
    setActiveLocale("fr");
    expect(likeLabel(both, "Camille")).toBe("Aimé par vous et Camille");
  });
});

// Retour du fondateur sur le build 15 (« je ne vois pas possibilité de choisir d'autres smileys comme sur Instagram […]
// avec le petit (+) » ; croquis validé le 28 décembre 2026) : migration 0061.
describe("le petit « + » : un autre émoji de la grille", () => {
  const party = reactionOfEmoji("🎉") as MessageReaction;

  it("il se lit, se pose, se remplace et se retire comme les six ; un émoji hors de la grille reste un cœur", () => {
    expect(reactionsOf(message({ reactions: { mine: party, theirs: "laugh" } }))).toEqual({ mine: "🎉", theirs: "laugh" });
    expect(reactionsOf(message({ reactions: { mine: null, theirs: "🏴‍☠️" as never } }))).toEqual({ mine: null, theirs: "heart" });
    expect(nextReaction("laugh", party)).toBe("🎉");
    expect(nextReaction(party, party)).toBeNull();
    expect(withReaction(message(), party)).toMatchObject({ liked: { mine: true, theirs: false }, reactions: { mine: "🎉", theirs: null } });
    expect(reactionGlyph(party)).toBe("🎉");
    expect(reactionGlyphs(message({ reactions: { mine: party, theirs: "heart" } }))).toEqual(["❤️", "🎉"]);
  });

  it("dans la grille, l'un des six est la même réaction que dans la capsule ; aucun émoji deux fois", () => {
    expect(reactionOfEmoji("😂")).toBe("laugh");
    expect(reactionOfEmoji("bonjour")).toBeNull();
    const all = MESSAGE_REACTION_EMOJI_GROUPS.flatMap(({ emojis }) => emojis);
    expect(new Set(all).size).toBe(all.length);
    for (const emoji of all) expect(reactionOfEmoji(emoji), emoji).not.toBeNull();
    // Les six y sont aussi : le pouce, quand votre émoji a pris sa place dans la capsule, reste à portée.
    for (const kind of MESSAGE_REACTION_KINDS) expect(all, kind).toContain(REACTION_GLYPHS[kind]);
  });

  it("la capsule garde six places : la vôtre, choisie avec le « + », prend la dernière (on la voit, et la toucher la retire)", () => {
    expect(capsuleReactions(null)).toEqual(MESSAGE_REACTION_KINDS);
    expect(capsuleReactions("sad")).toEqual(MESSAGE_REACTION_KINDS);
    expect(capsuleReactions(party)).toEqual(["heart", "laugh", "wow", "sad", "angry", "🎉"]);
  });

  it("VoiceOver : l'émoji est lu par l'iPhone ; ses actions sur la bulle se relisent", () => {
    expect(reactionActionLabel(party, null)).toBe("Réagir\u00a0: 🎉");
    expect(reactionActionLabel(party, party)).toBe("Retirer votre réaction\u00a0: 🎉");
    expect(reactionOfAction(reactionActionName(party))).toBe("🎉");
  });

  it("`reactionEmojis` : vrai seulement si le serveur le dit exactement, avec les six (0060) ; sinon, pas de « + »", () => {
    const on = { enabled: true, unreadCount: 0, actions: true, reactions: true, reactionEmojis: true };
    expect(readMessagesStatus(on).reactionEmojis).toBe(true);
    for (const reactionEmojis of [undefined, false, "true", 1, null]) expect(readMessagesStatus({ ...on, reactionEmojis }).reactionEmojis, String(reactionEmojis)).toBe(false);
    expect(readMessagesStatus({ ...on, reactions: false }).reactionEmojis).toBe(false);
    expect(readMessagesStatus({ ...on, actions: false }).reactionEmojis).toBe(false);
    expect(readMessagesStatus({ ...on, enabled: false }).reactionEmojis).toBe(false);
  });

  it("l'écran : le « + » seulement si le serveur l'accepte ; il ouvre la grille dans la fenêtre du menu, touché ou lâché dessus", () => {
    expect(read("app/(app)/conversation.tsx")).toContain("const emojisEnabled = useMessagesStatus().reactionEmojis === true;");
    const menu = read("components/message-actions-sheet.tsx");
    expect(menu).toContain("const more = reactions?.more === true;");
    expect(menu).toMatch(/\{more \? \(\s*<Pressable onPress=\{\(\) => pickSpot\(MORE\)\}/);
    expect(menu).toContain("{more ? <ReactionPicker visible={picking && visible} mine={reactions?.mine ?? null} onClose={closePicker} onPick={react} /> : null}");
    expect(menu).toMatch(/function pickSpot\(spot: CapsuleSpot\) \{\s*if \(busyAbove\(\)\) return;\s*if \(spot === MORE\) \{\s*askedMore\.current = true;\s*setPicking\(true\);\s*\} else react\(spot\);/);
    // Un menu qui se rouvre ne montre jamais une grille restée ouverte.
    expect(menu).toMatch(/useEffect\(\(\) => \{\s*askedMore\.current = false;\s*setPicking\(false\);\s*\}, \[visible\]\);/);
  });

  it("sur l'iPhone, deux fenêtres ne se ferment jamais ensemble : la grille part, puis le menu", () => {
    const picker = read("components/reaction-picker.tsx");
    expect(picker).toMatch(/sheet\.current\?\.close\(\(\) => \{\s*after\.schedule\(\(\) => onPick\(reaction\)\);\s*onClose\(\);\s*\}\);/);
    expect(picker).toContain("onDismiss={after.flush}");
    expect(picker).toContain("useEffect(() => () => after.cancel(), [after]);");
    // Chaque émoji est un bouton nommé ; aucune image ni police d'émojis ajoutée.
    expect(picker).toContain("accessibilityLabel={reactionActionLabel(reaction, mine)}");
    expect(picker).not.toMatch(/<Image|require\(/);
  });
});

describe("les écrans, lus comme du texte", () => {
  const api = read("lib/api.ts");
  const screen = read("app/(app)/conversation.tsx");
  const sheet = read("components/message-actions-sheet.tsx");
  const bubble = screen.slice(screen.indexOf("function Bubble("), screen.indexOf("// Une conversation (lot messages)"));

  it("la demande : la réaction choisie (`kind`) avec `liked: true`, rien d'autre pour la retirer ; v=2", () => {
    expect(api).toContain("export async function setMessageReaction(messageId: string, liked: boolean, kind?: MessageReaction): Promise<ChatMessage> {");
    expect(api).toContain("const payload: MessageReactionRequest = liked && kind ? { liked, kind } : { liked };");
    expect(api).toContain("/reaction?${SPEAKS}`");
    // Lot 7 (fluidité, 18 décembre 2026) : la réaction envoyée est écrite avant le `try`.
    expect(screen).toContain("const sentKind = next ?? undefined;");
    expect(screen).toContain("const saved = await setMessageReaction(message.id, next !== null, sentKind);");
  });

  it("l'écran ne propose les réactions que si le serveur les a ; refusées, l'ancienne revient, avec un message, et l'état est relu", () => {
    expect(screen).toContain("const reactionsEnabled = useMessagesStatus().reactions === true;");
    expect(screen).toContain('return canReact(message, { actions: actionsEnabled, reactions: reactionsEnabled, open: thread?.state === "open" });');
    const react = screen.slice(screen.indexOf("async function react("), screen.indexOf("function heartShown("));
    expect(react).toContain("const next = nextReaction(before, chosen);");
    expect(react).toContain("withReaction(entry, next)");
    expect(react).toContain("withReaction(entry, before)");
    expect(react).toContain("showToast(e instanceof ApiError ? e.message : t.messageActions.reactionError);");
    expect(react).toContain("e.body.error === MESSAGE_ACTIONS_ERRORS.reactionsUnavailable) fetchMessagesStatus()");
    expect(MESSAGE_ACTIONS_ERRORS.reactionsUnavailable).toBe("message_reactions_unavailable");
    // Le menu en verre s'ouvre avec la capsule dès qu'on peut réagir ; sa réaction est celle de l'écran.
    expect(screen).toContain("reactions={menuView?.reacting ? { mine: reactionsOf(menuView.message).mine, more: emojisEnabled } : null}");
    expect(screen).toContain("if (sheetFor) void react(sheetFor, kind);");
  });

  it("la bulle : les émojis sur la pastille avec les six réactions, le cœur d'avant sinon ; une action de VoiceOver par réaction", () => {
    expect(bubble).toContain("const liked = reactionKinds ? reactionLabel(message, otherName) : likeLabel(message, otherName);");
    expect(bubble).toMatch(/\{reactionKinds \? \(\s*reactionGlyphs\(message\)\.map\(/);
    expect(bubble).toContain('<HeartIcon size={REACTION_HEART} tint={color.signeMot} filled />');
    expect(bubble).toContain("capsuleReactions(mineReaction).map((kind) => ({ name: reactionActionName(kind), label: reactionActionLabel(kind, mineReaction) }))");
    expect(bubble).toContain("const kind = reactionOfAction(event.nativeEvent.actionName);");
    expect(bubble).toContain("if (kind) onReact?.(kind);");
    // Chaque message reçoit les deux ; la copie soulevée montre la même pastille, sans actions.
    // Fluidité (30 décembre 2026) : par sa ligne mémorisée (ThreadRow), dont les gestes ne changent jamais d'identité.
    expect(screen).toContain("reactionKinds={reactionKinds}\n        onReact={reactable ? (kind) => gestures.react(message, kind) : undefined}");
    // 1er janvier 2027 (essai du build 16) : rien à faire d'un message qui n'est pas encore parti.
    expect(screen).toContain("reactable={!entry && reactable(message)}");
    expect(screen).toContain("react: (message, kind) => void react(message, kind),");
    expect(screen.match(/reactionKinds=\{reactionsEnabled\}/g)).toHaveLength(2);
  });

  it("la capsule : six ronds de 44 points, la vôtre surlignée et « sélectionnée », la toucher ferme le menu ; pas pendant « Supprimer ? »", () => {
    // Charte d'homogénéité (R3) : plus de « Supprimer ? » dans le menu ; la capsule est là tant que le menu est ouvert.
    expect(sheet).toContain("{reactions ? (");
    expect(sheet).not.toContain("confirmDelete");
    expect(sheet).toContain("{shownReactions.map((kind, index) => {");
    expect(sheet).toContain("accessibilityLabel={reactionActionLabel(kind, reactions.mine)}");
    expect(sheet).toContain("accessibilityState={{ selected: chosen }}");
    expect(sheet).toContain('accessibilityRole="button"');
    expect(sheet).toContain("const REACTION_SIZE = 44;");
    expect(sheet).toContain("reaction: { flex: 1, alignSelf: \"stretch\", alignItems: \"center\", justifyContent: \"center\" },");
    expect(sheet).toContain("const REACTION_ROOM = 52;");
    // 1er janvier 2027 (essai du build 16) : celui qu'on touche se voit à sa taille (tests/reactions-instagram.test.ts) ; le surlignage ne dit plus que la vôtre.
    expect(sheet).toContain("{chosen ? <View pointerEvents=\"none\" style={styles.reactionChosen} /> : null}");
    // Choisir ferme le menu, puis l'écran décide (la même une seconde fois : retirée).
    expect(sheet).toMatch(/function react\(kind: MessageReaction\) \{\s*if \(!visible\) return;\s*chosen\.current = \(\) => onReact\?\.\(kind\);\s*onClose\(\);\s*\}/);
    // Des couleurs du thème seulement, dans les deux thèmes ; l'ombre, jamais l'encre.
    expect(sheet).toContain("reactionChosen: { position: \"absolute\", width: REACTION_SIZE, height: REACTION_SIZE, borderRadius: REACTION_SIZE / 2, backgroundColor: color.filet },");
    expect(sheet).toContain("capsuleSolid: {\n    backgroundColor: color.surface,");
    expect(sheet).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
    // La capsule au-dessus du message soulevé, dans l'écran, jamais sous la zone de l'heure.
    expect(sheet).toContain("const capsuleTop = (place ? place.previewTop : top) - ANCHOR_GAP - CAPSULE_HEIGHT;");
  });
});

describe("textes FR / EN", () => {
  it("les noms et les phrases, mot pour mot, aux mêmes places dans les deux catalogues", () => {
    const keys = ["reactionHeart", "reactionLaugh", "reactionWow", "reactionSad", "reactionAngry", "reactionThumbs", "reactWith", "removeReaction", "reactionByYou", "reactionBy", "reactionError", "moreReactions", "pickTitle", "pickGroups"];
    const frKeys = Object.keys(fr.messageActions);
    expect(frKeys.slice(frKeys.indexOf("viewPost") + 1)).toEqual(keys);
    expect(Object.keys(en.messageActions)).toEqual(frKeys);
    expect(fr.messageActions.reactionError).toBe("Votre réaction n'a pas pu être enregistrée. Réessayez.");
    expect(en.messageActions.reactionError).toBe("Your reaction couldn't be saved. Try again.");
    expect(fr.messageActions.reactionBy("Camille", "Rire")).toBe("Camille a réagi : Rire");
    expect(en.messageActions.reactionBy("Camille", "Laugh")).toBe("Camille reacted: Laugh");
  });
});
