import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLOSE_MS, CLOSING, GLYPHS, OPEN_MS, OPENING, springCourse, type Track } from "../src/lib/message-menu-motion";
import { reactionIndexAt } from "../src/lib/message-thread";
import { MESSAGE_HOLD_MS, messageMenu } from "../src/theme/motion";
import { darkPalette, lightPalette } from "../src/theme/tokens";

// Le menu d'un message bouge comme celui d'Instagram (1er janvier 2027, demande du fondateur : « Fais exactement comme Instagram, pas les
// couleurs et autres mais au niveau des animations et du placement »). Les valeurs ci-dessous ont été relevées image par image sur son
// enregistrement (60 images par seconde) ; elles ne se changent pas à l'œil.

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const sheet = read("src/components/message-actions-sheet.tsx");
const screen = read("src/app/(app)/conversation.tsx");

/** La valeur d'une table à un instant, comme `interpolate` la lit. */
function at(track: Track, ms: number): number {
  const { inputRange: input, outputRange: output } = track;
  if (ms <= input[0]!) return output[0]!;
  const next = input.findIndex((value) => value >= ms);
  if (next < 0) return output.at(-1)!;
  const [from, to] = [input[next - 1]!, input[next]!];
  return output[next - 1]! + ((output[next]! - output[next - 1]!) * (ms - from)) / (to - from);
}

describe("l'ouverture, sur une seule aiguille", () => {
  it("toutes les tables vont de 0 à la fin, sans revenir en arrière, et finissent à leur place", () => {
    expect(OPEN_MS).toBe(524);
    const tracks = [OPENING.travel, OPENING.menuScale, OPENING.menuOpacity, OPENING.capsuleScale, OPENING.capsuleOpacity, ...OPENING.glyphs];
    for (const track of tracks) {
      expect(track.inputRange[0]).toBe(0);
      expect(track.inputRange.at(-1)).toBe(OPEN_MS);
      expect(track.inputRange.length).toBe(track.outputRange.length);
      for (let index = 1; index < track.inputRange.length; index++) expect(track.inputRange[index]!).toBeGreaterThan(track.inputRange[index - 1]!);
      expect(track.outputRange.at(-1)!).toBeCloseTo(1, 2);
    }
  });

  it("la bulle : plus de la moitié du chemin en 80 ms, dépasse de 1 à 2 % vers 235 ms, puis se pose", () => {
    expect(at(OPENING.travel, 0)).toBe(0);
    expect(at(OPENING.travel, 80)).toBeGreaterThan(0.5);
    expect(at(OPENING.travel, 80)).toBeLessThan(0.62);
    const most = Math.max(...OPENING.travel.outputRange);
    expect(most).toBeGreaterThan(1.01);
    expect(most).toBeLessThan(1.02);
    expect(OPENING.travel.inputRange[OPENING.travel.outputRange.indexOf(most)]!).toBeCloseTo(235, -1);
  });

  it("le menu : 37 ms après elle, presque un point, puis les échelles relevées, à deux centièmes près", () => {
    expect(at(OPENING.menuScale, 30)).toBeCloseTo(0.05, 5);
    // [instant après le départ de la bulle, échelle relevée sur l'enregistrement]
    for (const [ms, scale] of [[94, 0.464], [110, 0.615], [127, 0.739], [144, 0.851], [160, 0.92], [177, 0.971], [193, 1.002], [227, 1.029], [260, 1.028]] as const) {
      expect(Math.abs(at(OPENING.menuScale, ms) - scale), `${ms} ms`).toBeLessThan(0.025);
    }
    expect(messageMenu.menu.origin).toBe("28% 5%");
  });

  it("la capsule : 105 ms après, à demi ouverte, sans dépasser, en une centaine de millisecondes", () => {
    expect(at(OPENING.capsuleScale, 100)).toBeCloseTo(0.5, 5);
    for (const [ms, scale] of [[127, 0.635], [144, 0.76], [160, 0.867], [177, 0.932], [193, 0.968], [210, 0.985]] as const) {
      expect(Math.abs(at(OPENING.capsuleScale, ms) - scale), `${ms} ms`).toBeLessThan(0.03);
    }
    expect(Math.max(...OPENING.capsuleScale.outputRange)).toBeLessThan(1.002);
  });

  it("les émojis : l'un après l'autre, 17 ms entre deux, gonflés de près d'un tiers avant de se poser ; le « + » en dernier", () => {
    expect(OPENING.glyphs).toHaveLength(GLYPHS);
    OPENING.glyphs.forEach((track, index) => {
      const start = messageMenu.glyph.at + index * messageMenu.glyph.step;
      expect(at(track, start - 17)).toBe(0);
      expect(Math.max(...track.outputRange)).toBeGreaterThan(1.27);
      expect(Math.max(...track.outputRange)).toBeLessThanOrEqual(messageMenu.glyph.peak);
      expect(at(track, start + 120)).toBeGreaterThan(1.25);
    });
  });

  it("la course d'un ressort part de 0, arrive à 1, et attend son départ", () => {
    expect(springCourse(messageMenu.travel.spring, -5)).toBe(0);
    expect(springCourse(messageMenu.travel.spring, 0)).toBe(0);
    expect(springCourse(messageMenu.travel.spring, 2000)).toBeCloseTo(1, 6);
  });
});

