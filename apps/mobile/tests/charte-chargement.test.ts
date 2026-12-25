import { describe, expect, it } from "vitest";
import { appSources, fakeSource, lineOf, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité : UN SEUL indicateur de chargement (retours du fondateur sur le build 11, point 9,
// 16 décembre 2026 au soir : celui de Spotter, « au-dessus des textes, qui finit en spirale, très stylé », voulu PARTOUT
// à l'identique ; avant, le Fil avait une roue différente au milieu du contenu). La roue de « tirer pour rafraîchir »
// (components/refresh-control.tsx) sert au geste ET au premier chargement (`loading`, elle tourne en haut de la liste) ;
// la même roue, posée à sa place (`LoadingIndicator`), pour la suite d'une liste ou une partie qui se charge sous un
// contenu déjà là. Dans les écrans ci-dessous, aucune autre roue (autre taille, autre couleur, posée au milieu) et plus
// de silhouettes grises : un nouvel indicateur fait échouer ce test.

/** Les écrans du point 9 (Fil, Activité, Messages, une conversation, les onglets du profil, les Envies, l'historique),
 * et les listes qu'ils montrent. */
const LOADING_SCREENS = [
  "app/(app)/(tabs)/feed/index.tsx",
  "app/(app)/(tabs)/activite.tsx",
  "app/(app)/(tabs)/messages.tsx",
  "app/(app)/conversation.tsx",
  "app/(app)/(tabs)/profile/index.tsx",
  "app/(app)/profil.tsx",
  "components/wishlist-panel.tsx",
  "components/saved-posts-grid.tsx",
  "app/(app)/membres.tsx",
  "components/member-list.tsx",
  "components/friend-shelf-grid.tsx",
  "app/(app)/(tabs)/index.tsx",
  "app/(app)/recentes.tsx",
  "components/history-search-mode.tsx",
  "components/recent-searches.tsx",
] as const;

/** Les seules roues d'iOS posées à la main dans ces écrans, et pourquoi (une seule ligne chacune). */
const ALLOWED_SPINNERS: Record<string, string> = {
  "app/(app)/conversation.tsx:<ActivityIndicator size=\"small\" color={color.surAction} />":
    "le rond d'envoi occupé (R25 : un bouton occupé garde sa place, la roue dedans, blanche sur l'encre), pas un chargement de contenu",
};

/** Une roue posée à la main (ActivityIndicator) ou une silhouette grise (Skeleton) : refusées dans ces écrans. */
const OTHER_INDICATOR = /<(ActivityIndicator|Skeleton)\b[^>]*\/?>/g;

/** Les écarts : « fichier:ligne » de chaque roue ou silhouette qui n'est pas la roue commune. */
function loadingFindings(sources: Source[]): string[] {
  return sources
    .filter((source) => (LOADING_SCREENS as readonly string[]).includes(source.name))
    .flatMap((source) =>
      [...source.code.matchAll(OTHER_INDICATOR)]
        .filter((match) => !(`${source.name}:${match[0]}` in ALLOWED_SPINNERS))
        .map((match) => `${source.name}:${lineOf(source.code, match.index)}`)
    );
}

describe("un seul indicateur de chargement : la roue de Spotter (retours du build 11, point 9)", () => {
  const sources = appSources();
  const read = (name: string) => sources.find((source) => source.name === name)?.code ?? "";

  it("les écrans du point 9 existent tous (la liste ne garde rien de périmé)", () => {
    const names = new Set(sources.map((source) => source.name));
    expect(LOADING_SCREENS.filter((name) => !names.has(name))).toEqual([]);
    for (const key of Object.keys(ALLOWED_SPINNERS)) {
      const [file, tag] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
      expect(read(file), key).toContain(tag);
    }
  });

  it("aucune autre roue ni silhouette dans ces écrans", () => {
    expect(loadingFindings(sources)).toEqual([]);
  });

  it("la roue commune : celle du geste, qui tourne aussi au premier chargement ; posée à sa place, la même, à l'encre", () => {
    const refresh = read("components/refresh-control.tsx");
    expect(refresh).toContain("refreshing={refreshing || loading}");
    expect(refresh).toContain("tintColor={color.encre}");
    // La même roue à sa place : celle d'iOS de la taille par défaut (celle du geste), à l'encre ; jamais une autre taille.
    expect(refresh).toContain("<ActivityIndicator color={color.encre} />");
    expect(refresh).not.toMatch(/size=["{]/);
    // VoiceOver : un seul élément « Chargement… », occupé, pour les deux.
    expect(refresh.match(/\{\.\.\.loadingAccessibility\(/g)).toHaveLength(2);
  });

  it("premier chargement : la liste est posée et SA roue tourne en haut, au-dessus des textes", () => {
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toContain("<AppRefreshControl refreshing={forYouRefreshing} loading={forYouPosts === null} onRefresh={handleForYouRefresh} />");
    expect(feed).toContain("<AppRefreshControl refreshing={refreshing} loading={posts === null} onRefresh={handleRefresh} />");
    expect(read("app/(app)/(tabs)/activite.tsx")).toContain("<AppRefreshControl refreshing={refreshing} loading={notifications === null} onRefresh={handleRefresh} />");
    expect(read("app/(app)/(tabs)/messages.tsx")).toContain("<AppRefreshControl refreshing={refreshing} loading={page === null} onRefresh={handleRefresh} />");
    expect(read("components/member-list.tsx")).toContain("<AppRefreshControl refreshing={refreshing === true} loading={loading} onRefresh={onRefresh} />");
    expect(read("components/saved-posts-grid.tsx")).toContain("<AppRefreshControl refreshing={refreshing} loading={loading} onRefresh={() => void refresh()} />");
    // Le profil : la liste de l'onglet ouvert (Mes achats, Lifestyle) est posée dès le début, sa roue tourne en haut.
    expect(read("app/(app)/(tabs)/profile/index.tsx").match(/<AppRefreshControl refreshing=\{refreshing\} loading=\{loading\} onRefresh=\{handleRefresh\} \/>/g)).toHaveLength(2);
    // Un écran poussé encore vide (une conversation, le profil d'un ami) : la roue tourne en haut, sous sa barre.
    for (const name of ["app/(app)/conversation.tsx", "app/(app)/profil.tsx"]) {
      expect(read(name), name).toContain("refreshControl={<AppRefreshControl refreshing={false} loading />}");
    }
  });

  // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026 : « au-dessus des écritures ») : la roue de Spotter
  // tourne au-dessus de son titre parce que le titre est EN TÊTE de la liste. Le Fil, l'Activité et le Profil font de
  // même ; refusé : un titre (ou une barre) fixe au-dessus de la liste, sous lequel la roue tournait.
  it("la roue au-dessus des écritures : le titre de l'onglet est en tête de sa liste, jamais fixe au-dessus (Spotter, Fil, Activité, Profil)", () => {
    // Du haut de l'écran jusqu'à la première liste (jamais vide : l'écran a les deux).
    const fixedPart = (code: string) => {
      const screen = code.slice(code.indexOf("<SafeAreaView"));
      const part = screen.slice(0, screen.search(/\n\s*<(FlatList|ScrollView|WishlistPanel)\b/));
      expect(part.length).toBeGreaterThan("<SafeAreaView".length);
      return part;
    };
    expect(read("app/(app)/(tabs)/index.tsx")).toContain("ListHeaderComponent={header}");
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toContain("ListHeaderComponent={feedTop}");
    expect(feed).toMatch(/ListHeaderComponent=\{\s*<>\s*\{feedTop\}/);
    expect(fixedPart(feed)).not.toMatch(/styles\.title|<TabRootHeader|<SegmentedChoice/);
    const activity = read("app/(app)/(tabs)/activite.tsx");
    expect(activity).toContain("<View style={isEmpty ? null : styles.topBleed}>{top}</View>");
    expect(fixedPart(activity)).not.toContain("<TabRootHeader");
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    expect(fixedPart(profile)).not.toContain("<TabRootHeader");
    expect(profile.slice(profile.indexOf("const profileHeader = (inset: boolean) => ("), profile.indexOf("<View style={styles.head}>"))).toContain("<TabRootHeader");
  });

  it("sous un contenu déjà là (les Envies sous le profil, l'étagère d'un ami, la suite d'une liste, de l'historique) : la même roue, à sa place", () => {
    expect(read("components/wishlist-panel.tsx")).toContain("<LoadingIndicator style={styles.firstLoader} />");
    expect(read("app/(app)/profil.tsx").match(/<LoadingIndicator style=\{styles\.footer\} \/>/g)).toHaveLength(3);
    expect(read("app/(app)/(tabs)/index.tsx")).toContain("<LoadingIndicator style={styles.historyLoading} label={t.retrouverPieces.historyLoading} />");
    expect(read("app/(app)/(tabs)/feed/index.tsx").match(/<LoadingIndicator style=\{styles\.footerLoader\} \/>/g)).toHaveLength(2);
  });

  it("le garde-fou refuse une autre roue ou une silhouette, et accepte la roue commune", () => {
    const fake = (text: string) => fakeSource("app/(app)/(tabs)/feed/index.tsx", text);
    expect(loadingFindings([fake('<ActivityIndicator size="large" color={color.acier} />')])).toEqual(["app/(app)/(tabs)/feed/index.tsx:1"]);
    expect(loadingFindings([fake("<View>\n<ActivityIndicator color={color.encre} style={styles.middle} />\n</View>")])).toEqual(["app/(app)/(tabs)/feed/index.tsx:2"]);
    expect(loadingFindings([fake("<Skeleton style={styles.media} />")])).toEqual(["app/(app)/(tabs)/feed/index.tsx:1"]);
    expect(loadingFindings([fake("<LoadingIndicator style={styles.footerLoader} />\n<FirstLoadPlaceholder />")])).toEqual([]);
    // Un écran hors de la liste n'est pas lu ici (ses roues ont leurs propres règles).
    expect(loadingFindings([fakeSource("components/button.tsx", "<ActivityIndicator />")])).toEqual([]);
  });
});
