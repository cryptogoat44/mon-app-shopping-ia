import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// L'ouverture : le « S » sort de l'eau, puis l'app paraît. Ce qui ne doit jamais arriver (retour du fondateur du 24 décembre
// 2026, « je voulais juste qu'elle soit plus fluide », et relecture « iPhone » du même jour) : un film qui joue caché sous
// l'écran de démarrage, le premier écran qui s'anime derrière elle, une personne retenue alors qu'un partage l'attend.

const phone = vi.hoisted(() => ({ os: "ios", url: null as string | null, fails: false }));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return phone.os;
    },
  },
}));
vi.mock("expo-linking", () => ({
  getLinkingURL: () => {
    if (phone.fails) throw new Error("illisible");
    return phone.url;
  },
}));

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

async function fresh(os = "ios") {
  phone.os = os;
  phone.url = null;
  phone.fails = false;
  vi.resetModules();
  return import("../src/lib/opening");
}

describe("quand elle joue (lib/opening.ts)", () => {
  beforeEach(() => vi.resetModules());

  it("au vrai démarrage de l'app iPhone seulement ; jamais sur le site, ni ouverte par un lien ou un partage", async () => {
    expect((await fresh()).openingAllowed()).toBe(true);
    const shared = await fresh();
    phone.url = "spotto://partage";
    expect(shared.openingAllowed()).toBe(false);
    const unreadable = await fresh();
    phone.fails = true;
    expect(unreadable.openingAllowed()).toBe(false);
    expect((await fresh("web")).openingAllowed()).toBe(false);
  });

  it("une fois par lancement : jamais rejouée quand l'app est redessinée (apparence, langue ou taille du texte changée)", async () => {
    // Recette au simulateur du 24 décembre 2026 : le « S » couvrait l'écran deux secondes en pleine utilisation.
    const opening = await fresh();
    expect(opening.openingAllowed()).toBe(true);
    // Redessinée avant d'avoir paru (les réglages se lisent) : elle peut encore jouer.
    expect(opening.openingAllowed()).toBe(true);
    opening.openingStarted(() => {});
    expect(opening.openingAllowed()).toBe(false);
    opening.openingEnded();
    expect(opening.openingAllowed()).toBe(false);
    // Lancée par un partage : décidé au départ, même si l'adresse est oubliée ensuite.
    const shared = await fresh();
    phone.url = "spotto://partage";
    expect(shared.openingAllowed()).toBe(false);
    phone.url = null;
    expect(shared.openingAllowed()).toBe(false);
  });

  it("sans ouverture, ce qui monte au premier écran part tout de suite ; pendant elle, il attend sa fin, une seule fois", async () => {
    const opening = await fresh();
    const now = vi.fn();
    opening.afterOpening(now);
    expect(now).toHaveBeenCalledTimes(1);

    const later = vi.fn();
    const dropped = vi.fn();
    opening.openingStarted(() => {});
    opening.afterOpening(later);
    opening.afterOpening(dropped)();
    expect(later).not.toHaveBeenCalled();
    opening.openingEnded();
    opening.openingEnded();
    expect(later).toHaveBeenCalledTimes(1);
    expect(dropped).not.toHaveBeenCalled();
  });

  it("une notification touchée l'efface ; sans effet une fois finie", async () => {
    const opening = await fresh();
    const leave = vi.fn();
    opening.openingStarted(leave);
    opening.skipOpening();
    opening.openingEnded();
    opening.skipOpening();
    expect(leave).toHaveBeenCalledTimes(1);
  });
});

describe("ce que l'iPhone voit (components/opening.tsx, logo-water.tsx)", () => {
  const opening = read("src/components/opening.tsx");
  const film = read("src/components/logo-water.tsx");

  it("sur l'ivoire du logo en clair, sur le noir en sombre : la même couleur que l'écran de démarrage, donc rien ne saute", () => {
    expect(opening).toContain("page: { backgroundColor: color.eau }");
    const tokens = read("src/theme/tokens.ts");
    const splash = JSON.parse(read("app.json")).expo.plugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen")[1];
    expect([...tokens.matchAll(/^  eau: "(#[0-9A-F]{6})"/gm)].map((match) => match[1])).toEqual([splash.backgroundColor, splash.dark.backgroundColor]);
  });

  it("elle se déclare avant les effets du premier écran : ses photos et SPOTTO attendent vraiment", () => {
    expect(opening).toMatch(/useLayoutEffect\(\(\) => \{\s*openingStarted\(/);
  });

  it("le film part quand on le voit, jamais caché sous l'écran de démarrage ; refusé, l'app paraît aussitôt", () => {
    expect(opening).toContain("play={shown}");
    expect(film).toContain('autoplay={film === "flow"}');
    expect(film).toContain("image.current?.startAnimating().catch(() => failed.current?.());");
  });

  it("fluide : le décodeur exact, aucune image redimensionnée une à une", () => {
    expect(film).toContain("useAppleWebpCodec={false}");
    expect(film).toContain("allowDownscaling={false}");
  });

  it("pendant l'attente, seule l'eau bouge : la place de l'image reste fixe derrière elle", () => {
    expect(read("src/components/results-skeleton.tsx")).toContain("shapesOnly ? { opacity: breath } : null");
  });

  it("un partage ou une capture qui attendait : l'ouverture s'efface, même s'il arrive un instant après", () => {
    expect(opening).toContain("if (isShareReading() || peekSharedItem()) leaveRef.current();");
    expect(opening).toContain("const stops = [subscribeShareReading(check), subscribeSharedItem(check)];");
  });
});

describe("les films enregistrés (assets/marque/eau) : 60 images par seconde", () => {
  /** Les durées (ms) des images d'un WebP animé, lues dans ses blocs « ANMF ». */
  function durations(file: string): number[] {
    const data = readFileSync(join(__dirname, "../assets/marque/eau", file));
    const found: number[] = [];
    for (let at = 12; at + 8 <= data.length; ) {
      const size = data.readUInt32LE(at + 4);
      if (data.toString("latin1", at, at + 4) === "ANMF") found.push(data.readUIntLE(at + 8 + 12, 3));
      at += 8 + size + (size % 2);
    }
    return found;
  }

  it.each(["sortie-jour.webp", "sortie-nuit.webp", "sillage-jour.webp", "sillage-nuit.webp"])("%s : 16 ou 17 ms par image (l'eau encore immobile du tout début peut tenir en une seule)", (file) => {
    const [first = 0, ...all] = durations(file);
    expect(first).toBeLessThanOrEqual(67);
    expect(all.length).toBeGreaterThan(100);
    for (const one of all) expect([16, 17]).toContain(one);
  });

  it("l'ouverture dure le temps de son film", () => {
    const length = (file: string) => durations(file).reduce((sum, one) => sum + one, 0);
    const total = length("sortie-nuit.webp");
    const shown = Number(/OPENING_MS = (\d+)/.exec(read("src/theme/motion.ts"))![1]);
    expect(length("sortie-jour.webp")).toBe(total);
    expect(shown).toBeLessThanOrEqual(total);
    expect(total - shown).toBeLessThanOrEqual(360);
  });
});
