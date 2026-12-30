import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import {
  RECENT_PROFILES_KEY,
  RECENT_PROFILES_MAX,
  createRecentProfilesStore,
  parseRecentProfiles,
  recentProfileOf,
  serializeRecentProfiles,
  withRecentProfile,
  withoutRecentProfile,
  type RecentProfile,
  type RecentProfilesStorage,
} from "../src/lib/recent-profiles";
import { SEARCH_HEADER, homeFieldTop, searchTravel } from "../src/lib/history-search-travel";
import { HISTORY_ROW } from "../src/lib/cell-width";
import { duration, FADE_LAYOUT, REDUCED_FADE_MS, SEARCH_LAYOUT } from "../src/theme/motion";

// Build 11, croquis 14 et 15 validés par le fondateur le 14 décembre 2026
// (« Oui c'est validé pour le reste ») : la recherche de l'accueil de Spotter
// qui s'ouvre en haut de l'écran, et la recherche de profils du Fil ouverte
// sur place, avec « Récents » gardés sur le téléphone seulement. Logique pure
// exécutée ; écrans lus comme du texte (aucun rendu).

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
/** Code sans ses commentaires. */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

const person = (id: string, extra: Partial<RecentProfile> = {}): RecentProfile => ({ id, username: `membre${id}`, displayName: `Membre ${id}`, avatarUrl: null, ...extra });

/** Un stockage en mémoire, qui peut échouer à la demande. */
function memoryStorage() {
  const data = new Map<string, string>();
  const state = { failing: false };
  const storage: RecentProfilesStorage = {
    getItem: async (key) => {
      if (state.failing) throw new Error("stockage indisponible");
      return data.get(key) ?? null;
    },
    setItem: async (key, value) => {
      if (state.failing) throw new Error("stockage indisponible");
      data.set(key, value);
    },
    removeItem: async (key) => {
      if (state.failing) throw new Error("stockage indisponible");
      data.delete(key);
    },
  };
  return { data, state, storage };
}

