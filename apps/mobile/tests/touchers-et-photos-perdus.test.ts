import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { piecePhotoFrame, piecePhotoPlace } from "../src/lib/piece-photo";
import { appSources } from "./charte-sources";

// Rapport du simulateur sur 5780d0f (27 décembre 2026), page d'une envie, deux défauts anciens :
// 1. clavier ouvert dans « Nouvelle collection » ou « Alerte pour cette pièce », le premier toucher (« Créer »,
//    « Enregistrer », « −10 % ») ne faisait que fermer le clavier ;
// 2. iPhone 17e : la grande photo restait vide, « vue apparaître puis disparaître ».

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const reactNative = (path: string) => readFileSync(join(__dirname, "../../../node_modules/react-native", path), "utf8");

// ---------------------------------------------------------------- 1. le premier toucher

const LISTS = new Set(["ScrollView", "FlatList", "SectionList", "Animated.ScrollView", "Animated.FlatList"]);

type File = { name: string; code: string };

/** Les listes qui portent un champ de texte, jusque dans les feuilles posées en elles, sans laisser passer le premier
 * toucher clavier ouvert. Suit les composants (de fichier en fichier, par leur nom) et les variables citées dans la liste. */
function listsLosingFirstTap(files: File[]): string[] {
  const parsed = files.map(({ name, code }) => ({ name, source: ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) }));
  const usedIn = (node: ts.Node) => {
    const names = new Set<string>();
    const visit = (child: ts.Node) => {
      if (ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) names.add(child.tagName.getText());
      if (ts.isIdentifier(child) && /^(use|render)[A-Z]/.test(child.text)) names.add(child.text);
      ts.forEachChild(child, visit);
    };
    visit(node);
    return names;
  };
  const components = new Map<string, Set<string>>();
  const define = (name: string, node: ts.Node) => components.set(name, new Set([...(components.get(name) ?? []), ...usedIn(node)]));
  for (const { source } of parsed) {
    for (const statement of source.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name) define(statement.name.text, statement);
      if (ts.isVariableStatement(statement)) for (const one of statement.declarationList.declarations) if (one.initializer) define(one.name.getText(), one.initializer);
    }
  }
  const withField = new Set(["TextInput"]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [name, uses] of components) {
      if (!withField.has(name) && [...uses].some((used) => withField.has(used))) {
        withField.add(name);
        grew = true;
      }
    }
  }
  const found: string[] = [];
  for (const { name, source } of parsed) {
    /** Les variables et fonctions locales du fichier, par leur nom. */
    const locals = new Map<string, ts.Node[]>();
    const note = (node: ts.Node) => {
      const body = ts.isVariableDeclaration(node) ? node.initializer : ts.isFunctionDeclaration(node) && node.parent !== source ? node.body : undefined;
      const known = body ? (node as ts.VariableDeclaration | ts.FunctionDeclaration).name?.getText() : undefined;
      if (known && body) locals.set(known, [...(locals.get(known) ?? []), body]);
      ts.forEachChild(node, note);
    };
    note(source);
    /** Tout ce que la liste monte, par les variables locales qu'elle cite aussi (« renderItem », « header »). */
    const mountedBy = (list: ts.Node) => {
      const inside = usedIn(list);
      const seen = new Set<string>();
      const follow = (node: ts.Node) => {
        if (ts.isIdentifier(node) && !seen.has(node.text)) {
          seen.add(node.text);
          for (const body of locals.get(node.text) ?? []) {
            for (const used of usedIn(body)) inside.add(used);
            follow(body);
          }
        }
        ts.forEachChild(node, follow);
      };
      follow(list);
      return inside;
    };
    const visit = (node: ts.Node) => {
      const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
      if (opening && LISTS.has(opening.tagName.getText())) {
        const persists = opening.attributes.properties.some((one) => one.name?.getText() === "keyboardShouldPersistTaps");
        if (!persists && [...mountedBy(node)].some((used) => withField.has(used))) found.push(`${name}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

describe("clavier ouvert, le premier toucher compte, même dans une feuille posée dans une page qui défile", () => {
  it("la raison, dans React Native : une liste prend le premier toucher de tout ce qu'elle porte, si on ne lui dit rien", () => {
    const list = reactNative("Libraries/Components/ScrollView/ScrollView.js");
    const capture = list.slice(list.indexOf("_handleStartShouldSetResponderCapture:"), list.indexOf("_keyboardIsDismissible:"));
    expect(capture).toContain("keyboardNeverPersistTaps");
    expect(capture).toContain("return true;");
  });

  it("aucune liste de l'app ne le perd", () => {
    const files = appSources()
      .filter(({ name }) => name.endsWith(".tsx") && !name.endsWith(".web.tsx"))
      .map(({ name }) => ({ name, code: read(name) }));
    expect(files.length).toBeGreaterThan(150);
    expect(listsLosingFirstTap(files)).toEqual([]);
    expect(read("app/(app)/envie.tsx")).toContain('<ScrollView {...scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}');
    expect(read("app/(app)/enregistrements.tsx")).toContain('<ScrollView {...scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.grow} refreshControl');
  });

  it("le garde-fou voit la faute, à travers un autre fichier et une variable ; il laisse la page qui le dit, et celle sans champ", () => {
    const sheet = { name: "sheet.tsx", code: "export function NameSheet() { return <Modal><TextInput /></Modal>; }\nexport function Outer() { return <NameSheet />; }" };
    const page = (attributes: string, child = "<Outer />") => ({ name: "page.tsx", code: `export function Page() {\n  const sheets = ${child};\n  return <ScrollView${attributes}>{sheets}</ScrollView>;\n}` });
    expect(listsLosingFirstTap([sheet, page("")])).toEqual(["page.tsx:3"]);
    expect(listsLosingFirstTap([sheet, page(' keyboardShouldPersistTaps="handled"')])).toEqual([]);
    expect(listsLosingFirstTap([sheet, page("", "<Text />")])).toEqual([]);
  });
});

// ---------------------------------------------------------------- 2. la grande photo

describe("la grande photo d'une fiche ne disparaît plus", () => {
  it("la raison, dans React Native : une vue dont la taille change reprend l'opacité connue de React, pas celle de son fondu", () => {
    const view = reactNative("React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm");
    expect(view.slice(view.indexOf("- (void)invalidateLayer"))).toContain("self.layer.opacity = (float)_props->opacity;");
  });

  it("aucune mise en page animée autour d'une photo : seulement les recherches qui s'ouvrent, et le clavier d'une conversation", () => {
    const animated = appSources().filter(({ code }) => /\bLayoutAnimation\.configureNext\(/.test(code)).map(({ name }) => name).sort();
    expect(animated).toEqual([
      "app/(app)/(tabs)/messages.tsx",
      "app/(app)/choisir-conversation.tsx",
      "app/(app)/conversation.tsx",
      "app/(app)/envoyer-envie.tsx",
      "app/(app)/membres.tsx",
      "components/profile-search.tsx",
      "components/wishlist-tools.tsx",
    ]);
  });

  it("photo en 3:4 : sa place change sur le 17e, pas sur le SE (d'où le défaut, sur le 17e seul) ; la hauteur rendue par une photo en largeur se referme sous elle", () => {
    const [e17, se] = [piecePhotoPlace(390, 844), piecePhotoPlace(375, 667)];
    const portrait = { width: 900, height: 1200 };
    expect(piecePhotoFrame(portrait, e17, false)).not.toEqual(e17.frame);
    expect(piecePhotoFrame(portrait, se, false)).toEqual(se.frame);
    expect(e17.frame.height - piecePhotoFrame({ width: 1200, height: 900 }, e17, false).height).toBeGreaterThan(100);
    const frame = read("components/product-frame.tsx");
    expect(frame).toContain("const given = frame.height - piecePhotoFrame(next, place, honest).height;");
    expect(frame).toContain('if (given > 0 && !reduceMotion && Platform.OS !== "web") setRoom(');
    // Le vide vient APRÈS la photo, dont le cadre, lui, est posé d'un coup ; une hauteur n'est jamais pilotée par le téléphone.
    // Retour du fondateur sur le build 15 (29 décembre 2026 : « elle va à gauche ») : plus étroite que la page, elle est au milieu,
    // comme sa place pendant le chargement, sur la fiche d'une envie et sur celle d'un achat.
    expect(frame.indexOf("style={[frame, styles.middle]} onZoomStateChange")).toBeGreaterThan(-1);
    expect(frame).toContain('middle: { alignSelf: "center" },');
    expect(read("app/(app)/envie.tsx")).toContain('skeletonImage: { borderRadius: radius.photo, alignSelf: "center" },');
    expect(read("app/(app)/vault-item/[id].tsx")).toContain('image: { borderRadius: radius.photo, borderCurve: "continuous", alignSelf: "center" },');
    expect(frame.indexOf("<ClosingRoom key")).toBeGreaterThan(frame.indexOf("style={[frame, styles.middle]} onZoomStateChange"));
    const closing = frame.slice(frame.indexOf("function ClosingRoom("));
    expect(closing).toContain("useState(() => new Animated.Value(height))");
    expect(closing).toContain("toValue: 0, duration: duration.standard, easing: easing.standard, useNativeDriver: false");
    expect(closing).toContain('pointerEvents="none"');
  });

  it("le fondu fini, sa valeur est redite au téléphone : la photo reste visible quoi qu'il arrive à cet instant", () => {
    const image = read("components/spot-image.tsx");
    const appear = image.slice(image.indexOf("function Appear("), image.indexOf("function naturalSize("));
    expect(appear).toMatch(/play\.start\(\(\{ finished \}\) => \{\s*if \(finished\) opacity\.setValue\(1\);\s*\}\);/);
    expect(appear).toContain("return () => play.stop();");
  });
});
