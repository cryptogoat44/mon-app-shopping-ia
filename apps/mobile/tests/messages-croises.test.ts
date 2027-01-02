// Essai du Mac du 2 janvier 2027 (build 17, e4e523f4).
// 1. Deux envois qui se croisent : le message de l'autre membre ne s'affichait jamais (5 fois sur 12), jusqu'à la réouverture.
// 2. En changeant de smiley, l'ancien revenait une demi-seconde, puis le nouveau se remettait.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ChatMessage, MessageReaction } from "@monapp/shared-types";
import { applyChanges, mergeMessages, notShownYet, pollAfter, reactionsOf, readUpTo, withReaction } from "../src/lib/conversations";
import { createReactionsUnderway } from "../src/lib/reactions-underway";

const START = Date.parse("2027-01-02T10:00:00.000Z");
/** Une date comme la base les écrit : six chiffres après la seconde. */
const at = (ms: number) => new Date(START + ms).toISOString().replace("Z", "000+00:00");
const message = (id: string, ms: number, mine = false): ChatMessage => ({ id, mine, text: id, wish: null, createdAt: at(ms) });

/** Un serveur : chaque message a la date de son envoi, et se lit à partir de `seenAt` (enregistré un peu après). */
function server(rows: { message: ChatMessage; seenAt: number }[], page = 100) {
  return (now: number, after: string | null) => {
    const visible = rows.filter((row) => row.seenAt <= now).map((row) => row.message).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    const messages = after === null ? visible.slice(-50) : visible.filter((one) => Date.parse(one.createdAt) > Date.parse(after)).slice(0, page);
    return { messages, syncedAt: new Date(START + now - 10_000).toISOString() };
  };
}

/** L'écran : ouvert à 0, relu toutes les 5 s ; vos envois y paraissent dès leur réponse. */
function screen(read: ReturnType<typeof server>, sends: { message: ChatMessage; answeredAt: number }[], polls: number[], sync = true) {
  let shown: ChatMessage[] = [];
  let readTo: string | null = null;
  let syncedAt: string | null = null;
  const asked: (string | null)[] = [];
  const reading = (now: number) => {
    const after = pollAfter(readTo, syncedAt);
    asked.push(after);
    const data = read(now, after);
    shown = mergeMessages(shown, notShownYet(shown, data.messages));
    if (sync) syncedAt = data.syncedAt;
    readTo = readUpTo(readTo, data.messages);
    return data.messages.length;
  };
  const counts: number[] = [];
  const steps = [...polls.map((now) => ({ now, run: () => void counts.push(reading(now)) })), ...sends.map((send) => ({ now: send.answeredAt, run: () => void (shown = mergeMessages(shown, [send.message])) }))];
  for (const step of steps.sort((a, b) => a.now - b.now)) step.run();
  return { ids: shown.map((one) => one.id), asked, counts };
}

describe("deux envois qui se croisent", () => {
  const first = { message: message("bonjour", -60_000), seenAt: -60_000 };

  it("son message part, puis le vôtre, avant la relecture : les deux sont à l'écran, dans l'ordre", () => {
    const theirs = message("le sien", 1_000);
    const mine = message("le mien", 1_600, true);
    const rows = [first, { message: theirs, seenAt: 1_000 }, { message: mine, seenAt: 1_600 }];
    // Avec la date de synchronisation du serveur, et sans (serveur plus ancien).
    for (const sync of [true, false]) expect(screen(server(rows), [{ message: mine, answeredAt: 1_900 }], [0, 5_000], sync).ids, String(sync)).toEqual(["bonjour", "le sien", "le mien"]);
  });

  it("à n'importe quel écart, et avec plusieurs messages de chaque côté : aucun ne manque", () => {
    for (let gap = -2_000; gap <= 2_000; gap += 100) {
      const theirs = [message("s1", 6_000), message("s2", 9_000)];
      const mine = [message("m1", 6_000 + gap + 1, true), message("m2", 9_000 - gap + 1, true)];
      const rows = [first, ...[...theirs, ...mine].map((one) => ({ message: one, seenAt: Date.parse(one.createdAt) - START }))];
      const sends = mine.map((one) => ({ message: one, answeredAt: Date.parse(one.createdAt) - START + 300 }));
      expect([...screen(server(rows), sends, [0, 5_000, 10_000, 15_000]).ids].sort(), String(gap)).toEqual(["bonjour", "m1", "m2", "s1", "s2"]);
    }
  });

  it("le sien, enregistré un peu avant un autre mais visible un peu après lui : rendu à la relecture suivante", () => {
    const slow = { message: message("lent", 4_000), seenAt: 5_500 };
    const quick = { message: message("rapide", 4_500), seenAt: 4_500 };
    expect(screen(server([first, slow, quick]), [], [0, 5_000, 10_000]).ids).toEqual(["bonjour", "lent", "rapide"]);
  });

  it("une conversation au repos ne redemande rien de déjà lu", () => {
    const { counts, asked } = screen(server([first, { message: message("le sien", 1_000), seenAt: 1_000 }]), [], [0, 5_000, 10_000, 15_000, 20_000]);
    // Relu tant qu'il est tout récent, plus ensuite.
    expect(counts).toEqual([1, 1, 1, 1, 0]);
    expect(asked.at(-1)).toBe(at(1_000));
  });

  it("plus de nouveaux messages que n'en rend une relecture : la suite vient à la suivante", () => {
    const many = Array.from({ length: 12 }, (_, index) => message(`n${String(index).padStart(2, "0")}`, 1_000 + index));
    expect(screen(server([first, ...many.map((one) => ({ message: one, seenAt: 1_100 }))], 5), [], [0, 30_000, 35_000, 40_000]).ids).toHaveLength(13);
  });

  it("rien de lu encore (conversation née de ce message) : la relecture rend toute la fin ; jamais en arrière", () => {
    expect(pollAfter(null, null)).toBeNull();
    expect(pollAfter(null, at(0))).toBeNull();
    expect(readUpTo(at(2), [message("a", 1)])).toBe(at(2));
    expect(readUpTo(at(2), [])).toBe(at(2));
    expect(readUpTo(null, [message("a", 1)])).toBe(at(1));
  });

  it("l'écran : seule une lecture avance, et un message retiré d'ici ne revient pas par une lecture partie avant", () => {
    const source = readFileSync(new URL("../src/app/(app)/conversation.tsx", import.meta.url), "utf8");
    expect(source.match(/readTo\.current = /g)).toHaveLength(2);
    expect(source.match(/readTo\.current = readUpTo\(readTo\.current, data\.messages\);/g)).toHaveLength(2);
    expect(source).not.toContain("newestCreatedAt");
    expect(source.match(/filter\(\(message\) => !erased\.current\.has\(message\.id\)\)/g)).toHaveLength(2);
    const removal = source.slice(source.indexOf("async function handleDelete("), source.indexOf("function openPost("));
    expect(removal.indexOf("erased.current.add(message.id);")).toBeGreaterThan(removal.indexOf("return;\n      }\n    }"));
  });
});

