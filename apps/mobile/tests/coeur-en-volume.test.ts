import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { heartGlow, heartLift, heartScale } from "../src/lib/gesture-curves";
import { likeHeart } from "../src/theme/motion";

// Essai du build 16 (1er janvier 2027 : « essayer de faire un cœur plus sympa, une animation pour le cœur, pas juste un cœur en 2D
// qui pope comme ça »).
const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, "src", path), "utf8");
const burst = read("components/heart-burst.tsx");
const card = read("components/post-card.tsx");
const icons = read("components/living-icons.tsx");

describe("deux appuis : un cœur en volume, sous le doigt (components/heart-burst.tsx)", () => {
  it("il naît petit, bat deux fois, puis s'envole et disparaît", () => {
    expect(heartScale(0)).toBeCloseTo(likeHeart.from, 5);
    expect(heartGlow(0)).toBe(0);
    expect(heartGlow(300)).toBe(1);
    expect(heartGlow(likeHeart.lasts)).toBe(0);
    for (const { at, by } of likeHeart.beats) expect(heartScale(at + likeHeart.beat / 2) - heartScale(at + likeHeart.beat)).toBeGreaterThan(by / 2);
    expect(Math.abs(heartLift(500))).toBe(0);
    expect(heartLift(likeHeart.lasts)).toBeCloseTo(-likeHeart.rise, 5);
    // Jamais démesuré : il ne couvre pas la photo.
    for (let ms = 0; ms <= likeHeart.lasts; ms += 10) expect(heartScale(ms)).toBeLessThan(1.2);
  });

  it("30 images jouées une seule fois, légères ; une image fixe sous « Réduire les animations »", () => {
    const film = readFileSync(join(root, "assets/coeur/coeur.webp"));
    const anim = film.indexOf("ANIM");
    expect(anim).toBeGreaterThan(0);
    expect(film.readUInt16LE(anim + 12)).toBe(1);
    expect(film.toString("latin1").split("ANMF").length - 1).toBe(30);
    expect(film.byteLength).toBeLessThan(260_000);
    expect(statSync(join(root, "assets/coeur/coeur-fixe.webp")).size).toBeLessThan(20_000);
    expect(burst).toContain("source={reduceMotion ? STILL : TURNING}");
    expect(burst).toContain("? { opacity: clock }");
  });

  it("à l'endroit touché, entier sur la photo ; il ne prend jamais le doigt et VoiceOver ne le lit pas", () => {
    expect(burst).toContain("Math.min(length - MARGIN, Math.max(MARGIN, at))");
    expect(burst).toMatch(/pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"/);
    expect(card).toContain("function handleMediaPress(event?: GestureResponderEvent) {");
    expect(card).toContain("heartBurst.play(event);");
    expect(card).toContain("{heartBurst.layer}");
  });

  it("le cœur du bouton se remplit de bronze comme le signet, puis bat ; l'autre publication de la même case ne joue rien", () => {
    expect(card).toMatch(/<Pop key=\{post\.id\} active=\{reacted\} delay=\{keepFill\.fill\}>\s+<LikeIcon liked=\{reacted\} size=\{HEART_ICON\} tint=\{color\.encre\}/);
    expect(icons).toContain("<FillingIcon icon={HeartIcon} water={IN_HEART} on={liked}");
    expect(icons).toContain("<FillingIcon icon={BookmarkIcon} water={IN_BOOKMARK} on={kept}");
  });
});
