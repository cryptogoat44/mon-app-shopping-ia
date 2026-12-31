import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Build 12, lot 7 (fluidité, audit du 18 décembre 2026). Le compilateur React (app.json, `reactCompiler: true`) mémorise
// chaque composant et chaque crochet qu'il sait lire ; ceux qu'il ne sait pas lire, il les laisse de côté sans rien dire
// (un `try … finally`, une référence lue ou écrite pendant le rendu, une consigne `eslint-disable` des règles de React…) :
// l'écran entier se redessine alors à chaque rendu. Ce lot a rendu compilables les écrans et les cases qui comptent pour
// la fluidité ; ce test les passe au compilateur, avec les réglages de l'app (babel-preset-expo : cible React 19), et
// refuse qu'un seul d'entre eux soit de nouveau laissé de côté. Aucun paquet ajouté : le compilateur et Babel sont ceux
// que l'app utilise déjà, retrouvés par le même chemin qu'elle (expo → babel-preset-expo → babel-plugin-react-compiler).

const root = join(__dirname, "..");
const fromApp = createRequire(join(root, "package.json"));
const fromExpo = createRequire(fromApp.resolve("expo/package.json"));
const fromPreset = createRequire(fromExpo.resolve("babel-preset-expo/package.json"));
const compilerPlugin = fromPreset.resolve("babel-plugin-react-compiler");
const typescriptSyntax = createRequire(fromPreset.resolve("@babel/plugin-transform-typescript/package.json")).resolve("@babel/plugin-syntax-typescript");

type CompilerEvent = { kind: string; fnName?: string | null; fnLoc?: { start: { line: number } } | null; detail?: unknown };
/** Le seul appel de Babel utilisé ici (Babel ne livre pas ses types ; aucun paquet de types ajouté). */
type Babel = { transformFileSync: (file: string, options: Record<string, unknown>) => unknown };
const babel = fromPreset("@babel/core") as Babel;

/** Passe un fichier au compilateur (sans rien écrire) : les fonctions compilées, et celles laissées de côté avec la raison. */
function compile(path: string): { compiled: string[]; skipped: string[] } {
  const events: CompilerEvent[] = [];
  babel.transformFileSync(join(root, path), {
    babelrc: false,
    configFile: false,
    code: false,
    ast: false,
    plugins: [
      [typescriptSyntax, { isTSX: path.endsWith(".tsx") }],
      // Les réglages de babel-preset-expo pour l'app publiée (cible React 19, rien qui arrête la construction), plus un
      // journal pour lire chaque décision.
      [compilerPlugin, { target: "19", panicThreshold: "none", customOptOutDirectives: ["widget", "use no memo", "use no forget"], logger: { logEvent: (_file: string, event: CompilerEvent) => events.push(event) } }],
    ],
  });
  const reason = (event: CompilerEvent) => {
    const detail = (event.detail ?? {}) as { reason?: string; options?: { reason?: string } };
    return detail.options?.reason ?? detail.reason ?? event.kind;
  };
  return {
    compiled: events.filter((event) => event.kind === "CompileSuccess").map((event) => event.fnName ?? "?"),
    skipped: events
      .filter((event) => event.kind === "CompileError" || event.kind === "PipelineError")
      .map((event) => `${path}:${event.fnLoc?.start.line ?? "?"} ${reason(event)}`),
  };
}

