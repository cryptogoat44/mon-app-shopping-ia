import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  coverBox,
  edgeBackground,
  edgeColorApplies,
  gridFraming,
  HERO_UNFILLED_PHOTO,
  HERO_WHOLE_INSET,
  heroFirstSight,
  HERO_SHARPER_REFRAME,
  heroFraming,
  heroPhotoBox,
  photoBox,
  FILL_TOLERANCE,
  fillsTile,
  GRID_TALL_FILL_TOLERANCE,
  GRID_WIDE_FILL_TOLERANCE,
  HERO_MAX_POINTS_PER_PIXEL,
  honestSize,
  imageAfterErrors,
  imageSources,
  keepHdImage,
  TILE_RATIO,
  twoStepLayers,
  HD_ALONE_MS,
  HD_FADE_MS,
  hdShape,
  sameShape,
  twoStepSources,
  type TwoStepState,
} from "../src/lib/piece-image";

// Lot résultats lisibles : la vignette légère de Google d'abord dans une
// petite case, l'image d'origine du marchand d'abord sur la grande carte ;
// l'autre ne sert qu'en repli.
const HD = "https://boutique.test/originale.jpg";
const THUMB = "https://encrypted-tbn0.gstatic.com/images?q=tbn:vignette";

describe("image d'une proposition selon la taille de sa case", () => {
  it("petite case : la vignette légère d'abord, l'originale en repli", () => {
    expect(imageSources("small", HD, THUMB)).toEqual([THUMB, HD]);
  });

  it("grande carte : l'originale d'abord, la vignette en repli", () => {
    expect(imageSources("large", HD, THUMB)).toEqual([HD, THUMB]);
  });

  it("une seule image connue : elle seule, quelle que soit la case", () => {
    // Complément de la voie C, pièce ajoutée à la main : pas d'originale.
    expect(imageSources("small", null, THUMB)).toEqual([THUMB]);
    expect(imageSources("large", undefined, THUMB)).toEqual([THUMB]);
    expect(imageSources("small", HD, "")).toEqual([HD]);
    expect(imageSources("large", null, "")).toEqual([]);
  });

  it("même adresse pour les deux (Google sans vignette) : jamais demandée deux fois", () => {
    expect(imageSources("small", HD, HD)).toEqual([HD]);
    expect(imageSources("large", HD, HD)).toEqual([HD]);
  });
});

