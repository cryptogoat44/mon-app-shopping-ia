import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ChatMessage, SendMessageResponse } from "@monapp/shared-types";
import { composerField, quoteOf } from "../src/lib/conversations";
import { createOutbox, outboxKey, withOutgoing, type Delivery, type Outgoing } from "../src/lib/outbox";

// Essai du build 16 (1er janvier 2027 : « au niveau des messages tu peux faire mieux et j'aime pas ce chargement nul ») : un message
// attendait la réponse du serveur dans le champ, une roue dans le rond d'envoi. Il paraît maintenant dès le toucher.
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const screen = read("app/(app)/conversation.tsx");

const T0 = Date.parse("2027-01-01T10:00:00Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const message = (id: string, text: string, at: number, mine = true): ChatMessage => ({ id, mine, text, wish: null, createdAt: iso(at) });
const KEY = outboxKey("moi", "camille")!;

/** Un serveur tenu à la main : chaque envoi attend `reply` ou `fail`. */
function bench() {
  let clock = T0;
  const box = createOutbox(() => clock);
  const calls: { entry: Outgoing; reply: (id: string, at?: number) => void; fail: (uncertain?: boolean, alone?: boolean) => void }[] = [];
  const events: string[] = [];
  let conversation: ChatMessage[] = [];
  const delivery: Delivery = {
    check: async () => {
      events.push("relue");
      return conversation;
    },
    send: (entry) =>
      new Promise((resolve, reject) => {
        calls.push({
          entry,
          reply: (id, at = 1000) => resolve({ conversationId: "c", state: "sent", message: message(id, entry.text, at) } as unknown as SendMessageResponse),
          fail: (uncertain = true, alone = false) => reject({ uncertain, alone }),
        });
      }),
    failure: (error) => ({ reason: "Non envoyé", ...(error as { uncertain: boolean; alone: boolean }) }),
    onSent: (sent) => events.push(`parti ${sent.message.id}`),
    onFailed: () => events.push("raté"),
  };
  return {
    box,
    calls,
    events,
    delivery,
    later: (ms: number) => (clock += ms),
    /** Ce que la conversation relue montrera. */
    holds: (messages: ChatMessage[]) => (conversation = messages),
    add: (text: string, shown: readonly ChatMessage[] = []) => box.add(KEY, { text, quote: null }, shown, delivery),
    states: () => box.list(KEY).map((entry) => `${entry.text} ${entry.state}`),
  };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("la file des messages qui partent (lib/outbox.ts)", () => {
  it("dès le toucher, le message est là, à la fin ; arrivé, c'est la même bulle, avec le message du serveur", async () => {
    const { box, calls, add, events } = bench();
    const seen = [message("a", "Salut", -5000, false)];
    const entry = add("Tu viens ?", seen);
    expect(withOutgoing(seen, box.list(KEY)).map((shown) => [shown.id, shown.text])).toEqual([["a", "Salut"], [entry.key, "Tu viens ?"]]);
    calls[0]!.reply("m1");
    await settle();
    const after = withOutgoing(seen, box.list(KEY));
    expect(after.map((shown) => shown.id)).toEqual(["a", "m1"]);
    // Le même nom à l'écran : la bulle ne repart pas et ne clignote pas.
    expect(box.nameOf("m1")).toBe(entry.key);
    expect(box.nameOf("a")).toBe("a");
    expect(events).toEqual(["parti m1"]);
    // Il ne quitte la file qu'une fois dans la conversation ; entre-temps, jamais deux fois à l'écran.
    const merged = [...seen, after[1]!];
    expect(withOutgoing(merged, box.list(KEY))).toHaveLength(2);
    box.settle(KEY, [entry.key]);
    expect(box.list(KEY)).toEqual([]);
    expect(withOutgoing(merged, box.list(KEY))).toBe(merged);
  });

  it("plusieurs à la suite : un seul part à la fois, dans l'ordre où ils ont été écrits", async () => {
    const { calls, add, states } = bench();
    add("un");
    add("deux");
    add("trois");
    expect(calls.map((call) => call.entry.text)).toEqual(["un"]);
    calls[0]!.reply("m1");
    await settle();
    expect(calls.map((call) => call.entry.text)).toEqual(["un", "deux"]);
    calls[1]!.reply("m2");
    await settle();
    calls[2]!.reply("m3");
    await settle();
    expect(states()).toEqual(["un sent", "deux sent", "trois sent"]);
  });

  it("réseau coupé : il reste à sa place avec sa raison, et ceux qui suivaient aussi ; « Réessayer » les renvoie, « Supprimer » l'oublie", async () => {
    const { box, calls, add, states, events, delivery } = bench();
    const first = add("un");
    const second = add("deux");
    calls[0]!.fail();
    await settle();
    expect(states()).toEqual(["un failed", "deux failed"]);
    expect(box.list(KEY)[0]).toMatchObject({ reason: "Non envoyé", uncertain: true });
    expect(box.list(KEY)[1]).toMatchObject({ uncertain: false });
    expect(calls).toHaveLength(1);
    box.discard(KEY, second.key);
    box.retry(KEY, first.key, delivery);
    await settle();
    // Resté sans réponse : la conversation est relue d'abord.
    expect(events).toEqual(["raté", "relue"]);
    expect(calls).toHaveLength(2);
    calls[1]!.reply("m1");
    await settle();
    expect(states()).toEqual(["un sent"]);
  });

  it("refusé pour lui seul (trop long…) : les suivants partent quand même", async () => {
    const { calls, add, states } = bench();
    add("un");
    add("deux");
    calls[0]!.fail(false, true);
    await settle();
    expect(calls.map((call) => call.entry.text)).toEqual(["un", "deux"]);
    calls[1]!.reply("m2");
    await settle();
    expect(states()).toEqual(["un failed", "deux sent"]);
  });

  it("la réponse perdue alors qu'il est arrivé : « Réessayer » le retrouve et ne l'envoie pas une seconde fois", async () => {
    const { box, calls, add, states, holds, delivery } = bench();
    const entry = add("On se voit ?");
    calls[0]!.fail();
    await settle();
    holds([message("m1", "On se voit ?", 500)]);
    box.retry(KEY, entry.key, delivery);
    await settle();
    expect(calls).toHaveLength(1);
    expect(states()).toEqual(["On se voit ? sent"]);
  });

  it("… ou la relecture ordinaire le montre : il n'est plus « non envoyé » ; un ancien message au même texte n'est jamais pris pour lui", async () => {
    const { box, calls, add, states, later } = bench();
    const before = message("vieux", "ok", -1000);
    add("ok", [before]);
    calls[0]!.fail();
    await settle();
    box.arrived(KEY, [before]);
    expect(states()).toEqual(["ok failed"]);
    later(60_000);
    box.arrived(KEY, [before, message("m1", "ok", 800), message("autre", "ok", 900, false)]);
    expect(states()).toEqual(["ok sent"]);
    expect(box.list(KEY)[0]!.message?.id).toBe("m1");
  });

  it("montré par une relecture avant la réponse : une seule bulle ; deux « ok » de suite restent deux", async () => {
    const { box, calls, add, states } = bench();
    add("ok");
    add("ok");
    box.arrived(KEY, [message("m1", "ok", 800)]);
    expect(states()).toEqual(["ok sent", "ok sending"]);
    calls[0]!.reply("m1");
    await settle();
    box.arrived(KEY, [message("m1", "ok", 800)]);
    expect(states()).toEqual(["ok sent", "ok sending"]);
    calls[1]!.reply("m2", 1500);
    await settle();
    expect(box.list(KEY).map((entry) => entry.message?.id)).toEqual(["m1", "m2"]);
  });

  it("un message raté reste à son heure : ce qui arrive ensuite passe dessous ; renvoyé, il repasse à la fin", async () => {
    const { box, calls, add, later, delivery } = bench();
    const entry = add("raté");
    calls[0]!.fail(false);
    await settle();
    const next = [message("b", "réponse", 60_000, false)];
    expect(withOutgoing(next, box.list(KEY)).map((shown) => shown.text)).toEqual(["raté", "réponse"]);
    later(120_000);
    box.retry(KEY, entry.key, delivery);
    expect(withOutgoing(next, box.list(KEY)).map((shown) => shown.text)).toEqual(["réponse", "raté"]);
  });

  it("l'heure du téléphone en retard : le message ne passe jamais au-dessus du dernier affiché", () => {
    const { add } = bench();
    expect(add("tard", [message("a", "Salut", 90_000, false)]).createdAt).toBe(iso(90_000));
  });

  it("chacun sa conversation, chacun son compte ; l'écran est prévenu à chaque changement, la même liste sinon", () => {
    const { box, delivery } = bench();
    const heard = vi.fn();
    const stop = box.subscribe(heard);
    box.add(KEY, { text: "un", quote: null }, [], delivery);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(box.list(outboxKey("moi", "lou"))).toHaveLength(0);
    expect(box.list(outboxKey("autre", "camille"))).toHaveLength(0);
    expect(box.list(KEY)).toBe(box.list(KEY));
    expect(box.list(null)).toBe(box.list(null));
    expect(outboxKey(undefined, "camille")).toBeNull();
    expect(outboxKey("moi", null)).toBeNull();
    stop();
    box.add(KEY, { text: "deux", quote: null }, [], delivery);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe("le champ se vide dès le toucher (composerField, leave)", () => {
  /** iOS : chaque touche, puis le texte. */
  const typeIn = (field: ReturnType<typeof composerField>, from: string, letters: string) => {
    let text = from;
    for (const letter of letters) {
      field.pressed(letter);
      text = field.changed(text + letter);
      field.selected({ start: text.length, end: text.length });
    }
    return text;
  };
  const field = () => {
    let clock = 0;
    return { it: composerField("", () => clock), wait: (ms: number) => (clock += ms) };
  };

  it("vide ; la correction d'iOS, posée au toucher du bouton, ne le fait pas revenir", () => {
    const { it: box } = field();
    typeIn(box, "", "Oui mercu");
    expect(box.leave("Oui mercu")).toBe("");
    box.pressed("merci");
    expect(box.changed("Oui merci")).toBe("");
    // La lettre tapée avant que l'écran se redessine : elle seule reste.
    expect(box.changed("Oui mercih")).toBe("h");
    expect(typeIn(box, "h", "eu")).toBe("heu");
    expect(box.caret()).toEqual({ start: 3, end: 3 });
  });

  it("la suite tapée aussitôt reste entière, même si elle commence comme le message parti", () => {
    for (const [sent, next] of [["ok", "oui"], ["Bonjour", "Bon"], ["oui", "ouille"], ["a", "b"]] as const) {
      const { it: box } = field();
      typeIn(box, "", sent);
      box.leave(sent);
      expect(typeIn(box, "", next), `${sent} puis ${next}`).toBe(next);
    }
  });

  it("passé un court instant, le même message recollé est bien un nouveau message", () => {
    const { it: box, wait } = field();
    typeIn(box, "", "tu viens");
    box.leave("tu viens");
    wait(700);
    expect(box.changed("tu viens")).toBe("tu viens");
    expect(box.leave("tu viens")).toBe("");
  });
});

describe("l'écran de la conversation", () => {
  it("un message simple part par la file : aucune roue ; la roue reste pour une pièce jointe", () => {
    expect(screen).toMatch(/if \(!wish && sendingKey\) \{\s*sendText\(thread\.other\.id, sendingKey\);\s*return;/);
    const sendText = screen.slice(screen.indexOf("function sendText("), screen.indexOf("function sendAgain("));
    expect(sendText).not.toContain("setSending(");
    expect(sendText).not.toContain("await");
    expect(sendText).toContain("setRisingId(entry.key);");
    expect(sendText).toContain("const left = composer.leave(draft);");
  });

  it("une invitation ne porte qu'un message : le second attend que le premier soit parti", () => {
    expect(screen).toContain('if (onItsWay && thread.state !== "open") return;');
    expect(screen).toContain('const sendable = ready && !sending && !(onItsWay && thread.state !== "open");');
  });

  it("dans la conversation avant de quitter la file : jamais un instant sans la bulle", () => {
    expect(screen).toMatch(/if \(missing\.length > 0\) setMessages\(\(current\) => mergeMessages\(current, missing\.map\(\(entry\) => entry\.message\)\)\);\s*else outbox\.settle\(/);
  });

  it("sous la bulle : « Envoi… » puis « Envoyé » ; ratée : pourquoi, « Réessayer » et « Supprimer », 44 points chacun", () => {
    expect(screen).toContain('sending={entry && entry.key === lastLeaving ? (thread.readReceipts ? "now" : "late") : null}');
    expect(screen).toContain("accessibilityLabel={t.messages.sendAgainLabel(message.text ?? \"\")}");
    expect(screen).toContain("accessibilityLabel={t.messages.dropUnsentLabel(message.text ?? \"\")}");
    expect(screen).toContain('unsentAction: { minHeight: size.touchTarget, justifyContent: "center" },');
    // Ni menu, ni « j'aime », ni réaction sur un message qui n'est pas encore parti.
    expect(screen).toContain('actionList={entry ? "" : actionsFor(message).join(" ")}');
    expect(screen).toContain("likeable={!entry && heartShown(message)}");
  });

  it("la citation d'une réponse, montrée avant le serveur, est celle qu'il fera", () => {
    expect(quoteOf(message("a", "x".repeat(200), 0, false))).toEqual({ id: "a", mine: false, kind: "text", excerpt: "x".repeat(80) });
    expect(quoteOf({ ...message("a", "", 0), text: null })).toEqual({ id: "a", mine: true, kind: "unavailable", excerpt: null });
  });
});
