import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Build 11, revue des champs de saisie (décision du fondateur du 14 décembre 2026, « Oui c'est validé pour le
// reste ») : chaque champ de l'app a le bon clavier et le bon remplissage automatique.
// - Un champ de recherche ne fait jamais paraître la bulle « Remplir » d'iOS : textContentType "none",
//   autoComplete "off", pas de correction automatique ni de majuscule imposée, touche « Rechercher ».
// - Un champ d'adresse e-mail garde le remplissage de l'iPhone (adresse, ou identifiant du trousseau) ; les mots de
//   passe gardent le leur (mot de passe enregistré, nouveau mot de passe proposé par l'iPhone).
// - Un lien : clavier d'adresse web, ni majuscule ni correction. Le pseudo : clavier ASCII, aucune suggestion.
// - Un seul mécanisme par écran à l'ouverture du clavier (jamais deux sauts), et rien de visible sous l'heure.
// Lecture du code (aucun rendu) : chaque <TextInput …>, chaque <AuthField …> et chaque <TextField …> de src est relu
// (charte d'homogénéité, R8, 16 décembre 2026 : components/text-field.tsx est le champ commun de toute l'app), et chaque
// <SearchField …> (nouveau look, version 6 : components/search-field.tsx, le champ de recherche commun, qui donne
// d'office les réglages d'une recherche).

const SRC = join(__dirname, "../src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

type Field = { file: string; line: number; tag: string; props: string };

/** La balise ouvrante qui commence à `start` (« <TextInput »…), sans ses commentaires, jusqu'à « > » ou « /> ». */
function openingTag(source: string, start: number): string {
  let out = "";
  let depth = 0;
  let i = start;
  while (i < source.length) {
    const c = source[i]!;
    const next = source[i + 1];
    if (c === '"' || (depth > 0 && (c === "'" || c === "`"))) {
      const end = source.indexOf(c, i + 1);
      out += source.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (c === "/" && next === "/") {
      i = source.indexOf("\n", i);
      continue;
    }
    if (c === "/" && next === "*") {
      i = source.indexOf("*/", i) + 2;
      continue;
    }
    if (c === "{") depth += 1;
    if (c === "}") depth -= 1;
    if (depth === 0 && c === "/" && next === ">") return `${out}/>`;
    if (depth === 0 && c === ">" && out.length > 1) return `${out}>`;
    out += c;
    i += 1;
  }
  throw new Error("balise non fermée");
}

/** Les réglages que le champ de recherche commun donne d'office, avant ceux de l'écran ({...input}, qui passerait devant). */
const SEARCH_FIELD_DEFAULTS = (() => {
  const source = readFileSync(join(SRC, "components/search-field.tsx"), "utf8");
  const tag = openingTag(source, source.search(/<TextInput\s/));
  const at = tag.indexOf("{...input}");
  if (at < 0) throw new Error("components/search-field.tsx : {...input} introuvable");
  return tag.slice("<TextInput".length, at);
})();

/** Les champs d'un source : les <TextInput> (sauf le champ générique qui reçoit tout de l'écran), les <AuthField>, les
 * <TextField> et les <SearchField>. */
function fieldsOf(file: string, source: string): Field[] {
  const fields: Field[] = [];
  for (const match of source.matchAll(/<(TextInput|AuthField|TextField|SearchField)(?=\s)/g)) {
    const own = openingTag(source, match.index);
    // components/text-field.tsx et components/search-field.tsx : le TextInput d'un champ commun prend ses réglages de
    // l'écran ({...input}) ; ce sont les <AuthField>, <TextField> et <SearchField> des écrans qui sont relus.
    if (match[1] === "TextInput" && own.includes("{...input}")) continue;
    // Une recherche : ce que l'écran écrit d'abord (il passe devant), puis les réglages d'office du champ commun.
    const props = match[1] === "SearchField" ? `${own.replace(/\s*\/?>$/, "")}${SEARCH_FIELD_DEFAULTS} />` : own;
    fields.push({ file, line: source.slice(0, match.index).split("\n").length, tag: match[1]!, props });
  }
  return fields;
}

const FIELDS = sourceFiles(SRC).flatMap((path) => fieldsOf(relative(SRC, path), readFileSync(path, "utf8")));

/** La valeur écrite d'une propriété (`name="valeur"`), ou null. */
function prop(field: Pick<Field, "props">, name: string): string | null {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(field.props)?.[1] ?? null;
}
const has = (field: Pick<Field, "props">, text: string) => new RegExp(`\\s${text.replace(/[{}()[\]]/g, "\\$&")}(?=\\s|/?>)`).test(field.props);
const where = (field: Field) => `${field.file}:${field.line}`;

/** Un champ de recherche : il le dit (style, libellé, longueur, testID…) ou sa touche est « Rechercher ». */
function isSearchField(field: Pick<Field, "props">): boolean {
  return /search|recherche/i.test(field.props) || prop(field, "returnKeyType") === "search";
}

/** Ce qui manque à un champ de recherche (vide : conforme). */
function searchFieldProblems(field: Pick<Field, "props">): string[] {
  const problems: string[] = [];
  if (prop(field, "textContentType") !== "none") problems.push('textContentType="none"');
  if (prop(field, "autoComplete") !== "off") problems.push('autoComplete="off"');
  if (!has(field, "autoCorrect={false}")) problems.push("autoCorrect={false}");
  if (prop(field, "autoCapitalize") !== "none") problems.push('autoCapitalize="none"');
  // QueryInput (« Que cherchez-vous ? ») reçoit sa touche de l'écran : « Rechercher » par défaut, « OK » pour les
  // mots d'une photo (décision du fondateur : jamais une recherche lancée depuis le clavier).
  if (prop(field, "returnKeyType") !== "search" && !has(field, "returnKeyType={returnKeyType}")) problems.push('returnKeyType="search"');
  return problems;
}

/** Ce qui manque à un champ d'adresse e-mail (vide : conforme). */
function emailFieldProblems(field: Pick<Field, "props">): string[] {
  const problems: string[] = [];
  const contentType = prop(field, "textContentType");
  const autoComplete = prop(field, "autoComplete");
  if (contentType !== "emailAddress" && contentType !== "username") problems.push('textContentType="emailAddress" (ou "username" pour le trousseau)');
  if (autoComplete !== "email" && autoComplete !== "username") problems.push('autoComplete="email" (ou "username")');
  if (prop(field, "autoCapitalize") !== "none") problems.push('autoCapitalize="none"');
  if (!has(field, "autoCorrect={false}")) problems.push("autoCorrect={false}");
  return problems;
}

describe("revue des champs (build 11) : la lecture trouve bien tous les champs", () => {
  it("plus de trente champs, dont les écrans de connexion et les recherches", () => {
    expect(FIELDS.length).toBeGreaterThanOrEqual(30);
    expect(FIELDS.filter((field) => field.tag === "AuthField").length).toBe(7);
    const searchFiles = new Set(FIELDS.filter(isSearchField).map((field) => field.file));
    for (const file of [
      "app/(app)/choisir-conversation.tsx",
      "app/(app)/envoyer-envie.tsx",
      // Charte d'homogénéité (16 décembre 2026, R5) : l'écran « Rechercher un profil » est la recherche du Fil ouverte
      // d'emblée ; son champ est celui de components/profile-search.tsx (plus de champ à lui).
      "app/(app)/post-item/new.tsx",
      "app/(app)/(tabs)/messages.tsx",
      "app/(app)/membres.tsx",
      "components/send-sheet.tsx",
      "components/profile-search.tsx",
      "components/recent-searches.tsx",
      "components/spot-launch-views.tsx",
      "components/wishlist-tools.tsx",
    ]) {
      expect([...searchFiles], file).toContain(file);
    }
  });

  it("aucun champ ordinaire pris pour une recherche (message, commentaire, titre, pseudo, lien, mot de passe…)", () => {
    const searches = FIELDS.filter(isSearchField).map(where);
    for (const field of FIELDS.filter((f) => /conversation\.tsx|comments-section|vault-item|edit-profile|complete-profile|link-entry|auth|sign-|mot-de-passe|wish-alert|delete-account|collection-name|moderation/.test(f.file))) {
      if (field.file.endsWith("choisir-conversation.tsx")) continue;
      expect(searches).not.toContain(where(field));
    }
  });
});

describe("revue des champs (build 11) : recherches sans « Remplir », e-mail et mots de passe avec", () => {
  it("chaque champ de recherche : textContentType « none », autoComplete « off », ni correction ni majuscule, touche « Rechercher »", () => {
    const searches = FIELDS.filter(isSearchField);
    expect(searches.length).toBeGreaterThanOrEqual(10);
    for (const field of searches) expect(searchFieldProblems(field), where(field)).toEqual([]);
    // Un écran ne change aucun de ces réglages : ceux du champ de recherche commun restent.
    const common = FIELDS.filter((field) => field.tag === "SearchField");
    expect(common).toHaveLength(8);
    for (const field of common) {
      for (const name of ["textContentType", "autoComplete", "autoCorrect", "autoCapitalize", "spellCheck", "returnKeyType", "keyboardAppearance"]) {
        expect(field.props.match(new RegExp(`\\s${name}=`, "g")), `${where(field)} ${name}`).toHaveLength(1);
      }
    }
    // La touche par défaut de QueryInput.
    expect(readFileSync(join(SRC, "components/spot-launch-views.tsx"), "utf8")).toContain('returnKeyType = "search",');
  });

  it("chaque champ au clavier e-mail garde le remplissage de l'iPhone (adresse ou identifiant), sans majuscule ni correction", () => {
    const emails = FIELDS.filter((field) => prop(field, "keyboardType") === "email-address");
    expect(emails.length).toBe(3);
    for (const field of emails) expect(emailFieldProblems(field), where(field)).toEqual([]);
  });

  it("les mots de passe gardent le leur : enregistré à la connexion, nouveau (proposé par l'iPhone) à l'inscription et au changement", () => {
    const passwords = FIELDS.filter((field) => field.tag === "AuthField" && has(field, "secure"));
    expect(passwords.length).toBe(4);
    for (const field of passwords) {
      const pair = `${prop(field, "textContentType")} ${prop(field, "autoComplete")}`;
      expect(["password current-password", "newPassword new-password"], where(field)).toContain(pair);
    }
    // Jamais « none » sur un champ d'identifiant (la bulle du trousseau doit rester).
    for (const field of FIELDS.filter((f) => f.tag === "AuthField")) expect(prop(field, "textContentType"), where(field)).not.toBe("none");
  });

  it("un lien : clavier d'adresse web, ni majuscule ni correction ; un prix : pavé décimal", () => {
    const links = FIELDS.filter((field) => prop(field, "keyboardType") === "url" || prop(field, "inputMode") === "url");
    expect(links.length).toBeGreaterThanOrEqual(3);
    for (const field of links) {
      expect(prop(field, "autoCapitalize"), where(field)).toBe("none");
      expect(has(field, "autoCorrect={false}"), where(field)).toBe(true);
    }
    const prices = FIELDS.filter((field) => prop(field, "inputMode") === "decimal");
    expect(prices.length).toBe(1);
    for (const field of prices) expect(prop(field, "keyboardType"), where(field)).toBe("decimal-pad");
  });

  it("le pseudo (inscription et « Modifier le profil ») : clavier ASCII, sans majuscule, sans suggestion (jamais l'e-mail du trousseau)", () => {
    // Le champ commun (components/text-field.tsx) porte son nom dans `label`.
    const usernames = FIELDS.filter((field) => has(field, "label={t.editProfile.username}") || has(field, "accessibilityLabel={t.editProfile.username}"));
    expect(usernames.map((field) => field.file).sort()).toEqual(["app/(app)/edit-profile.tsx", "app/complete-profile.tsx"]);
    for (const field of usernames) {
      expect(prop(field, "keyboardType"), where(field)).toBe("ascii-capable");
      expect(prop(field, "autoCapitalize"), where(field)).toBe("none");
      expect(has(field, "autoCorrect={false}"), where(field)).toBe(true);
      expect(prop(field, "textContentType"), where(field)).toBe("none");
    }
  });
});

describe("le garde-fou lui-même", () => {
  it("refuse une recherche qui laisse iOS proposer « Remplir », ou qui corrige les mots", () => {
    const bare = { props: '<TextInput style={styles.searchInput} autoCapitalize="none" returnKeyType="search" />' };
    expect(isSearchField(bare)).toBe(true);
    expect(searchFieldProblems(bare)).toEqual(['textContentType="none"', 'autoComplete="off"', "autoCorrect={false}"]);
    const named = { props: '<TextInput accessibilityLabel={t.x.label} returnKeyType="search" textContentType="username" />' };
    expect(isSearchField(named)).toBe(true);
    expect(searchFieldProblems(named)).toContain('textContentType="none"');
  });

  it("accepte une recherche conforme, et ne prend pas un message pour une recherche", () => {
    const ok = {
      props: '<TextInput style={styles.searchInput} autoCapitalize="none" autoCorrect={false} textContentType="none" autoComplete="off" returnKeyType="search" />',
    };
    expect(searchFieldProblems(ok)).toEqual([]);
    expect(isSearchField({ props: "<TextInput style={styles.input} value={draft} multiline />" })).toBe(false);
  });

  it("refuse un champ e-mail sans remplissage, et accepte l'identifiant du trousseau", () => {
    expect(emailFieldProblems({ props: '<AuthField keyboardType="email-address" textContentType="none" autoComplete="off" autoCapitalize="none" autoCorrect={false} />' })).toHaveLength(2);
    expect(emailFieldProblems({ props: '<AuthField keyboardType="email-address" textContentType="username" autoComplete="username" autoCapitalize="none" autoCorrect={false} />' })).toEqual([]);
  });

  it("relit une balise sans s'arrêter sur « => », une chaîne ou un commentaire", () => {
    const source = `<TextInput\n  onChangeText={(text) => {\n    // n'importe quoi : <b> "x"\n    setText(text);\n  }}\n  placeholder="a > b"\n  // « Remplir » : jamais\n  returnKeyType="search"\n/>\n<View />`;
    const [field] = fieldsOf("x.tsx", source);
    expect(field!.props.endsWith('returnKeyType="search"\n/>')).toBe(true);
    expect(field!.props).not.toContain("jamais");
  });
});

describe("revue des champs (build 11) : un seul mouvement à l'ouverture du clavier, rien sous l'heure", () => {
  const files = sourceFiles(SRC).map((path) => ({ file: relative(SRC, path), source: readFileSync(path, "utf8") }));

  it("refusé : une liste qui s'ajuste au clavier à l'intérieur d'un KeyboardAvoidingView (deux mécanismes, deux sauts)", () => {
    for (const { file, source } of files) {
      for (const match of source.matchAll(/<KeyboardAvoidingView[\s\S]*?<\/KeyboardAvoidingView>/g)) {
        expect(match[0], file).not.toContain("automaticallyAdjustKeyboardInsets");
      }
    }
  });

  it("refusé : sur iPhone, une descente vers le bouton seulement une fois le clavier arrivé (« keyboardDidShow » seul) ; elle part avec lui", () => {
    for (const { file, source } of files) {
      expect(source, file).not.toMatch(/Keyboard\.addListener\("keyboardDidShow",[^;]*scrollToEnd/);
    }
    const result = readFileSync(join(SRC, "app/(app)/spot/result.tsx"), "utf8");
    expect(result).toContain('const event = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";');
    expect(result).toContain("Keyboard.addListener(event, () => scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() }));");
    const question = readFileSync(join(SRC, "lib/use-spot-question.ts"), "utf8");
    expect(question).toContain('Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => {');
  });

  it("un champ bas dans sa page remonte au-dessus du clavier (Réglages : « Supprimer mon compte » ; le choix d'une conversation)", () => {
    const settings = readFileSync(join(SRC, "app/(app)/settings.tsx"), "utf8");
    const scroll = openingTag(settings, settings.search(/<ScrollView\s/));
    expect(scroll).toContain('keyboardShouldPersistTaps="handled"');
    expect(scroll).toContain("automaticallyAdjustKeyboardInsets");
    // Charte d'homogénéité (R5, R24, 16 décembre 2026) : le choix d'une conversation garde ce réglage ; le champ monte
    // en plus en haut de l'écran pendant la recherche, et glisser la liste range le clavier.
    const choose = readFileSync(join(SRC, "app/(app)/choisir-conversation.tsx"), "utf8");
    const chooseScroll = openingTag(choose, choose.search(/<ScrollView\s/));
    expect(chooseScroll).toContain('keyboardShouldPersistTaps="handled"');
    expect(chooseScroll).toContain("automaticallyAdjustKeyboardInsets");
    expect(chooseScroll).toContain('keyboardDismissMode="on-drag"');
  });

  it("rien sous l'heure : un fond plein à la hauteur de la barre d'état pendant que l'accueil glisse, un voile au-dessus de la feuille d'alerte", () => {
    const mode = readFileSync(join(SRC, "components/history-search-mode.tsx"), "utf8");
    expect(mode).toContain('<View pointerEvents="none" style={[styles.statusBarBackdrop, { height: insets.top }]} />');
    expect(mode).toContain('statusBarBackdrop: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: color.porcelaine },');
    // Sous le reste de la recherche (la liste passe encore sous l'en-tête de verre).
    expect(mode.indexOf("styles.statusBarBackdrop")).toBeLessThan(mode.indexOf("<Animated.FlatList"));
    const sheet = readFileSync(join(SRC, "components/wish-alert-sheet.tsx"), "utf8");
    // Build 11 (troisième vague, 15 décembre 2026) : toutes les feuilles passent par la feuille partagée
    // (components/sheet.tsx), qui s'arrête sous la barre d'état (le voile, en fondu, la couvre).
    expect(sheet).toMatch(/avoidKeyboard\s+style=\{styles\.sheet\}/);
    expect(sheet).toMatch(/flexShrink: 1,\s+justifyContent: "flex-end",\s+overflow: "hidden",/);
    const shared = readFileSync(join(SRC, "components/sheet.tsx"), "utf8");
    // Retour du build 14 : un seul cadre, avec la place du clavier en bas (0 sans lui).
    expect(shared).toContain('<View style={[styles.dock, { paddingTop: insets.top, paddingBottom: keyboardSpace }]} pointerEvents="box-none">');
    expect(shared).toContain("<Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}>");
    expect(shared).toContain("backdrop: { backgroundColor: color.voile },");
  });
});