describe("carte des résultats : chargement en deux temps", () => {
  it("la vignette d'abord, l'originale ensuite, quand les deux existent et diffèrent", () => {
    expect(twoStepSources("card", HD, THUMB)).toEqual({ thumb: THUMB, hd: HD });
    // Une seule image, ou la même adresse : chargée comme dans une petite case.
    expect(twoStepSources("card", null, THUMB)).toBeNull();
    expect(twoStepSources("card", HD, "")).toBeNull();
    expect(twoStepSources("card", HD, HD)).toBeNull();
    expect(imageSources("card", null, THUMB)).toEqual([THUMB]);
    // La petite case ne change pas (grille des résultats : la 4G).
    expect(twoStepSources("small", HD, THUMB)).toBeNull();
    // Retours du build 2 : la grande carte et les fiches aussi, en deux temps.
    expect(twoStepSources("large", HD, THUMB)).toEqual({ thumb: THUMB, hd: HD });
    expect(twoStepSources("large", null, THUMB)).toBeNull();
    expect(twoStepSources("large", HD, HD)).toBeNull();
  });

  it("les cartes « Autres propositions » (et les compléments, mêmes cartes) passent en deux temps", () => {
    const card = readFileSync(join(__dirname, "../src/components/proposal-card.tsx"), "utf8");
    // Retours du build 5 : la ligne de la liste triée (sa vignette « card ») a disparu ; la tuile de grille reste.
    expect(card.match(/size="card"/g)).toHaveLength(1);
    expect(card).not.toContain('size="small"');
    const image = readFileSync(join(__dirname, "../src/components/spot-image.tsx"), "utf8");
    // L'originale arrivée remplace la vignette ; bloquée par le marchand, la vignette reste.
    // (Lot « vitrine » : la taille naturelle est gardée en plus, pour la tuile de pièce.)
    expect(image).toContain('update({ hd: "loaded", hdWidth: event.source?.width ?? null, hdSize: naturalSize(event.source) });');
    expect(image).toContain('onError={() => update({ hd: "failed" })}');
    expect(image).toContain("update({ thumbLoaded: true, thumbWidth: event.source?.width ?? null, thumbSize: naturalSize(event.source) });");
    expect(image).toContain("const { showThumb, showHd } = twoStepLayers(current);");
    // Les images déjà vues restent en mémoire et sur le disque.
    expect(image.match(/cachePolicy="memory-disk"/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("repli en cas d'erreur", () => {
  it("l'image suivante après un échec, plus rien après le dernier", () => {
    const sources = imageSources("small", HD, THUMB);
    expect(imageAfterErrors(sources, 0)).toBe(THUMB);
    expect(imageAfterErrors(sources, 1)).toBe(HD);
    // Toutes en échec : aucun nouvel essai, le fond de la case reste.
    expect(imageAfterErrors(sources, 2)).toBeNull();
  });

  it("grande carte : l'originale refusée par le marchand laisse place à la vignette", () => {
    const sources = imageSources("large", HD, THUMB);
    expect(imageAfterErrors(sources, 1)).toBe(THUMB);
  });

  it("aucune image : rien à afficher", () => {
    expect(imageAfterErrors([], 0)).toBeNull();
  });
});

// Retours du build 2 (24 novembre 2026) : « quand je reviens dans ma wishlist
// la qualité est très mauvaise ». La plus nette des deux images, jamais la
// plus petite ; les grilles des Envies et du Vault en deux temps.
const state = (patch: Partial<TwoStepState>): TwoStepState => ({ hd: "loading", hdWidth: null, thumbLoaded: false, thumbWidth: null, thumbFailed: false, ...patch });

describe("la plus nette des deux images, jamais la plus petite", () => {
  it("refusé : une « originale » plus étroite que la vignette ne la remplace pas", () => {
    expect(keepHdImage(200, 280)).toBe(false);
    expect(twoStepLayers(state({ hd: "loaded", hdWidth: 200, thumbLoaded: true, thumbWidth: 280 }))).toEqual({ showThumb: true, showHd: false });
  });

  it("permis : une originale aussi large ou plus large remplace la vignette", () => {
    expect(keepHdImage(1200, 280)).toBe(true);
    expect(keepHdImage(280, 280)).toBe(true);
    expect(twoStepLayers(state({ hd: "loaded", hdWidth: 1200, thumbLoaded: true, thumbWidth: 280 }))).toEqual({ showThumb: false, showHd: true });
  });

  it("largeur inconnue : l'originale est gardée (jamais retirée sur un doute)", () => {
    expect(keepHdImage(null, 280)).toBe(true);
    expect(keepHdImage(1200, undefined)).toBe(true);
    expect(keepHdImage(0, 0)).toBe(true);
    expect(twoStepLayers(state({ hd: "loaded", hdWidth: null, thumbLoaded: true, thumbWidth: null }))).toEqual({ showThumb: false, showHd: true });
  });

  it("la vignette tout de suite ; elle reste sous l'originale tant qu'elle n'est pas arrivée (pour comparer)", () => {
    expect(twoStepLayers(state({}))).toEqual({ showThumb: true, showHd: true });
    expect(twoStepLayers(state({ hd: "loaded", hdWidth: 1200 }))).toEqual({ showThumb: true, showHd: true });
    // Vignette en échec : l'originale seule.
    expect(twoStepLayers(state({ hd: "loaded", hdWidth: 1200, thumbFailed: true }))).toEqual({ showThumb: false, showHd: true });
  });

  it("originale bloquée par le marchand : la vignette reste", () => {
    expect(twoStepLayers(state({ hd: "failed", thumbLoaded: true, thumbWidth: 280 }))).toEqual({ showThumb: true, showHd: false });
  });
});

// Lot « vitrine » : la tuile a un fond opaque (plinthe) ; la vignette reste
// sous l'originale pendant son fondu, pour que ce fond ne clignote jamais.
describe("pas de flash quand l'originale remplace la vignette", () => {
  it("refusé : la vignette n'est pas retirée pendant le fondu de l'originale", () => {
    expect(twoStepLayers(state({ hd: "loaded", hdWidth: 1200, thumbLoaded: true, thumbWidth: 280, hdFaded: false }))).toEqual({ showThumb: true, showHd: true });
  });

  it("permis : le fondu fini, la vignette est retirée", () => {
    expect(twoStepLayers(state({ hd: "loaded", hdWidth: 1200, thumbLoaded: true, thumbWidth: 280, hdFaded: true }))).toEqual({ showThumb: false, showHd: true });
    // Vignette en échec : rien à garder dessous, même pendant le fondu.
    expect(twoStepLayers(state({ hd: "loaded", hdWidth: 1200, thumbFailed: true, hdFaded: false }))).toEqual({ showThumb: false, showHd: true });
  });

  it("la vignette ne part jamais avant la fin du fondu ; minuteur arrêté si la carte change ou disparaît", () => {
    expect(HD_FADE_MS).toBe(180);
    const image = readFileSync(join(__dirname, "../src/components/spot-image.tsx"), "utf8");
    expect(image).toContain("transition={ownFade ? 0 : HD_FADE_MS}");
    expect(image).not.toMatch(/transition=\{\d+\}/);
    expect(image).toContain("hdFaded: false, hdSize: null");
    expect(image).toContain("const timer = setTimeout(() => update({ hdFaded: true }), ownFade ? 2 * HD_FADE_MS : HD_FADE_MS);");
    expect(image).toContain("return () => clearTimeout(timer);");
    expect(image).toContain("}, [key, fading]);");
  });
});

// Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026) : « la grande photo paraît coupée en deux et décalée (0,15 s) ».
describe("la grande image, dont le cadre dépend de la photo", () => {
  const read = (path: string) => readFileSync(join(__dirname, "../src/components", path), "utf8");
  const image = read("spot-image.tsx");

  it("aucun fondu d'expo-image (il montrerait l'ancienne photo dans le nouveau cadre) : les nôtres, d'opacité seule", () => {
    expect(image).toContain("const firstFade = ownFade ? 0 : fade;");
    expect(image).toContain("return ownFade ? <Appear shown={placed} fade={fade}>{image}</Appear> : image;");
    expect(image).toContain('ownFade ? <Appear shown={current.hd === "loaded"} fade={HD_FADE_MS}>{original}</Appear> : original');
    const appear = image.slice(image.indexOf("function Appear("), image.indexOf("function naturalSize("));
    expect(appear).toContain("if (!shown || fade === 0) return opacity.setValue(shown ? 1 : 0);");
    expect(appear).toContain("style={[StyleSheet.absoluteFill, { opacity }]}");
    expect(appear).not.toMatch(/transform|LayoutAnimation/);
  });

  it("toutes les photos qui changent de cadrage une fois lues s'en servent ; les grilles gardent le fondu d'avant", () => {
    expect(read("piece-tile.tsx")).toContain('placed={variant === "hero" ? !undecided : undefined}');
    expect(read("hero-photo.tsx")).toContain("placed={visible}");
  });
});

// Fluidité de Spotter (26 décembre 2026) : l'originale lue à sa taille à l'écran, sans rien perdre ni recadrer autrement.
describe("la place de l'originale dans une case de grille (coverBox)", () => {
  const TILE = { width: 171, height: 171 / TILE_RATIO };
  const part = (value: `${number}%`) => Number(value.slice(0, -1)) / 100;
  /** La place en points, dans une case de 171 points de large. */
  const place = (photo: { width: number; height: number }) => {
    const box = coverBox(photo, TILE_RATIO);
    return { left: part(box.left) * TILE.width, top: part(box.top) * TILE.height, width: part(box.width) * TILE.width, height: part(box.height) * TILE.height };
  };

  it.each([
    ["carrée", 2000, 2000],
    ["en hauteur", 1600, 2400],
    ["à la forme de la case", 2000, 2500],
    ["en largeur", 2400, 1600],
    ["très haute", 900, 2700],
  ])("photo %s : même forme que la photo, couvre toute la case, juste assez, centrée", (_name, width, height) => {
    const box = place({ width, height });
    expect(box.width / box.height).toBeCloseTo(width / height, 6);
    expect(box.width).toBeGreaterThanOrEqual(TILE.width - 1e-6);
    expect(box.height).toBeGreaterThanOrEqual(TILE.height - 1e-6);
    // Juste assez : un des deux côtés est exactement celui de la case (le recadrage « cover » d'avant).
    expect(Math.min(box.width - TILE.width, box.height - TILE.height)).toBeCloseTo(0, 6);
    expect(box.left + box.width / 2).toBeCloseTo(TILE.width / 2, 6);
    expect(box.top + box.height / 2).toBeCloseTo(TILE.height / 2, 6);
  });

  it("refusé : réduite pour tenir dans la case, une photo carrée y perdrait un cinquième de sa netteté ; permis : dans sa place, elle garde tous les pixels de l'écran", () => {
    const fitIn = (frame: { width: number; height: number }, photo: { width: number; height: number }) => Math.min(frame.width / photo.width, frame.height / photo.height) * photo.height;
    const square = { width: 2000, height: 2000 };
    expect(fitIn(TILE, square) / TILE.height).toBeCloseTo(0.8, 6);
    expect(fitIn(place(square), square) / TILE.height).toBeCloseTo(1, 6);
  });

  it("la forme de la vignette décide ; l'originale ne la change que si elle est vraiment autre, jamais pour un pixel d'arrondi", () => {
    const thumb = { width: 280, height: 420 };
    expect(sameShape(thumb, { width: 513, height: 769 })).toBe(true);
    expect(hdShape(thumb, { width: 513, height: 769 })).toBe(thumb);
    const other = { width: 641, height: 641 };
    expect(hdShape(thumb, other)).toBe(other);
    // Relue dans sa nouvelle place, à un pixel près : plus rien ne change (pas de lecture sans fin).
    expect(hdShape(other, { width: 641, height: 640 })).toBe(other);
    // Forme inconnue : aucune, l'originale remplit la case comme avant.
    expect(hdShape(null, other)).toBeNull();
    expect(hdShape(thumb, null)).toBe(thumb);
    expect(HD_ALONE_MS).toBe(1500);
  });
});

describe("grilles des Envies et du Vault en deux temps ; la grille des résultats ne change pas", () => {
  const src = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

  it("les vignettes des Envies et du Vault du profil : « card » (vignette, puis l'originale si plus nette)", () => {
    // Lot « vitrine » : la tuile « Écrin » des grilles (4:5, la pièce entière), toujours en « card ».
    const panel = src("components/wishlist-panel.tsx");
    expect(panel).toContain('<PieceTile variant="grid" size="card" hdUri={item.imageHdUrl} fallbackUri={item.imageUrl}');
    expect(panel).not.toContain('size="small"');
    const profile = src("app/(app)/(tabs)/profile/index.tsx");
    // Nouveau look (version 6) : trois colonnes, les coins plus petits des petites cases.
    expect(profile).toContain('<PieceTile variant="grid" size="card" corner="tileSmall" hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} accessibilityLabel={item.title}');
  });

  it("la fiche d'une envie : le cadre de la pièce charge en « large » (deux temps), sans taille imposée", () => {
    // Lot « vitrine » : le cadre est une grande tuile de pièce, qui passe par SpotImage sans taille imposée.
    const frame = src("components/product-frame.tsx");
    expect(frame).toContain("<PieceTile");
    expect(frame).not.toMatch(/size="(small|card)"/);
    expect(src("components/piece-tile.tsx")).toContain("<SpotImage");
  });
});

// Contre-lecture du lot : « large » en deux temps par défaut faisait charger
// la photo entière (1600 px) dans chaque case des grilles de publications
// (Lifestyle du profil, profil d'un ami, publications enregistrées), en plus
// de la miniature de 480 px. Ces grilles restent sur une seule image : la
// miniature, la photo entière seulement en repli.
describe("grilles de publications : la miniature d'abord, jamais la photo entière en plus", () => {
  const src = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
  const MINI = "https://cdn.example/mini-480.jpg";
  const FULL = "https://cdn.example/photo-1600.jpg";

  it("refusé : en « large », la photo entière passée en repli serait chargée en premier (deux temps)", () => {
    expect(twoStepSources("large", MINI, FULL)).toEqual({ thumb: FULL, hd: MINI });
  });

  it("permis : en « small », une seule image, la miniature d'abord, la photo entière seulement après un échec", () => {
    expect(twoStepSources("small", FULL, MINI)).toBeNull();
    expect(imageSources("small", FULL, MINI)).toEqual([MINI, FULL]);
  });

  it("les trois grilles passent « small » avec la photo entière en hdUri, jamais en premier", () => {
    const grids: Array<[string, string]> = [
      ["app/(app)/(tabs)/profile/index.tsx", "fallbackUri={post.mediaThumbUrl ?? post.mediaUrl}"],
      ["app/(app)/profil.tsx", "fallbackUri={post.mediaThumbUrl ?? post.mediaHdUrl ?? post.mediaUrl}"],
      // Croquis 40 (16 décembre 2026) : la grille des publications enregistrées (puce Publications d'Enregistrements).
      ["components/saved-posts-grid.tsx", "fallbackUri={post.mediaThumbUrl ?? post.mediaHdUrl ?? post.mediaUrl}"],
    ];
    for (const [path, fallback] of grids) {
      const code = src(path).replace(/\s+/g, " ");
      expect(code, path).toContain(`<SpotImage size="small" hdUri={post.mediaUrl} ${fallback}`);
      expect(code, path).not.toContain("fallbackUri={post.mediaUrl}");
    }
  });
});

// Lot « vitrine » (retours du build 3, 26 novembre 2026) : la tuile « Écrin »
// (components/piece-tile.tsx). Une photo presque 4:5 remplit la tuile ;
// grille : la pièce remplit toujours sa tuile ; grande image : jamais plus
// d'un point par pixel de l'image.
describe("tuile de pièce : remplir, taille honnête, couleur des bords", () => {
  const HERO = { width: 358, height: 447.5 };
  const GRID = { width: 170, height: 212.5 };
  const CELL_4_5 = { width: 175, height: 219 };

  it("constantes : 4:5, 12 %, un point par pixel", () => {
    expect(TILE_RATIO).toBe(4 / 5);
    expect(FILL_TOLERANCE).toBe(0.12);
    expect(HERO_MAX_POINTS_PER_PIXEL).toBe(1);
  });

  it("permis : une grande photo 4:5 remplit la tuile, grande comme petite", () => {
    expect(fillsTile({ width: 1200, height: 1500 }, HERO, "hero")).toBe(true);
    expect(fillsTile({ width: 1200, height: 1500 }, GRID, "grid")).toBe(true);
  });

  it("refusé : une grande photo carrée (écart de 25 %) ne remplit pas, elle se pose sur son fond", () => {
    expect(fillsTile({ width: 1000, height: 1000 }, HERO, "hero")).toBe(false);
  });

  it("photo presque 4:5 (0,85, écart 6 %) mais petite (200 px) : refusé en grand, permis en grille", () => {
    const small = { width: 200, height: 200 / 0.85 };
    expect(fillsTile(small, HERO, "hero")).toBe(false);
    expect(fillsTile(small, GRID, "grid")).toBe(true);
  });

  it("dimensions inconnues ou nulles : ne remplit pas", () => {
    expect(fillsTile(null, HERO, "hero")).toBe(false);
    expect(fillsTile({ width: 0, height: 0 }, GRID, "grid")).toBe(false);
    expect(fillsTile(null, CELL_4_5, "grid")).toBe(false);
  });

  // Lot « fidélité aux maquettes » (décision 9), corrigée à la relecture : en grille, une photo plus large que la
  // tuile, jusqu'au carré, la remplit ; une photo plus haute n'est rognée que de 12 % au plus ; selon le ratio seul.
  describe("grilles : règle « recadrée » des maquettes, tolérance asymétrique (26 % en largeur, 12 % en hauteur)", () => {
    const CELL = CELL_4_5;
    it("constantes : 26 % pour une photo plus large, 12 % pour une photo plus haute", () => {
      expect(GRID_WIDE_FILL_TOLERANCE).toBe(0.26);
      expect(GRID_TALL_FILL_TOLERANCE).toBe(0.12);
    });
    it("permis : une photo carrée remplit la case (rognée de 10 % au plus de chaque côté)", () => {
      expect(fillsTile({ width: 1000, height: 1000 }, CELL, "grid")).toBe(true);
      expect(fillsTile({ width: 1000, height: 1000 }, GRID, "grid")).toBe(true);
    });
    it("permis : une photo 3:4 (un peu plus haute que la case, écart 6 %) la remplit", () => {
      expect(fillsTile({ width: 1500, height: 2000 }, CELL, "grid")).toBe(true);
    });
    it("refusé : une photo en pied 2:3 (écart 17 %) n'est pas rognée : ni tête ni pieds coupés", () => {
      expect(fillsTile({ width: 1000, height: 1500 }, CELL, "grid")).toBe(false);
      // Ratio 0,6 (écart 25 %, sous les 26 % du côté large) : toujours entière.
      expect(fillsTile({ width: 600, height: 1000 }, CELL, "grid")).toBe(false);
    });
    it("refusé : une photo 16:9 (au-delà de 26 %) n'est jamais recadrée, même en grille", () => {
      expect(fillsTile({ width: 1600, height: 900 }, CELL, "grid")).toBe(false);
    });
    it("refusé : une grande image carrée dans une tuile 4:5 (358 × 448) n'est pas recadrée", () => {
      expect(fillsTile({ width: 1000, height: 1000 }, { width: 358, height: 448 }, "hero")).toBe(false);
    });
    it("permis : une grande image carrée dans le cadre carré du Résultat (358 × 358), si la règle du point par pixel le permet", () => {
      expect(fillsTile({ width: 1000, height: 1000 }, { width: 358, height: 358 }, "hero")).toBe(true);
      // Une vignette de 260 px ne serait pas étirée sur 358 pt.
      expect(fillsTile({ width: 260, height: 260 }, { width: 358, height: 358 }, "hero")).toBe(false);
    });
    it("l'écart se mesure au cadre réel ; cadre pas encore mesuré : 4:5", () => {
      expect(fillsTile({ width: 1200, height: 1500 }, { width: 0, height: 0 }, "grid")).toBe(true);
      expect(fillsTile({ width: 1200, height: 1500 }, { width: 358, height: 358 }, "hero")).toBe(false);
    });
  });

  it("refusé : une vignette de 260 px n'est jamais étirée sur 358 pt dans une grande tuile", () => {
    const shown = honestSize({ width: 260, height: 260 }, HERO, "hero");
    expect(shown.width).toBeLessThanOrEqual(260);
    expect(shown.width).not.toBe(358);
    expect(shown).toEqual({ width: 260, height: 260 });
  });

  it("permis : une grande image prend toute la place du cadre (comme contain)", () => {
    expect(honestSize({ width: 1200, height: 1500 }, HERO, "hero")).toEqual(HERO);
    // Paysage : toute la largeur, hauteur au ratio.
    const wide = honestSize({ width: 2000, height: 1000 }, HERO, "hero");
    expect(wide.width).toBe(358);
    expect(wide.height).toBe(179);
  });

  it("grille : une vignette carrée de 200 px touche les deux bords (170 × 170), jamais rapetissée", () => {
    expect(honestSize({ width: 200, height: 200 }, GRID, "grid")).toEqual({ width: 170, height: 170 });
    // Même une très petite image remplit la largeur dans une grille.
    expect(honestSize({ width: 100, height: 100 }, GRID, "grid")).toEqual({ width: 170, height: 170 });
  });

  it("le ratio est conservé ; dimensions inconnues : le cadre", () => {
    const shown = honestSize({ width: 300, height: 450 }, HERO, "hero");
    expect(shown.width / shown.height).toBeCloseTo(300 / 450);
    expect(honestSize(null, HERO, "hero")).toEqual(HERO);
    expect(honestSize({ width: 0, height: 10 }, GRID, "grid")).toEqual(GRID);
  });

  it("couleur des bords : « #RRGGBB » seulement", () => {
    expect(edgeBackground("#F2F1EE")).toBe("#F2F1EE");
    for (const refused of ["red", "#FFF", "rgba(0,0,0,1)", "#F2F1EEAA", "", null, undefined]) {
      expect(edgeBackground(refused)).toBeNull();
    }
  });

  it("couleur des bords : refusé, une petite photo en grande image (bandes sur les quatre côtés : copie floue) ; permis, une photo qui touche le cadre", () => {
    // 200 × 300 px dans une grande image de 358 pt : 200 × 300 pt au centre, rien ne touche le cadre.
    expect(edgeColorApplies({ width: 200, height: 300 }, HERO, "hero")).toBe(false);
    expect(edgeColorApplies({ width: 300, height: 300 }, HERO, "hero")).toBe(false);
    // Assez grande : elle touche le cadre sur un axe.
    expect(edgeColorApplies({ width: 1000, height: 1000 }, HERO, "hero")).toBe(true);
    expect(edgeColorApplies({ width: 600, height: 1200 }, HERO, "hero")).toBe(true);
    // Grille : la photo touche toujours deux côtés ; taille ou cadre inconnus : oui.
    expect(edgeColorApplies({ width: 100, height: 100 }, GRID, "grid")).toBe(true);
    expect(edgeColorApplies(null, HERO, "hero")).toBe(true);
    expect(edgeColorApplies({ width: 200, height: 300 }, { width: 0, height: 0 }, "hero")).toBe(true);
    // Lot « photos sans bandes » : la règle passe par heroFraming (grande image seulement).
    expect(readFileSync(join(__dirname, "../src/lib/piece-image.ts"), "utf8")).toContain('const color = edgeColorApplies(natural, frame, "hero", maxPoints) ? edgeBackground(edgeColor) : null;');
  });
});

// Retours du build 4 (29 novembre 2026, lot « photos sans bandes ») : plus
// rien n'est étiré autour d'une photo ; grilles toujours pleines ; grande
// image entière (« whole », choix du fondateur) ou recadrée selon
// HERO_UNFILLED_PHOTO ; cadrage décidé une fois ; photo posée au pixel.
describe("photos sans bandes : le cadrage (lib/piece-image.ts)", () => {
  const tileSrc = readFileSync(join(__dirname, "../src/components/piece-tile.tsx"), "utf8");
  const SQUARE = { width: 388, height: 388 };
  const TALL = { width: 1000, height: 1500 }; // photo en pied 2:3
  const SQUARE_PHOTO = { width: 1000, height: 1000 };
  const WIDE = { width: 1600, height: 1200 }; // 4:3, la table
  const STUDIO = "#F2F2F2";

  describe("grilles : toujours pleines, quel que soit le format", () => {
    it("permis : en hauteur, carrée, en largeur → remplir, recadrée au centre", () => {
      expect(gridFraming()).toEqual({ kind: "fill" });
      // Aucun paramètre : ni le format, ni une couleur de fond ne peuvent la faire changer.
      expect(gridFraming.length).toBe(0);
    });
    it("refusé : une tuile de grille dont le cadrage dépend de la couleur des bords ou de la taille de la photo", () => {
      expect(tileSrc).toContain('const shown = variant === "grid" ? gridFraming() : (sight?.shown ?? null);');
      expect(tileSrc).not.toMatch(/fillsTile\(/);
      // La grille ne garde pas la taille de l'image (aucun redessin au chargement), et n'est jamais cachée. Version 9 :
      // l'arrivée de la photo lance seulement sa montée dans la case (un mouvement, aucun état : components/rise.tsx).
      expect(tileSrc).toContain('onImageSize={variant === "hero" ? (measured) => setNatural({ uri: imageKey, size: measured }) : emerge?.arrived}');
      const riseSrc = readFileSync(join(__dirname, "../src/components/rise.tsx"), "utf8");
      const arrived = riseSrc.slice(riseSrc.indexOf("const arrived = () => {"), riseSrc.indexOf("const arrivedRef = "));
      expect(arrived).toContain("Animated.timing(rise.value, { toValue: 1,");
      expect(arrived).not.toMatch(/\bset[A-Z]\w*\(/);
      // Une photo qui ne dit rien de son arrivée paraît quand même.
      expect(riseSrc).toContain("const guard = setTimeout(() => arrivedRef.current(), EMERGE_GUARD_MS);");
      expect(tileSrc).toContain('if (shown?.kind === "fill") foreground = { style: StyleSheet.absoluteFill, fit: "cover" };');
      expect(tileSrc).toContain('const undecided = variant === "hero" && sight === null;');
    });
  });

  describe("grande image", () => {
    it("constante : « whole » par défaut (choix du fondateur : « la entière ») ; refusé : « crop » par défaut", () => {
      expect(HERO_UNFILLED_PHOTO).toBe("whole");
      expect(HERO_UNFILLED_PHOTO).not.toBe("crop");
      // Sans mode donné, c'est la valeur par défaut qui joue : la photo en pied sans couleur reste entière.
      expect(heroFraming(TALL, SQUARE, null)).toEqual({ kind: "whole-on-tile" });
    });
    it("permis : dans les tolérances → remplir (carrée dans le carré, 4:5 dans une tuile 4:5), dans les deux modes", () => {
      expect(heroFraming(SQUARE_PHOTO, SQUARE, null)).toEqual({ kind: "fill" });
      expect(heroFraming({ width: 1200, height: 1500 }, { width: 358, height: 447.5 }, null, "whole")).toEqual({ kind: "fill" });
      expect(heroFraming({ width: 1200, height: 1500 }, { width: 358, height: 447.5 }, null, "crop")).toEqual({ kind: "fill" });
    });
    it("au-delà, couleur connue → entière sur cette couleur exacte (les deux valeurs de la constante)", () => {
      expect(heroFraming(TALL, SQUARE, STUDIO, "crop")).toEqual({ kind: "whole-on-color", color: STUDIO });
      expect(heroFraming(TALL, SQUARE, STUDIO, "whole")).toEqual({ kind: "whole-on-color", color: STUDIO });
      expect(heroFraming(WIDE, SQUARE, STUDIO)).toEqual({ kind: "whole-on-color", color: STUDIO });
    });
    it("refusé : une couleur mal formée compte comme inconnue", () => {
      expect(heroFraming(TALL, SQUARE, "red", "whole")).toEqual({ kind: "whole-on-tile" });
    });
    it("au-delà, sans couleur : « whole » montre entière sur le fond neutre, « crop » remplit", () => {
      expect(heroFraming(TALL, SQUARE, null, "whole")).toEqual({ kind: "whole-on-tile" });
      expect(heroFraming(WIDE, SQUARE, null, "whole")).toEqual({ kind: "whole-on-tile" });
      expect(heroFraming(TALL, SQUARE, null, "crop")).toEqual({ kind: "fill" });
      expect(heroFraming(WIDE, SQUARE, undefined, "crop")).toEqual({ kind: "fill" });
    });
    it("image seule (aucune plus nette à venir) : refusé, « crop » qui l'agrandit au-delà d'un point par pixel ; permis, la grande recadrée", () => {
      expect(heroFraming({ width: 260, height: 390 }, SQUARE, null, "crop")).toEqual({ kind: "whole-on-tile" });
      expect(heroFraming({ width: 1200, height: 1800 }, SQUARE, null, "crop")).toEqual({ kind: "fill" });
      // Une vignette carrée de 260 px seule n'est pas étirée sur 388 pt : entière, dans une petite boîte.
      expect(heroFraming({ width: 260, height: 260 }, SQUARE, null, "whole")).toEqual({ kind: "whole-on-tile" });
    });
    it("petite image seule qui ne touche aucun bord : la couleur du serveur ne vaut pas (deux côtés non mesurés)", () => {
      expect(heroFraming({ width: 200, height: 300 }, SQUARE, STUDIO, "whole")).toEqual({ kind: "whole-on-tile" });
    });
    it("taille ou cadre inconnus : rien n'est décidé (null : la photo n'est pas encore montrée)", () => {
      expect(heroFraming(null, SQUARE, STUDIO)).toBeNull();
      expect(heroFraming(TALL, { width: 0, height: 0 }, STUDIO)).toBeNull();
    });
  });

  // Relecture du tour 1 : la grande image ne doit JAMAIS changer de cadrage sous les yeux du membre (ni entière puis
  // recadrée quand l'originale arrive, ni contenue puis recadrée quand la taille devient connue).
  describe("aucun saut : le cadrage ne change pas quand l'originale remplace la vignette", () => {
    const pairs: Array<[string, { width: number; height: number }, { width: number; height: number }]> = [
      ["en pied 2:3", { width: 260, height: 390 }, { width: 1000, height: 1500 }],
      ["carrée", { width: 260, height: 260 }, { width: 1000, height: 1000 }],
      ["en largeur 3:2", { width: 320, height: 213 }, { width: 1500, height: 1000 }],
      ["4:5", { width: 240, height: 300 }, { width: 1200, height: 1500 }],
    ];
    const frames = [SQUARE, { width: 358, height: 447.5 }];
    for (const mode of ["whole", "crop"] as const) {
      for (const [name, thumb, hd] of pairs) {
        it(`permis (${mode}, ${name}) : même cadrage et même boîte pour la vignette et l'originale quand l'originale doit arriver`, () => {
          for (const frame of frames) {
            const a = heroFraming(thumb, frame, null, mode, true);
            const b = heroFraming(hd, frame, null, mode, true);
            expect(a).toEqual(b);
            if (a!.kind !== "fill") {
              const boxA = heroPhotoBox(thumb, frame, a!, 3, true);
              const boxB = heroPhotoBox(hd, frame, b!, 3, true);
              for (const key of ["left", "top", "width", "height"] as const) expect(Math.abs(boxA[key] - boxB[key])).toBeLessThanOrEqual(1);
            }
          }
        });
      }
    }
    it("refusé : l'ancienne règle (vignette jugée à sa résolution) faisait sauter la vignette carrée de 260 px d'entière à remplie", () => {
      // Sans originale annoncée, la vignette seule reste entière (anti-flou) ; avec elle, elle prend déjà sa place.
      expect(heroFraming({ width: 260, height: 260 }, SQUARE, null, "whole", false)).toEqual({ kind: "whole-on-tile" });
      expect(heroFraming({ width: 260, height: 260 }, SQUARE, null, "whole", true)).toEqual({ kind: "fill" });
      expect(heroFraming({ width: 260, height: 390 }, SQUARE, null, "crop", false)).toEqual({ kind: "whole-on-tile" });
      expect(heroFraming({ width: 260, height: 390 }, SQUARE, null, "crop", true)).toEqual({ kind: "fill" });
    });
    it("décision gardée : refusé, une taille (originale) ou une couleur arrivée après qui la change ; permis, une autre image repart de zéro", () => {
      const first = heroFirstSight(null, "vignette-a", { width: 260, height: 390 }, SQUARE, null, false, false)!;
      expect(first).toEqual({ key: "vignette-a", natural: { width: 260, height: 390 }, color: null, sharperComing: false, shown: { kind: "whole-on-tile" } });
      // L'originale arrive, puis la couleur des bords par la relecture, puis le filet : rien ne change (règle d'avant,
      // HERO_SHARPER_REFRAME à faux ; la seule exception, une fois, est testée plus bas).
      expect(heroFirstSight(first, "vignette-a", { width: 1000, height: 1500 }, SQUARE, STUDIO, true, true, "whole", false)).toBe(first);
      // Une couleur ou le filet arrivés après, même taille : rien ne change, exception comprise.
      expect(heroFirstSight(first, "vignette-a", { width: 260, height: 390 }, SQUARE, STUDIO, true, true)).toBe(first);
      // Avant toute taille, ou avant le cadre : rien n'est décidé (photo cachée).
      expect(heroFirstSight(null, "vignette-a", null, SQUARE, STUDIO, false, false)).toBeNull();
      expect(heroFirstSight(null, "vignette-a", TALL, { width: 0, height: 0 }, STUDIO, false, false)).toBeNull();
      // Couleur déjà connue à la décision (réouverture) : gardée ; mal formée : ignorée.
      expect(heroFirstSight(null, "vignette-a", TALL, SQUARE, STUDIO, false, false)!.shown).toEqual({ kind: "whole-on-color", color: STUDIO });
      expect(heroFirstSight(null, "vignette-a", TALL, SQUARE, "red", false, false)!.color).toBeNull();
      // Une autre pièce (autre vignette) : nouvelle décision, jamais celle de la précédente.
      expect(heroFirstSight(first, "vignette-b", null, SQUARE, null, false, false)).toBeNull();
      expect(heroFirstSight(first, "vignette-b", TALL, SQUARE, STUDIO, false, false)!.key).toBe("vignette-b");
    });
    // Relecture du tour 2 : l'originale apportée par la relecture (+6 s, +16 s) sur la pièce à l'écran ne doit pas
    // recadrer la grande image : « originale annoncée » fait partie de la décision.
    it("originale annoncée après la décision : permis, même cadrage et même boîte ; refusé, la valeur du moment qui la recadre", () => {
      for (const thumb of [{ width: 300, height: 300 }, { width: 225, height: 225 }, { width: 200, height: 300 }, { width: 300, height: 225 }]) {
        for (const mode of ["whole", "crop"] as const) {
          const frame = { width: 358, height: 358 };
          const first = heroFirstSight(null, "vignette-a", thumb, frame, null, false, false, mode)!;
          expect(first.sharperComing).toBe(false);
          expect(first.shown).toEqual(heroFraming(thumb, frame, null, mode, false));
          expect(heroFirstSight(first, "vignette-a", thumb, frame, null, true, false, mode)).toBe(first);
        }
      }
      // Refusé : avec la valeur du moment, la vignette carrée de 300 px sauterait d'entière à remplie.
      expect(heroFraming({ width: 300, height: 300 }, { width: 358, height: 358 }, null, "whole", false)).toEqual({ kind: "whole-on-tile" });
      expect(heroFraming({ width: 300, height: 300 }, { width: 358, height: 358 }, null, "whole", true)).toEqual({ kind: "fill" });
      // Originale déjà annoncée à la décision : retenue.
      expect(heroFirstSight(null, "vignette-a", TALL, SQUARE, null, true, false)!.sharperComing).toBe(true);
      // La tuile passe la valeur retenue, jamais celle du moment, et ne calcule aucun cadrage elle-même.
      expect(tileSrc).toContain("PixelRatio.get(), sight.sharperComing);");
      expect(tileSrc).not.toMatch(/heroPhotoBox\([^;\n]*, sharperComing\)/);
      expect(tileSrc).not.toMatch(/heroFraming\(/);
    });
    // Relecture du tour 3 (photosc3-0-1 et photosc3-0-2) : le filet de 4 s EST la décision de cette image.
    it("filet de secours : permis, contenue pour toujours pour cette image ; refusé, une taille arrivée après (vignette puis originale) qui la recadre", () => {
      const timedOut = heroFirstSight(null, THUMB, null, SQUARE, null, true, true)!;
      expect(timedOut.shown).toEqual({ kind: "contain" });
      expect(timedOut.natural).toBeNull();
      // photosc3-0-2 : la taille de la première image arrive après (elle était déjà peinte, contenue) : rien ne change.
      expect(heroFirstSight(timedOut, THUMB, { width: 200, height: 300 }, SQUARE, null, true, true)).toBe(timedOut);
      // photosc3-0-1 : puis l'originale (vignette lente, chargement en deux temps) : rien ne change non plus.
      expect(heroFirstSight(timedOut, THUMB, { width: 1000, height: 1500 }, SQUARE, null, true, true)).toBe(timedOut);
      // Permis : la taille et le filet dans le même rendu : rien n'était encore visible, la taille décide.
      expect(heroFirstSight(null, THUMB, TALL, SQUARE, null, true, true)!.shown).toEqual({ kind: "whole-on-tile" });
      // La fonction qui laissait tomber une décision déjà prise n'existe plus.
      expect(tileSrc).not.toContain("heroSizeDecides");
      expect(readFileSync(join(__dirname, "../src/lib/piece-image.ts"), "utf8")).not.toContain("heroSizeDecides");
    });
    it("filet de secours lié à l'image montrée : permis, une autre image (ou le retour à celle-ci) repart de zéro ; refusé, un filet gardé d'une image à l'autre", () => {
      expect(tileSrc).toContain("if (revealedKey !== null && revealedKey !== imageKey) setRevealedKey(null);");
      expect(tileSrc).toContain("const timedOut = revealedKey === imageKey;");
      expect(tileSrc.indexOf("setRevealedKey(null);")).toBeLessThan(tileSrc.indexOf("const sight = "));
      // Le filet n'est armé que tant que rien n'est décidé pour cette image.
      expect(tileSrc).toContain('const undecided = variant === "hero" && sight === null;');
      expect(tileSrc).toContain("const timer = setTimeout(() => setRevealedKey(imageKey), HERO_REVEAL_FALLBACK_MS);");
      // Relecture du tour 4 (photos-t4c1-1-2) : le minuteur n'est plus qu'un dernier recours, bien plus long.
      expect(tileSrc).toContain("const HERO_REVEAL_FALLBACK_MS = 15000;");
    });
    // Relecture du tour 4 (photos-t4c1-1-2) : le filet suit l'image, pas l'horloge.
    it("filet de secours lié au chargement : permis, une image chargée sans taille paraît dès son chargement ; refusé, une image encore en route révélée par un minuteur court", () => {
      expect(tileSrc).toContain("onImageLoadedWithoutSize={variant === \"hero\" ? (uri) => { if (uri === fallbackUri || uri === hdUri) setRevealedKey(imageKey); } : emerge?.arrived}");
      // Refusé : le minuteur de 4 s qui montrait une photo encore en chargement (bandes, coins carrés).
      expect(tileSrc).not.toContain("HERO_REVEAL_FALLBACK_MS = 4000");
      const image = readFileSync(join(__dirname, "../src/components/spot-image.tsx"), "utf8");
      // Signalé seulement quand le chargement ne donne pas de taille (sinon, c'est la taille qui décide), pour les trois images.
      expect(image).toContain("if (!naturalSize(event.source)) onImageLoadedWithoutSize?.(thumb);");
      expect(image).toContain("if (!naturalSize(event.source)) onImageLoadedWithoutSize?.(hd);");
      expect(image).toContain("if (uri && !naturalSize(event.source)) onImageLoadedWithoutSize?.(uri);");
      expect(image.match(/onImageLoadedWithoutSize\?\.\(/g)).toHaveLength(3);
    });
    // Relecture du tour 4 (photos-t4c1-1-1) : le filet utilise la couleur des bords déjà connue.
    it("filet de secours avec la couleur des bords connue : permis, entière sur cette couleur, figée ; refusé, contenue sur des bandes du fond neutre", () => {
      const white = heroFirstSight(null, THUMB, null, { width: 358, height: 358 }, "#FFFFFF", true, true)!;
      expect(white.shown).toEqual({ kind: "whole-on-color", color: "#FFFFFF" });
      expect(white.natural).toBeNull();
      expect(white.shown.kind).not.toBe("contain");
      // La taille, l'originale, une autre couleur arrivées ensuite : rien ne change.
      expect(heroFirstSight(white, THUMB, TALL, SQUARE, "#FFFFFF", true, true)).toBe(white);
      expect(heroFirstSight(white, THUMB, { width: 1000, height: 1500 }, SQUARE, STUDIO, false, true)).toBe(white);
      // Sans couleur (ou couleur mal formée) : contenue, comme avant.
      expect(heroFirstSight(null, THUMB, null, SQUARE, null, true, true)!.shown).toEqual({ kind: "contain" });
      expect(heroFirstSight(null, THUMB, null, SQUARE, "blanc", true, true)!.shown).toEqual({ kind: "contain" });
      // La tuile dessine ce filet coloré en plein cadre (aucune boîte sans taille), sur la couleur.
      expect(tileSrc).toContain('const background = shown?.kind === "whole-on-color" ? shown.color : null;');
      expect(tileSrc).toContain('else if (shown && shown.kind !== "contain" && sight?.natural) {');
    });
    it("la tuile : la décision unique, la photo cachée tant que rien n'est décidé, contenue après le filet", () => {
      expect(tileSrc).toContain('const sight = variant === "hero" ? heroFirstSight(firstSight, imageKey, naturalSize, frame, edgeColor, sharperComing, timedOut) : null;');
      expect(tileSrc).toContain("if (sight !== firstSight && sight !== null) {");
      expect(tileSrc).toContain("    setFirstSight(sight);\n  }");
      expect(tileSrc).toContain('const sharperComing = twoStepSources(size ?? "large", hdUri, fallbackUri) !== null;');
      expect(tileSrc).toContain('const shown = variant === "grid" ? gridFraming() : (sight?.shown ?? null);');
      expect(tileSrc).toContain("{ style: [StyleSheet.absoluteFill, shown === null ? styles.hidden : null], fit: \"contain\" }");
      expect(tileSrc).toContain("hidden: { opacity: 0 },");
      // Le cadre est connu avant la décision (il en fait partie).
      expect(tileSrc.indexOf("const [frame, setFrame] = ")).toBeGreaterThan(-1);
      expect(tileSrc.indexOf("const [frame, setFrame] = ")).toBeLessThan(tileSrc.indexOf("const sight = "));
    });
  });

  // Relecture du tour 3 : trois tours de suite, une correction partielle ouvrait un nouvel ordre d'événements où la
  // grande image changeait de cadrage sous les yeux du membre. La tuile est rejouée ici comme une machine à états pure
  // (mêmes appels que piece-tile.tsx), dans TOUS les ordres possibles des événements qu'elle peut vivre ; après le
  // premier rendu où la photo est visible, ce qui est montré (cadrage et boîte) ne change plus jamais pour cette image.
  describe("aucun saut, dans tous les ordres d'événements (machine à états de la tuile)", () => {
    type Ev = "cadre" | "vignette" | "originale" | "adresse-originale" | "couleur" | "filet";
    const view = (sight: ReturnType<typeof heroFirstSight>, frame: { width: number; height: number }): string => {
      if (!sight) return "cachée";
      const shown = sight.shown;
      if (shown.kind === "contain" || shown.kind === "fill") return shown.kind;
      // Filet de secours sur la couleur connue : contenue en plein cadre sur cette couleur (aucune boîte, taille inconnue).
      if (!sight.natural) return `${shown.kind} ${shown.kind === "whole-on-color" ? shown.color : ""} plein cadre`;
      return `${shown.kind} ${shown.kind === "whole-on-color" ? shown.color : ""} ${JSON.stringify(heroPhotoBox(sight.natural!, frame, shown, 3, sight.sharperComing))}`;
    };
    // Tous les sous-ensembles ordonnés : un événement absent = jamais arrivé (originale refusée, couleur jamais mesurée…).
    const orders = (events: Ev[]): Ev[][] => {
      const out: Ev[][] = [[]];
      const walk = (prefix: Ev[], rest: Ev[]) => {
        rest.forEach((ev, i) => {
          const next = [...prefix, ev];
          out.push(next);
          walk(next, [...rest.slice(0, i), ...rest.slice(i + 1)]);
        });
      };
      walk([], events);
      return out;
    };
    const shapes: Array<[string, { width: number; height: number }, { width: number; height: number }]> = [
      ["en pied 2:3", { width: 260, height: 390 }, { width: 1000, height: 1500 }],
      ["carrée", { width: 260, height: 260 }, { width: 1000, height: 1000 }],
      ["en largeur 3:2", { width: 320, height: 213 }, { width: 1500, height: 1000 }],
      ["4:5", { width: 240, height: 300 }, { width: 1200, height: 1500 }],
      ["petite seule", { width: 200, height: 300 }, { width: 200, height: 300 }],
    ];
    function replay(o: { thumb: { width: number; height: number }; hd: { width: number; height: number }; frame: { width: number; height: number }; mode: "whole" | "crop"; hdAtStart: boolean; edgeAtStart: boolean; reframe?: boolean }, events: Ev[]) {
      let frame = { width: 0, height: 0 };
      let natural: { width: number; height: number } | null = null;
      let naturalFrom: "vignette" | "originale" | null = null;
      let hdUri = o.hdAtStart;
      let edge: string | null = o.edgeAtStart ? STUDIO : null;
      let timedOut = false;
      let sight = null as ReturnType<typeof heroFirstSight>;
      let sizeBeforeTimeout = false;
      let edgeAtFallback = false;
      const views: string[] = [];
      const render = () => {
        sight = heroFirstSight(sight, THUMB, natural, frame, edge, hdUri, timedOut, o.mode, o.reframe === true);
        views.push(view(sight, frame));
      };
      render();
      for (const ev of events) {
        if (ev === "cadre") frame = o.frame;
        // SpotImage ne signale que l'image du dessus : la vignette n'est plus signalée une fois l'originale arrivée.
        if (ev === "vignette" && naturalFrom !== "originale") { natural = o.thumb; naturalFrom = "vignette"; }
        if (ev === "originale") { if (!hdUri) return null; natural = o.hd; naturalFrom = "originale"; }
        if (ev === "adresse-originale") hdUri = true;
        if (ev === "couleur") edge = STUDIO;
        // Le minuteur n'est armé que tant que rien n'est décidé (sinon il a été annulé).
        if (ev === "filet" && sight === null) { timedOut = true; edgeAtFallback = edge !== null; }
        if (!timedOut && natural && frame.width > 0) sizeBeforeTimeout = true;
        render();
      }
      return { views, sizeBeforeTimeout, edgeAtFallback };
    }
    let replayed = 0;
    for (const mode of ["whole", "crop"] as const) {
      for (const frame of [SQUARE, { width: 358, height: 447.5 }]) {
        for (const [name, thumb, hd] of shapes) {
          it(`${mode}, cadre ${frame.width}×${frame.height}, ${name} : cadrage figé dès que la photo paraît`, () => {
            for (const hdAtStart of [true, false]) {
              for (const edgeAtStart of [true, false]) {
                const events: Ev[] = ["cadre", "vignette", "originale", "filet"];
                if (!hdAtStart) events.push("adresse-originale");
                if (!edgeAtStart) events.push("couleur");
                for (const order of orders(events)) {
                  const run = replay({ thumb, hd, frame, mode, hdAtStart, edgeAtStart }, order);
                  if (!run) continue; // originale chargée avant que son adresse soit connue : impossible
                  replayed++;
                  const first = run.views.findIndex((v) => v !== "cachée");
                  if (first === -1) continue;
                  // Refusé : tout changement après la première apparition (y compris redevenir cachée).
                  for (const later of run.views.slice(first)) expect(later, `${order.join(" → ")}`).toBe(run.views[first]);
                  // Permis : en plein cadre (contenue, ou sur la couleur des bords si elle était connue) seulement si le
                  // filet est passé avant que taille et cadre soient connus.
                  const fallback = run.views[first] === "contain" || run.views[first].endsWith(" plein cadre");
                  expect(fallback, `${order.join(" → ")}`).toBe(!run.sizeBeforeTimeout);
                  // Refusé : le filet en bandes du fond neutre alors que la couleur des bords était déjà connue.
                  if (fallback) expect(run.views[first] === "contain", `${order.join(" → ")}`).toBe(!run.edgeAtFallback);
                }
              }
            }
          });
        }
      }
    }
    it("toutes les combinaisons ont bien été rejouées", () => {
      expect(replayed).toBeGreaterThan(20000);
    });
    // Retours du build 5 (HERO_SHARPER_REFRAME, allumé) : la même machine, avec la seule exception permise.
    let replayedReframe = 0;
    let reframedRuns = 0;
    for (const mode of ["whole", "crop"] as const) {
      for (const frame of [SQUARE, { width: 358, height: 447.5 }]) {
        for (const [name, thumb, hd] of shapes) {
          it(`image plus nette après coup (${mode}, ${frame.width}×${frame.height}, ${name}) : au plus un changement, seulement à l'arrivée de l'originale, jamais caché ensuite`, () => {
            for (const hdAtStart of [true, false]) {
              for (const edgeAtStart of [true, false]) {
                const events: Ev[] = ["cadre", "vignette", "originale", "filet"];
                if (!hdAtStart) events.push("adresse-originale");
                if (!edgeAtStart) events.push("couleur");
                for (const order of orders(events)) {
                  const run = replay({ thumb, hd, frame, mode, hdAtStart, edgeAtStart, reframe: true }, order);
                  if (!run) continue;
                  replayedReframe++;
                  const first = run.views.findIndex((v) => v !== "cachée");
                  if (first === -1) continue;
                  const after = run.views.slice(first);
                  const changes = after.filter((v, i) => i > 0 && v !== after[i - 1]).length;
                  // Refusé : deux changements, ou redevenir cachée.
                  expect(changes, order.join(" → ")).toBeLessThanOrEqual(1);
                  expect(after.includes("cachée"), order.join(" → ")).toBe(false);
                  if (changes === 1) {
                    reframedRuns++;
                    // Permis seulement juste après l'arrivée de l'originale (render n° i+1 suit l'événement n° i).
                    const at = after.findIndex((v, i) => i > 0 && v !== after[i - 1]) + first;
                    expect(order[at - 1], order.join(" → ")).toBe("originale");
                    // Jamais depuis le filet de secours (taille inconnue) ni depuis une photo déjà remplie.
                    expect(run.views[first] === "fill" || run.views[first] === "contain" || run.views[first].endsWith(" plein cadre"), order.join(" → ")).toBe(false);
                  }
                }
              }
            }
          });
        }
      }
    }
    it("image plus nette après coup : combinaisons rejouées, et l'exception a bien joué", () => {
      expect(replayedReframe).toBeGreaterThan(20000);
      expect(reframedRuns).toBeGreaterThan(0);
    });
    it("image plus nette après coup : permis une fois (petite vignette seule, puis grande image) ; refusé deux fois, ou constante à faux", () => {
      const small = heroFirstSight(null, "v", { width: 200, height: 260 }, SQUARE, null, false, false)!;
      expect(small.shown).toEqual({ kind: "whole-on-tile" });
      const sharp = heroFirstSight(small, "v", { width: 1000, height: 1300 }, SQUARE, null, true, false)!;
      expect(sharp).not.toBe(small);
      expect(sharp.reframed).toBe(true);
      expect(sharp.natural).toEqual({ width: 1000, height: 1300 });
      // Une seconde image encore plus grande : plus rien ne bouge.
      expect(heroFirstSight(sharp, "v", { width: 2000, height: 2600 }, SQUARE, null, true, false)).toBe(sharp);
      // Plus petite ou égale : rien.
      expect(heroFirstSight(small, "v", { width: 200, height: 260 }, SQUARE, null, true, false)).toBe(small);
      // Constante à faux : la règle d'avant.
      expect(heroFirstSight(small, "v", { width: 1000, height: 1300 }, SQUARE, null, true, false, "whole", false)).toBe(small);
      expect(HERO_SHARPER_REFRAME).toBe(true);
    });
    // Une autre pièce choisie sur la même tuile (grande carte du Résultat) ou une ligne de liste réutilisée : la clé
    // change. Mêmes appels que la tuile, avec la remise à zéro du filet (revealedKey) et la taille liée à son image.
    it("autre pièce sur la même tuile, retour à la première, ligne réutilisée : jamais la décision d'une autre image, aucun saut par image", () => {
      type Ev2 = "autre" | "retour" | "taille" | "filet";
      const all: Ev2[][] = [];
      const walk = (prefix: Ev2[], rest: Ev2[]) => {
        if (rest.length === 0) all.push(prefix);
        rest.forEach((ev, i) => walk([...prefix, ev], [...rest.slice(0, i), ...rest.slice(i + 1)]));
      };
      walk([], ["autre", "retour", "taille", "taille", "filet", "filet"]);
      const sizes: Record<string, { width: number; height: number }> = { A: TALL, B: WIDE };
      let checked = 0;
      for (const order of all) {
        if (order.indexOf("autre") > order.indexOf("retour")) continue;
        let key = "A";
        let natural: { uri: string; size: { width: number; height: number } } | null = null;
        let revealedKey: string | null = null;
        let firstSight = null as ReturnType<typeof heroFirstSight>;
        const seen: Array<[string, string]> = [];
        const render = () => {
          if (revealedKey !== null && revealedKey !== key) revealedKey = null;
          const sight = heroFirstSight(firstSight, key, natural?.uri === key ? natural.size : null, SQUARE, null, true, revealedKey === key);
          if (sight !== null) firstSight = sight;
          expect(sight === null || sight.key === key).toBe(true);
          seen.push([key, view(sight, SQUARE)]);
        };
        render();
        for (const ev of order) {
          if (ev === "autre") key = "B";
          if (ev === "retour") key = "A";
          if (ev === "taille") natural = { uri: key, size: sizes[key] };
          if (ev === "filet" && (firstSight === null || firstSight.key !== key)) revealedKey = key;
          render();
        }
        // Par passage sur une image (segment de même clé) : figé dès la première apparition.
        let start = 0;
        for (let i = 1; i <= seen.length; i++) {
          if (i === seen.length || seen[i][0] !== seen[start][0]) {
            const segment = seen.slice(start, i).map(([, v]) => v);
            const first = segment.findIndex((v) => v !== "cachée");
            if (first !== -1) for (const v of segment.slice(first)) expect(v, order.join(" → ")).toBe(segment[first]);
            start = i;
          }
        }
        checked++;
      }
      expect(checked).toBeGreaterThan(100);
    });
  });

  describe("photo entière : passe-partout, posée au pixel, sans fond d'une autre couleur", () => {
    it("permis : les quatre bords tombent sur des pixels entiers, écrans à 2 et 3 pixels par point", () => {
      // Capture 14 : tuile de 190 × 237,5 pt, photo 2:3 de 158,33 pt : marge de 15,83 pt = 47,5 pixels (un demi-pixel).
      const frame = { width: 190, height: 237.5 };
      const shown = { width: 237.5 * (2 / 3), height: 237.5 };
      for (const ratio of [2, 3]) {
        const box = photoBox(shown, frame, ratio);
        for (const edge of [box.left, box.top, box.left + box.width, box.top + box.height]) {
          expect(Math.abs(edge * ratio - Math.round(edge * ratio))).toBeLessThan(1e-9);
        }
        // Toujours centrée à un pixel près, de la bonne taille à un pixel près.
        expect(Math.abs(box.width - shown.width)).toBeLessThanOrEqual(1 / ratio);
        expect(Math.abs(frame.width - box.left - box.width - box.left)).toBeLessThanOrEqual(1 / ratio + 1e-9);
      }
      // Refusé : le demi-pixel de la capture 14 (47,5 pixels) n'est plus possible.
      expect(photoBox(shown, frame, 3).left * 3 % 1).toBe(0);
    });
    it("passe-partout : permis, sur le fond neutre la photo garde HERO_WHOLE_INSET de marge de chaque côté ; refusé, qu'elle touche un bord", () => {
      expect(HERO_WHOLE_INSET).toBe(12);
      for (const ratio of [2, 3]) {
        for (const natural of [TALL, WIDE]) {
          const box = heroPhotoBox(natural, SQUARE, { kind: "whole-on-tile" }, ratio, true);
          expect(box.left).toBeGreaterThanOrEqual(HERO_WHOLE_INSET - 1 / ratio);
          expect(box.top).toBeGreaterThanOrEqual(HERO_WHOLE_INSET - 1 / ratio);
          expect(SQUARE.width - box.left - box.width).toBeGreaterThanOrEqual(HERO_WHOLE_INSET - 1 / ratio);
          expect(SQUARE.height - box.top - box.height).toBeGreaterThanOrEqual(HERO_WHOLE_INSET - 1 / ratio);
          for (const edge of [box.left, box.top, box.left + box.width, box.top + box.height]) {
            expect(Math.abs(edge * ratio - Math.round(edge * ratio))).toBeLessThan(1e-9);
          }
        }
      }
      // Photo en pied 2:3 dans le carré de 388 : 364 pt de haut, centrée.
      const tall = heroPhotoBox(TALL, SQUARE, { kind: "whole-on-tile" }, 3, true);
      expect(tall.top).toBe(12);
      expect(tall.height).toBe(364);
      expect(tall.width / tall.height).toBeCloseTo(2 / 3, 2);
    });
    it("sur sa couleur unie : la photo va jusqu'au bord (aucun passe-partout : aucun raccord visible)", () => {
      const box = heroPhotoBox(TALL, SQUARE, { kind: "whole-on-color", color: STUDIO }, 3, true);
      expect(box.top).toBe(0);
      expect(box.height).toBe(388);
    });
    // Nouveau look (version 6) : la tuile n'a plus de bordure à elle (son trait est posé PAR-DESSUS, PhotoEdge) : la place
    // mesurée est exactement celle où la photo est posée.
    it("dans les deux thèmes : permis, la photo centrée dans le cadre mesuré (marges égales) ; refusé, une bordure de la tuile, qui décalerait la photo", () => {
      const frame = { width: 358, height: 358 };
      const box = heroPhotoBox(TALL, frame, { kind: "whole-on-tile" }, 3, true);
      expect(Math.abs(box.left - (frame.width - box.left - box.width))).toBeLessThanOrEqual(1 / 3 + 1e-9);
      expect(Math.abs(box.top - (frame.height - box.top - box.height))).toBeLessThanOrEqual(1 / 3 + 1e-9);
      // Refusé : avec une bordure, la marge du bas serait plus fine de deux filets.
      const b = 1 / 3;
      const inside = { width: frame.width - 2 * b, height: frame.height - 2 * b };
      expect(box.top - (inside.height - box.top - box.height)).toBeCloseTo(2 * b, 5);
      expect(tileSrc).not.toMatch(/borderWidth|borderColor/);
      expect(tileSrc).toMatch(/const tile = \([^)]*\): ViewStyle => \(\{[^}]*padding: 0,\n\}\);/);
    });
    it("image seule trop petite : jamais plus d'un point par pixel, même dans le passe-partout", () => {
      const box = heroPhotoBox({ width: 260, height: 260 }, SQUARE, { kind: "whole-on-tile" }, 3, false);
      expect(box.width).toBeLessThanOrEqual(260);
      expect(box.height).toBeLessThanOrEqual(260);
    });
    it("refusé : la plinthe (ou toute autre couleur) sous la photo ; permis : rien dessous, la boîte au pixel, coins arrondis et trait très fin", () => {
      expect(tileSrc).not.toMatch(/foreground = \{[^\n]*backgroundColor/);
      expect(tileSrc).toContain("const box = heroPhotoBox(sight.natural, frame, shown, PixelRatio.get(), sight.sharperComing);");
      expect(tileSrc).toContain('shown.kind === "whole-on-tile" ? (framed ? styles.wholeInFrame : styles.wholeOnTile) : null');
      // Nouveau look (version 6) : la photo est posée sur la page, avec les coins de la tuile ; au Résultat (`framed`),
      // elle garde son cadre du fond neutre et un arrondi plus petit que lui.
      expect(tileSrc).toContain('wholeOnTile: { borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },');
      expect(tileSrc).toContain('wholeInFrame: { borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden" },');
      expect(tileSrc).toContain('variant === "hero" && !framed && (sight?.shown.kind ?? "contain") !== "contain" ? styles.settled : null,');
      expect(tileSrc).toContain('settled: { backgroundColor: "transparent" },');
      // Le trait très fin suit la photo posée sur la page, par-dessus elle, sans jamais prendre un toucher ni être lu.
      expect(tileSrc).toContain('if (shown.kind === "whole-on-tile" && !framed) edge = { ...edge, box };');
      expect(tileSrc).toContain("<PhotoEdge corner={edge.corner} style={edge.box} />");
      const edgeSrc = readFileSync(join(__dirname, "../src/components/photo-edge.tsx"), "utf8");
      expect(edgeSrc).toContain('pointerEvents="none"');
      expect(edgeSrc).toContain("borderWidth: StyleSheet.hairlineWidth, borderColor: color.lisere");
    });
    it("plus aucun style ni élément de « bord prolongé » dans la tuile", () => {
      expect(tileSrc).not.toMatch(/edgeBands|\bband\.|bandCopy|blurRadius|EDGE_(STRIP|BLUR|INSET)/);
    });
  });
});
