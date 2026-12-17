import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { profileSearchQuery } from "../src/lib/people-search-query";

// Retours du build 2 (24 novembre 2026), lot « petits correctifs d'écran » :
// le champ « Identifier des personnes » au-dessus du clavier (et les feuilles
// voisines), et la recherche de profils claire dans le Fil. Les lignes de
// résultats sans « Envoyer à un ami » ni « Plus disponible ? » sont vérifiées
// dans send-to-friend.test.ts et alertes-prix.test.ts. Écrans lus comme du
// texte, sans rendu.

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const IOS_PADDING = 'behavior={Platform.OS === "ios" ? "padding" : undefined}';

/** Le bloc d'une feuille (build 11, troisième vague : la feuille partagée, components/sheet.tsx), de son ouverture à
 * sa fermeture. */
function sheetBlock(source: string, opening: string): string {
  const start = source.indexOf(opening);
  expect(start, opening).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("</Sheet>", start) + "</Sheet>".length);
}

describe("le clavier de l'iPhone ne cache plus les feuilles où l'on écrit", () => {
  const post = read("app/(app)/post-item/new.tsx");
  const nameSheet = read("components/collection-name-sheet.tsx");
  const settingsSheet = read("components/collection-settings-sheet.tsx");

  it("« Identifier des personnes » : la feuille, son champ et la liste sont dans un KeyboardAvoidingView", () => {
    // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) porte le
    // KeyboardAvoidingView (avoidKeyboard) ; le champ et la liste sont dans la feuille.
    const people = sheetBlock(post, "<Sheet visible={peopleOpen}");
    // Charte d'homogénéité (croquis 27, 16 décembre 2026) : son titre centré, passé à la feuille commune.
    expect(people).toContain("<Sheet visible={peopleOpen} onClose={() => setPeopleOpen(false)} avoidKeyboard style={styles.modalSheet} title={t.carousel.tagPeople}>");
    expect(people.indexOf("placeholder={t.carousel.searchPeople}")).toBeGreaterThan(-1);
    expect(people.lastIndexOf("</ScrollView>")).toBeLessThan(people.indexOf("</Sheet>"));
    const shared = read("components/sheet.tsx");
    expect(shared).toContain(`<KeyboardAvoidingView ${IOS_PADDING} style={[styles.dock, { paddingTop: insets.top }]} pointerEvents="box-none">`);
    expect(shared.indexOf("<KeyboardAvoidingView")).toBeLessThan(shared.indexOf("{panel}"));
    // Sur un petit iPhone, la liste rétrécit et défile : le titre et le champ restent visibles.
    expect(shared).toContain('dock: { flex: 1, justifyContent: "flex-end" },');
    expect(post).toMatch(/modalSheet: \{[^}]*maxHeight: "70%", flexShrink: 1 \}/);
    // R24 : glisser la liste range le clavier.
    expect(people).toContain('<ScrollView style={styles.peopleList} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>');
    expect(people).toContain("autoFocus");
  });

  it("refusé : l'ancienne mise en page (le fond posé directement dans la Modal, sans rien qui remonte)", () => {
    // Plus aucune Modal posée à la main : le voile (en fondu, derrière) et le clavier sont ceux de la feuille partagée.
    expect(post).not.toContain("<Modal");
    expect(post).not.toContain("modalBackdrop");
    // La feuille « Ajouter une pièce » n'a pas de champ : elle ne demande pas à éviter le clavier.
    expect(sheetBlock(post, "<Sheet visible={pickerOpen}")).not.toContain("avoidKeyboard");
  });

  it("« Nouvelle collection » et « Gérer » une collection : même protection", () => {
    // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) monte au-dessus du
    // clavier (avoidKeyboard) : son KeyboardAvoidingView porte la feuille, le voile reste derrière, en plein écran.
    for (const [name, source, inside] of [
      ["nouvelle collection", nameSheet, 'testID="creer-collection"'],
      ["gérer", settingsSheet, "<CollectionNameField value={name} onChange={setName} onSubmit={handleRename} />"],
    ] as const) {
      // L'ouverture de la feuille peut tenir sur plusieurs lignes (titre et bouton du bas, croquis 27).
      const start = source.search(/<Sheet\s+visible/);
      expect(start, name).toBeGreaterThan(-1);
      const sheet = source.slice(start, source.indexOf("</Sheet>", start) + "</Sheet>".length);
      expect(sheet.slice(0, sheet.search(/\n?\s*(title|style)=/)), name).toMatch(/\savoidKeyboard\b/);
      expect(sheet.indexOf(inside), name).toBeGreaterThan(-1);
    }
    const shared = read("components/sheet.tsx");
    expect(shared).toContain(`<KeyboardAvoidingView ${IOS_PADDING} style={[styles.dock, { paddingTop: insets.top }]} pointerEvents="box-none">`);
    expect(shared).toContain('dock: { flex: 1, justifyContent: "flex-end" },');
    expect(shared.indexOf("<KeyboardAvoidingView")).toBeGreaterThan(shared.indexOf("styles.backdrop, { opacity: backdrop }"));
    // « Gérer » : la feuille rétrécit, son contenu défile au-dessus du clavier.
    expect(settingsSheet).toMatch(/sheet: \{ maxHeight: "85%", flexShrink: 1\b/);
  });
});