describe("« Récents » de la recherche de profils : sur ce téléphone, 10 au plus, pour ce compte", () => {
  it("permis : le profil ouvert passe en tête, sans doublon (déjà là : il remonte) ; refusé : un onzième fait sortir le plus ancien", () => {
    let list: RecentProfile[] = [];
    for (let i = 1; i <= 3; i += 1) list = withRecentProfile(list, person(String(i)));
    expect(list.map((p) => p.id)).toEqual(["3", "2", "1"]);
    list = withRecentProfile(list, person("1", { displayName: "Nouveau nom" }));
    expect(list.map((p) => p.id)).toEqual(["1", "3", "2"]);
    expect(list[0]!.displayName).toBe("Nouveau nom");
    for (let i = 4; i <= 12; i += 1) list = withRecentProfile(list, person(String(i)));
    expect(RECENT_PROFILES_MAX).toBe(10);
    expect(list).toHaveLength(10);
    expect(list[0]!.id).toBe("12");
    expect(list.map((p) => p.id)).not.toContain("2");
    expect(withoutRecentProfile(list, "12").map((p) => p.id)).not.toContain("12");
  });

  it("refusé : la liste d'un autre compte (lue vide), un contenu illisible ; permis : la liste du compte connecté", () => {
    const raw = serializeRecentProfiles("compte-a", [person("1"), person("2")]);
    expect(parseRecentProfiles(raw, "compte-a").map((p) => p.id)).toEqual(["1", "2"]);
    expect(parseRecentProfiles(raw, "compte-b")).toEqual([]);
    for (const bad of [null, "", "pas du json", "[]", "null", JSON.stringify({ owner: "compte-a" }), JSON.stringify({ owner: "compte-a", profiles: "x" })]) {
      expect(parseRecentProfiles(bad, "compte-a"), String(bad)).toEqual([]);
    }
    // Lignes abîmées écartées, doublons et surplus ignorés.
    const messy = JSON.stringify({ owner: "compte-a", profiles: [person("1"), { id: 3 }, person("1"), ...Array.from({ length: 15 }, (_, i) => person(`x${i}`))] });
    const parsed = parseRecentProfiles(messy, "compte-a");
    expect(parsed).toHaveLength(10);
    expect(parsed.filter((p) => p.id === "1")).toHaveLength(1);
  });

  it("ce qui est gardé : l'identifiant, le nom, le @pseudo et la photo (adresse https) ; rien d'autre (ni abonnement ni compte privé)", () => {
    const kept = recentProfileOf({ ...person("1", { avatarUrl: "https://exemple.test/a.jpg" }), isFollowing: true, isPrivate: true, followState: "following" });
    expect(kept).toEqual({ id: "1", username: "membre1", displayName: "Membre 1", avatarUrl: "https://exemple.test/a.jpg" });
    expect(recentProfileOf({ ...person("1"), avatarUrl: "javascript:alert(1)" })?.avatarUrl).toBeNull();
    expect(recentProfileOf({ id: "1" })).toBeNull();
    expect(recentProfileOf(null)).toBeNull();
  });

  it("le stockage : deux profils ouverts coup sur coup sont gardés ; la croix, « Tout effacer », et un autre compte connecté", async () => {
    const { data, storage } = memoryStorage();
    const store = createRecentProfilesStore(storage);
    await Promise.all([store.remember("compte-a", person("1")), store.remember("compte-a", person("2"))]);
    expect((await store.load("compte-a")).map((p) => p.id)).toEqual(["2", "1"]);
    expect(await store.load("compte-b")).toEqual([]);
    expect((await store.forget("compte-a", "2")).map((p) => p.id)).toEqual(["1"]);
    // Le compte connecté garde sa liste ; un autre compte, ou personne : effacée du téléphone.
    await store.keepOnly("compte-a");
    expect(data.has(RECENT_PROFILES_KEY)).toBe(true);
    await store.keepOnly("compte-b");
    expect(data.has(RECENT_PROFILES_KEY)).toBe(false);
    await store.remember("compte-a", person("3"));
    await store.keepOnly(null);
    expect(data.has(RECENT_PROFILES_KEY)).toBe(false);
    await store.remember("compte-a", person("4"));
    await store.clear();
    expect(data.size).toBe(0);
    // La dernière croix : plus rien sur le téléphone.
    await store.remember("compte-a", person("5"));
    await store.forget("compte-a", "5");
    expect(data.size).toBe(0);
  });

  it("refusé : un stockage en panne qui bloque la recherche ou la déconnexion ; permis : la liste de la visite", async () => {
    const { state, storage } = memoryStorage();
    const store = createRecentProfilesStore(storage);
    state.failing = true;
    await expect(store.load("compte-a")).resolves.toEqual([]);
    await expect(store.remember("compte-a", person("1"))).resolves.toEqual([person("1")]);
    await expect(store.forget("compte-a", "1")).resolves.toEqual([]);
    await expect(store.clear()).resolves.toBeUndefined();
    await expect(store.keepOnly(null)).resolves.toBeUndefined();
  });

  it("jamais hors du téléphone : ni le serveur ni les statistiques ne reçoivent la liste", () => {
    for (const path of ["lib/recent-profiles.ts", "lib/recent-profiles-store.ts", "lib/use-recent-profiles.ts"]) {
      expect(code(path), path).not.toMatch(/lib\/api|analytics|track\(|fetch\(/);
    }
    expect(code("lib/recent-profiles-store.ts")).toContain("createRecentProfilesStore(AsyncStorage)");
  });

  it("effacés à la déconnexion (avant de fermer la session) ; un changement de compte garde seulement ceux du compte connecté", () => {
    const auth = code("lib/auth-context.tsx");
    const signOut = auth.slice(auth.indexOf("const closeSession = useCallback"));
    expect(signOut.indexOf("await recentProfiles.clear().catch(() => {});")).toBeGreaterThan(-1);
    expect(signOut.indexOf("await recentProfiles.clear()")).toBeLessThan(signOut.indexOf("await supabase.auth.signOut("));
    expect(auth).toContain("void recentProfiles.keepOnly(current).catch(() => {});");
    expect(auth).toContain('import { recentProfiles } from "./recent-profiles-store";');
  });
});

describe("Fil : « Rechercher un profil » s'ouvre sur place (croquis 15)", () => {
  const feed = code("app/(app)/(tabs)/feed/index.tsx");
  const panel = code("components/profile-search.tsx");
  const screen = code("app/(app)/people-search.tsx");

  it("la recherche s'ouvre sur la ligne du titre (le titre s'efface), « Annuler » à sa droite ; refusé : un changement d'écran", () => {
    // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026) : la ligne du titre est en tête de la liste,
    // comme sur Spotter. La loupe remonte la liste affichée tout en haut,
    // puis la ligne de la recherche se pose PAR-DESSUS la ligne du titre (même place, même hauteur) : rien ne bouge.
    // Version 6 : la ligne du titre est la barre commune (TabRootHeader), les deux onglets à la place du titre.
    const header = feed.slice(feed.indexOf("const titleRow = ("), feed.indexOf("return (", feed.indexOf("const titleRow = (")));
    expect(header).toMatch(/<TabRootHeader\s+title=\{t\.feed\.title\}\s+titles=\{\s*withForYou \? \(\s*<TextTabs\s+variant="titles"/);
    // Recette du build 12 (point 51) : le titre tient sur une ligne et rétrécit au très grand texte (components/screen-header.tsx).
    expect(code("components/screen-header.tsx")).toMatch(/<ScreenTitle style=\{styles\.rootTitle\} lines=\{1\}>\s*\{title\}\s*<\/ScreenTitle>/);
    expect(header).toContain("onPress={openProfileSearch}");
    expect(feed).toMatch(/function openProfileSearch\(\) \{\s*\(withForYou && segment === "forYou" \? forYouList\.current : followingList\.current\)\?\.scrollToOffset\(\{ offset: 0, animated: false \}\);\s*profileSearch\.start\(\);\s*\}/);
    // Refusé : un changement d'écran pour la recherche (jamais « /people-search » depuis la loupe). Croquis 54 (validé le
    // 16 décembre 2026) : le seul écran ouvert depuis la ligne du titre est « Nouvelle publication », par le « + ».
    expect(header).not.toContain("/people-search");
    expect(header.match(/router\.push\(/g)).toHaveLength(1);
    expect(header).toContain('onPress={() => router.push("/post-item/new")}');
    // La ligne de la recherche ouverte : au fond de l'écran, en haut du fil, la même ligne (styles.header), le champ
    // commun qui prend la ligne (`flex: 1`), « Annuler » à sa droite, 12 pt après lui (charte, croquis 21 et 15).
    const bar = feed.slice(feed.indexOf("<View style={styles.searchBar}"), feed.indexOf("</SafeAreaView>"));
    expect(bar).toContain("onLayout={(event) => setSearchTop(event.nativeEvent.layout.height)}");
    expect(bar).toContain("<View style={[styles.header, styles.column]}>");
    expect(bar).toContain("<ProfileSearchInput search={profileSearch} />");
    expect(bar).toContain("<ProfileSearchCancel search={profileSearch} />");
    expect(feed).toContain('searchBar: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: color.porcelaine },');
    expect(panel).toMatch(/<SearchField[^>]*style=\{styles\.field\}/);
    expect(panel).toContain("\n  field: { flex: 1 },");
    // Rien ne saute : la ligne a la hauteur de la barre (et 8 pt sous l'heure) ; le panneau part d'emblée de cette hauteur.
    expect(feed).toContain('header: { paddingTop: space.sm, flexDirection: "row", alignItems: "center", gap: space.cell, paddingHorizontal: space.page, minHeight: HEADER_HEIGHT + space.sm },');
    expect(feed).toContain("const [searchTop, setSearchTop] = useState<number>(HEADER_HEIGHT + space.sm);");
    // Les résultats sous la ligne de la recherche, par-dessus le fil, l'espace de la barre flottante en bas ; la ligne
    // de la recherche est dessinée après eux (au-dessus).
    expect(feed).toContain("{profileSearch.active ? <ProfileSearchPanel search={profileSearch} top={searchTop} bottomSpace={tabBarSpace} hiddenIds={blockedIds} onBlocked={handleBlocked} /> : null}");
    expect(feed.indexOf("<ProfileSearchPanel")).toBeLessThan(feed.indexOf("<View style={styles.searchBar}"));
    expect(panel).toContain('panel: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: color.porcelaine }');
    // « Annuler » : le bouton commun des recherches (components/search-field.tsx), 44 pt sous le doigt.
    expect(panel).toContain('return <SearchCancel onPress={onCancel ?? search.stop} testID="fil-recherche-annuler" />;');
    const field = code("components/search-field.tsx");
    const cancel = field.slice(field.indexOf("export function SearchCancel("), field.indexOf("export const SEARCH_FIELD_HEIGHT"));
    expect(cancel).toMatch(/<Pressable\s+onPress=\{onPress\}/);
    expect(cancel).toContain("{t.common.cancel}");
    expect(field).toContain('cancel: { flexShrink: 0, minHeight: size.touchTarget, justifyContent: "center" },');
  });

  it("un seul mouvement : l'étirement (LayoutAnimation) ; « Réduire les animations » : fondu seul, rien ne bouge", () => {
    expect(panel).toContain("LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND)");
    // Analyse « mouvement » du 16 décembre 2026 : LE mouvement de la recherche qui monte en haut (theme/motion.ts), le
    // même que celui de Spotter (320 ms) ; « Réduire les animations » : le fondu commun (180 ms), rien ne bouge.
    expect(panel).toContain("export const EXPAND = SEARCH_LAYOUT;");
    expect(panel).toContain("export const FADE_ONLY = FADE_LAYOUT;");
    expect(SEARCH_LAYOUT.duration).toBe(duration.large);
    expect(SEARCH_LAYOUT.update).toBeDefined();
    expect(FADE_LAYOUT.duration).toBe(REDUCED_FADE_MS);
    expect(FADE_LAYOUT.create).toMatchObject({ property: "opacity" });
    expect(FADE_LAYOUT.delete).toMatchObject({ property: "opacity" });
    expect(FADE_LAYOUT.update).toBeUndefined();
    expect(panel).toContain('if (Platform.OS !== "web") LayoutAnimation.configureNext(');
  });

  it("le champ : clavier levé après le toucher, jamais la bulle « Remplir » d'iOS ; « Annuler » efface les mots", () => {
    // Version 6 : le champ commun (components/search-field.tsx) a les réglages du clavier ; l'écran, le nom lu et l'ouverture.
    const own = panel.slice(panel.indexOf("<SearchField"), panel.indexOf("/>", panel.indexOf("<SearchField")));
    for (const prop of ["autoFocus", "accessibilityLabel={t.peopleSearch.label}", "onClear={search.clear}", "clearLabel={t.retrouverPieces.historySearchClear}"]) {
      expect(own, prop).toContain(prop);
    }
    const common = code("components/search-field.tsx");
    const input = common.slice(common.indexOf("<TextInput\n"), common.indexOf("/>", common.indexOf("<TextInput\n")));
    for (const prop of ['textContentType="none"', 'autoComplete="off"', 'importantForAutofill="no"', "autoCorrect={false}", 'autoCapitalize="none"', 'returnKeyType="search"', "{...input}", "accessibilityLabel={accessibilityLabel}"]) {
      expect(input, prop).toContain(prop);
    }
    // Ce que l'écran donne au champ ne défait aucun de ces réglages.
    for (const prop of ["textContentType", "autoComplete", "importantForAutofill", "autoCorrect", "autoCapitalize", "returnKeyType"]) expect(own, prop).not.toContain(prop);
    const stop = panel.slice(panel.indexOf("function stop()"), panel.indexOf("return { ...search"));
    expect(stop).toContain("Keyboard.dismiss();");
    expect(stop).toContain("search.clear();");
    expect(stop).toContain("setActive(false);");
    // Android : le bouton retour ferme la recherche, seulement tant que le Fil est à l'écran (relecture du build 11) :
    // sous le profil ouvert ou un autre onglet, le retour fait son travail habituel et la recherche reste là.
    const back = panel.slice(panel.indexOf("useFocusEffect("), panel.indexOf("return () => subscription.remove();"));
    expect(back).toContain('BackHandler.addEventListener("hardwareBackPress"');
    // Fluidité (30 décembre 2026) : le même geste, toujours à jour, sans écrire une référence pendant le rendu (lib/use-stable-handlers.ts).
    expect(back).toContain("stop();");
    // L'écran « Rechercher un profil » (la même recherche, ouverte d'emblée) revient en arrière à la place.
    expect(panel).toContain("const { stop } = useStableHandlers({ stop: onCancel ?? search.stop });");
    expect(panel).not.toMatch(/useEffect\(/);
  });

  it("relecture du build 11 : « ••• » (Signaler, Bloquer) sur chaque résultat ; refusé : un compte bloqué qui reste dans les résultats ou dans « Récents »", () => {
    const row = panel.slice(panel.indexOf("function ResultRow("), panel.indexOf("function RecentRow("));
    // Charte d'homogénéité (16 décembre 2026, R2 et R4) : le menu d'iOS accroché au « ••• » (sa zone de 44 pt :
    // components/action-menu.tsx), le même à l'appui long sur la ligne ; clavier rangé d'abord.
    expect(row).toContain("<ActionMenu label={t.common.moreOptions} actions={menuActions} style={styles.more}>");
    // Point 41 (retours du build 12, 17 décembre 2026) : la largeur de la case, calculée dès le premier rendu.
    expect(row).toContain("<ActionContextMenu actions={menuActions} width={personWidth}>");
    expect(row).toContain("<View onTouchStart={() => Keyboard.dismiss()}>");
    expect(panel).toContain("menuActions={reportBlock.actionsFor({ userId: person.id }, { name: person.displayName, onBlocked: handleBlocked })}");
    const blocked = panel.slice(panel.indexOf("function handleBlocked(userId: string)"), panel.indexOf("const recentShown"));
    for (const step of ["search.dropResult(userId);", "recents.forget(userId);", "onBlocked(userId);"]) expect(blocked, step).toContain(step);
    // Les comptes bloqués depuis le Fil ne sont pas montrés dans « Récents ».
    expect(panel).toContain("const recentShown = recents.profiles.filter((person) => !hiddenIds.includes(person.id));");
    expect(panel).toContain("{recentShown.map((person) => (");
    expect(panel).not.toContain("recents.profiles.map(");
    // Tout blocage (menu « Signaler / Bloquer », retrait d'un abonné) retire le compte des « Récents » rangés, avant le retour.
    expect(code("lib/recent-profiles-store.ts")).toContain("if (owner) void recentProfiles.forget(owner, id);");
    const reportMenu = code("components/report-block-menu.tsx");
    const block = reportMenu.slice(reportMenu.indexOf("async function handleBlock("), reportMenu.indexOf("function askBlock("));
    expect(block.indexOf("forgetBlockedProfile(owner, userId);")).toBeGreaterThan(block.indexOf("await blockUser(userId);"));
    expect(block.indexOf("forgetBlockedProfile(owner, userId);")).toBeLessThan(block.indexOf("onBlocked?.(userId);"));
    // Charte (R3) : retirer un abonné ne propose plus de bloquer (seul le menu « Signaler / Bloquer » bloque).
    expect(code("components/remove-follower-sheet.tsx")).not.toContain("blockUser(");
    // Relue au retour sur le Fil : un compte bloqué depuis son profil n'y est plus.
    const hook = code("lib/use-recent-profiles.ts");
    expect(hook).toContain("useFocusEffect(");
    expect(hook).toContain("if (!owner || !shown) return;");
  });

  it("la même recherche que l'écran « Rechercher un profil », qui reste (liens, fil vide, listes d'abonnés)", () => {
    expect(panel).toContain("const search = usePeopleSearch();");
    // Charte (R5) : l'écran est cette recherche, ouverte d'emblée.
    expect(screen).toContain("const search = useProfileSearch({ openAtStart: true });");
    expect(feed).toContain('router.push("/people-search")');
    expect(panel).toContain('setState(await followUser(person.id, "search"));');
    expect(panel).toContain("const button = followButton(state, t.peopleSearch.following, person.displayName);");
  });

  it("« Récents » : un profil ouvert depuis la recherche (ici ou sur l'écran), « Tout effacer », une croix par ligne (44 pt), lus seulement à l'ouverture", () => {
    expect(panel).toContain("const recents = useRecentProfiles(active);");
    const open = panel.slice(panel.indexOf("function open(person: RecentProfile)"), panel.indexOf("const emptyField"));
    expect(open.indexOf("recents.remember(person);")).toBeLessThan(open.indexOf('router.push({ pathname: "/profil", params: { id: person.id } });'));
    // Charte (R3) : « Tout effacer » demande d'abord, au centre ; seul « Effacer » efface. Version 6 : le titre de partie
    // commun (components/section-title.tsx) porte l'action, dans 44 pt, avec son nom pour VoiceOver.
    expect(panel).toContain("<SectionTitle first title={t.peopleSearch.recentTitle} action={{ label: t.peopleSearch.recentClearAll, onPress: askClearAll, accessibilityLabel: t.peopleSearch.recentClearAllLabel }} style={styles.recentHead} />");
    const section = code("components/section-title.tsx");
    expect(section).toContain('<Pressable onPress={action.onPress} style={withPressed([styles.side, styles.zone])} accessibilityRole="button" accessibilityLabel={action.accessibilityLabel ?? action.label} testID={action.testID}>');
    expect(section).toContain('zone: { minHeight: size.touchTarget, justifyContent: "center" },');
    expect(panel).toContain("confirmDestructive({ title: t.peopleSearch.recentClearConfirm, confirmLabel: t.peopleSearch.recentClearCta, onConfirm: recents.clearAll });");
    expect(panel).toContain("accessibilityLabel={t.peopleSearch.recentRemove(person.displayName)}");
    expect(panel).toContain("onRemove={() => recents.forget(person.id)}");
    expect(panel).toMatch(/\n  remove: \{[^}]*width: size\.touchTarget, height: size\.touchTarget/);
    // Les résultats d'abord, puis « Récents » (le croquis).
    expect(panel.indexOf("results?.map(")).toBeLessThan(panel.indexOf("title={t.peopleSearch.recentTitle}"));
  });
});

describe("Spotter : taper dans « Une pièce, une marque, une boutique » (croquis 14)", () => {
  const home = code("app/(app)/(tabs)/index.tsx");
  const mode = code("components/history-search-mode.tsx");
  const field = code("components/recent-searches.tsx");

  it("le trajet : le champ part d'où il est (sa ligne, collante, plus 4 pt) et se pose centre sur centre dans l'en-tête", () => {
    expect(SEARCH_HEADER).toEqual({ top: 8, field: 40, bottom: 8 });
    // Ligne du champ à 600 dans la liste, liste en haut : 604 sous la barre d'état ; liste descendue au-delà : collée en haut.
    expect(homeFieldTop(600, 0)).toBe(604);
    expect(homeFieldTop(600, 2000)).toBe(4);
    expect(homeFieldTop(null, 0)).toBeNull();
    // Champ de 44 (centre à +22) vers le champ de 40 de l'en-tête (centre à 8 + 20).
    expect(searchTravel(604, false)).toBe(598);
    expect(searchTravel(4, false)).toBe(-2);
  });

  it("refusé : un glissement avec « Réduire les animations », ou sans position connue ; permis : le fondu sur place", () => {
    expect(searchTravel(604, true)).toBe(0);
    expect(searchTravel(null, false)).toBe(0);
    expect(searchTravel(Number.NaN, false)).toBe(0);
    expect(mode).toContain("duration: travel === 0 ? FADE_MS : MOVE_MS,");
    // Les mêmes durées que les autres recherches qui montent en haut (theme/motion.ts).
    expect(mode).toContain("const MOVE_MS = duration.large;");
    expect(mode).toContain("const FADE_MS = REDUCED_FADE_MS;");
    expect(mode).toContain("const travel = searchTravel(fieldTop, reduceMotion);");
  });

  it("toucher le champ ouvre la recherche (iPhone et Android) ; le site garde le champ accroché d'avant", () => {
    expect(mode).toContain('const available = Platform.OS !== "web";');
    // Lot 7 (fluidité, 18 décembre 2026) : openSearch fige aussi la grille cachée sous la recherche, puis ouvre.
    expect(home).toContain("onActivate={searchMode.available ? openSearch : undefined}");
    expect(home).toMatch(/function openSearch\(\) \{\s+setRowsAtOpen\(liveRows\);\s+searchMode\.open\(fieldOnScreen\(\)\);\s+\}/);
    expect(home).toContain("const fieldOnScreen = () => homeFieldTop(fieldY.current, scrollY.current);");
    // Le champ d'apparence : un seul élément pour VoiceOver, un champ de recherche qui dit ce qu'il ouvre.
    const lookalike = field.slice(field.indexOf("if (onActivate) {"), field.indexOf("return (\n    <View style={[styles.searchBar, inHeader"));
    expect(lookalike).toContain('accessibilityRole="search"');
    expect(lookalike).toContain("accessibilityLabel={t.retrouverPieces.historySearchLabel}");
    expect(lookalike).toContain("accessibilityHint={t.retrouverPieces.historySearchOpenHint}");
    expect(lookalike).not.toContain("<TextInput");
  });

  it("en haut : le vrai champ (clavier levé, jamais la bulle « Remplir » d'iOS) et « Annuler » ; l'en-tête couvre la barre d'état", () => {
    const input = field.slice(field.indexOf("<TextInput"), field.indexOf("/>", field.indexOf("<TextInput")));
    for (const prop of ["autoFocus={inHeader}", 'textContentType="none"', 'autoComplete="off"', 'importantForAutofill="no"', "autoCorrect={false}", 'returnKeyType="search"']) {
      expect(input, prop).toContain(prop);
    }
    expect(mode).toContain("<HistorySearchField inHeader value={history.text} onChangeText={onChangeText} onClear={onClear} />");
    expect(mode).toContain("<Text style={styles.cancelLabel}>{t.common.cancel}</Text>");
    expect(mode).toContain("const headerHeight = insets.top + SEARCH_HEADER.top + SEARCH_HEADER.field + SEARCH_HEADER.bottom;");
    expect(mode).toContain('headerBack: { position: "absolute", top: 0, left: 0, right: 0 },');
    // Charte d'homogénéité (R15, 16 décembre 2026 : « menu en verre sur les messages seulement ») : un fond plein et un
    // filet, comme la recherche de profils du Fil ; plus de verre ici.
    expect(mode).toContain("style={[styles.headerBack, styles.headerSolid, { height: headerHeight, opacity: veil }]}");
    expect(mode).not.toMatch(/GlassSurface|useMessageGlass/);
  });

  it("un seul mouvement : l'accueil glisse avec le champ et s'efface sous la recherche ; « Annuler » fait le chemin inverse et efface les mots", () => {
    expect(mode).toContain("outputRange: [0, -state.travel]");
    expect(mode).toContain("const rise = progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] });");
    expect(mode).toContain("useNativeDriver,");
    expect(home).toContain("<Animated.View\n        style={searchMode.restStyle}");
    // Analyse VoiceOver du 16 décembre 2026 : caché aussi pendant qu'un partage s'ouvre (Spotter invisible).
    expect(home).toContain('importantForAccessibility={searchMode.isOpen || hiddenForShare ? "no-hide-descendants" : "auto"}');
    expect(mode).toContain("accessibilityViewIsModal");
    const cancel = home.slice(home.indexOf("function cancelSearch()"), home.indexOf("const reloadHistory"));
    expect(cancel).toContain('if (history.text !== "" || history.query !== null) onFieldClear();');
    expect(cancel).toContain("searchMode.close(fieldOnScreen());");
    // Android : le retour ferme la recherche, seulement tant que Spotter est à l'écran (relecture du build 11) :
    // sous la pièce ouverte ou un autre onglet, le retour fait son travail habituel et la recherche reste là.
    const back = mode.slice(mode.indexOf("useFocusEffect("), mode.indexOf("return () => subscription.remove();"));
    expect(back).toContain('BackHandler.addEventListener("hardwareBackPress"');
    expect(back).toContain("cancelRef.current();");
    expect(mode).toContain("cancelRef.current = onCancel;");
    expect(mode).not.toMatch(/useEffect\(/);
  });

  it("la liste compacte, entre le champ et le clavier : vignette de 52 pt, nom, boutique · jour ; premier toucher gardé, clavier rangé en glissant", () => {
    expect(mode).toContain('<PieceTile variant="grid" size="small" aspectRatio={1}');
    // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la vignette de 52 pt, les écarts de 12 pt et
    // la flèche de 14 pt sont ceux de lib/cell-width.ts (HISTORY_ROW), d'où la largeur du texte est calculée.
    expect(mode).toContain("thumb: { width: HISTORY_ROW.thumb, flexShrink: 0 },");
    expect(HISTORY_ROW).toEqual({ thumb: 52, gap: 12, chevron: 14 });
    // Retours du build 11 (16 décembre 2026, point 3) : sur CHAQUE ligne, le nom sur une ligne, boutique · jour (la
    // boutique se raccourcit, jamais le jour), et le « › » qui ne rétrécit jamais, à toutes les tailles de texte.
    // Point 41 : le texte (flex: 1, minWidth: 0) a en plus une largeur maximale calculée, et la ligne sa largeur.
    expect(mode).toContain("<View style={[styles.rowText, { maxWidth: historyRowTextWidth(windowWidth) }]}>");
    expect(mode).toContain("rowText: { flex: 1, minWidth: 0, gap: 2 },");
    expect(mode).toContain("chevron: { flexShrink: 0 },");
    expect(mode).toMatch(/<Text style=\{styles\.name\} numberOfLines=\{1\}>/);
    expect(mode).toContain("<Text style={[styles.meta, styles.metaShop]} numberOfLines={1}>");
    expect(mode).toContain("{piece.merchantName ? `\\u00a0·\\u00a0${day}` : day}");
    expect(mode).toContain("metaShop: { flexShrink: 1 },");
    expect(mode).toContain('metaDay: { flexShrink: 0, maxWidth: "100%" },');
    expect(mode).toContain('<View style={styles.chevron}>\n            <ChevronIcon direction="right" size={HISTORY_ROW.chevron} tint={color.acier} strokeWidth={1.8} />');
    expect(mode).toContain("chevron: { flexShrink: 0 },");
    expect(mode).toContain("rowText: { flex: 1, minWidth: 0, gap: 2 },");
    expect(mode).toContain('keyboardShouldPersistTaps="handled"');
    expect(mode).toContain('keyboardDismissMode="on-drag"');
    expect(mode).toContain("automaticallyAdjustKeyboardInsets");
    expect(mode).toContain("onEndReached={history.loadMore}");
    // Effacer une recherche : l'appui long et l'action VoiceOver, comme sur les cases de l'accueil. Croquis 44 (validé par
    // le fondateur le 16 décembre 2026) : le même menu que les cases (R4), qui donne aussi ses actions à VoiceOver.
    expect(mode).toContain("const askOne = useContext(HistoryEraseContext).askOne;");
    expect(mode).toContain("<ActionContextMenu actions={actions} width={historyRowWidth(windowWidth)}>");
    expect(mode).toMatch(/const actions = recentSearchMenuActions\(\{[\s\S]*?erase: onErase,\s+\}\);/);
    expect(mode).toContain("{...menu}");
    // Mots tapés dans la recherche ouverte : la même règle que dans le champ accroché.
    expect(home).toContain("onChangeText={onFieldText}");
    expect(home).toContain("onClear={onFieldClear}");
  });
});

describe("textes FR et EN", () => {
  it("Récents, Tout effacer, la croix ; la recherche de l'accueil et son nombre de pièces", () => {
    expect(fr.peopleSearch.recentTitle).toBe("Récents");
    expect(en.peopleSearch.recentTitle).toBe("Recent");
    expect(fr.peopleSearch.recentClearAll).toBe("Tout effacer");
    expect(en.peopleSearch.recentClearAll).toBe("Clear all");
    expect(fr.peopleSearch.recentRemove("Inès")).toBe("Retirer Inès des récents");
    expect(en.peopleSearch.recentRemove("Inès")).toBe("Remove Inès from recent");
    expect(fr.retrouverPieces.historySearchCount(3)).toBe("Récemment spottées · 3");
    expect(en.retrouverPieces.historySearchCount(3)).toBe("Recently spotted · 3");
    expect(fr.retrouverPieces.historySearchCountLabel(1)).toBe("Récemment spottées, 1 résultat");
    expect(fr.retrouverPieces.historySearchCountLabel(2)).toBe("Récemment spottées, 2 résultats");
    expect(en.retrouverPieces.historySearchCountLabel(1)).toBe("Recently spotted, 1 result");
    expect(fr.retrouverPieces.historySearchOpenHint).toContain("vos");
    expect(fr.common.cancel).toBe("Annuler");
  });
});
