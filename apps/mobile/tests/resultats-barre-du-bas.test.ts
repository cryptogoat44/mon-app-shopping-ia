import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { RESULT_BAR_TABS, SCROLLED_FROM, TAB_HREFS, pageScrolled, resetPagePosition, resultBarAction, resultBarTabs, resultPage, resultBarCover, resultBottomSpace } from "../src/lib/result-tab-bar";
import { FLOATING_BAR, barBottom, tabBarSpace } from "../src/lib/tab-bar-metrics";
import { closeSpotter } from "../src/lib/spot-navigation";

// Retours du build 4 (29 novembre 2026, 22 h) — lot 2b « résultats, barre du
// bas » : le fondateur garde sa proposition. La barre d'icônes des onglets
// reste affichée sur l'écran des résultats ; la loupe remonte tout en haut, ou
// ferme les résultats quand la page est déjà en haut ; le bouton rond « ↑ »
// est retiré.
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const screen = read("src/app/(app)/spot/result.tsx");
const resultBar = read("src/components/result-tab-bar.tsx");
const tabBar = read("src/components/tab-bar.tsx");
const layout = read("src/app/(app)/(tabs)/_layout.tsx");
const hook = read("src/lib/use-hero-reveal.ts");
const at = (y: number) => ({ scrollY: y, height: 751 });