describe("Fil : une pastille « Rechercher un profil » à la place du lien « Profils »", () => {
  const feed = read("app/(app)/(tabs)/feed/index.tsx");
  const search = read("app/(app)/people-search.tsx");

  // Charte d'homogénéité (16 décembre 2026) : croquis 21 « Messages en haut à droite » (la loupe de 44 pt à côté des
  // messages) et croquis 15 (touchée, elle devient le champ arrondi de 12, sur la plinthe, « Annuler » à droite).
  it("dans la ligne du titre, au-dessus des segments : la loupe de 44 pt, nommée et expliquée pour VoiceOver", () => {
    const header = feed.slice(feed.indexOf("<View style={styles.header}>"), feed.indexOf("{withForYou ? ("));
    // Retours du fondateur sur le build 11 (point 9) : la loupe remonte d'abord la liste en haut, puis ouvre la recherche.
    expect(header).toContain("onPress={openProfileSearch}");
    expect(feed).toContain("profileSearch.start();");
    expect(header).not.toContain('router.push("/people-search")');
    expect(header).toContain("<SearchIcon size={24} tint={color.encre}");
    expect(header).toContain("accessibilityLabel={t.feed.searchProfiles}");
    expect(header).toContain("accessibilityHint={t.feed.searchProfilesHint}");
    expect(header).toContain('accessibilityRole="button"');
    expect(feed.indexOf("{t.feed.title}")).toBeLessThan(feed.indexOf("accessibilityLabel={t.feed.searchProfiles}"));
    expect(feed.indexOf("accessibilityLabel={t.feed.searchProfiles}")).toBeLessThan(feed.indexOf("<SegmentedChoice"));
    // Zone tactile : 44 points, sans hitSlop (le site l'ignore).
    expect(feed).toMatch(/searchButton: \{ minWidth: size\.touchTarget, minHeight: size\.touchTarget,/);
    expect(header).not.toContain("hitSlop");
  });

  it("ouvert : le champ arrondi sur la plinthe, la loupe au gris lisible sur la plinthe ; refusé : plus de lien « Profils »", () => {
    expect(feed).not.toContain("t.feed.profiles");
    expect(feed).not.toContain("styles.headerLink");
    const field = feed.slice(feed.indexOf("searchField: {"), feed.indexOf("},", feed.indexOf("searchField: {")));
    expect(field).toContain("backgroundColor: color.plinthe");
    expect(field).toContain("borderRadius: radius.field");
    expect(field).toContain("minHeight: 40");
    expect(feed).toContain("<SearchIcon size={18} tint={color.acierSurPlinthe}");
  });

  it("l'écran de recherche : la recherche du Fil ouverte d'emblée, clavier ouvert, son nom dans le champ", () => {
    expect(search).toContain("useProfileSearch({ openAtStart: true })");
    expect(search).toContain("<ProfileSearchInput search={search} />");
    expect(search).toContain("<ProfileSearchCancel search={search} onCancel={goBack} />");
    const panel = read("components/profile-search.tsx");
    const input = panel.slice(panel.indexOf("<TextInput"), panel.indexOf("/>", panel.indexOf("<TextInput")));
    expect(input).toContain("autoFocus");
    expect(input).toContain("placeholder={t.feed.searchProfiles}");
    expect(input).toContain("accessibilityLabel={t.peopleSearch.label}");
  });

  it("le fil vide : l'écran vide commun, sa loupe, et sa seule action mène à la recherche de profils", () => {
    const empty = feed.slice(feed.indexOf("title={t.feed.emptyTitle}"), feed.indexOf("onEndReached={handleLoadMore}"));
    expect(empty).toContain('action={{ label: t.feed.emptyFind, onPress: () => router.push("/people-search") }}');
    expect(feed).toContain("icon={<SearchIcon size={EMPTY_ICON_SIZE}");
  });

  it("textes FR et EN", () => {
    expect(fr.feed.searchProfiles).toBe("Rechercher un profil");
    expect(en.feed.searchProfiles).toBe("Search for a profile");
    // Glossaire (16 décembre 2026) : « profil » et « nom d'utilisateur », jamais « membres » ni « pseudo » dans une recherche.
    expect(fr.feed.searchProfilesHint).toBe("Ouvre la recherche de profils, par nom ou nom d'utilisateur");
    expect(en.feed.searchProfilesHint).toBe("Opens profile search, by name or username");
    expect(fr.feed.emptyFind).toBe("Rechercher des profils");
    expect(en.feed.emptyFind).toBe("Search for profiles");
    expect(fr.memberLists.findPeople).toBe(fr.feed.emptyFind);
    expect(en.memberLists.findPeople).toBe(en.feed.emptyFind);
    expect(fr.peopleSearch.title).toBe("Rechercher un profil");
    expect(en.peopleSearch.title).toBe("Search for a profile");
    expect(fr.peopleSearch.placeholder).toBe("Rechercher un profil");
    expect(en.peopleSearch.placeholder).toBe("Search for a profile");
    expect("profiles" in fr.feed).toBe(false);
    expect("profiles" in en.feed).toBe(false);
    expect(Object.keys(en.feed).sort()).toEqual(Object.keys(fr.feed).sort());
    expect(Object.keys(en.peopleSearch).sort()).toEqual(Object.keys(fr.peopleSearch).sort());
  });
});

describe("Recherche de profils : l'@ du pseudo et le premier toucher", () => {
  const search = read("app/(app)/people-search.tsx");
  const suggestions = read("components/account-suggestions.tsx");
  // Build 11 : la recherche elle-même, partagée par l'écran et le champ du Fil ouvert sur place.
  const engine = read("lib/use-people-search.ts");
  const inPlace = read("components/profile-search.tsx");

  it("build 11 : l'écran et le champ du Fil passent par la même recherche", () => {
    // Charte (R5) : l'écran est la recherche du Fil, ouverte d'emblée.
    expect(search).toContain("useProfileSearch({ openAtStart: true })");
    expect(inPlace).toContain("const search = usePeopleSearch();");
    for (const source of [search, inPlace]) expect(source).not.toContain("searchUsers(");
  });

  it("permis : « @marie » cherche « marie », « marie » reste « marie »", () => {
    expect(profileSearchQuery("@marie")).toBe("marie");
    expect(profileSearchQuery("  @@marie ")).toBe("marie");
    expect(profileSearchQuery("marie")).toBe("marie");
    expect(profileSearchQuery("Marie Dupont")).toBe("Marie Dupont");
    expect(engine).toContain("const q = profileSearchQuery(text);");
    expect(engine).toContain("await searchUsers(q)");
  });

  it("refusé : un « @ » seul n'envoie rien (comme un champ vide), et le texte brut n'est plus envoyé", () => {
    expect(profileSearchQuery("@")).toBe("");
    expect(profileSearchQuery("  @  ")).toBe("");
    expect(profileSearchQuery("")).toBe("");
    expect(engine).toContain("if (!q) {");
    expect(engine).not.toContain("searchUsers(text.trim())");
    // Un « @ » seul montre les comptes à découvrir, comme un champ vide.
    expect(inPlace).toContain('const emptyField = profileSearchQuery(search.query) === "";');
    expect(inPlace).toContain("{emptyField ? (");
  });

  it("permis : clavier ouvert, le premier toucher sur « Suivre » ou un profil agit (liste de l'écran et liste des suggestions)", () => {
    expect(inPlace).toContain('keyboardShouldPersistTaps="handled"');
    expect(inPlace).toContain('keyboardDismissMode="on-drag"');
    const list = suggestions.slice(suggestions.indexOf("<FlatList"), suggestions.indexOf("/>", suggestions.indexOf("renderItem")));
    expect(list).toContain('keyboardShouldPersistTaps="handled"');
  });

  it("refusé : plus de liste qui avale le premier toucher pour fermer le clavier", () => {
    expect(inPlace).not.toMatch(/<ScrollView contentContainerStyle=\{styles\.content\}>/);
    expect(inPlace).not.toContain('keyboardShouldPersistTaps="never"');
    expect(suggestions).not.toContain('keyboardShouldPersistTaps="never"');
  });

  it("permis : le « ••• » d'un profil range d'abord le clavier, puis ouvre « Signaler / Bloquer »", () => {
    expect(inPlace).toMatch(/import \{[^}]*\bKeyboard\b[^}]*\} from "react-native";/);
    const more = inPlace.slice(inPlace.indexOf("<View onTouchStart={() => Keyboard.dismiss()}>"), inPlace.indexOf("</ActionMenu>"));
    expect(more).toContain("<ActionMenu label={t.common.moreOptions} actions={menuActions}");
  });

  it("refusé : plus de menu ouvert sous le clavier encore levé", () => {
    expect(inPlace).not.toContain("setMenuUserId(");
    // La liste garde le premier toucher pour « Suivre » et les profils.
    expect(inPlace).toContain('keyboardShouldPersistTaps="handled"');
  });
});