// Chaque fichier, avec les fonctions que le compilateur doit garder (les écrans du lot et ce qu'ils affichent en liste).
const KEPT: Record<string, string[]> = {
  "src/app/(app)/(tabs)/index.tsx": ["useLatestVideo", "useSpotterEntries", "HistoryHeader", "HistoryFooter", "SpotterScreen"],
  // Nouveau look (version 6) : plus de filet entre deux publications, 28 points de vide (FeedDivider n'existe plus).
  "src/app/(app)/(tabs)/feed/index.tsx": ["FeedPost", "FeedScreen"],
  "src/app/(app)/(tabs)/messages.tsx": ["MessagesScreen"],
  // Fluidité (30 décembre 2026) : les lignes de l'Activité, mémorisées, et la copie commune des nouveautés des Envies.
  "src/app/(app)/(tabs)/activite.tsx": ["useNotifications", "NotificationRow", "SystemNotificationRow", "PriceDropRow", "NotificationsScreen"],
  "src/lib/use-wish-alert-news.ts": ["useWishAlertNews"],
  "src/app/(app)/(tabs)/profile/index.tsx": ["ProfileScreen"],
  // Fluidité (30 décembre 2026) : une ligne mémorisée par message, et le champ des commentaires à part (taper ne redessine plus la liste).
  "src/app/(app)/conversation.tsx": ["Bubble", "ThreadRow", "ConversationScreen"],
  // Fluidité (30 décembre 2026) : ces écrans s'ouvrent avec ce que l'app a déjà (lib/known-content.ts), et sont mémorisés.
  "src/app/(app)/publication.tsx": ["PostDetailScreen"],
  "src/app/(app)/profil.tsx": ["UserProfileScreen"],
  "src/app/(app)/envie.tsx": ["WishlistItemScreen"],
  "src/app/(app)/vault-item/[id].tsx": ["VaultItemDetailScreen"],
  "src/components/saved-posts-grid.tsx": ["SavedPostsGrid"],
  // Fluidité (30 décembre 2026) : les écrans où l'on tape, et les listes de membres et de pièces.
  "src/app/(app)/post-item/new.tsx": ["NewPostScreen"],
  "src/app/(app)/vault-item/new.tsx": ["NewVaultItemScreen"],
  "src/app/(app)/edit-profile.tsx": ["EditProfileScreen"],
  "src/app/(app)/envoyer-envie.tsx": ["SendPieceScreen"],
  "src/app/(app)/choisir-conversation.tsx": ["ChooseConversationScreen"],
  "src/app/(app)/membres.tsx": ["useMemberPages", "RequestActions", "RowFollowButton"],
  "src/app/(app)/collection-ami.tsx": ["ItemRow"],
  "src/app/(app)/blocked-users.tsx": ["BlockedUserRow"],
  "src/app/(app)/looks-partages.tsx": ["LookRow"],
  "src/components/wishlist-tools.tsx": ["useWishlistSearch", "WishlistTools"],
  "src/components/profile-search.tsx": ["ResultRow", "ProfileSearchPanel"],
  "src/components/account-suggestions.tsx": ["SuggestionCard"],
  "src/components/received-pieces.tsx": ["ReceivedCell"],
  "src/components/latest-screenshots.tsx": ["useLatestScreenshots"],
  // Nouveau look (version 6) : MyWishlist est écrit dans WishlistPanel, qui ne faisait plus que l'appeler.
  // Vitesse (31 décembre 2026) : une rangée d'envies et ses cases, mémorisées.
  "src/components/wishlist-panel.tsx": ["WishRow", "WishCell", "WishlistPanel"],
  "src/components/recent-searches.tsx": ["RecentSearchTile"],
  "src/components/history-search-mode.tsx": ["useHistorySearchMode", "CompactRow", "HistorySearchMode", "SearchOverlay"],
  "src/components/recent-search-actions.tsx": ["useRecentSearchActions"],
  "src/components/report-block-menu.tsx": ["useReportBlock", "ReportBlockMenu"],
  "src/components/post-card.tsx": ["PostMedia", "PostCard"],
  "src/components/comments-section.tsx": ["CommentsSection", "CommentComposer"],
  "src/components/piece-tile.tsx": ["PieceTile"],
  "src/components/spot-image.tsx": ["SpotImage", "useReportSize", "TwoStepImage", "OneImage"],
  "src/lib/use-search-history.ts": ["useSearchHistory"],
  // Le titre retenu et la bande de rechargement (26 décembre 2026) : sur chaque racine d'onglet, en tête de liste.
  "src/components/pinned-title.tsx": ["usePinnedTitle", "PinnedTitle"],
  "src/components/refresh-band.tsx": ["BandSilk", "ReachingSilk", "DrawnCheck", "RefreshBand", "LoadingBand"],
  "src/components/refresh-control.tsx": ["AppRefreshControl", "FirstLoadPlaceholder"],
  "src/lib/auth-context.tsx": ["AuthProvider", "useAuth"],
};

