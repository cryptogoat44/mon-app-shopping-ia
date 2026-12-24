import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ConversationSummary } from "@monapp/shared-types";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { conversationsMatching, isBlankConversationSearch } from "../src/lib/conversation-search";
import { MESSAGES_TAB_KEY, createMessagesTabMemory, messagesAnswer, messagesTabShown, parseMessagesTab, type MessagesTabStorage } from "../src/lib/messages-tab";

// Croquis 53, variante A (Messages devient l'onglet central), et croquis 54 (publier depuis le Fil), validés par le
// fondateur le 16 décembre 2026. Ils remplacent le croquis 21 (l'icône des messages en haut à droite du Fil et de
// Spotter) et le « + » à menu au milieu de la barre. Garde de ces règles : logique pure, et lecture du code (aucun rendu).

const SRC = join(__dirname, "../src");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/** Un stockage en mémoire, comme AsyncStorage. */
function memoryStorage(initial: Record<string, string> = {}): MessagesTabStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: async (key) => data[key] ?? null,
    setItem: async (key, value) => {
      data[key] = value;
    },
  };
}

describe("l'onglet Messages : jamais un onglet mort, jamais une barre qui saute au lancement (lib/messages-tab.ts)", () => {
  it("seule une réponse claire du serveur compte (enabled vrai ou faux) ; une erreur, un corps illisible : rien", () => {
    expect(messagesAnswer({ enabled: true, unreadCount: 3 })).toBe(true);
    expect(messagesAnswer({ enabled: false, unreadCount: 0 })).toBe(false);
    for (const body of [null, undefined, "Not Found", { error: "server_error" }, { enabled: "oui" }, 1]) expect(messagesAnswer(body)).toBeNull();
  });

  it("montré par défaut (rien de connu) ; caché seulement quand le serveur a dit que la messagerie n'est pas là", () => {
    expect(messagesTabShown(null)).toBe(true);
    expect(messagesTabShown(true)).toBe(true);
    expect(messagesTabShown(false)).toBe(false);
    expect(parseMessagesTab("1")).toBe(true);
    expect(parseMessagesTab("0")).toBe(false);
    for (const raw of [null, "", "oui", "true"]) expect(parseMessagesTab(raw)).toBeNull();
  });

  it("au lancement, la dernière réponse gardée décide tout de suite ; la réponse du serveur suit, et est gardée", async () => {
    const storage = memoryStorage({ [MESSAGES_TAB_KEY]: "0" });
    const memory = createMessagesTabMemory();
    const heard = vi.fn();
    memory.subscribe(heard);
    expect(memory.shown()).toBe(true);
    await memory.attach(storage);
    // Messagerie absente la dernière fois : l'onglet est caché dès le départ (pas cinq places puis quatre).
    expect(memory.shown()).toBe(false);
    expect(heard).toHaveBeenLastCalledWith(false);
    // Le serveur l'a maintenant : l'onglet paraît, et ce sera vrai au prochain lancement.
    memory.note({ enabled: true, unreadCount: 0 });
    expect(memory.shown()).toBe(true);
    expect(heard).toHaveBeenLastCalledWith(true);
    expect(storage.data[MESSAGES_TAB_KEY]).toBe("1");
  });

  it("refusé : une erreur du serveur ou un changement de compte qui cacherait l'onglet ; une réponse arrivée avant la lecture gagne", async () => {
    const memory = createMessagesTabMemory();
    memory.note(null);
    memory.note({ error: "unauthorized" });
    expect(memory.shown()).toBe(true);
    // La réponse arrive avant la lecture du téléphone : ce qui était gardé ne la remplace pas, elle y est gardée.
    memory.note({ enabled: false, unreadCount: 0 });
    const storage = memoryStorage({ [MESSAGES_TAB_KEY]: "1" });
    await memory.attach(storage);
    expect(memory.shown()).toBe(false);
    expect(storage.data[MESSAGES_TAB_KEY]).toBe("0");
    // Un téléphone dont le stockage échoue : la barre suit les réponses, rien ne casse.
    const broken = createMessagesTabMemory();
    await broken.attach({ getItem: () => Promise.reject(new Error("plein")), setItem: () => Promise.reject(new Error("plein")) });
    expect(broken.shown()).toBe(true);
    broken.note({ enabled: false });
    expect(broken.shown()).toBe(false);
  });

  it("branché : chaque réponse de GET /api/messages/status passe par la mémoire ; la barre des onglets et celle des résultats la lisent", () => {
    const api = code("lib/api.ts");
    expect(api).toMatch(/const body: unknown = await response\.json\(\)\.catch\(\(\) => null\);\s*status = readMessagesStatus\(body\);\s*messagesTab\.note\(body\);/);
    expect(code("lib/messages-tab-store.ts")).toContain("void messagesTab.attach(AsyncStorage);");
    const layout = code("app/(app)/(tabs)/_layout.tsx");
    expect(layout).toContain("const messagesShown = useMessagesTabShown();");
    expect(layout).toContain("...(messagesShown ? null : { href: null }),");
    expect(code("components/result-tab-bar.tsx")).toContain("const tabs = resultBarTabs(useMessagesTabShown());");
  });
});

