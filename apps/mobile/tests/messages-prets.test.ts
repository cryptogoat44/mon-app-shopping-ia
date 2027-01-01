import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationsPage, ConversationSummary, ConversationThread } from "@monapp/shared-types";
import { forgetKnownContent, knownInbox, knownThreads } from "../src/lib/known-content";
import { createPreparedMessages, INBOX, PREPARED_THREADS } from "../src/lib/prepared-messages";

// Essai du build 16 (1er janvier 2027 : « fais quelque chose de propre pour les messages ») : plus de « Chargement… » en ouvrant
// l'onglet Messages ou une conversation ; ils sont lus d'avance.
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const at = (minute: number) => new Date(Date.parse("2027-01-01T10:00:00Z") + minute * 60_000).toISOString();
const summary = (id: string, minute = 0, state: ConversationSummary["state"] = "open") => ({ id, other: { id: `membre-${id}` }, state, lastMessage: null, lastMessageAt: at(minute), unread: true }) as unknown as ConversationSummary;
const thread = (id: string, minute = 0) => ({ id, other: { id: `membre-${id}` }, state: "open", sendMode: "direct", messages: [{ id: `m-${id}-${minute}`, mine: false, text: "Salut", wish: null, createdAt: at(minute) }], hasOlder: false }) as unknown as ConversationThread;
const page = (...conversations: ConversationSummary[]) => ({ conversations, invitations: [], nextCursor: null }) as unknown as ConversationsPage;

describe("les messages lus d'avance (lib/prepared-messages.ts)", () => {
  beforeEach(() => forgetKnownContent());
  const bench = (list: ConversationsPage) => {
    let clock = 0;
    const inbox = vi.fn(async () => list);
    const one = vi.fn(async (id: string) => thread(id));
    return { inbox, one, later: (ms: number) => (clock += ms), prepared: createPreparedMessages({ inbox, thread: one }, () => clock) };
  };

  it("la liste, puis les conversations du haut, une à la fois ; ni les invitations ni les suivantes", async () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const { prepared, one } = bench(page(summary("attente", 0, "invitation_sent" as ConversationSummary["state"]), ...ids.map((id) => summary(id))));
    await prepared.inbox("moi");
    expect(knownInbox.get("moi", INBOX)?.conversations).toHaveLength(7);
    expect(one.mock.calls.map(([id]) => id)).toEqual(ids.slice(0, PREPARED_THREADS));
    // Par la conversation et par le membre (ouverte depuis son profil) ; pour ce compte seulement.
    expect(knownThreads.get("moi", "a")?.messages).toHaveLength(1);
    expect(knownThreads.get("moi", "membre-a")?.thread.id).toBe("a");
    expect(knownThreads.get("autre", "a")).toBeNull();
  });

  it("la liste relue toutes les 5 s ne redemande rien ; un nouveau message, si", async () => {
    const { prepared, one } = bench(page());
    await prepared.threads("moi", page(summary("a")));
    await prepared.threads("moi", page(summary("a")));
    expect(one).toHaveBeenCalledTimes(1);
    // Le dernier message a été supprimé : la conversation lue n'a pas son heure, elle n'est pas redemandée sans fin.
    await prepared.threads("moi", page(summary("a", 5)));
    await prepared.threads("moi", page(summary("a", 5)));
    expect(one).toHaveBeenCalledTimes(2);
  });

  it("le doigt se pose : la lecture part, l'écran la reprend une seule fois ; trop vieille, il en demande une neuve", async () => {
    const { prepared, one, later } = bench(page());
    prepared.start("moi", summary("a"));
    const reading = prepared.take("moi", "a");
    expect(reading).not.toBeNull();
    expect((await reading)?.id).toBe("a");
    expect(prepared.take("moi", "a")).toBeNull();
    prepared.start("moi", summary("b"));
    later(6000);
    expect(prepared.take("moi", "b")).toBeNull();
    // Déjà connue : l'écran s'ouvre sans attendre, rien ne part sous le doigt.
    prepared.start("moi", summary("a"));
    expect(one).toHaveBeenCalledTimes(2);
  });

  it("un message retiré par l'autre membre : ce qui avait été lu d'avance s'oublie, où que soit la conversation dans la liste, puis se relit une fois", async () => {
    const { prepared, one } = bench(page());
    const ids = ["a", "b", "c", "d", "e"];
    await prepared.threads("moi", page(summary("e")));
    // « e » venait de recevoir un message, retiré depuis : la liste l'a reculée, derrière les quatre du haut.
    knownThreads.keep("moi", "e", { thread: thread("e", 5), messages: thread("e", 5).messages });
    knownThreads.keep("moi", "membre-e", { thread: thread("e", 5), messages: thread("e", 5).messages });
    one.mockClear();
    await prepared.threads("moi", page(...ids.map((id) => summary(id))));
    expect([knownThreads.get("moi", "e"), knownThreads.get("moi", "membre-e")]).toEqual([null, null]);
    expect(one.mock.calls.map(([id]) => id)).toEqual(["a", "b", "c", "d"]);
    // En haut de la liste : relue aussitôt, sans le message retiré ; puis plus rien n'est redemandé.
    knownThreads.keep("moi", "a", { thread: thread("a", 5), messages: thread("a", 5).messages });
    one.mockClear();
    await prepared.threads("moi", page(summary("a", -1)));
    await prepared.threads("moi", page(summary("a", -1)));
    expect(one).toHaveBeenCalledTimes(1);
  });

  it("un membre bloqué pendant la lecture : rien ne se garde", async () => {
    const { prepared } = bench(page());
    prepared.start("moi", summary("a"));
    forgetKnownContent();
    await prepared.take("moi", "a");
    expect(knownThreads.get("moi", "a")).toBeNull();
  });

  it("sans réseau : rien de plus n'est demandé, rien ne se voit", async () => {
    const one = vi.fn(async () => Promise.reject(new Error("réseau")));
    const prepared = createPreparedMessages({ inbox: async () => page(), thread: one });
    await prepared.threads("moi", page(summary("a"), summary("b")));
    expect(one).toHaveBeenCalledTimes(1);
  });

  it("lire d'avance ne dit jamais « Vu » : seul l'écran ouvert le fait", () => {
    for (const file of ["lib/prepared-messages.ts", "lib/prepare-messages.ts"]) expect(read(file)).not.toMatch(/markConversationRead|\/read/);
  });

  it("branché : peu après l'ouverture de l'app, à chaque liste lue, au toucher d'une ligne", () => {
    expect(read("app/(app)/(tabs)/_layout.tsx")).toContain("preparedMessages.inbox(userId)");
    const list = read("app/(app)/(tabs)/messages.tsx");
    expect(list).toContain("useState<ConversationsPage | null>(() => knownInbox.get(viewerId, INBOX))");
    expect(list).toContain("void preparedMessages.threads(viewerId, page);");
    expect(list.match(/onPressIn=\{\(\) => preparedMessages\.start\(viewerId, summary\)\}/g)).toHaveLength(2);
    expect(read("app/(app)/conversation.tsx")).toContain("preparedMessages.take(owner, id) ?? fetchConversation(id)");
  });
});