describe("le compilateur React garde les écrans du lot 7 (fluidité)", () => {
  for (const [path, names] of Object.entries(KEPT)) {
    it(`${path} : aucune fonction laissée de côté ; ${names.join(", ")} compilés`, { timeout: 60_000 }, () => {
      const { compiled, skipped } = compile(path);
      expect(skipped).toEqual([]);
      for (const name of names) expect(compiled).toContain(name);
    });
  }

  // Lot 7 : écrit sur place, un filet entre deux cases était recréé à chaque rendu, et tous les filets avec lui. Le Fil et
  // les Envies n'en ont plus : aucun composant donné à une liste n'y est écrit sur place.
  it("le Fil et les Envies : aucun composant de liste écrit sur place (recréé à chaque rendu)", () => {
    for (const path of ["src/app/(app)/(tabs)/feed/index.tsx", "src/components/wishlist-panel.tsx"]) {
      const source = readFileSync(join(root, path), "utf8");
      expect(source, path).toContain("ListHeaderComponent=");
      expect(source, path).not.toContain("ItemSeparatorComponent");
      expect(source, path).not.toMatch(/(?:ListHeader|ListFooter|ListEmpty|ItemSeparator)Component=\{(?:\(|function|memo\()/);
    }
  });

  // Point 74 des retours du build 12 (au vrai passage de minuit) : relire le jour « à chaque affichage » ne suffisait pas,
  // une case gardée (memo) ou une ligne compilée ne se redessinant pas. L'horloge commune (lib/use-clock.ts) est un vrai
  // crochet, compilé comme les autres : c'est elle qui PRÉVIENT l'affichage quand le jour ou la minute changent.
  it("l'horloge commune se compile ; les cases et lignes qui affichent un jour la lisent (jamais une heure gardée)", { timeout: 60_000 }, () => {
    const hooks = compile("src/lib/use-clock.ts");
    expect(hooks.skipped).toEqual([]);
    for (const name of ["useDayStart", "useNow", "useClockText"]) expect(hooks.compiled).toContain(name);
    const row = compile("src/components/conversation-row.tsx");
    expect(row.skipped).toEqual([]);
    expect(row.compiled).toContain("RowContent");
    expect(readFileSync(join(root, "src/components/conversation-row.tsx"), "utf8")).toContain("const today = new Date(useDayStart());");
  });

  // Relecture finale du lot 7 : une fois la carte d'une publication et les commentaires compilés, « il y a 5 min » était
  // gardé tant que la carte restait montée (sa date ne change jamais), même après « tirer pour relire ». L'heure est
  // donc donnée à chaque temps écoulé de ces cartes ; point 74 : celle de l'horloge commune (lib/use-clock.ts), qui avance
  // à la minute tant que l'écran est au premier plan.
  it("le temps écoulé d'une publication ou d'un commentaire suit l'heure commune (jamais une heure gardée par le compilateur)", { timeout: 60_000 }, () => {
    for (const path of ["src/components/post-card.tsx", "src/components/comments-section.tsx"]) {
      const source = readFileSync(join(root, path), "utf8");
      expect(source).toContain('import { useNow } from "@/lib/use-clock";');
      expect(source).toContain("const now = useNow();");
      const calls = source.match(/timeAgo(?:Spoken)?\([^()]*getActiveLocale\(\)[^()]*\)/g) ?? [];
      expect(calls).toHaveLength(2);
      for (const call of calls) expect(call).toMatch(/, getActiveLocale\(\), now\)$/);
    }
  });
});
