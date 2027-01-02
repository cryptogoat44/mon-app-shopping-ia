import { describe, expect, it } from "vitest";
import { appSources, fakeSource, lineOf, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité : UN SEUL indicateur de chargement (retours du fondateur sur le build 11, point 9,
// 16 décembre 2026 au soir : voulu PARTOUT à l'identique ; avant, le Fil avait une roue différente au milieu du contenu).
// Depuis le 26 décembre 2026 (idée validée : « on n'a pas l'impression de recharger du tout »), c'est la bande de
// components/refresh-band.tsx, posée par components/refresh-control.tsx : elle sert au geste « tirer pour rafraîchir » ET au
// premier chargement (`FirstLoadPlaceholder`, en haut du contenu) ; une petite roue à l'encre (`LoadingIndicator`) pour la suite
// d'une liste ou une partie qui se charge sous un contenu déjà là. Dans les écrans ci-dessous, aucune autre roue (autre taille,
// autre couleur, posée au milieu) et plus de silhouettes grises : un nouvel indicateur fait échouer ce test.
// Ce que fait la bande elle-même : tests/bande-de-rechargement.test.ts.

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

describe("un seul indicateur de chargement (retours du build 11, point 9)", () => {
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

  it("la bande commune : au geste et au premier chargement ; à sa place, une petite roue à l'encre", () => {
    const refresh = read("components/refresh-control.tsx");
    expect(refresh).toContain("<RefreshBand phase={phase} />");
    expect(refresh).toContain("<LoadingBand maxWidth={maxWidth} />");
    // Une partie d'écran : la roue d'iOS de la taille par défaut, à l'encre ; jamais une autre taille.
    expect(refresh).toContain("<ActivityIndicator color={color.encre} />");
    expect(refresh).not.toMatch(/size=["{]/);
    // VoiceOver : un seul élément « Chargement… », occupé, pour les deux.
    // 1er janvier 2027 (essai du build 16) : et pour l'attente qui ne se montre pas encore (`LateLoading`).
    expect(refresh.match(/\{\.\.\.loadingAccessibility\(/g)).toHaveLength(3);
  });

  it("premier chargement : la liste est posée et la bande est dans son contenu", () => {
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toContain("{forYouPosts === null ? <FirstLoadPlaceholder /> : null}");
    expect(feed).toMatch(/posts === null \? \(\s*<FirstLoadPlaceholder \/>/);
    expect(read("app/(app)/(tabs)/activite.tsx")).toMatch(/notifications === null \? \(\s*<FirstLoadPlaceholder \/>/);
    // 1er janvier 2027 (essai du build 16) : « j'aime pas ce chargement nul » : les Messages sont lus d'avance (tests/messages-prets.test.ts) ;
    // s'il faut attendre quand même, la petite roue commune, après un instant seulement.
    expect(read("app/(app)/(tabs)/messages.tsx")).toMatch(/page === null \? \(\s*<LateLoading style=\{styles\.late\} \/>/);
    for (const name of ["components/member-list.tsx", "components/saved-posts-grid.tsx"]) expect(read(name), name).toMatch(/loading \? \(\s*<FirstLoadPlaceholder \/>/);
    // Le profil : la liste de l'onglet ouvert (Mes achats, Lifestyle) est posée dès le début, la bande sous les onglets.
    expect(read("app/(app)/(tabs)/profile/index.tsx").match(/loading \? \(\s*<FirstLoadPlaceholder maxWidth=\{PROFILE_GRID_MAX_WIDTH\} \/>/g)).toHaveLength(2);
    // Un écran poussé encore vide (une conversation, le profil d'un ami) : la bande en haut, sous sa barre.
    // 1er janvier 2027 (essai du build 16) : une conversation ne montre la petite roue que si l'attente dure.
    expect(read("app/(app)/conversation.tsx")).toMatch(/<ScrollView contentContainerStyle=\{styles\.thread\}[^\n]*>\s*<LateLoading style=\{styles\.late\} label=/);
    expect(read("app/(app)/profil.tsx")).toMatch(/<ScrollView contentContainerStyle=\{styles\.content\}[^\n]*>\s*<FirstLoadPlaceholder /);
  });

  // Retours du fondateur sur le build 11 (point 9, 17 décembre 2026) : le titre d'un onglet est EN TÊTE de sa liste et défile
  // avec elle ; refusé : un titre (ou une barre) fixe au-dessus de la liste. Il ne reste en place que quand on tire la liste, et
  // la bande s'ouvre dessous (PinnedTitle, components/pinned-title.tsx).
  it("le titre de l'onglet est en tête de sa liste, jamais fixe au-dessus (Spotter, Fil, Activité, Profil)", () => {
    // Du haut de l'écran jusqu'à la première liste (jamais vide : l'écran a les deux).
    const fixedPart = (code: string) => {
      const screen = code.slice(code.indexOf("<SafeAreaView"));
      const part = screen.slice(0, screen.search(/\n\s*<((Pinned\.)?(FlatList|ScrollView)|WishlistPanel)\b/));
      expect(part.length).toBeGreaterThan("<SafeAreaView".length);
      return part;
    };
    expect(read("app/(app)/(tabs)/index.tsx")).toContain("ListHeaderComponent={header}");
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toMatch(/ListHeaderComponent=\{\s*<>\s*<PinnedTitle pinned=\{followingTitle\} style=\{styles\.top\}>\s*\{titleRow\}/);
    expect(feed).toMatch(/ListHeaderComponent=\{\s*<>\s*<PinnedTitle pinned=\{forYouTitle\} style=\{styles\.top\}>\s*\{titleRow\}/);
    expect(fixedPart(feed)).not.toMatch(/styles\.title|<TabRootHeader|<SegmentedChoice/);
    const activity = read("app/(app)/(tabs)/activite.tsx");
    expect(activity).toMatch(/<View style=\{isEmpty \? null : styles\.topBleed\}>\s*<PinnedTitle pinned=\{pinned\}>\{title\}<\/PinnedTitle>\s*\{\s*\}\s*<CapsuleRoom atTop=\{pinned\.pin\.atTop\} \/>\s*\{requests\}/);
    expect(fixedPart(activity)).not.toContain("<TabRootHeader");
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    expect(fixedPart(profile)).not.toContain("<TabRootHeader");
    expect(profile.slice(profile.indexOf("const profileHeader = (inset: boolean) => ("), profile.indexOf("<View style={styles.head}>"))).toContain("<TabRootHeader");
  });

  it("sous un contenu déjà là (les Envies sous le profil, l'étagère d'un ami, la suite d'une liste, de l'historique) : la petite roue commune, à sa place", () => {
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
