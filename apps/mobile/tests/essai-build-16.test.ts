import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCapsuleRoom } from "../src/lib/capsule-room";
import { EXAMPLE_IMAGE, EXAMPLE_PIECE } from "../src/lib/example-guide";
import { createKnownVaultTotalStore, KNOWN_VAULT_TOTAL_KEY } from "../src/lib/known-vault-total";
import { BADGE, badgeScaleFor } from "../src/lib/trace-light";

// Essai du build 16 au simulateur (iPhone SE et 17 Pro Max, 30 décembre 2026) : une remarque, une correction, un test.
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

function memory(start: Record<string, string> = {}) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    getItem: async (key: string) => kept.get(key) ?? null,
    setItem: async (key: string, value: string) => void kept.set(key, value),
    removeItem: async (key: string) => void kept.delete(key),
  };
}

describe("1 · hors ligne, le Profil affichait « 0 Achats » au lieu de 2", () => {
  it("le dernier nombre lu revient pour ce compte ; jamais pour un autre", async () => {
    const storage = memory();
    const store = createKnownVaultTotalStore(storage);
    expect(await store.read("nora")).toBeNull();
    await store.keep("nora", 2);
    expect(await store.read("nora")).toBe(2);
    expect(await store.read("camille")).toBeNull();
    // Un vrai zéro, lu, reste un zéro.
    await store.keep("nora", 0);
    expect(await store.read("nora")).toBe(0);
  });

  it("effacé à la déconnexion, et dès qu'un autre compte se connecte ; rien n'est gardé sur le site", async () => {
    const storage = memory();
    const store = createKnownVaultTotalStore(storage);
    await store.keep("nora", 2);
    await store.keepOnly("nora");
    expect(storage.kept.size).toBe(1);
    await store.keepOnly("camille");
    expect(storage.kept.size).toBe(0);
    await store.keep("nora", 2);
    await store.keepOnly(null);
    expect(storage.kept.size).toBe(0);
    const site = createKnownVaultTotalStore(storage, false);
    await site.keep("nora", 2);
    expect(storage.kept.size).toBe(0);
    const session = read("lib/auth-context.tsx");
    expect(session).toContain("void knownVaultTotal.keepOnly(current)");
    expect(session).toContain("await knownVaultTotal.clear()");
  });

  it("illisible, négatif ou d'un autre format : comme s'il n'y avait rien", async () => {
    for (const raw of ["{", "null", '{"v":1,"owner":"nora","total":-1}', '{"v":1,"owner":"nora","total":"2"}', '{"v":2,"owner":"nora","total":2}']) {
      expect(await createKnownVaultTotalStore(memory({ [KNOWN_VAULT_TOTAL_KEY]: raw })).read("nora"), raw).toBeNull();
    }
  });

  it("le Profil : pas encore lu, sa place reste vide et VoiceOver dit le mot seul", () => {
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toContain("useState<number | null>(null)");
    expect(profile).not.toMatch(/setVaultTotal\] = useState\(0\)/);
    expect(profile).toContain("vaultTotal === null ? t.profile.purchases : t.profile.purchasesCount(vaultTotal)");
    expect(read("components/profile-count.tsx")).toContain('{item.value === null ? "\\u00A0" : item.value.toLocaleString(getActiveLocale())}');
  });
});

