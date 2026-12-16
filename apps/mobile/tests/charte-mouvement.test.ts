import { describe, expect, it } from "vitest";
import { appSources, fakeSource, lineOf, type Source } from "./charte-sources";
import { PILL_GLIDE_FADE_MS } from "../src/lib/tab-bar-motion";

// Garde de la charte d'homogénéité, règle R13 (« Réduire les animations ») et grammaire du mouvement (analyse
// « mouvement » du 16 décembre 2026 ; décision du fondateur du même jour : « une application homogène, élégante… Je ne
// veux que tu rates aucun endroit »). Tout ce qui bouge prend ses valeurs dans un vocabulaire nommé (theme/motion.ts ;
// les valeurs propres à la barre du bas, lib/tab-bar-motion.ts ; les valeurs validées sur l'iPhone, gardées telles
// quelles et tenues par tests/reglages-valides.test.ts) : aucune durée écrite en chiffres dans un appel, aucun ressort
// réglé à la main, et chaque ressort ou mise en page animée sait que « Réduire les animations » existe. Le réglage
// n'est lu qu'à un seul endroit (lib/use-reduce-motion.ts). Commentaires exclus. Les valeurs elles-mêmes sont tenues
// par tests/mouvement-commun.test.ts.

/** Le texte entre les parenthèses d'un appel qui commence à `open` (la parenthèse ouvrante), parenthèses imbriquées
 * comprises. */
function callArguments(code: string, open: number): string {
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === "(") depth += 1;
    else if (code[i] === ")") {
      depth -= 1;
      if (depth === 0) return code.slice(open + 1, i);
    }
  }
  return code.slice(open + 1);
}

/** Les appels `name(…)` d'un source : leur ligne et leurs arguments. */
function calls(source: Source, name: RegExp): { line: number; args: string }[] {
  return [...source.code.matchAll(new RegExp(`${name.source}\\(`, "g"))].map((match) => ({
    line: lineOf(source.code, match.index),
    args: callArguments(source.code, match.index + match[0].length - 1),
  }));
}

/** Les durées et délais d'animation écrits en chiffres (« duration: 120 », « Animated.delay(300) »,
 * « LayoutAnimation.create(250, … ) », « animationDuration: 200 »). */
function literalTimings(source: Source): string[] {
  const found: string[] = [];
  for (const { line, args } of calls(source, /Animated\.(?:timing|decay)/)) {
    if (/\b(?:duration|delay)\s*:\s*\d/.test(args)) found.push(`${source.name}:${line} Animated.timing`);
  }
  for (const { line, args } of calls(source, /Animated\.delay/)) if (/^\s*\d/.test(args)) found.push(`${source.name}:${line} Animated.delay`);
  for (const { line, args } of calls(source, /LayoutAnimation\.create/)) if (/^\s*\d/.test(args)) found.push(`${source.name}:${line} LayoutAnimation.create`);
  for (const { line, args } of calls(source, /LayoutAnimation\.configureNext/)) {
    if (/\bduration\s*:\s*\d/.test(args)) found.push(`${source.name}:${line} LayoutAnimation.configureNext`);
  }
  for (const match of source.code.matchAll(/\banimationDuration\s*:\s*\d/g)) found.push(`${source.name}:${lineOf(source.code, match.index)} animationDuration`);
  return found;
}

/** Les ressorts réglés à la main : sans jeu nommé (`...spring.pop`, `...SHEET_SPRING`), ou avec ses propres chiffres. */
function handTunedSprings(source: Source): string[] {
  return calls(source, /Animated\.spring/)
    .filter(({ args }) => !/\.\.\.[\w.]+/.test(args) || /\b(?:friction|tension|bounciness|speed|stiffness|damping|mass)\s*:/.test(args))
    .map(({ line }) => `${source.name}:${line}`);
}

/** Les fichiers qui lancent un ressort ou une mise en page animée sans jamais lire « Réduire les animations ». La mise
 * en page qui suit le clavier (sa durée et sa courbe, données par iOS) n'est pas un mouvement de l'app. */