describe("la fermeture : tout repart ensemble, en deux dixièmes de seconde", () => {
  it("chaque table va de 1 à 0 ; la capsule part plus doucement que la bulle, son fond s'efface avant ses émojis", () => {
    expect(CLOSE_MS).toBe(200);
    for (const track of Object.values(CLOSING)) {
      expect(track.inputRange[0]).toBe(0);
      expect(track.inputRange.at(-1)).toBe(CLOSE_MS);
      expect(track.outputRange[0]).toBe(1);
      expect(track.outputRange.at(-1)!).toBeCloseTo(0, 6);
      for (let index = 1; index < track.outputRange.length; index++) expect(track.outputRange[index]!).toBeLessThanOrEqual(track.outputRange[index - 1]!);
    }
    expect(at(CLOSING.capsule, 50)).toBeGreaterThan(at(CLOSING.stay, 50));
    expect(at(CLOSING.capsuleOpacity, 110)).toBeLessThan(0.05);
    expect(at(CLOSING.glyphOpacity, 110)).toBeGreaterThan(0.7);
  });
});

describe("sous le doigt", () => {
  it("la bulle se resserre juste avant que le menu s'ouvre, jamais pour un simple toucher, et se relâche dès que le doigt bouge", () => {
    expect(messageMenu.press.at + messageMenu.press.ms).toBe(MESSAGE_HOLD_MS);
    const squeeze = read("src/lib/press-squeeze.ts");
    expect(squeeze).toContain("if (reduceMotionNow()) return;");
    expect(squeeze).toContain("> SLOP) up();");
    for (const line of ["onTouchStart={holds ? pressed.down : undefined}", "onTouchMove={holds ? pressed.move : undefined}", "onTouchEnd={holds ? pressed.up : undefined}", "onTouchCancel={holds ? pressed.up : undefined}"]) expect(screen).toContain(line);
    // La copie part de la taille qu'avait la bulle, et la capsule s'ouvre depuis le doigt.
    expect(screen).toContain("openMenu({ touchX: event?.nativeEvent.pageX, squeezed: pressed.held() });");
    expect(screen).toContain("{ scale: lifted ? (flight?.squeeze ?? 1) : pressed.scale }");
  });
});