describe("la barre des onglets est inchangée ; sa partie visuelle sert aussi aux résultats", () => {
  it("la barre des onglets dessine avec les trois morceaux sortis, et garde seule le glissé entre onglets", () => {
    expect(tabBar).toContain("<FloatingBarShell insets={insets} rowRef={rowRef} onRowLayout={onRowLayout} rowHandlers={responder.panHandlers}>");
    // Build 11 : la pastille se place par ses deux bords (elle s'étire en changeant d'onglet).
    expect(tabBar).toContain("{rowWidth > 0 ? <TabBarPill lead={pillLead} trail={pillTrail} opacity={pillOpacity} /> : null}");
    expect(tabBar).toContain('onLongPress={() => navigation.emit({ type: "tabLongPress", target: route.key })}');
    expect(tabBar).toContain('<View ref={rowRef} style={styles.row} onLayout={onRowLayout} accessibilityRole="tablist" {...rowHandlers}>');
    // Une seule feuille de styles : la pilule des résultats ne peut pas s'écarter de celle des onglets.
    expect(tabBar.match(/themedStyles\(/g)).toHaveLength(1);
    expect(resultBar).not.toContain("themedStyles(");
  });

  it("refusé : un glissé ou une autre pilule sur les résultats ; permis : les mêmes morceaux, des touchers seulement", () => {
    // Assemblage 5 : la pastille, commune aux deux barres (croquis 53 : plus de disque du « + »).
    expect(resultBar).toContain('import { FloatingBarShell, TabBarButton, TabBarPill, tabBadgeDot } from "@/components/tab-bar";');
    expect(resultBar).not.toMatch(/PanResponder|rowHandlers|panHandlers|onLongPress/);
    expect(resultBar).not.toMatch(/position: "absolute"|backgroundColor: color\.barre|borderRadius: radius\.full,\s*borderWidth: StyleSheet/);
    // La pastille de l'onglet ouvert, derrière la loupe (première place), immobile : posée par le même calcul que celle
    // des onglets (lib/tab-bar-motion.ts, pillEdges), jamais animée ici.
    expect(resultBar).toContain("<TabBarPill {...pillEdges(0, rowWidth, tabs.length)} opacity={1} />");
    expect(resultBar).toContain('import { pillEdges } from "@/lib/tab-bar-motion";');
    expect(resultBar).not.toMatch(/Animated|pillSprings|PILL_SPRING/);
    // Build 11 : le verre, le pli sous le pouce et la légère vibration viennent de la pilule commune
    // (FloatingBarShell) ; aucune copie ici.
    expect(resultBar).not.toMatch(/expo-glass-effect|GlassView|expo-haptics|onTouchStart/);
    expect(resultBar).toContain("<FloatingBarShell");
    expect(resultBar).toContain('focused={tab === "index"}');
  });

  it("mêmes icônes, mêmes libellés, mêmes pastilles, même Messages que les onglets ((tabs)/_layout.tsx)", () => {
    // Croquis 53 (validé par le fondateur le 16 décembre 2026) : Messages au milieu, à la place du « + ».
    expect(RESULT_BAR_TABS).toEqual(["index", "feed", "messages", "activite", "profile"]);
    for (const icon of ["<SearchIcon", "<FeedIcon", "<MessagesIcon size={TAB_ICON_SIZE} strokeWidth={TAB_ICON_STROKE}", "<BellIcon"]) {
      expect(layout, icon).toContain(icon);
      expect(resultBar, icon).toContain(icon);
    }
    // Profil : la même silhouette, qui prend le bronze un instant quand une pièce vient d'être gardée (tests/autre-proposition-et-echo.test.ts).
    expect(layout).toContain("<PersonIcon");
    expect(resultBar).toContain("<EchoIcon tint={tint(false)} />");
    expect(readFileSync(join(__dirname, "../src/components/living-icons.tsx"), "utf8")).toContain("<PersonIcon tint={tint} />");
    for (const source of [layout, resultBar]) expect(source).not.toMatch(/PublishDisk|PlusMenuButton/);
    // Messages : le même libellé (« Messages, 3 non lus ») et le même compteur que sur les onglets, et la même règle
    // pour le cacher (lib/messages-tab.ts).
    expect(resultBar).toContain("label: messagesTab?.label ?? t.messages.title,");
    expect(resultBar).toContain("count: messagesTab?.badge ?? undefined,");
    expect(resultBar).toContain("const tabs = resultBarTabs(useMessagesTabShown());");
    // Assemblage 5 : la pastille ronde est UN composant commun (components/tab-bar.tsx), plus deux copies. Refusé : une
    // pastille redessinée dans l'un des deux fichiers.
    const shared = readFileSync(join(__dirname, "..", "src/components/tab-bar.tsx"), "utf8");
    // Nouveau look (version 8) : sa couleur est celle, commune, de ce qui signale du nouveau (components/notice-fill.tsx) ;
    // Activité et Profil ont le même nombre que Messages, sur les onglets comme ici.
    expect(shared).toContain('export const tabBadgeDot = () => ({ minWidth: 9, maxHeight: 9, borderRadius: 5, backgroundColor: "transparent", top: 2 });');
    expect(shared).toMatch(/style=\{\[styles\.badge, badgeStyle\]\}>\s*<NoticeFill alone \/>/);
    expect(layout).toContain("tabBarBadge: unreadBadge(activityCount) ?? undefined,");
    expect(layout).toContain("tabBarBadge: unreadBadge(news.unseenCount) ?? undefined,");
    expect(resultBar).toContain("count: unreadBadge(unread) ?? undefined,");
    expect(resultBar).toContain("count: unreadBadge(news.unseenCount) ?? undefined,");
    // Le même compte : les notifications non lues et les baisses de prix pas encore vues.
    expect(layout).toContain("const activityCount = unread + news.unseenDropsCount;");
    expect(resultBar).toContain("const unread = activityUnread(notificationsUnread, messages) + news.unseenDropsCount;");
    for (const source of [layout, resultBar]) {
      expect(source).toContain("const dot = tabBadgeDot;");
      expect(source).not.toMatch(/width: 46,|color\.vertAnglais|color\.dorure|<PlusIcon/);
    }
    // Libellés VoiceOver des onglets.
    expect(resultBar).toContain("label: spotter.accessibilityLabel");
    expect(resultBar).toContain("label: unread > 0 ? t.tabs.unread(t.notifications.title, unread) : t.notifications.title");
    expect(resultBar).toContain("badge: spotter.badge !== undefined");
    expect(resultBar).toContain("badge: unread > 0");
    // Couleurs des onglets : encre pour l'onglet ouvert, acier pour les autres ; aucune couleur en dur.
    expect(layout).toContain("tabBarActiveTintColor: color.signeMot");
    expect(layout).toContain("tabBarInactiveTintColor: color.acier");
    expect(resultBar).toContain("const tint = (focused: boolean) => (focused ? color.signeMot : color.acier);");
    expect(resultBar).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});

describe("ce que fait chaque icône sur l'écran des résultats (lib/result-tab-bar.ts)", () => {
  it("loupe, page descendue : remonter tout en haut (refusé : fermer)", () => {
    expect(resultBarAction("index", at(1800))).toEqual({ kind: "top" });
    expect(resultBarAction("index", at(40))).not.toEqual({ kind: "close", href: "/" });
    expect(pageScrolled(at(SCROLLED_FROM + 0.5))).toBe(true);
  });

  it("loupe, page en haut : fermer comme « Fermer » (refusé : remonter encore) ; le rebond d'iOS compte comme le haut", () => {
    expect(resultBarAction("index", at(0))).toEqual({ kind: "close", href: "/" });
    expect(resultBarAction("index", at(0.3))).toEqual({ kind: "close", href: "/" });
    expect(resultBarAction("index", at(-24))).toEqual({ kind: "close", href: "/" });
    expect(resultBarAction("index", at(0))).not.toEqual({ kind: "top" });
    expect(pageScrolled(at(Number.NaN))).toBe(false);
  });

  it("fil, messages, activité, profil : fermer les résultats puis ouvrir leur onglet, page en haut ou descendue", () => {
    for (const y of [0, 2400]) {
      expect(resultBarAction("feed", at(y))).toEqual({ kind: "close", href: "/feed" });
      expect(resultBarAction("messages", at(y))).toEqual({ kind: "close", href: "/messages" });
      expect(resultBarAction("activite", at(y))).toEqual({ kind: "close", href: "/activite" });
      expect(resultBarAction("profile", at(y))).toEqual({ kind: "close", href: "/profile" });
    }
    expect(TAB_HREFS).toEqual({ index: "/", feed: "/feed", messages: "/messages", activite: "/activite", profile: "/profile" });
  });

  it("croquis 53 : plus de « + » sur les résultats ; Messages caché comme sur les onglets quand la messagerie n'est pas disponible", () => {
    expect(resultBar).not.toMatch(/"publish"|post-item\/new/);
    expect(resultBarTabs(true)).toEqual(["index", "feed", "messages", "activite", "profile"]);
    expect(resultBarTabs(false)).toEqual(["index", "feed", "activite", "profile"]);
  });

  it("fermer par la barre fait le même ménage que « Fermer » : la même fonction (brouillon effacé), puis l'onglet", () => {
    expect(resultBar).toContain("else closeSpotter(router, action.href);");
    expect(resultBar).toContain("const action = resultBarAction(tab, viewport());");
    expect(resultBar).not.toMatch(/router\.(navigate|replace|dismissTo)\(/);
    expect(screen).toContain("onPress={() => closeSpotter(router)}");
    const dismissTo = vi.fn();
    closeSpotter({ dismissTo } as unknown as Parameters<typeof closeSpotter>[0], "/profile");
    expect(dismissTo).toHaveBeenCalledWith("/profile");
    closeSpotter({ dismissTo } as unknown as Parameters<typeof closeSpotter>[0]);
    expect(dismissTo).toHaveBeenLastCalledWith("/");
    expect(read("src/lib/spot-navigation.ts")).toContain("clearDraft();\n  router.dismissTo(href);");
  });

  it("la remontée : en douceur, d'un coup avec « Réduire les animations » ; la position lue au moment du toucher", () => {
    expect(hook).toContain("const scrollToTop = () => scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion });");
    expect(hook).toContain("viewport: () => viewport.current,");
    expect(screen).toContain("<ResultTabBar viewport={heroReveal.viewport} scrolled={heroReveal.scrolled} scrollToTop={heroReveal.scrollToTop} />");
    // L'état « descendue » ne change qu'au passage du seuil (pas un rendu par défilement).
    expect(hook).toContain("if (next === scrolledRef.current) return;");
  });
});

describe("relecture du lot : la loupe lit la vraie position, et la pastille de l'Activité n'est jamais fausse", () => {
  it("toucher l'heure : la position de fin (0) remplace un dernier onScroll resté à 4 ; refusé : remonter encore, permis : fermer", () => {
    // Ce que fait useHeroReveal.onScroll : chaque événement écrit la position lue par la loupe.
    expect(hook).toContain("viewport.current.scrollY = event.nativeEvent.contentOffset.y;");
    const viewport = { scrollY: 0, height: 751 };
    const onScroll = (y: number) => {
      viewport.scrollY = y;
    };
    onScroll(4); // le dernier onScroll, envoyé avant la fin du mouvement d'iOS
    expect(resultBarAction("index", viewport)).toEqual({ kind: "top" });
    onScroll(0); // onScrollToTop, à la fin de la remontée
    expect(resultBarAction("index", viewport)).toEqual({ kind: "close", href: "/" });
    // Les trois événements de fin passent par la même fonction que onScroll.
    // (Les deux derniers suivent aussi la fin de l'élan : tests/fin-de-l-elan.test.ts.)
    expect(screen).toContain("onScrollToTop={heroReveal.onScroll}");
    for (const end of ["onScrollEndDrag", "onMomentumScrollEnd"]) {
      expect(screen, end).toMatch(new RegExp(`${end}=\\{\\(event\\) => \\{[^}]*heroReveal\\.onScroll\\(event\\);`));
    }
  });

  it("la pastille de l'Activité repart de 0 à chaque affichage ; refusé : un nombre gardé d'une barre à l'autre (déjà lu, ou d'un autre compte)", () => {
    // Refusé : une variable de module qui survivrait à la barre (lue ailleurs dans l'Activité, ou après un changement de compte).
    expect(resultBar).not.toMatch(/^let lastUnread/m);
    expect(resultBar).not.toContain("useState(lastUnread)");
    expect(resultBar).not.toMatch(/^(let|var) \w+/m);
    // Permis : 0 au départ (pas de pastille tant que la lecture n'a pas répondu), puis le nombre lu par cette barre.
    expect(resultBar).toContain("const [notificationsUnread, setNotificationsUnread] = useState(0);");
    expect(resultBar).toContain(".then(setNotificationsUnread)");
    expect(resultBar).toContain(".catch(() => {});");
    expect(resultBar).toContain("return onUnreadChanged(read);");
  });
});

describe("VoiceOver : les rôles et libellés des onglets ; la loupe annonce « Revenir en haut » quand la page est descendue", () => {
  it("permis : l'indication seulement page descendue ; refusé : l'annoncer en haut de page, où la loupe ferme", () => {
    expect(resultBar).toContain("hint: scrolled ? t.result.backToTop : undefined");
    expect(resultBar).toContain("accessibilityHint={place.hint}");
    expect(fr.result.backToTop).toBe("Revenir en haut");
    expect(en.result.backToTop).toBe("Back to top");
    // Les rôles viennent du bouton d'onglet commun : « bouton » sur iPhone, « onglet » ailleurs, dans une liste d'onglets.
    expect(tabBar).toContain('accessibilityRole={Platform.OS === "ios" ? "button" : "tab"}');
    expect(tabBar).toContain("accessibilityState={{ selected: focused }}");
  });
});

describe("la barre se cache clavier ouvert, passe sous les feuilles, et n'est pas dans la page qui défile", () => {
  it("refusé : la barre dans la ScrollView ou après les feuilles ; permis : après la page, avant les feuilles, absente clavier ouvert", () => {
    expect(screen).toContain('const tabBar = keyboardOpen ? null : <ResultTabBar');
    const page = screen.slice(screen.indexOf("<ScrollView\n        ref={scrollRef}"), screen.indexOf("</ScrollView>", screen.indexOf("<ScrollView\n        ref={scrollRef}")));
    expect(page).not.toContain("{tabBar}");
    const success = screen.slice(screen.indexOf("const screen = ("));
    const barAt = success.indexOf("{tabBar}");
    expect(barAt).toBeGreaterThan(success.indexOf("</ScrollView>"));
    // Charte d'homogénéité (R2, 16 décembre 2026) : « Je l'ai achetée » et « Plus » sont des menus accrochés à leur case
    // (plus de feuille) ; les autres feuilles restent après la barre.
    for (const sheet of ["<StockReportSheet", "<CorrectionsSheet", "<PurchaseQuestionSheet", "<LookConfirmSheet"]) {
      expect(success.indexOf(sheet), sheet).toBeGreaterThan(barAt);
    }
  });

  it("chargement : la barre déjà là (elle n'apparaît pas d'un coup) ; panne et « rien trouvé » : la barre reste, avec leurs boutons", () => {
    const loading = screen.slice(screen.indexOf('if (state.kind === "loading") {'), screen.indexOf('if (state.kind === "error" || state.kind === "missing") {'));
    expect(loading).toContain("{tabBar}");
    const failure = screen.slice(screen.indexOf('if (state.kind === "error" || state.kind === "missing") {'), screen.indexOf("const reported = reportedFor(piece);"));
    // Refusé : la barre qui disparaît quand la réponse arrive. Permis : erreur ou introuvable, puis rien trouvé ou échec.
    expect(failure.match(/\{tabBar\}/g)).toHaveLength(2);
    expect(failure).toContain("t.result.backToSpotter");
  });
});

describe("plus de bouton rond « ↑ »", () => {
  it("refusé : le bouton, sa fonction, sa taille, son style ; permis : la loupe de la barre fait ce geste", () => {
    for (const gone of ["back-to-top", "backToTopShown", "BACK_TO_TOP_SIZE", "backToTopRight", 'direction="up"', "styles.backToTop"]) {
      expect(screen, gone).not.toContain(gone);
    }
    expect(read("src/lib/result-scroll.ts")).not.toContain("showBackToTop");
    expect(hook).not.toContain("backToTop");
  });
});

// La place, sur un iPhone courant (390 × 844, Face ID) : mesures du lot « finitions de l'œil »
// (retours3/rapports/lot-12-finitions.md, tableau « visible sans défiler »), dans la fenêtre de
// l'écran qui commence sous la barre d'état (59) et finit au-dessus de la zone du bas (34).
const IPHONE = { height: 844, statusBar: 59, homeArea: 34 };
const LOT12 = { seeAtBottom: 683, actionsTop: 691, actionsBottom: 749, measureMargin: 2 };
/** Haut de la pilule, compté depuis le haut de la fenêtre (sous la barre d'état). */
const barTopInWindow = IPHONE.height - barBottom(IPHONE.homeArea) - FLOATING_BAR.height - IPHONE.statusBar;

describe("la place à 390 × 844 : « Voir chez … » entièrement au-dessus de la barre ; la grande image n'est pas réduite", () => {
  it("le calcul : pilule de 60 posée à 26 du bas, son haut à 699 dans la fenêtre", () => {
    expect(barBottom(IPHONE.homeArea)).toBe(26);
    expect(barTopInWindow).toBe(699);
  });

  it("permis : le bas de « Voir chez … » (683, 685 au pire des mesures) au-dessus du haut de la barre, avec de l'air ; refusé : dessous", () => {
    expect(LOT12.seeAtBottom + LOT12.measureMargin).toBeLessThan(barTopInWindow);
    expect(barTopInWindow - LOT12.seeAtBottom).toBe(FLOATING_BAR.contentGap);
    // Refusé : le bouton principal derrière la barre (le cas d'une pilule 18 points plus haute).
    expect(LOT12.seeAtBottom + LOT12.measureMargin).not.toBeLessThan(barTopInWindow - 18);
  });

  it("nouvelle vérité du lot 12 : la rangée « Garder / … / Plus » peut être en partie derrière la barre tant qu'on n'a pas défilé (choix du fondateur)", () => {
    expect(LOT12.actionsTop).toBeLessThan(barTopInWindow);
    expect(LOT12.actionsBottom).toBeGreaterThan(barTopInWindow);
    // 50 de ses 58 points derrière la barre ; son haut (8 points) reste visible.
    expect(LOT12.actionsBottom - barTopInWindow).toBe(50);
    // Rien n'a été pris à la grande image pour cela (carrée, pleine largeur).
    // Build 7 : la place de la grande image en chargement est le squelette des résultats, carré et pleine largeur.
    expect(read("src/components/results-skeleton.tsx")).toMatch(/hero: \{\s+width: "100%",\s+aspectRatio: 1,/);
  });

  it("le bas de la page : la dernière ligne remonte au-dessus de la barre, avec 16 d'air ; jamais moins que les 48 d'avant", () => {
    // Retours du fondateur sur le build 11 (point 34, simulateur) : la page va jusqu'au bas de l'écran, comme les onglets
    // (plus de bande vide sous une page coupée net) ; iPhone à Face ID : la pilule recouvre 26 + 60 = 86 points du bas.
    expect(resultBarCover(34)).toBe(86);
    expect(resultBottomSpace(34)).toBe(102);
    expect(resultBottomSpace(34)).toBeGreaterThanOrEqual(resultBarCover(34) + FLOATING_BAR.contentGap);
    // Le même bord que les onglets : exactement tabBarSpace.
    expect(resultBottomSpace(34)).toBe(tabBarSpace(34));
    // iPhone à bouton et site (pilule de 62 à 12 du bas).
    expect(resultBottomSpace(0)).toBe(88);
    expect(resultBottomSpace(0, FLOATING_BAR.webHeight)).toBe(90);
    // Refusé : moins que l'espace d'avant la barre, au-dessus du trait d'accueil.
    expect(resultBottomSpace(34, 0)).toBe(82);
    expect(resultBottomSpace(0, 0)).toBe(48);
    // Refusé : un écran des résultats qui retire la zone sûre du bas (la page coupée net, une bande vide dessous).
    expect(screen).not.toMatch(/<SafeAreaView style=\{styles\.screen\}>/);
    expect(screen.match(/<SafeAreaView style=\{styles\.screen\} edges=\{\["top", "left", "right"\]\}>/g)?.length).toBeGreaterThanOrEqual(4);
    expect(screen).toContain("contentContainerStyle={[styles.content, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}");
    expect(screen).toContain("scrollIndicatorInsets={{ bottom: resultBarCover(insets.bottom, barHeight) }}");
    expect(screen).toContain('const barHeight = Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height;');
  });
});

describe("la barre reste dans chaque état de l'écran des résultats (fiche 2b, décision 3 : aucune exception)", () => {
  // Chaque « return ( » du composant de l'écran (jusqu'à FailureView) : chargement, erreur ou introuvable, rien trouvé ou échec.
  const main = screen.slice(screen.indexOf("export default function"), screen.indexOf("function FailureView("));
  const branches = main.split("return (").slice(1).filter((part) => part.trimStart().startsWith("<SafeAreaView"));

  it("permis : {tabBar} dans les trois états à part et dans le résultat ; refusé : un état sans la barre", () => {
    expect(branches.length).toBeGreaterThanOrEqual(3);
    for (const branch of branches) {
      const body = branch.slice(0, branch.indexOf("</SafeAreaView>"));
      expect(body, body.slice(0, 120)).toContain("{tabBar}");
    }
    const success = screen.slice(screen.indexOf("const screen = ("), screen.indexOf("function FailureView("));
    expect(success).toContain("{tabBar}");
    // Refusé : une branche sans la barre serait vue par ce découpage.
    const withoutBar = "return (\n      <SafeAreaView style={styles.screen}>\n        {nav}\n      </SafeAreaView>";
    const fake = withoutBar.split("return (").slice(1)[0];
    expect(fake.slice(0, fake.indexOf("</SafeAreaView>"))).not.toContain("{tabBar}");
  });

  it("rien trouvé et échecs : la page laisse la place de la barre et donne sa position à la loupe ; refusé : la place d'avant seule", () => {
    const failure = screen.slice(screen.indexOf("function FailureView("), screen.indexOf("const NAV_TITLE_INSET"));
    expect(failure).toContain("contentContainerStyle={[styles.failContent, { paddingBottom: bottomSpace }]}");
    expect(failure).not.toContain("contentContainerStyle={styles.failContent}");
    expect(failure).toContain("scrollIndicatorInsets={{ bottom: barCover }}");
    for (const event of ["onScroll", "onScrollToTop", "onScrollEndDrag", "onMomentumScrollEnd"]) {
      expect(failure, event).toContain(`${event}={onScroll}`);
    }
    // La loupe remonte cette page-ci : la même référence que la grande liste (qui n'est pas affichée ici).
    expect(failure).not.toContain("const scrollRef = useRef<ScrollView>(null);");
    expect(screen).toContain("scrollRef={scrollRef}\n          bottomSpace={resultBottomSpace(insets.bottom, barHeight)}");
    expect(screen).toContain("onScroll={heroReveal.onScroll}\n        />\n");
    // Erreur ou introuvable : rien ne défile (la loupe ferme), le bouton reste au-dessus de la barre.
    expect(screen).toContain("<View style={[styles.failContent, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}>");
  });
});

describe("« rien trouvé » puis des résultats : la nouvelle page repart d'en haut (la loupe ferme)", () => {
  it("refusé : la position de « rien trouvé » gardée (la loupe remonterait une page déjà en haut) ; permis : remise à 0", () => {
    const viewport = at(240);
    // Sans remise à 0, la liste ouverte en haut serait crue descendue : la loupe ne ferait rien.
    expect(resultBarAction("index", viewport)).toEqual({ kind: "top" });
    expect(resetPagePosition(viewport)).toBe(viewport);
    expect(viewport).toEqual({ scrollY: 0, height: 751 });
    expect(pageScrolled(viewport)).toBe(false);
    expect(resultBarAction("index", viewport)).toEqual({ kind: "close", href: "/" });
  });

  it("une page par état de l'écran : refusé, « rien trouvé » et la liste confondus ; permis, chacune la sienne", () => {
    expect(resultPage("loading", true)).toBe("loading");
    expect(resultPage("error", true)).toBe("error");
    expect(resultPage("missing", true)).toBe("error");
    expect(resultPage("ready", true)).toBe("failure");
    expect(resultPage("ready", false)).toBe("results");
    // « rien trouvé » puis la liste (recherche par les mots) : la page change, la position repart de 0.
    expect(resultPage("ready", true)).not.toBe(resultPage("ready", false));
    // Erreur puis « Réessayer » (chargement) : la page change aussi.
    expect(resultPage("error", true)).not.toBe(resultPage("loading", true));
  });

  it("dans une même page, la position n'est pas remise à 0 (la vue reste, elle redonne sa position)", () => {
    // Un tri, un filtre ou une autre proposition laissent la page « results » : pas de remise à 0, la position réelle compte.
    expect(resultPage("ready", false)).toBe(resultPage("ready", false));
    expect(resultBarAction("index", at(240))).toEqual({ kind: "top" });
  });

  it("l'écran remet la position à 0 à chaque changement de page, avant tout retour anticipé", () => {
    expect(hook).toContain("resetPosition: () => {\n      resetPagePosition(viewport.current);\n      updateScrolled();\n    },");
    const main = screen.slice(screen.indexOf("export default function"), screen.indexOf("function FailureView("));
    const effect =
      'const failurePage = !result || result.status === "failed" || !piece;\n  const page = resultPage(state.kind, failurePage);\n  useEffect(() => {\n    heroReveal.resetPosition();\n  }, [page]);';
    expect(main).toContain(effect);
    // Placé avant le premier « return ( » de l'écran (l'ordre des hooks ne change pas), et la même condition décide la page.
    expect(main.indexOf(effect)).toBeLessThan(main.indexOf("return (\n      <SafeAreaView"));
    expect(main).toContain("if (failurePage) {\n    const reason");
    // Refusé : la condition recopiée à part (les deux pourraient diverger), ou la remise à 0 seulement sur « rien trouvé ».
    expect(main).not.toContain('if (!result || result.status === "failed" || !piece) {');
    expect(main).not.toContain("}, [failurePage]);");
    // Les branches de l'écran sont bien celles de resultPage : chargement, erreur / introuvable, échec, liste.
    expect(main).toContain('if (state.kind === "loading") {');
    expect(main).toContain('if (state.kind === "error" || state.kind === "missing") {');
  });
});
