import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

// Lecture du code de l'app pour les gardes de la charte d'homogénéité (tests/charte-*.test.ts ; décision du fondateur
// du 16 décembre 2026 : « une application homogène, élégante… Je ne veux que tu rates aucun endroit »). Aucun rendu :
// chaque garde relit TOUT src, pour qu'un ancien motif (feuille qui monte avec son voile, alerte faite main, verre
// hors de la messagerie, couleur en dur, champ ou bouton dessinés à la main, taille de texte hors des jetons, icône
// sans nom) ne puisse pas revenir sans qu'un test échoue. Ce fichier n'est pas un test : les outils communs.

export const SRC = join(__dirname, "../src");

/** Un source de l'app : son chemin depuis src (« components/sheet.tsx »), son texte, et son code sans commentaires. */
export interface Source {
  name: string;
  text: string;
  /** Le texte, commentaires remplacés par des espaces (mêmes positions, mêmes lignes). */
  code: string;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Les écrans d'essai de développement (jamais rendus dans un build publié : tests/no-hardcoded-text.test.ts vérifie
 * leur garde `__DEV__`) ne sont pas l'app que voient les membres. */
export const DEV_SCREENS = "app/(app)/dev/";

let cache: Source[] | null = null;

/** Tous les sources de l'app (.ts et .tsx), écrans d'essai de développement exclus. */
export function appSources(): Source[] {
  cache ??= sourceFiles(SRC)
    .map((path) => {
      const text = readFileSync(path, "utf8");
      return { name: relative(SRC, path), text, code: withoutComments(text) };
    })
    .filter((source) => !source.name.startsWith(DEV_SCREENS));
  return cache;
}

/** Fabrique un source à partir d'un texte (les essais des gardes : « refusé », « permis »). */
export function fakeSource(name: string, text: string): Source {
  return { name, text, code: withoutComments(text) };
}

/** Le texte sans ses commentaires (// …, /* … *\/, {/* … *\/}), remplacés par des espaces : les positions et les lignes
 * restent celles du fichier. Les chaînes ("…", '…', `…${…}…`) sont lues comme telles : « https:// » n'est pas un
 * commentaire. Une chaîne simple ou double s'arrête au bout de la ligne (une apostrophe dans un texte JSX ne mange pas
 * la suite du fichier). */
export function withoutComments(text: string): string {
  const out = text.split("");
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k += 1) if (out[k] !== "\n") out[k] = " ";
  };
  // La pile des contextes : le code, ou un gabarit `…` (dont les ${…} rouvrent du code, avec leur profondeur d'accolades).
  const stack: { kind: "code" | "template"; braces: number }[] = [{ kind: "code", braces: 0 }];
  let i = 0;
  while (i < text.length) {
    const top = stack[stack.length - 1]!;
    const c = text[i]!;
    const next = text[i + 1];
    if (top.kind === "template") {
      if (c === "\\") i += 2;
      else if (c === "`") {
        stack.pop();
        i += 1;
      } else if (c === "$" && next === "{") {
        stack.push({ kind: "code", braces: 0 });
        i += 2;
      } else i += 1;
      continue;
    }
    if (c === "/" && next === "/") {
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? text.length : end;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      i = j + 1;
      continue;
    }
    if (c === "`") {
      stack.push({ kind: "template", braces: 0 });
      i += 1;
      continue;
    }
    if (c === "{") top.braces += 1;
    if (c === "}") {
      if (top.braces === 0 && stack.length > 1) {
        // La fin d'un ${…} : retour dans le gabarit.
        stack.pop();
        i += 1;
        continue;
      }
      top.braces -= 1;
    }
    i += 1;
  }
  return out.join("");
}

/** La ligne (à partir de 1) d'une position. */
export function lineOf(code: string, index: number): number {
  return code.slice(0, index).split("\n").length;
}