function springsWithoutReduceMotion(source: Source): string[] {
  const moves = calls(source, /Animated\.spring/).length + calls(source, /LayoutAnimation\.configureNext/).filter(({ args }) => !args.includes("LayoutAnimation.Types.keyboard")).length;
  if (moves === 0) return [];
  return /\buseReduceMotion\(|\breduceMotionNow\(/.test(source.code) ? [] : [source.name];
}

const HOOK = "lib/use-reduce-motion.ts";

/** Une autre lecture du réglage que le crochet commun (le téléphone, ou le navigateur). */
function strayReduceMotionReads(source: Source): string[] {
  if (source.name === HOOK) return [];
  return [...source.code.matchAll(/isReduceMotionEnabled|reduceMotionChanged|prefers-reduced-motion|useReducedMotion\b/g)].map(
    (match) => `${source.name}:${lineOf(source.code, match.index)} « ${match[0]} »`
  );
}

describe("R13 : une seule grammaire du mouvement, partout", () => {
  it("aucune durée ni aucun délai d'animation écrits en chiffres dans un appel : un nom du vocabulaire", () => {
    expect(appSources().flatMap(literalTimings)).toEqual([]);
    // La barre du bas garde ses valeurs (croquis 3 et 8) ; son fondu pendant la goutte a maintenant un nom.
    expect(PILL_GLIDE_FADE_MS).toBe(120);
  });

  it("aucun ressort réglé à la main : chacun vient d'un jeu nommé (spring.*, ou une valeur validée gardée telle quelle)", () => {
    expect(appSources().flatMap(handTunedSprings)).toEqual([]);
  });

  it("chaque ressort, chaque mise en page animée, lit « Réduire les animations » (un fondu à la place)", () => {
    expect(appSources().flatMap(springsWithoutReduceMotion)).toEqual([]);
  });

  it("« Réduire les animations » n'est lu qu'à un seul endroit (lib/use-reduce-motion.ts), suivi en direct", () => {
    const hook = appSources().find((source) => source.name === HOOK)!;
    expect(hook.code).toContain('AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);');
    expect(appSources().flatMap(strayReduceMotionReads)).toEqual([]);
  });

  it("le garde-fou refuse une durée en chiffres, un ressort à la main, un ressort sans le réglage, une autre lecture", () => {
    const bad = fakeSource(
      "components/essai.tsx",
      [
        "Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver }).start();",
        "Animated.sequence([Animated.delay(300), fade]);",
        "LayoutAnimation.configureNext(LayoutAnimation.create(250, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));",
        "<Stack.Screen options={{ animation: \"fade\", animationDuration: 150 }} />",
        "Animated.spring(scale, { toValue: 1, friction: 4, useNativeDriver: true }).start();",
        "AccessibilityInfo.isReduceMotionEnabled().then(setStill);",
      ].join("\n")
    );
    expect(literalTimings(bad).map((finding) => finding.split(" ")[0])).toEqual(["components/essai.tsx:1", "components/essai.tsx:2", "components/essai.tsx:3", "components/essai.tsx:4"]);
    expect(handTunedSprings(bad)).toEqual(["components/essai.tsx:5"]);
    expect(springsWithoutReduceMotion(bad)).toEqual(["components/essai.tsx"]);
    expect(strayReduceMotionReads(bad)).toHaveLength(1);
  });

  it("permis : les noms du vocabulaire, un ressort nommé avec le réglage, la mise en page qui suit le clavier, un commentaire", () => {
    const fine = fakeSource(
      "components/essai.tsx",
      [
        "// Avant : duration: 200 et Animated.spring(scale, { friction: 4 }) ; isReduceMotionEnabled lu ici.",
        "const reduceMotion = useReduceMotion();",
        "Animated.timing(opacity, { toValue: 1, duration: duration.quick, easing: easing.standard, useNativeDriver }).start();",
        "Animated.spring(scale, { toValue: 1, ...spring.pop, useNativeDriver }).start();",
        "LayoutAnimation.configureNext(reduceMotion ? FADE_LAYOUT : SEARCH_LAYOUT);",
      ].join("\n")
    );
    expect(literalTimings(fine)).toEqual([]);
    expect(handTunedSprings(fine)).toEqual([]);
    expect(springsWithoutReduceMotion(fine)).toEqual([]);
    expect(strayReduceMotionReads(fine)).toEqual([]);
    const keyboard = fakeSource("app/essai.tsx", "LayoutAnimation.configureNext({ duration: event.duration, update: { type: LayoutAnimation.Types.keyboard } });");
    expect(springsWithoutReduceMotion(keyboard)).toEqual([]);
    expect(literalTimings(keyboard)).toEqual([]);
  });
});
