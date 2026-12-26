import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImageRef } from "expo-image";
import { aimFlight, checkLanding, currentFlight, dropFlight, endFlight, flightLanded, flightPath, flightTo, landFlight, photoArrived, subscribeFlight, takeOff, type FlyingPhoto, type Place } from "../src/lib/photo-flight";
import { heroFraming, heroPhotoBox } from "../src/lib/piece-image";
import { photoFlight } from "../src/theme/motion";

// « La photo s'ouvre » (animation validée par le fondateur, 26 décembre 2026) : touchée dans « Récemment spottées », la photo
// grandit jusqu'à la grande image des résultats. Une seule copie, au-dessus de l'écran ; jamais l'effet d'iOS 18, coupé après le
// build 11 (tests/transition-zoom.test.ts).

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const component = read("components/photo-flight.tsx");
const result = read("app/(app)/spot/result.tsx");
const layout = read("app/(app)/_layout.tsx");
const tiles = read("components/recent-searches.tsx");
const home = read("app/(app)/(tabs)/index.tsx");

const TILE: Place = { x: 16, y: 430, width: 175, height: 218.75 };
const FRAME: Place = { x: 16, y: 196, width: 358, height: 270 };
const photo = (width: number, height: number, more: Partial<FlyingPhoto> = {}): FlyingPhoto => ({ image: { width, height, scale: 1 } as ImageRef, tile: TILE, hdUri: null, fallbackUri: "https://img.exemple/a.webp", ...more });

afterEach(() => dropFlight());

describe("le trajet", () => {
  it("au départ, exactement la case : même centre, même taille, coupée comme elle", () => {
    const path = flightPath(TILE, { x: 97, y: 208, width: 196, height: 246 });
    const { scale, shift, crop, photo: end } = path;
    const width = (end.width - 2 * crop.x) * scale;
    const height = (end.height - 2 * crop.y) * scale;
    expect(width).toBeCloseTo(TILE.width, 3);
    expect(height).toBeCloseTo(TILE.height, 3);
    expect(end.x + end.width / 2 + shift.x).toBeCloseTo(TILE.x + TILE.width / 2, 3);
    expect(end.y + end.height / 2 + shift.y).toBeCloseTo(TILE.y + TILE.height / 2, 3);
    // Un seul axe est coupé.
    expect(Math.min(crop.x, crop.y)).toBeCloseTo(0, 6);
  });

  it("d'une case à elle-même : rien ne bouge", () => {
    expect(flightPath(TILE, TILE)).toEqual({ photo: TILE, scale: 1, shift: { x: 0, y: 0 }, crop: { x: 0, y: 0 }, fills: false });
  });

  it.each([
    [900, 1200],
    [1200, 1200],
    [1600, 900],
    [300, 400],
  ])("à l'arrivée, la place exacte de la grande image (%i × %i)", (width, height) => {
    const path = flightTo(FRAME, photo(width, height), 3)!;
    const framing = heroFraming({ width, height }, FRAME, null)!;
    if (framing.kind === "fill") return expect(path.photo).toEqual(FRAME);
    const box = heroPhotoBox({ width, height }, FRAME, framing, 3);
    expect(path.photo).toEqual({ x: FRAME.x + box.left, y: FRAME.y + box.top, width: box.width, height: box.height });
  });

  it("une petite vignette dont l'originale arrive : la place de l'originale, comme la grande image", () => {
    const small = flightTo(FRAME, photo(120, 160), 3)!;
    const awaited = flightTo(FRAME, photo(120, 160, { hdUri: "https://img.exemple/grande.webp" }), 3)!;
    expect(awaited.photo.height).toBeGreaterThan(small.photo.height);
  });

  it("taille inconnue : aucun trajet", () => {
    expect(flightTo(FRAME, photo(0, 0), 3)).toBeNull();
  });
});