/** La balise ouvrante qui commence à `start` (« <Pressable »…) jusqu'à « > » ou « /> », accolades et chaînes comprises. */
export function openingTag(code: string, start: number): string {
  let depth = 0;
  let i = start + 1;
  while (i < code.length) {
    const c = code[i]!;
    if (c === '"' || c === "'" || c === "`") {
      // Une valeur écrite (placeholder="a > b") ou une chaîne dans une expression.
      let j = i + 1;
      while (j < code.length && code[j] !== c) j += code[j] === "\\" ? 2 : 1;
      i = j + 1;
      continue;
    }
    if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (depth === 0 && c === "/" && code[i + 1] === ">") return code.slice(start, i + 2);
    else if (depth === 0 && c === ">") return code.slice(start, i + 1);
    i += 1;
  }
  return code.slice(start);
}

/** L'élément entier qui commence à `start` (balise ouvrante, enfants, balise fermante), éléments du même nom imbriqués
 * compris. */
export function element(code: string, start: number, tag: string): string {
  const open = openingTag(code, start);
  if (open.endsWith("/>")) return open;
  const pattern = new RegExp(`<${tag}\\b|</${tag}>`, "g");
  pattern.lastIndex = start + open.length;
  let depth = 1;
  for (let match = pattern.exec(code); match; match = pattern.exec(code)) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) return code.slice(start, match.index + match[0].length);
    } else if (!openingTag(code, match.index).endsWith("/>")) depth += 1;
  }
  return code.slice(start);
}

/** Les éléments `<Tag …>` d'un code : leur position, leur ligne, leur balise ouvrante, leur contenu. Un type
 * (« useRef<TextInput>(null) ») n'est pas un élément : collé à un nom, le « < » ouvre un type, pas du JSX. */
export function elements(code: string, tag: string): { index: number; line: number; open: string; children: string }[] {
  return [...code.matchAll(new RegExp(`(?<![\\w.)\\]])<${tag}(?=[\\s/>])`, "g"))].map((match) => {
    const open = openingTag(code, match.index);
    const whole = element(code, match.index, tag);
    const children = whole.slice(open.length, whole.length - (whole.endsWith(`</${tag}>`) ? tag.length + 3 : 0));
    return { index: match.index, line: lineOf(code, match.index), open, children };
  });
}

/** Le bloc entre accolades qui commence à `start` (« { … } »), accolades imbriquées comprises. */
function braces(code: string, start: number): string {
  let depth = 0;
  for (let i = start; i < code.length; i += 1) {
    if (code[i] === "{") depth += 1;
    else if (code[i] === "}") {
      depth -= 1;
      if (depth === 0) return code.slice(start, i + 1);
    }
  }
  return code.slice(start);
}

/** Les styles d'un fichier, par nom complet (« styles.cta » → « { marginTop: space.lg } ») : chaque
 * `const x = themedStyles(() => ({ … }))` ou `StyleSheet.create({ … })`, ses clés du premier niveau. */
export function styleDefinitions(code: string): Map<string, string> {
  const definitions = new Map<string, string>();
  for (const match of code.matchAll(/const (\w+) = (?:themedStyles\(\s*\(\)\s*=>\s*\(|StyleSheet\.create\(\s*)\{/g)) {
    const objectStart = match.index + match[0].length - 1;
    const body = braces(code, objectStart);
    let depth = 0;
    for (let i = 0; i < body.length; i += 1) {
      const c = body[i]!;
      if (c === "{") {
        if (depth === 1) {
          const key = /(\w+)\s*:\s*$/.exec(body.slice(Math.max(0, i - 80), i))?.[1];
          const value = braces(body, i);
          if (key) definitions.set(`${match[1]}.${key}`, value);
          i += value.length - 1;
          continue;
        }
        depth += 1;
      } else if (c === "}") depth -= 1;
    }
  }
  return definitions;
}

/** Les styles nommés dans une balise (« styles.cta », « sheetStyles.row »), sans doublon. */
export function styleNames(open: string): string[] {
  return [...new Set([...open.matchAll(/\b(\w*[sS]tyles)\.(\w+)/g)].map((match) => `${match[1]}.${match[2]}`))];
}
