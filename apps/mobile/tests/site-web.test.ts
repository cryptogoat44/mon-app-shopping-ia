import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SITE_TWO_COLUMNS_MAX_WIDTH, SITE_TWO_COLUMNS_MIN_WIDTH, SITE_WIDE_MIN_WIDTH, siteLayout } from "../src/lib/site-layout";
import { HOVERED_OPACITY, PRESSED_OPACITY } from "../src/theme/pressed";
import { size } from "../src/theme/tokens";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { appSources } from "./charte-sources";

// Revue « site web » du 16 décembre 2026 ; croquis 37 « Le site sur ordinateur » et 38 « Page introuvable », validés
// par le fondateur le même jour (« Croquis 34 à 38 validés »). Ce que voit un visiteur du site sans compte : la page
// introuvable, l'aperçu d'un lien partagé, la page avant l'app, un seul cadre pour les pages publiques, la page look sur
// deux colonnes, le survol à la souris et l'anneau du clavier. Sur l'iPhone, rien de cela ne change le dessin.
const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const PUBLIC = join(__dirname, "../public");

/** Largeur et hauteur d'une image PNG (son en-tête). */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("la page introuvable (croquis 38)", () => {
  const screen = read("components/not-found-screen.tsx");

  it("toute adresse inconnue, et /_sitemap (la liste des écrans n'est plus publique) : la même page", () => {
    expect(read("app/+not-found.tsx")).toContain('export { NotFoundScreen as default } from "@/components/not-found-screen";');
    expect(read("app/_sitemap.tsx")).toContain('export { NotFoundScreen as default } from "@/components/not-found-screen";');
  });

  it("le message pleine page commun (version 6) : le titre, une phrase, UNE action pleine en bas, vers l'accueil ; le mot-symbole en haut", () => {
    expect(screen).toContain("<PageMessage title={t.site.notFoundTitle} body={t.site.notFoundBody} />");
    // Version 6 : l'action est le bouton noir de l'écran, sur toute la largeur ; il n'y en a qu'un.
    expect(screen).toContain('actions={<Button fullWidth label={t.site.notFoundHome} onPress={() => router.replace("/")} />}');
    expect(screen.match(/<Button\b/g)).toHaveLength(1);
    // Le titre est un titre pour VoiceOver ; le message est annoncé.
    const page = read("components/connecting.tsx");
    expect(page).toContain('<Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={titleCap}>');
    expect(page).toContain('const titleCap = Math.min(LARGE_TITLE_MAX_SCALE, wordSafeMaxScale(title, font.display, contentWidth(width), "serif"));');
    expect(page).toMatch(/export function PageMessage\([^)]*\) \{[^]*?return \(\s*<View accessibilityLiveRegion="polite">/);
    expect(screen).toContain("<SiteHeader />");
    expect(screen).toContain("<WebTitle title={`${t.site.notFoundTab} — ${APP_NAME_DISPLAY}`} />");
    // Les deux thèmes : seulement des jetons.
    expect(page).toContain("screen: { flex: 1, backgroundColor: color.porcelaine },");
    expect(screen).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
  });

  it("en français et en anglais, dans les deux catalogues", () => {
    expect(fr.site.notFoundTitle).toBe("Cette page n'existe pas");
    expect(fr.site.notFoundBody).toBe("Le lien est peut-être expiré ou mal recopié.");
    expect(fr.site.notFoundHome).toBe("Aller à l'accueil");
    expect(en.site.notFoundTitle).toBe("This page doesn't exist");
  });
});

describe("la page avant l'app (app/+html.tsx)", () => {
  const html = read("app/+html.tsx");

  it("la description, l'aperçu d'un lien partagé (Open Graph, carte Twitter) et l'icône de l'écran d'accueil", () => {
    expect(html).toContain('<meta name="description" content={fr.welcome.explain} />');
    expect(html).toContain('<meta property="og:site_name" content={APP_NAME_DISPLAY} />');
    expect(html).toContain('<meta property="og:title" content={APP_NAME_DISPLAY} />');
    expect(html).toContain('<meta property="og:description" content={fr.welcome.explain} />');
    expect(html).toContain('<meta property="og:image" content={APERCU.url} />');
    expect(html).toContain('const APERCU = { url: `${SITE}/apercu.png`, side: "600" };');
    expect(html).toContain('<meta name="twitter:card" content="summary" />');
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
    // Les images existent, à la bonne taille : l'icône de l'app (une image de la marque déjà validée), carrée.
    expect(pngSize(join(PUBLIC, "apercu.png"))).toEqual({ width: 600, height: 600 });
    expect(pngSize(join(PUBLIC, "apple-touch-icon.png"))).toEqual({ width: 180, height: 180 });
  });

  it("rien du membre dans l'aperçu : le nom de l'app et la phrase de l'accueil seulement", () => {
    const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
    expect(head).not.toMatch(/profile|username|displayName|look\./);
  });

  it("le fond de l'app dès la première image, clair ou sombre, tiré des palettes (aucune couleur écrite à la main)", () => {
    expect(html).toContain("const FOND_AVANT_APP = `body{background-color:${lightPalette.porcelaine}}@media (prefers-color-scheme: dark){body{background-color:${darkPalette.porcelaine}}}`;");
    expect(html).toContain('<meta name="color-scheme" content="light dark" />');
    expect(html).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
    expect(html).toContain("<noscript>{fr.site.noscript}</noscript>");
  });

  it("clavier : un champ de saisie n'a que son propre signe (son bord à l'encre, ou le curseur) ; les boutons et les liens gardent l'anneau", () => {
    // Version 8 (retour du fondateur : « ce deuxième cadre quand on clique dessus ») : ni bande, ni trait du navigateur.
    expect(html).toContain('const CHAMP_SANS_BANDE = "input:focus-visible,textarea:focus-visible{outline:none!important;box-shadow:none}";');
    // Le champ commun montre lui-même qu'on y écrit.
    expect(read("components/text-field.tsx")).toContain("focused ? styles.fieldFocused : null");
    expect(read("components/text-field.tsx")).toMatch(/fieldFocused: \{[^\n]*borderColor: color\.encre/);
    expect(html).toContain("<style>{CHAMP_SANS_BANDE + FOND_AVANT_APP}</style>");
    // L'anneau commun reste avant, entier (tests/couleurs-et-logo.test.ts le relit).
    expect(html.indexOf("<style>{ANNEAU_DE_FOCUS}</style>")).toBeLessThan(html.indexOf("<style>{CHAMP_SANS_BANDE"));
  });
});

describe("les seuils du site (lib/site-layout.ts)", () => {
  it("l'iPhone garde toujours le dessin du téléphone ; le site passe à l'ordinateur à 600 px, aux deux colonnes à 900 px", () => {
    for (const width of [320, 440, 700, 1400]) expect(siteLayout("ios", width)).toBe("phone");
    expect(siteLayout("web", 390)).toBe("phone");
    expect(siteLayout("web", SITE_WIDE_MIN_WIDTH - 1)).toBe("phone");
    expect(siteLayout("web", SITE_WIDE_MIN_WIDTH)).toBe("wide");
    expect(siteLayout("web", SITE_TWO_COLUMNS_MIN_WIDTH - 1)).toBe("wide");
    expect(siteLayout("web", SITE_TWO_COLUMNS_MIN_WIDTH)).toBe("two-columns");
    expect(SITE_TWO_COLUMNS_MIN_WIDTH).toBe(900);
    // Croquis 37 : deux colonnes de téléphone côte à côte.
    expect(SITE_TWO_COLUMNS_MAX_WIDTH).toBe(size.contentMaxWidth * 2);
  });
});

describe("un seul cadre pour les pages publiques (connexion, inscription, documents, aide)", () => {
  it("la barre « ‹ » s'aligne sur la colonne du contenu, la même partout", () => {
    expect(read("components/screen-header.tsx")).toContain("maxWidth !== undefined ? [styles.column, { maxWidth }] : null");
    expect(read("components/auth-form.tsx")).toContain("<PushedHeader onBack={onBack} maxWidth={size.contentMaxWidth} scrolled={scrolled} />");
    for (const path of ["components/legal-document-view.tsx", "app/aide.tsx"]) {
      const source = read(path);
      expect(source, path).toContain("scrolled={scrolled} maxWidth={size.contentMaxWidth} />");
      // Refusé : la colonne de 640 px, qui faisait sauter le cadre d'une page à l'autre.
      expect(source, path).toContain('content: { paddingHorizontal: space.page, paddingTop: space.cell, paddingBottom: space.section, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },');
      expect(source, path).not.toContain("maxWidth: 640");
    }
  });
});

describe("les titres des pages publiques ont leur niveau (site)", () => {
  it("rubriques des documents, de l'aide et de la page look en <h2>, questions de l'aide en <h3> ; le grand titre seul en <h1>", () => {
    expect(read("lib/site-layout.ts")).toContain('return { "aria-level": level };');
    // Version 6 : le titre commun d'une partie (components/section-title.tsx) porte le niveau 2 pour toutes les pages.
    expect(read("components/section-title.tsx")).toContain('accessibilityRole={open ? undefined : "header"} {...(open ? null : headingLevel(2))}');
    expect(read("components/legal-document-view.tsx")).toContain("<SectionTitle title={section.title} style={styles.sectionTitle} />");
    const help = read("app/aide.tsx");
    expect(help.match(/<SectionTitle title=\{t\.help\.(?:contactTitle|faqTitle|documentsTitle)\}/g)).toHaveLength(3);
    expect(help).toContain('<Text style={styles.question} accessibilityRole="header" {...headingLevel(3)}>');
    expect(read("app/look.tsx")).toContain("<SectionTitle title={t.result.complementTitleAi} style={styles.sectionTitle} />");
    // Aucune de ces parties n'ouvre un écran : `open` leur retirerait le titre.
    for (const path of ["components/legal-document-view.tsx", "app/aide.tsx", "app/look.tsx"]) expect(read(path), path).not.toMatch(/<SectionTitle[^>]*\bopen=/);
  });
});

describe("la page look sur un ordinateur (croquis 37)", () => {
  const look = read("app/look.tsx");

  it("la barre du mot-symbole (vers l'accueil) partout sans « ‹ » ; à partir de 900 px, deux colonnes ; plus étroit et sur l'iPhone, une seule", () => {
    expect(look).toContain('const twoColumns = useSiteLayout() === "two-columns";');
    expect(look).toContain("{canGoBack ? <PushedHeader onBack={() => router.back()} title={t.look.pageTitle} scrolled={scrolled} /> : <SiteHeader scrolled={scrolled} />}");
    expect(look).toContain('<View accessibilityLiveRegion="polite" style={styles.columns}>');
    expect(look).toContain("columns: { flexDirection: \"row\", alignItems: \"flex-start\", gap: space.xxl },");
    // « Voir chez … » reste le seul bouton plein, partout (version 6) ; « Trouver la mienne » : en gris sur le téléphone, un
    // simple lien sur l'ordinateur.
    expect(look).toContain('variant={twoColumns ? "tertiary" : "secondary"}');
    const content = look.slice(look.indexOf("function LookContentView("), look.indexOf("type PhotoFrame ="));
    expect(content.match(/<Button\b/g)).toHaveLength(2);
    expect(content).toMatch(/<Button\s+label=\{t\.result\.viewAt\(shared\.shop\)\}/);
    const header = read("components/site-header.tsx");
    expect(header).toContain('<Link href="/" replace asChild>');
    expect(header).toContain("accessibilityLabel={t.site.home}");
    expect(header).toContain('<Wordmark size="small" />');
  });
});

describe("la souris et les liens du site", () => {
  it("survolé, le bouton commun pâlit un peu (le texte seul : moins que touché ; la capsule, touchée, s'enfonce) ; rien sur l'iPhone", () => {
    const button = read("components/button.tsx");
    // Version 6 : l'appui s'anime (pilote natif) ; le survol est la valeur de départ de l'opacité.
    expect(button).toContain("onHoverIn={() => setHovered(true)}");
    expect(button).toContain("onHoverOut={() => setHovered(false)}");
    expect(button).toContain("opacity: press.interpolate({ inputRange: [0, 1], outputRange: [hovered ? HOVERED_OPACITY : 1, pressedOpacity] }),");
    expect(button).toContain("const pressedOpacity = textOnly ? PRESSED_OPACITY : inPlayer ? PRESSED_PLAYER_OPACITY : reduceMotion ? PRESSED_STILL_OPACITY : PRESSED_SHAPE_OPACITY;");
    expect(HOVERED_OPACITY).toBeGreaterThan(PRESSED_OPACITY);
    expect(button).toContain("transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, textOnly || reduceMotion || inPlayer ? 1 : PRESSED_SCALE] }) }],");
  });

  it("l'enfant d'un <Link asChild> garde son style : jamais un style en fonction (perdu en entier par le lien), toujours LinkPressable", () => {
    // Le lien d'Expo Router fusionne le style de son enfant comme un objet : « Mot de passe oublié ? » tombait à gauche,
    // sans ses 44 pt ni son appui (constaté sur le site le 16 décembre 2026 ; même code sur l'iPhone).
    const findings: string[] = [];
    let links = 0;
    for (const source of appSources()) {
      // Croquis 33 (16 décembre 2026) : la case qui grandit (components/zoom-transition.tsx) passe par <Link.AppleZoom>,
      // qui donne à son tour ses propriétés à la zone : la même règle vaut pour elle.
      for (const match of source.code.matchAll(/<Link\b[^>]*\basChild\b[^>]*>\s*(?:<Link\.AppleZoom>\s*)?<(\w+)([^>]*)>/g)) {
        links += 1;
        const [, child, props] = match;
        if (child !== "LinkPressable" || /style=\{\(|style=\{withPressed|style=\{\[/.test(props!)) findings.push(`${source.name}: <${child}${props}>`);
      }
    }
    // Version 6 : l'inscription et « Dernière étape » partagent leurs deux liens (LegalLinks), l'aide passe par la ligne
    // commune : moins de `<Link>` écrits, autant de vrais liens.
    expect(links).toBeGreaterThanOrEqual(8);
    expect(findings).toEqual([]);
    for (const path of ["app/sign-up.tsx", "app/complete-profile.tsx"]) expect(read(path), path).toContain("<SignupAgreement text={");
    for (const href of ["/conditions", "/confidentialite"]) {
      expect(read("components/signup-help.tsx"), href).toContain(`<Link href="${href}" asChild>`);
      expect(read("app/aide.tsx"), href).toMatch(new RegExp(`<ActionLine label=\\{[^}]+\\} href="${href}" />`));
    }
    expect(read("components/action-line.tsx")).toMatch(/<Link href=\{href\} asChild>\s*<LinkPressable accessibilityRole="link"/);
    const linkPressable = read("components/link-pressable.tsx");
    expect(linkPressable).toContain("<Pressable {...rest} style={style}>");
    expect(linkPressable).toContain("{({ pressed, hovered }: PressableWebState) => <View style={pressed ? pressedStyle : hovered ? hoveredStyle : null}>{children}</View>}");
    expect(existsSync(join(SRC, "components/link-pressable.tsx"))).toBe(true);
  });
});
