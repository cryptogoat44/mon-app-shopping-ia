import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WATER, openingPlace } from "../src/lib/welcome-water";
import { OPENING_FADE_MS, OPENING_MS, OPENING_NAME_MS, water, welcomeWater } from "../src/theme/motion";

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

describe("ce que l'iPhone voit (components/opening.tsx)", () => {
  const opening = read("src/components/opening.tsx");
  const film = read("src/components/welcome-film.tsx");

  it("sur l'ivoire du logo en clair, sur le noir en sombre : la même couleur que l'écran de démarrage, donc rien ne saute", () => {
    expect(opening).toContain("page: { backgroundColor: color.eau }");
    const tokens = read("src/theme/tokens.ts");
    const splash = JSON.parse(read("app.json")).expo.plugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen")[1];
    expect([...tokens.matchAll(/^  eau: "(#[0-9A-F]{6})"/gm)].map((match) => match[1])).toEqual([splash.backgroundColor, splash.dark.backgroundColor]);
  });

  it("elle se déclare avant les effets du premier écran : ses photos et SPOTTO attendent vraiment", () => {
    expect(opening).toMatch(/useLayoutEffect\(\(\) => \{\s*openingStarted\(/);
  });

  // Choix du fondateur, 27 décembre 2026 (« B ») : « j'ai l'impression que le logo et l'entrée ne correspondent pas au travail
  // qu'on a fait avec les nouvelles animations ». L'ancien petit film du logo (logo-water.tsx, sortie-*.webp) n'est plus dans l'app.
  it("le même film que l'accueil, depuis son début ; refusé, l'app paraît aussitôt", () => {
    expect(opening).toContain("<WaterFilm still={null} fromStart focused onStarted={() => setStarted(true)} onFailed={() => leaveRef.current()} />");
    expect(film).toContain("return <WaterFilm {...props} focused={useIsFocused()} />;");
    expect(read("src/components/welcome-film.web.tsx")).toMatch(/export function WaterFilm\([^)]*\)[^{]*\{\s*return null;/);
  });

  it("l'écran de démarrage s'efface sur la page nue, et le temps se compte du départ du film : rien ne joue caché", () => {
    expect(opening).toContain("useEffect(() => onShown(), []);");
    expect(opening).toContain("skip ? 0 : started ? OPENING_MS : GIVE_UP_MS");
  });

  it("SPOTTO sort dessous une fois le « S » posé, et ne compte pas pour celui de l'accueil", () => {
    expect(opening).toContain("if (!started) return;");
    expect(opening).toContain("<OpeningWordmark play={named} />");
  });

  it("un partage ou une capture qui attendait : l'ouverture s'efface, même s'il arrive un instant après", () => {
    expect(opening).toContain("if (isShareReading() || peekSharedItem()) leaveRef.current();");
    expect(opening).toContain("const stops = [subscribeShareReading(check), subscribeSharedItem(check)];");
  });
});

describe("son temps et sa place, sur chaque iPhone", () => {
  it("le nom est entier avant que l'app paraisse, et le film n'a pas encore bouclé", () => {
    const letters = "SPOTTO".length;
    expect(OPENING_NAME_MS + (letters - 1) * water.letterStep + water.letter).toBeLessThan(OPENING_MS);
    expect(OPENING_MS + OPENING_FADE_MS).toBeLessThan(welcomeWater.loop);
    // Assez courte pour quelqu'un qui ouvre l'app dix fois par jour ; un toucher la passe.
    expect(OPENING_MS).toBeLessThanOrEqual(3000);
  });

  /** Largeur et hauteur : iPhone SE (petit et grand), 13 mini, 15, 17 Pro, 17 Pro Max. */
  it.each([
    [320, 568],
    [375, 667],
    [375, 812],
    [390, 844],
    [402, 874],
    [440, 956],
  ])("%i × %i : le film couvre l'écran jusqu'en bas ; SPOTTO est sous les vagues, entier dans l'écran", (width, height) => {
    const place = openingPlace(width);
    const scale = width / WATER.width;
    expect(place.height).toBeGreaterThanOrEqual(height);
    expect(place.nameTop).toBeGreaterThan((WATER.letterY + WATER.reach) * scale);
    // La ligne du nom : 49 points, la même sur tous les iPhone.
    expect(place.nameTop + 49).toBeLessThan(height - 20);
  });
});