describe("l'onglet Messages dans la barre : un onglet ordinaire, au milieu, avec ses non lus", () => {
  const layout = code("app/(app)/(tabs)/_layout.tsx");
  const tab = layout.slice(layout.indexOf('name="messages"'), layout.indexOf('name="activite"'));

  it("VoiceOver lit « Messages, 3 non lus » comme « Activité, 2 non lues », dans l'ordre de la barre", () => {
    expect(fr.messages.entryLabel(3)).toBe("Messages, 3 non lus");
    expect(fr.messages.entryLabel(1)).toBe("Messages, 1 non lu");
    expect(fr.messages.entryLabel(0)).toBe("Messages");
    expect(en.messages.entryLabel(3)).toBe("Messages, 3 unread");
    expect(tab).toContain("tabBarAccessibilityLabel: messagesTab?.label ?? t.messages.title,");
    // La barre dessine les places dans l'ordre des onglets : VoiceOver les parcourt dans cet ordre.
    const bar = code("components/tab-bar.tsx");
    expect(bar).toContain("{slots.map((routeIndex, index) => {");
    expect(bar).toContain("accessibilityLabel={options.tabBarAccessibilityLabel}");
    expect(bar).toContain('accessibilityRole="tablist"');
  });

  it("même taille et mêmes couleurs que les autres onglets ; aucun rond vert et or", () => {
    expect(tab).toContain("tint={String(tint)} filled={focused}");
    expect(layout).not.toMatch(/vertAnglais|dorure|PublishDisk/);
    // Un repère pour les parcours à l'écran (apps/backend/scripts/parcours-ecran).
    expect(tab).toContain('tabBarButtonTestID: "onglet-messages",');
    expect(code("../../backend/scripts/parcours-ecran/scenarios/nouveautes.ts")).toContain('repere(page, "onglet-messages")');
  });

  it("la liste des conversations est la racine de l'onglet : barre des racines, crayon à droite, plus de « ‹ », la liste sous la barre flottante", () => {
    const list = code("app/(app)/(tabs)/messages.tsx");
    expect(list).toContain("<TabRootHeader");
    expect(list).not.toMatch(/<PushedHeader\b|router\.back\(\)/);
    expect(list).toContain('testID="nouveau-message"');
    expect(list).toContain("useTabScrollToTop(() => list.current);");
    expect(list).toContain("const tabBarSpace = useTabBarSpace();");
    // Une conversation s'ouvre par-dessus les onglets (un écran de la pile).
    expect(list).toContain('router.push({ pathname: "/conversation", params: { id: summary.id } })');
    expect(existsSync(join(SRC, "app/(app)/conversation.tsx"))).toBe(true);
  });

  it("l'ancienne adresse « /publish » mène toujours à « Nouvelle publication » (anciens liens)", () => {
    expect(code("app/(app)/publish.tsx")).toContain('router.replace("/post-item/new");');
  });
});