describe("les moments, dans l'ordre", () => {
  it("posée, en vol, arrivée, effacée ; les résultats attendent l'arrivée", async () => {
    const seen = vi.fn();
    const stop = subscribeFlight(seen);
    takeOff(photo(900, 1200));
    expect(currentFlight()?.stage).toBe("tile");
    const written = vi.fn();
    const wait = flightLanded().then(written);
    aimFlight(FRAME);
    expect(currentFlight()).toMatchObject({ stage: "flying", frame: FRAME });
    // La vraie grande image ne compte qu'une fois la copie posée.
    photoArrived();
    expect(currentFlight()?.stage).toBe("flying");
    await Promise.resolve();
    expect(written).not.toHaveBeenCalled();
    const { id } = currentFlight()!;
    landFlight(id);
    await wait;
    expect(written).toHaveBeenCalledTimes(1);
    photoArrived();
    expect(currentFlight()?.stage).toBe("leaving");
    endFlight(id);
    expect(currentFlight()).toBeNull();
    expect(seen).toHaveBeenCalled();
    stop();
  });

  it("aucun vol : rien n'attend, rien ne se passe", async () => {
    await expect(flightLanded()).resolves.toBeUndefined();
    aimFlight(FRAME);
    photoArrived();
    checkLanding(FRAME);
    expect(currentFlight()).toBeNull();
  });

  it("retirée en route : ceux qui attendaient repartent aussitôt", async () => {
    takeOff(photo(900, 1200));
    const wait = flightLanded();
    dropFlight();
    await expect(wait).resolves.toBeUndefined();
  });

  it("la fin d'un ancien vol n'enlève jamais le nouveau", () => {
    takeOff(photo(900, 1200));
    const old = currentFlight()!.id;
    takeOff(photo(900, 1200));
    landFlight(old);
    endFlight(old);
    expect(currentFlight()?.stage).toBe("tile");
  });

  // Simulateur du fondateur sur 2e5b8be (26 décembre 2026) : la photo posée disparaissait quand les résultats arrivaient, le cadre
  // restait vide un instant, puis elle revenait en fondu.
  it("la grande image est ailleurs que prévu : la photo posée la suit d'un coup ; refusé : retirée, le cadre vide", () => {
    takeOff(photo(900, 1200));
    aimFlight(FRAME);
    landFlight(currentFlight()!.id);
    const landed = currentFlight();
    checkLanding({ ...FRAME, y: FRAME.y + 0.4 });
    expect(currentFlight()).toBe(landed);
    checkLanding({ ...FRAME, y: FRAME.y + 48 });
    expect(currentFlight()).toMatchObject({ id: landed!.id, stage: "landed", frame: { ...FRAME, y: FRAME.y + 48 } });
    // La vraie est prête : la copie s'efface, et suit encore.
    photoArrived();
    checkLanding(FRAME);
    expect(currentFlight()).toMatchObject({ stage: "leaving", frame: FRAME });
  });

  it("encore en route, la grande image ailleurs : la copie s'en va, jamais deux photos décalées", () => {
    takeOff(photo(900, 1200));
    aimFlight(FRAME);
    checkLanding({ ...FRAME, y: FRAME.y + 30 });
    expect(currentFlight()).toBeNull();
  });
});

describe("à l'écran", () => {
  it("iPhone seulement ; jamais sous « Réduire les animations » ; une seule constante pour l'éteindre", () => {
    expect(component).toContain("export const PHOTO_FLIGHT_ENABLED: boolean = true;");
    expect(component).toContain('return PHOTO_FLIGHT_ENABLED && Platform.OS === "ios" && !reduceMotionNow();');
  });

  it("le doigt n'attend presque pas : photo pas prête, ouverture habituelle", () => {
    expect(photoFlight.read).toBeLessThanOrEqual(120);
    expect(component).toContain("setTimeout(() => resolve(null), photoFlight.read)");
    expect(component).toContain("if (!place) return false;");
  });

  it("transform et opacité seulement, sur le fil de l'affichage ; décorative", () => {
    expect(component).toContain('const useNativeDriver = Platform.OS !== "web";');
    expect(component).toMatch(/pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"/);
    expect(component).not.toMatch(/LayoutAnimation|setInterval|AppleZoom/);
  });

  it("au-dessus de tous les écrans, sous les messages ; la page paraît en fondu, puis repart en glissant", () => {
    expect(layout.indexOf("<PhotoFlight />")).toBeGreaterThan(layout.indexOf("</Stack>"));
    expect(layout.indexOf("<PhotoFlight />")).toBeLessThan(layout.indexOf("<AppNotices />"));
    expect(layout).toContain('entry === PHOTO_ENTRY ? { animation: "fade", animationDuration: duration.standard } : {}');
    expect(component).toContain('navigation.setOptions({ animation: "default" } as object)');
  });

  it("depuis la case touchée seulement (le menu et la recherche gardent l'ouverture habituelle), une à la fois", () => {
    expect(tiles).toContain("onPress={press}");
    expect(tiles).toContain("if (opening.current) return;");
    expect(tiles).toContain("open: () => open(false),");
    expect(home).toContain("params: flying ? { ...reopenParams(entry), entree: PHOTO_ENTRY } : reopenParams(entry)");
  });

  it("la page s'en va, défile, ou n'a pas de grande image : la copie ne reste jamais", () => {
    expect(component).toContain("if (!top || !place) return dropFlight();");
    expect(component).toContain("if (active) return dropFlight;");
    expect(component).toContain("if (event.data?.closing) dropFlight();");
    expect(component).toContain("setTimeout(dropFlight, photoFlight.guard)");
    expect(result).toMatch(/if \(Math\.abs\(event\.nativeEvent\.contentOffset\.y\) > 2\) dropFlight\(\);\s+heroReveal\.onScroll\(event\);/);
  });

  it("les résultats s'écrivent une fois la photo posée ; la place du chargement est celle de la page", () => {
    expect(result).toContain("Promise.all([loadSpotResult(pendingSearchId), flightLanded()])");
    expect(result).toContain("<ResultsSkeleton shapesOnly linksRow={linksRowExpected} links={linksExpected} heroPlace={fromPhoto ? landing.hero : undefined} />");
    // Elle ne part qu'une fois la place sûre : le lien vers la vidéo est relu sur le téléphone d'abord.
    expect(result).toContain("const landing = useLanding(fromPhoto, page, !anotherPiece.pending);");
    expect(component).toContain("if (!active || !placed) return;");
    expect(read("components/piece-tile.tsx")).toContain('if (variant === "hero" && !undecided) photoArrived();');
  });
});