describe("2 · hors ligne, la capsule couvrait le premier message et le nom sur le Profil", () => {
  it("la place annoncée est arrondie au-dessus, dite une seule fois, et rendue quand la capsule part", () => {
    const room = createCapsuleRoom();
    const said: number[] = [];
    const stop = room.subscribe(() => said.push(room.get()));
    room.set(43.2);
    room.set(43.8);
    room.set(0);
    stop();
    room.set(50);
    expect(said).toEqual([44, 0]);
  });

  it("la capsule garde sa place, la même partout ; ces écrans lui en laissent une", () => {
    const capsule = read("components/connection-capsule.tsx");
    expect(capsule).toContain("capsuleRoom.set(wanted && !inBar && height > 0 ? space.sm + height : 0);");
    expect(capsule).toContain("HEADER_HEIGHT + space.sm");
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    expect(profile.indexOf("<CapsuleRoom ")).toBeGreaterThan(profile.indexOf("</PinnedTitle>"));
    expect(profile.indexOf("<CapsuleRoom ")).toBeLessThan(profile.indexOf("style={styles.head}"));
    // Jamais une mise en page animée du système autour des photos du Profil (tests/touchers-et-photos-perdus.test.ts).
    expect(read("components/capsule-room.tsx")).not.toContain("LayoutAnimation.");
    // Second essai du build 17 (1er janvier 2027) : sur Spotter, elle couvrait la phrase sous le titre et touchait « Coller ».
    // Les quatre autres onglets aussi : elle y couvrait l'auteur de la première publication, le champ de recherche, la première ligne.
    const spotter = read("app/(app)/(tabs)/index.tsx");
    expect(spotter).toMatch(/<CapsuleRoom atTop=\{pinned\.pin\.atTop\} \/>\s*<Text style=\{styles\.lead\}>/);
    const feed = read("app/(app)/(tabs)/feed/index.tsx");
    for (const title of ["forYouTitle", "followingTitle"]) expect(feed).toContain(`<CapsuleRoom atTop={${title}.pin.atTop} />`);
    expect(read("app/(app)/(tabs)/activite.tsx")).toContain("<CapsuleRoom atTop={pinned.pin.atTop} />");
    const messages = read("app/(app)/(tabs)/messages.tsx");
    expect(messages).toMatch(/\{searching \? null : <CapsuleRoom \/>\}[\s\S]*?: searchField\}\s*\{searching \? <CapsuleRoom \/> : null\}/);
    // Liste défilée : rien ne s'ajoute au-dessus de ce qu'on lit.
    expect(read("components/capsule-room.tsx")).toContain("if (room > 0 && !atTop()) return;");
    expect(read("components/pinned-title.tsx")).toContain("atTop: () => offset < 1,");
    const conversation = read("app/(app)/conversation.tsx");
    expect(conversation).toContain("paddingTop: headerHeight + space.sm + capsule");
    // Ce qu'on lit ne saute pas : le défilement suit la place ajoutée au-dessus.
    // 30 décembre 2026 : la place calculée à part (offsetAfterShift, tests/fenetres-au-dessus.test.ts), et jamais à l'ouverture.
    expect(conversation).toContain("const kept = opening ? null : offsetAfterShift(shift, offset.current, end);");
    expect(conversation).toContain("if (kept !== null) scrollRef.current?.scrollTo({ y: kept, animated: false });");
  });
});

describe("3 · photo étroite : « Faites un tour complet… » devenait un gros rond sur la pièce", () => {
  it("sous 200 points de large, le message sort du cadre de l'image et tient en deux lignes", () => {
    const layer = read("components/trace-layer.tsx");
    expect(layer).toContain("const MESSAGE_MIN_WIDTH = 200;");
    expect(layer).toContain("const messageInFrame = imageBox !== null && imageBox.width >= MESSAGE_MIN_WIDTH;");
    expect(layer).toContain("{messageInFrame ? messageView : null}");
    expect(layer).toContain("{messageInFrame ? null : messageView}");
    expect(layer).toContain("maxWidth: MESSAGE_WIDTH * Math.min(fontScale, MESSAGE_MAX_FONT_SIZE_MULTIPLIER)");
    // Toujours en bas de l'image, et jamais devant le doigt.
    expect(layer).toContain("bottom: frameHeight - imageBox.top - imageBox.height + space.md");
    expect(layer).toContain('<View pointerEvents="none" style={[styles.messageRow');
  });
});

describe("6 · exemple guidé sur iPhone SE : le « S » cachait presque tout le petit sac", () => {
  // La largeur du sac à l'écran : le cadre de l'exemple (45 % de la hauteur, 380 points au plus).
  const bag = (windowHeight: number) => ((Math.min(380, Math.round(windowHeight * 0.45)) * EXAMPLE_IMAGE.width) / EXAMPLE_IMAGE.height) * EXAMPLE_PIECE.width;

  it("la pastille ne prend plus que la moitié du sac, sur le petit comme sur le grand iPhone", () => {
    for (const height of [667, 844, 956]) expect(BADGE.size * badgeScaleFor(bag(height)), String(height)).toBeLessThanOrEqual(bag(height) / 2 + 1e-9);
  });

  it("jamais plus grande que celle du croquis, jamais trop petite pour se lire", () => {
    expect(badgeScaleFor(400)).toBe(1);
    expect(BADGE.size * badgeScaleFor(10)).toBeCloseTo(20, 6);
  });

  it("l'exemple seulement : une vraie photo garde la pastille validée", () => {
    expect(read("app/(app)/exemple.tsx")).toContain("badgeScale={badgeScaleFor(");
    for (const path of ["components/piece-tracer.tsx", "components/zoom-trace.tsx"]) expect(read(path)).not.toContain("badgeScale");
    expect(BADGE.size).toBe(46);
  });
});