describe("votre réaction pendant qu'elle part", () => {
  const ANGEL = "😇" as MessageReaction;
  const STARS = "🤩" as MessageReaction;
  const shownWith = (mine: MessageReaction | null, theirs: MessageReaction | null = null): ChatMessage => {
    const base = { ...message("m", 0), reactions: { mine: null, theirs }, liked: { mine: false, theirs: theirs !== null } };
    return withReaction(base, mine);
  };
  function pending() {
    let answer!: (value: ChatMessage) => void;
    let refuse!: (error: Error) => void;
    const promise = new Promise<ChatMessage>((resolve, reject) => ((answer = resolve), (refuse = reject)));
    return { send: () => promise, answer, refuse };
  }

  it("une relecture partie avant la réponse, arrivée avant ou après elle : le nouveau smiley reste ; celui de l'autre membre arrive", async () => {
    const underway = createReactionsUnderway();
    const put = pending();
    const early = underway.reading();
    const outcome = underway.choose("m", ANGEL, STARS, put.send);
    const during = underway.reading();
    const old = shownWith(ANGEL, "wow");
    for (const reading of [early, during]) expect(reactionsOf(underway.over([old], reading)[0]!)).toEqual({ mine: STARS, theirs: "wow" });
    put.answer(shownWith(STARS));
    expect(await outcome).toMatchObject({ kind: "saved" });
    expect(reactionsOf(underway.over([old], during)[0]!).mine).toBe(STARS);
    // Partie après : elle fait foi (un autre de vos appareils a pu la changer).
    expect(reactionsOf(underway.over([old], underway.reading())[0]!).mine).toBe(ANGEL);
  });

  it("la même chose à l'écran : rien à redessiner", async () => {
    const underway = createReactionsUnderway();
    void underway.choose("m", ANGEL, STARS, pending().send);
    const current = [shownWith(STARS)];
    expect(applyChanges(current, underway.over([shownWith(ANGEL)], underway.reading()))).toBe(current);
  });

  it("plusieurs choix de suite : un à la fois, et seul le dernier compte", async () => {
    const underway = createReactionsUnderway();
    const first = pending();
    const sent: string[] = [];
    const send = (name: string, answer: () => Promise<ChatMessage>) => () => (sent.push(name), answer());
    const one = underway.choose("m", null, ANGEL, send("un", first.send));
    const two = underway.choose("m", ANGEL, "wow", send("deux", async () => shownWith("wow")));
    const three = underway.choose("m", "wow", STARS, send("trois", async () => shownWith(STARS)));
    await Promise.resolve();
    expect(sent).toEqual(["un"]);
    first.answer(shownWith(ANGEL));
    expect([(await one).kind, (await two).kind, (await three).kind]).toEqual(["replaced", "replaced", "saved"]);
    expect(sent).toEqual(["un", "trois"]);
  });

  it("refusé : ce que le serveur a gardé revient, jamais un choix d'entre-deux ; les lectures font foi ensuite", async () => {
    const underway = createReactionsUnderway();
    const error = new Error("non");
    const first = pending();
    const one = underway.choose("m", ANGEL, "wow", first.send);
    const two = underway.choose("m", "wow", STARS, () => Promise.reject(error));
    first.refuse(new Error("coupé"));
    expect((await one).kind).toBe("replaced");
    expect(await two).toEqual({ kind: "refused", back: ANGEL, error });
    expect(reactionsOf(underway.over([shownWith(ANGEL)], 0)[0]!).mine).toBe(ANGEL);
    // Le premier gardé, le second refusé : c'est le premier qui revient.
    const kept = underway.choose("m", ANGEL, "wow", async () => shownWith("wow"));
    const refused = underway.choose("m", "wow", STARS, () => Promise.reject(error));
    await kept;
    expect(await refused).toMatchObject({ kind: "refused", back: "wow" });
  });

  it("retirée, ou sur un message supprimé entre-temps", async () => {
    const underway = createReactionsUnderway();
    void underway.choose("m", ANGEL, null, pending().send);
    expect(reactionsOf(underway.over([shownWith(ANGEL)], underway.reading())[0]!).mine).toBeNull();
    const deleted: ChatMessage = { ...message("m", 0), text: null, deleted: true };
    expect(underway.over([deleted], underway.reading())[0]).toBe(deleted);
  });
});
