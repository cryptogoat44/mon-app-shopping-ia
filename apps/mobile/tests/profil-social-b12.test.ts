import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MESSAGE_REACTION_KINDS } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { reactionIndexAt } from "../src/lib/message-thread";
import { SEARCH_MAX_AUTO_PAGES, filtersMembers, membersMatching, searchLoadsMore } from "../src/lib/member-lists";
import { conversationsMatching } from "../src/lib/conversation-search";
import { profileTabs } from "../src/lib/friend-shelves";

// Retours du fondateur sur le build 11 (16 décembre 2026 au soir), lot « profil et vie sociale » : points 8 (glisser sur
// les émojis d'un message), 11 (l'ordre des onglets du profil) et 12 (rechercher dans les listes Abonnés et
// Abonnements). La logique sans écran, puis les écrans lus comme du texte. Les soulignés (décision du même soir) :
// tests/soulignes.test.ts ; l'indicateur de chargement (point 9) : tests/charte-chargement.test.ts.

afterEach(() => setActiveLocale("fr"));

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

describe("point 8 : glisser sur les émojis (reactionIndexAt)", () => {
  // La capsule du croquis 12 : six ronds de 44 points, 2 points entre eux, 6 de marge ; 52 de haut.
  const capsule = { left: 100, top: 400, width: 6 * 44 + 5 * 2 + 2 * 6, height: 52, padding: 6, count: 6, slop: 52 };

  it("le doigt sur un émoji donne son rang, d'un bout à l'autre de la rangée (les marges comptent pour l'émoji du bout)", () => {
    expect(reactionIndexAt({ x: 101, y: 426 }, capsule)).toBe(0);
    expect(reactionIndexAt({ x: 100 + 6 + 10, y: 426 }, capsule)).toBe(0);
    expect(reactionIndexAt({ x: 100 + capsule.width / 2 - 1, y: 426 }, capsule)).toBe(2);
    expect(reactionIndexAt({ x: 100 + capsule.width / 2 + 1, y: 426 }, capsule)).toBe(3);
    expect(reactionIndexAt({ x: 100 + capsule.width - 1, y: 426 }, capsule)).toBe(5);
    // Glisser de gauche à droite passe par chaque émoji, dans l'ordre du croquis, sans en sauter.
    const seen: number[] = [];
    for (let x = capsule.left; x <= capsule.left + capsule.width; x += 3) {
      const index = reactionIndexAt({ x, y: 426 }, capsule);
      if (index !== null && seen.at(-1) !== index) seen.push(index);
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
    expect(MESSAGE_REACTION_KINDS).toHaveLength(capsule.count);
  });

  it("le doigt peut déborder d'une hauteur de capsule en haut ou en bas ; au-delà, ou sur les côtés, aucun émoji (lâcher ne choisit rien)", () => {
    expect(reactionIndexAt({ x: 150, y: 400 - 52 }, capsule)).toBe(0);
    expect(reactionIndexAt({ x: 150, y: 400 + 52 + 52 }, capsule)).toBe(0);
    expect(reactionIndexAt({ x: 150, y: 400 - 53 }, capsule)).toBeNull();
    expect(reactionIndexAt({ x: 150, y: 400 + 52 + 53 }, capsule)).toBeNull();
    expect(reactionIndexAt({ x: 99, y: 426 }, capsule)).toBeNull();
    expect(reactionIndexAt({ x: 100 + capsule.width + 1, y: 426 }, capsule)).toBeNull();
    // Une capsule sans place (écran trop étroit pour être mesuré) : rien.
    expect(reactionIndexAt({ x: 100, y: 426 }, { ...capsule, width: 10 })).toBeNull();
  });

  it("le menu : la rangée suit le doigt qui bouge (un toucher reste au bouton de l'émoji), un petit toucher par émoji, lâcher choisit", () => {
    const sheet = read("components/message-actions-sheet.tsx");
    expect(sheet).toContain("onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > SLIDE_START || Math.abs(gesture.dy) > SLIDE_START,");
    expect(sheet).not.toContain("onStartShouldSetPanResponder");
    expect(sheet).toContain("<View style={styles.reactionTrack} {...slide.panHandlers} testID=\"reactions-glisser\">");
    // Le petit toucher de la barre du bas (R17), à chaque nouvel émoji survolé seulement.
    expect(sheet).toContain("if (kind === hoveredRef.current) return;");
    expect(sheet).toContain("if (kind) Haptics.selectionAsync().catch(() => {});");
    // Lâcher sur un émoji : le même choix que le toucher (le menu se ferme, l'écran décide) ; hors de la rangée, rien.
    expect(sheet).toMatch(/onPanResponderRelease: \(\) => \{\s*const kind = hoveredRef\.current;\s*stop\(\);\s*if \(kind\) slideLatest\.current\.pickSpot\(kind\);\s*\}/);
    expect(sheet).toContain("onPanResponderTerminate: stop,");
    // « Réduire les animations » : rien ne grandit, l'émoji survolé se surligne.
    // 1er janvier 2027 (essai du build 16) : « on ne voit pas assez bien sur quel émoji on clique » ; il paraît gros d'un coup, sans mouvement.
    expect(sheet).toContain("if (reduceMotion) lift.setValue(toValue);");
    expect(sheet).not.toContain("HOVER_SCALE");
    // VoiceOver garde un bouton par réaction (le geste ne le remplace pas).
    expect(sheet).toContain("accessibilityLabel={reactionActionLabel(kind, reactions.mine)}");
  });

  it("serveur sans la migration 0060 : pas de capsule, « Aimer » seul (ce que montrait le build 11 en production)", () => {
    const screen = read("app/(app)/conversation.tsx");
    expect(screen).toContain("const reactionsEnabled = useMessagesStatus().reactions === true;");
    expect(screen).toContain("reactions={menuView?.reacting ? { mine: reactionsOf(menuView.message).mine, more: emojisEnabled } : null}");
  });
});

describe("point 11 : Lifestyle · Mes achats · Envies, du moins privé au plus privé", () => {
  it("son propre profil : les onglets dans cet ordre, le premier (« Lifestyle ») ouvert d'emblée ; les compteurs Publications puis Achats", () => {
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    const lifestyle = profile.indexOf('{ value: "lifestyle", label: t.profile.lifestyle }');
    const vault = profile.indexOf('{ value: "vault", label: t.profile.vault }');
    const wishlist = profile.indexOf('value: "wishlist",');
    expect(lifestyle).toBeGreaterThan(-1);
    expect(lifestyle).toBeLessThan(vault);
    expect(vault).toBeLessThan(wishlist);
    // Retours du build 12 dans le simulateur (point 49, 17 décembre 2026) : le profil s'ouvre sur son PREMIER onglet,
    // Lifestyle, comme celui d'un ami ; « Voir mes Envies » ouvre toujours les Envies.
    expect(profile).toContain('useState<ProfileSegment>(() => requestedProfileSegment(segmentParam) ?? "lifestyle")');
    expect(profile).not.toContain('requestedProfileSegment(segmentParam) ?? "vault"');
    // Nouveau look (version 8) : les compteurs communs (components/profile-count.tsx), les quatre, dans le même ordre.
    const stats = profile.slice(profile.indexOf("<ProfileStats"), profile.indexOf('testID="modifier-profil"'));
    const posts = stats.indexOf("accessibilityLabel: t.profile.postsCount(profile?.postsCount ?? 0)");
    // Essai du build 16 (30 décembre 2026) : pas encore lu (hors ligne), jamais « 0 achat » : le mot seul (tests/essai-build-16.test.ts).
    const purchases = stats.indexOf("accessibilityLabel: vaultTotal === null ? t.profile.purchases : t.profile.purchasesCount(vaultTotal)");
    const followers = stats.indexOf('testID: "ouvrir-abonnes"');
    const following = stats.indexOf('testID: "ouvrir-abonnements"');
    expect(posts).toBeGreaterThan(-1);
    expect(posts).toBeLessThan(purchases);
    expect(purchases).toBeLessThan(followers);
    expect(followers).toBeLessThan(following);
  });

  it("le profil d'un ami : Publications · Achats · Envies (seulement les étagères annoncées), Publications d'emblée", () => {
    expect(profileTabs({ wishes: true, vault: true })).toEqual(["posts", "vault", "wishes"]);
    expect(read("app/(app)/profil.tsx")).toContain('const [tab, setTab] = useState<ProfileTab>("posts");');
  });
});

describe("point 12 : rechercher dans les listes Abonnés et Abonnements", () => {
  const people = [
    { id: "1", displayName: "Élise Martin", username: "elise.m" },
    { id: "2", displayName: "Camille D", username: "camille.d" },
    { id: "3", displayName: "Léo", username: "leo_paris" },
  ];

  it("filtre par nom affiché ou nom d'utilisateur, sans accents ni majuscules ; « @ » ignoré ; vide : tous, dans l'ordre", () => {
    expect(membersMatching(people, "elise").map(({ id }) => id)).toEqual(["1"]);
    expect(membersMatching(people, "@CAM").map(({ id }) => id)).toEqual(["2"]);
    expect(membersMatching(people, "paris").map(({ id }) => id)).toEqual(["3"]);
    expect(membersMatching(people, "cam d").map(({ id }) => id)).toEqual(["2"]);
    expect(membersMatching(people, "zoé")).toEqual([]);
    expect(membersMatching(people, "  ").map(({ id }) => id)).toEqual(["1", "2", "3"]);
    expect(filtersMembers(" @ ")).toBe(false);
    expect(filtersMembers("lé")).toBe(true);
    // La même règle que la recherche des conversations (une seule règle pour chercher une personne).
    expect(conversationsMatching(people.map((person) => ({ other: { ...person, avatarUrl: null } })), "elise")).toHaveLength(1);
  });

  it("pendant une recherche, la suite se charge d'elle-même (20 pages au plus), jamais après une erreur ou trois pages vides", () => {
    const base = { filtering: true, autoLoad: true, loadingMore: false, pagesForSearch: 0 };
    expect(searchLoadsMore(base)).toBe(true);
    expect(searchLoadsMore({ ...base, filtering: false })).toBe(false);
    expect(searchLoadsMore({ ...base, autoLoad: false })).toBe(false);
    expect(searchLoadsMore({ ...base, loadingMore: true })).toBe(false);
    expect(SEARCH_MAX_AUTO_PAGES).toBe(20);
    expect(searchLoadsMore({ ...base, pagesForSearch: SEARCH_MAX_AUTO_PAGES - 1 })).toBe(true);
    expect(searchLoadsMore({ ...base, pagesForSearch: SEARCH_MAX_AUTO_PAGES })).toBe(false);
  });

  it("l'écran : le champ de Messages (R5), en haut ; la barre s'efface pendant la recherche, « Annuler » rend l'écran", () => {
    const screen = read("app/(app)/membres.tsx");
    expect(screen).toContain('testID="membres-recherche"');
    expect(screen).toContain("accessibilityLabel={t.memberLists.searchLabel}");
    // Nouveau look (version 6) : le champ de recherche commun (components/search-field.tsx), touche « Rechercher ».
    expect(screen).toMatch(/<SearchField\s+value=\{query\}\s+onChangeText=\{onChangeQuery\}\s+onFocus=\{onStart\}/);
    expect(read("components/search-field.tsx")).toContain('returnKeyType="search"');
    expect(screen).toContain('{searching ? <SearchCancel onPress={onCancel} testID="membres-recherche-annuler" /> : null}');
    expect(screen).toContain("{searching ? null : <PushedHeader onBack={goBack} title={memberListTitle(target.kind)} scrolled={scrolled} />}");
    expect(screen).toContain("onSearchingChange={setSearching}");
    expect(screen).toContain("const shownMembers = pages.members === null ? null : membersMatching(pages.members, query);");
    expect(screen).toContain("emptyText={filtering ? t.memberLists.searchEmpty : memberListEmptyText(kind, own)}");
    expect(screen).toContain("if (!searchLoadsMore({ filtering, autoLoad, loadingMore, pagesForSearch: pagesForSearch.current })) return;");
    // Seulement dans les listes Abonnés et Abonnements (pas « Aimé par » ni les demandes).
    expect(screen.match(/<MemberSearchField /g)).toHaveLength(1);
    // La liste range le clavier en défilant et laisse passer un toucher sur une ligne.
    const list = read("components/member-list.tsx");
    expect(list).toContain('keyboardShouldPersistTaps="handled"');
    expect(list).toContain('keyboardDismissMode="on-drag"');
  });

  it("textes FR / EN (glossaire : « Rechercher un profil », « Aucun profil trouvé »), aux mêmes places", () => {
    expect([fr.memberLists.search, fr.memberLists.searchLabel, fr.memberLists.searchEmpty]).toEqual(["Rechercher", "Rechercher un profil", "Aucun profil trouvé"]);
    expect([en.memberLists.search, en.memberLists.searchLabel, en.memberLists.searchEmpty]).toEqual(["Search", "Search for a profile", "No profiles found"]);
    const frKeys = Object.keys(fr.memberLists);
    expect(frKeys.slice(frKeys.indexOf("loadMore"), frKeys.indexOf("loadMore") + 4)).toEqual(["loadMore", "search", "searchLabel", "searchEmpty"]);
    expect(Object.keys(en.memberLists)).toEqual(frKeys);
  });
});