describe("l'écran : rien ne clignote, rien ne reste bloqué", () => {
  it("l'original s'efface quand la copie est sur lui, et ne reparaît qu'une fois la copie revenue ; l'aiguille part à l'image suivante", () => {
    expect(sheet).toMatch(/if \(!now\.reduceMotion\) cover\(\);\s*setBlurred\(true\);\s*requestAnimationFrame\(/);
    expect(screen).toContain("onCovered={() => setCovered(true)}");
    expect(screen).toContain("onLanded={() => setCovered(false)}");
    expect(screen).toContain("covered={covered && menuView?.message.id === message.id}");
    // Le portrait et la date restent, floutés : seule la bulle est soulevée.
    expect(screen).toContain("covered ? styles.covered : null]} onReply={lifted || covered ? undefined : onSwipeReply}");
  });

  it("si l'iPhone ne dit pas que la fenêtre est là, ou que le mouvement est fini, le menu s'ouvre et se ferme quand même", () => {
    expect(sheet).toContain("const fallback = setTimeout(() => start(true), SHOWN_FALLBACK_MS);");
    expect(sheet).toContain("const fallback = setTimeout(land, CLOSED_FALLBACK_MS);");
    // Ce qui est choisi se fait au retour de la bulle (sinon la conversation bougerait sous elle), et même si l'écran se ferme entre-temps.
    expect(sheet).toMatch(/const run = chosen\.current;\s*chosen\.current = null;\s*run\?\.\(\);/);
    // « Copier », tout de suite : un navigateur ne copie que pendant le toucher.
    expect(sheet).toContain('if (action !== "copy") chosen.current = () => onAction(action);');
    expect(sheet).toMatch(/return \(\) => \{\s*clearTimeout\(fallback\);\s*land\(\);\s*\};/);
  });

  it("« Réduire les animations » : tout est à sa place d'un coup, en fondu", () => {
    expect(sheet).toContain("motion.open.setValue(latest.current.reduceMotion ? OPEN_MS : 0);");
    expect(sheet).toContain("motion.calm.setValue(latest.current.reduceMotion ? 0 : 1);");
    // Le message reste dessous pendant les deux fondus : il ne clignote ni en partant ni en revenant.
    expect(sheet).toContain("if (now.reduceMotion && finished && latest.current.visible) cover();");
    expect(sheet).toContain("if (latest.current.reduceMotion) latest.current.onLanded?.();");
  });

  // Relecture du 1er janvier 2027. React Native lit un point d'origine écrit en texte sans comprendre la virgule (« 177.33px » devient
  // 33 ; processTransformOrigin, 0.86) : sur un iPhone, où le doigt tombe au tiers de point, la capsule partait hors de l'écran.
  it("aucun point d'origine calculé n'est écrit en texte", () => {
    expect(sheet).not.toMatch(/\$\{[^`]*\}px/);
    expect(sheet).toContain("Math.max(CAPSULE_HEIGHT / 2, fingerX - capsuleLeft)), \"100%\", 0];");
    expect(sheet).toContain('= ["50%", GLYPH_BOX / 2 + 0.6 * GLYPH, 0];');
    expect(sheet).toContain("origin: [anchor.lead, 0, 0] }");
    expect(messageMenu.menu.origin).toMatch(/^\d+% \d+%$/);
  });

  it("pendant l'ouverture, un toucher compte même si le doigt tremble (le menu est encore tout petit pour React Native)", () => {
    expect(sheet.match(/pressRetentionOffset=\{settled \? undefined : ANYWHERE\}/g)).toHaveLength(3);
    expect(sheet).toContain("const timer = setTimeout(() => setSettled(true), OPEN_MS + ");
  });

  it("la photo d'un partage part de la photo et y revient : sans fondu, sans saut, le plateau paraît en chemin", () => {
    for (const file of ["src/components/message-photo.tsx", "src/components/tryon-message-image.tsx"]) expect(read(file)).toContain("useContext(LiftedPhoto)");
    expect(sheet.match(/<LiftedPhoto\.Provider value=\{onPhoto\}>\{lifted\}/g)).toHaveLength(2);
    expect(sheet).toContain("(ready.current.photo || !now.previewLoads || !now.covers)");
    expect(screen).toContain("previewLoads={menuView ? sharesPhoto(menuView.message) : false}");
    expect(screen).toContain("x: x + (message.mine ? around : -around), y: y - around");
    expect(screen).toContain("styles.platterCard, { opacity: flight?.platter ?? 1 }");
    // Ses mots gardent la largeur qu'ils ont dans la conversation.
    expect(screen).toContain("{ maxWidth: bubbleWidth(windowWidth) + 2 * PLATTER }");
  });

  it("un long message part entier et revient entier, même raccourci au-dessus du menu", () => {
    expect(sheet).toContain("const whole = copy && copy.lines !== null ? (preview?.(null, flight) ?? null) : null;");
  });

  it("derrière le menu, la conversation ne bouge pas : ni le doigt, ni un message reçu", () => {
    expect(screen).toContain("const menuOpen = sheetFor !== null || covered;");
    expect(screen).toContain("scrollEnabled={!swiping && !menuOpen}");
    expect(screen).toMatch(/function scrollToEndIfStuck\(\) \{\s*if \(!stickToEnd\.current\) return;[^}]*if \(menuOpen\) \{\s*endHeld\.current = true;\s*return;/);
    expect(screen).toContain("if (!menuOpen) replyNow(message);");
  });
});

// Essai dans le simulateur du 1er janvier 2027 (fc6f9ebc).
describe("les quatre défauts vus dans le simulateur", () => {
  it("le voile vient peu à peu : une vue à part dont seule l'opacité bouge, jamais la couleur du flou, qui passait en une image", () => {
    const veil = read("modules/screen-blur/ios/ScreenBlurView.swift");
    const moving = veil.slice(veil.indexOf("UIView.animate("));
    expect(moving).toContain("self.wash.alpha = strength");
    expect(moving).not.toContain("backgroundColor");
    expect(veil).toContain("wash.alpha = 0");
    expect(veil).toContain("veil.contentView.addSubview(wash)");
  });

  it("une publication envoyée ne pâlit pas sous le doigt : sa couleur revenait d'un coup à l'ouverture du menu", () => {
    const card = read("src/components/message-post-card.tsx");
    expect(card).toContain("style={[styles.card, { width }]}");
    expect(card).not.toMatch(/withPressed|pressedStyle|PRESSED_OPACITY/);
  });

  it("la nuit, une bulle reçue soulevée se détache de l'écran flouté ; elle s'éclaircit en chemin, comme le plateau d'un partage", () => {
    const level = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index]!, 0);
    // Le fond flouté mesuré la nuit sur l'iPhone 17 Pro Max : (28, 28, 27), la couleur exacte de la bulle d'avant.
    const blurred = level("#1C1C1B");
    const contrast = (hex: string) => (level(hex) + 0.05) / (blurred + 0.05);
    expect(contrast(darkPalette.plinthe)).toBeLessThan(1.02);
    expect(contrast(darkPalette.bulleLevee)).toBeGreaterThan(1.2);
    expect(lightPalette.bulleLevee).toBe(lightPalette.plinthe);
    expect(read("src/app/(app)/conversation.tsx")).toContain("{lifted && !message.mine ? <Animated.View pointerEvents=\"none\" style={[StyleSheet.absoluteFill, styles.bubbleRaised, joined, { opacity: flight?.platter ?? 1 }]} /> : null}");
  });

  it("toucher un émoji pendant que la capsule grandit : celui qui va se poser là, pas son voisin", () => {
    const sheet = read("src/components/message-actions-sheet.tsx");
    expect(sheet).toContain("onPress: (event: GestureResponderEvent) => slideLatest.current.pickSpot(aimed(spot, event)),");
    expect(sheet).toMatch(/if \(slideLatest\.current\.settled\) return spot;[\s\S]{0,120}return spotAt\(pageX, pageY\) \?\? spot;/);
    // Le rang se lit dans la capsule à sa taille finale ; sans doigt (VoiceOver, en 0, 0), aucun rang : le bouton lui-même.
    const capsule = { left: 20, top: 300, width: 350, height: 66, padding: 18, count: 7, slop: 66 };
    expect(reactionIndexAt({ x: 20 + 18 + 4.5 * ((350 - 36) / 7), y: 333 }, capsule)).toBe(4);
    expect(reactionIndexAt({ x: 0, y: 0 }, capsule)).toBeNull();
  });
});

describe("le flou de l'écran (modules/screen-blur)", () => {
  const files = ["expo-module.config.json", "ios/ScreenBlur.podspec", "ios/ScreenBlurModule.swift", "ios/ScreenBlurView.swift"].map((file) => `modules/screen-blur/${file}`);

  it("le module de l'iPhone est complet, trouvé par Expo, et suivi par Git (.gitignore écarte certains noms)", () => {
    for (const file of files) expect(existsSync(join(root, file)), file).toBe(true);
    const ignored = (() => {
      try {
        return execFileSync("git", ["check-ignore", "--no-index", ...files], { cwd: root, encoding: "utf8" });
      } catch {
        return "";
      }
    })();
    expect(ignored).toBe("");
    expect(JSON.parse(read(files[0]!))).toEqual({ platforms: ["apple"], apple: { modules: ["ScreenBlurModule"] } });
    const native = read(files[2]!);
    expect(native).toContain('Name("ScreenBlur")');
    for (const prop of ["shown", "dark", "tint", "openMs", "closeMs"]) expect(native).toContain(`Prop("${prop}"`);
  });

  it("l'app s'en sert s'il est là ; « Réduire la transparence » ou un iPhone sans lui : le fond de l'app, sans flou", () => {
    const blur = read("src/components/screen-blur.tsx");
    expect(blur).toContain('requireOptionalNativeModule("ScreenBlur") !== null');
    expect(blur).toContain("if (Native && !reduceTransparency) {");
    expect(blur).toContain("plain: { backgroundColor: color.barre },");
    expect(read(files[3]!)).toContain("isUserInteractionEnabled = false");
  });
});