describe("« Rechercher » au-dessus des conversations : un filtre sur le téléphone (lib/conversation-search.ts)", () => {
  const summary = (id: string, displayName: string, username: string) => ({ id, other: { id: `u-${id}`, displayName, username, avatarUrl: null } }) as Pick<ConversationSummary, "id" | "other">;
  const list = [summary("1", "Camille Durand", "camille.d"), summary("2", "Léo Martin", "leo.martin"), summary("3", "Élise", "atelier.nora")];

  it("par le nom affiché ou le nom d'utilisateur, sans accents ni majuscules ; chaque mot doit répondre", () => {
    expect(conversationsMatching(list, "cam").map(({ id }) => id)).toEqual(["1"]);
    expect(conversationsMatching(list, "leo").map(({ id }) => id)).toEqual(["2"]);
    expect(conversationsMatching(list, "ELISE").map(({ id }) => id)).toEqual(["3"]);
    expect(conversationsMatching(list, "@atelier").map(({ id }) => id)).toEqual(["3"]);
    expect(conversationsMatching(list, "cam martin")).toEqual([]);
    expect(conversationsMatching(list, "zzz")).toEqual([]);
  });

  it("recherche vide : toutes, dans le même ordre", () => {
    expect(conversationsMatching(list, "")).toEqual(list);
    expect(conversationsMatching(list, "  @ ")).toEqual(list);
    expect(isBlankConversationSearch(" @ ")).toBe(true);
    expect(isBlankConversationSearch("a")).toBe(false);
  });

  it("le champ : celui des recherches de l'app (R5), monte en haut, « Annuler » ; aucune conversation : une phrase ; textes FR et EN", () => {
    const screen = code("app/(app)/(tabs)/messages.tsx");
    // Nouveau look (version 6) : le champ de recherche commun (components/search-field.tsx) porte les réglages du clavier.
    expect(screen).toMatch(/<SearchField\s+value=\{query\}\s+onChangeText=\{setQuery\}\s+onFocus=\{startSearch\}/);
    const field = code("components/search-field.tsx");
    expect(field).toContain('textContentType="none"');
    expect(field).toContain('returnKeyType="search"');
    expect(screen).toContain("accessibilityLabel={t.messages.searchLabel}");
    expect(screen).toContain('{searching ? <SearchCancel onPress={() => cancelRef.current()} testID="messages-recherche-annuler" /> : null}');
    expect(screen).toContain("{searching ? null : (\n        <TabRootHeader");
    expect(screen).toContain("<EmptyState title={t.messages.searchEmpty} />");
    expect(screen).not.toMatch(/searchUsers|fetchConversations\([^)]*query/);
    expect([fr.messages.search, fr.messages.searchLabel, fr.messages.searchEmpty]).toEqual(["Rechercher", "Rechercher une conversation", "Aucune conversation trouvée"]);
    expect([en.messages.search, en.messages.searchLabel, en.messages.searchEmpty]).toEqual(["Search", "Search conversations", "No conversations found"]);
  });
});

describe("croquis 54 : le « + » du Fil", () => {
  it("après la loupe, nommé « Nouvelle publication », il ouvre directement la publication (photos), sans menu", () => {
    const feed = code("app/(app)/(tabs)/feed/index.tsx");
    const [search, end] = [feed.indexOf('testID="fil-rechercher-profil"'), feed.indexOf('testID="fil-nouvelle-publication"')];
    expect(search).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(search);
    const plus = feed.slice(search, end);
    expect(plus).toMatch(/onPress=\{\(\) => router\.push\("\/post-item\/new"\)\}/);
    // Nouveau look (version 6) : le bouton de barre commun ; `label` est aussi le nom lu par VoiceOver.
    expect(plus).toMatch(/<HeaderButton\s+label=\{t\.publish\.title\}/);
    expect(code("components/screen-header.tsx")).toContain("accessibilityLabel = label,");
    expect(plus).toContain("icon={<NewPostIcon size={HEADER_ICON_SIZE} tint={color.encre} />}");
    expect(plus).not.toMatch(/ActionMenu|MenuView|<Sheet\b/);
    expect(fr.publish.title).toBe("Nouvelle publication");
    expect(en.publish.title).toBe("New post");
    // Le dessin du croquis : un « + » dans un carré arrondi, au trait des icônes (`iconStroke`, le même partout).
    expect(code("components/icons.tsx")).toMatch(/export function NewPostIcon\(\{ size = 26, tint = color\.encre, strokeWidth = iconStroke\(size\) \}: IconProps\) \{\s*return \(\s*<Svg[^>]*>\s*<Rect x=\{3\.5\} y=\{3\.5\} width=\{17\} height=\{17\} rx=\{5\}/);
  });
});
