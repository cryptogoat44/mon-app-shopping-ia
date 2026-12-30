import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Retours du fondateur sur le build 11 (16 décembre 2026) — le parcours de Spotter et la page d'un résultat :
// - points 17, 19 et 20 : un vrai retour à l'étape précédente (la vidéo au même moment, la photo entourée), jamais
//   l'accueil de Spotter ; « Fermer » quitte toujours tout ; « Une autre pièce de cette vidéo › » revient à la vidéo
//   restée dessous (lecteur officiel, vidéo de la galerie) et la reprend, sans rouvrir d'image figée ;
// - point 5 : « Je l'ai achetée » ouvre la feuille commune « Dans quelle catégorie ? », plus de sous-menu par-dessus ;
// - point 7 : « Gardée » se touche pour retirer la pièce des Envies, avec « Annuler » (croquis 41) ;
// - point 21 : la photo d'un résultat rouvert depuis l'historique s'ouvre en grand ; le pincement n'y referme plus la page ;
// - point 23 : la ligne des boutiques qui arrivent après les premières propositions.
// Pas de rendu ici (vitest.config.ts) : les règles pures sont appelées, les écrans lus comme du texte.
vi.mock("../src/lib/spot-draft", () => ({ clearDraft: vi.fn() }));

import { clearDraft } from "../src/lib/spot-draft";
import { backOneStep, closeSpotter, returnToVideo, routeBelow, stepsBackTo, videoStepBelow } from "../src/lib/spot-navigation";
import { VIDEO_RETURN_MAX_MS, forgetVideoReturn, requestVideoReturn, takeVideoReturn } from "../src/lib/spot-return";
import { isOneStepBack } from "../src/lib/back-step";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");
const stack = (...names: string[]) => ({ index: names.length - 1, routes: names.map((name) => ({ name })) });

beforeEach(() => {
  forgetVideoReturn();
  vi.mocked(clearDraft).mockClear();
});

describe("la pile du parcours : où est l'étape d'avant", () => {
  it("lecteur officiel (iPhone) : la vidéo juste sous les résultats", () => {
    expect(videoStepBelow(stack("(tabs)", "spot/lecteur", "spot/result"))).toEqual({ step: "spot/lecteur", count: 1 });
  });

  it("lecteur du site ou d'Android : la photo du moment entre les deux (« lancer ») est traversée", () => {
    expect(videoStepBelow(stack("(tabs)", "spot/lecteur", "spot/lancer", "spot/result"))).toEqual({ step: "spot/lecteur", count: 2 });
  });

  it("vidéo de la galerie : le choix du moment, sous « Entourez la pièce »", () => {
    expect(videoStepBelow(stack("(tabs)", "spot/video", "spot/ciblage", "spot/result"))).toEqual({ step: "spot/video", count: 2 });
    expect(stepsBackTo(stack("(tabs)", "spot/video", "spot/ciblage", "spot/result"), ["spot/ciblage"])).toBe(1);
  });

  it("refusé : sortir du parcours (résultat rouvert depuis l'historique, un autre écran, une autre page de résultats)", () => {
    expect(videoStepBelow(stack("(tabs)", "spot/result"))).toBeNull();
    expect(videoStepBelow(stack("(tabs)", "spot/video", "envie", "spot/result"))).toBeNull();
    expect(videoStepBelow(stack("spot/lecteur", "spot/result", "spot/result"))).toBeNull();
    expect(videoStepBelow(null)).toBeNull();
    expect(videoStepBelow({ routes: [] })).toBeNull();
  });

  it("l'écran affiché est celui de `index` (la pile peut porter des écrans au-dessus)", () => {
    expect(videoStepBelow({ index: 1, routes: [{ name: "spot/lecteur" }, { name: "spot/result" }, { name: "envie" }] })).toEqual({ step: "spot/lecteur", count: 1 });
    expect(routeBelow(stack("(tabs)", "spot/lancer", "spot/result"))).toBe("spot/lancer");
    expect(routeBelow(stack("spot/result"))).toBeNull();
  });
});

describe("« Une autre pièce de cette vidéo › » : retour à la vidéo, qui reprend", () => {
  it("retire les écrans au-dessus (sans changer les paramètres du lecteur) et demande la reprise au lecteur seulement", () => {
    const router = { dismiss: vi.fn() };
    returnToVideo(router as unknown as Parameters<typeof returnToVideo>[0], { step: "spot/lecteur", count: 2 });
    expect(router.dismiss).toHaveBeenCalledWith(2);
    expect(takeVideoReturn("spot/video")).toBe(false);
    expect(takeVideoReturn("spot/lecteur")).toBe(true);
    // Une seule fois.
    expect(takeVideoReturn("spot/lecteur")).toBe(false);
  });

  it("une demande trop ancienne n'est plus lue (retour coupé, écran fermé entre-temps)", () => {
    requestVideoReturn("spot/lecteur", 1_000);
    expect(takeVideoReturn("spot/lecteur", 1_000 + VIDEO_RETURN_MAX_MS + 1)).toBe(false);
    expect(takeVideoReturn("spot/lecteur", 1_000 + 1)).toBe(false);
    requestVideoReturn("spot/lecteur", 5_000);
    expect(takeVideoReturn("spot/lecteur", 5_000 + VIDEO_RETURN_MAX_MS)).toBe(true);
  });

  it("le lien des résultats : la trace du lecteur officiel, ou la vidéo de la galerie restée dessous ; un seul lien", () => {
    const screen = source("app/(app)/spot/result.tsx");
    expect(screen).toContain("const videoBelow = videoStepBelow(resultNavigation.getState());");
    expect(screen).toContain('const galleryVideo = !anotherTarget && corrections.context.hasVideo && videoBelow?.step === "spot/video" ? videoBelow : null;');
    // (Celui de l'attente, invisible et intouchable, ne fait que garder sa place : onPress={noop}.)
    expect(screen.match(/<AnotherPieceButton (?![^>]*onPress=\{noop\})/g)).toHaveLength(1);
    const link = source("components/another-piece-link.tsx");
    // Recette du build 12 (point 48) : la recherche de la page quittée part avec la demande (« ‹ » de la vidéo la rouvre).
    expect(link).toContain("if (target.playerBelow && target.backTo) return returnToVideo(router, target.backTo, target.searchId);");
    expect(link).toContain('backTo: step?.step === "spot/lecteur" ? step : null');
    // « Choisir un autre moment » (« Ce n'est pas la bonne pièce ? ») : le même choix du moment, plus un second par-dessus.
    const corrections = source("components/spot-corrections.tsx");
    expect(corrections).toContain('if (below?.step === "spot/video") return returnToVideo(router, below);');
  });

  it("le lecteur, revenu au premier plan sur cette demande : la zone s'efface et la vidéo reprend (des photos : la zone seule)", () => {
    const spot = source("components/official-spot.tsx");
    // Recette du build 12 (point 48) : la demande lue une fois, avec la recherche de la page quittée.
    // Relecture finale : la recherche retenue départagée par la clé vue au dernier passage au premier plan.
    expect(spot).toMatch(/const back = takeVideoReturnFrom\("spot\/lecteur"\);\s*const key = startKeyNow\.current;\s*setResultBehind\(resultBehindOnFocus\(\{ request: back, startKey: key, focusedKey: focusedKey\.current \}\)\);\s*focusedKey\.current = key;\s*if \(back\) resumeFromResults\.current\(\);/);
    const resume = spot.slice(spot.indexOf("resumeFromResults.current = () => {"), spot.indexOf("useFocusEffect(", spot.indexOf("resumeFromResults.current = () => {")));
    expect(resume).toContain("if (canPlay) return playWhenFree();");
    expect(resume).toContain("clearZone();");
    // Refusé : rouvrir le lecteur ou reposer la copie figée du moment (« on retombe sur une image »).
    expect(resume).not.toMatch(/router\.|momentImage|setPosed/);
  });
});

describe("« ‹ » et le geste : l'étape d'avant ; « Fermer » : tout le parcours", () => {
  it("« ‹ » revient d'un écran ; sans écran dessous (page rechargée sur le site), Spotter, comme « Fermer »", () => {
    const back = vi.fn();
    const dismissTo = vi.fn();
    backOneStep({ canGoBack: () => true, back, dismissTo } as unknown as Parameters<typeof backOneStep>[0]);
    expect(back).toHaveBeenCalledTimes(1);
    expect(dismissTo).not.toHaveBeenCalled();
    backOneStep({ canGoBack: () => false, back, dismissTo } as unknown as Parameters<typeof backOneStep>[0]);
    expect(back).toHaveBeenCalledTimes(1);
    expect(dismissTo).toHaveBeenCalledWith("/");
    expect(clearDraft).toHaveBeenCalledTimes(1);
    closeSpotter({ dismissTo } as unknown as Parameters<typeof closeSpotter>[0]);
    expect(dismissTo).toHaveBeenLastCalledWith("/");
  });

  it("résultats : « ‹ » à gauche (l'étape d'avant), « Fermer » à droite ; la pastille du croquis 29 à sa place quand elle paraît", () => {
    const screen = source("app/(app)/spot/result.tsx");
    const nav = screen.slice(screen.indexOf("const renderNav = "), screen.indexOf("const nav = renderNav("));
    expect(nav).toContain("onPress={() => backOneStep(router)}");
    expect(nav).toContain('testID="resultats-retour"');
    expect(nav).toContain("onPress={() => closeSpotter(router)}");
    expect(nav).toContain('testID="resultats-fermer"');
    expect(nav.indexOf("backOneStep")).toBeLessThan(nav.indexOf("closeSpotter"));
    expect(screen).toContain("const pillWidth = windowWidth - NAV_BACK_ZONE - space.sm;");
    expect(screen).toContain("maxWidth: pillWidth }");
  });

  it("un retour d'un écran (le geste d'iOS retenu, « ‹ », le retour d'Android) ; tout autre départ repart tel quel", () => {
    expect(isOneStepBack({ type: "GO_BACK" })).toBe(true);
    expect(isOneStepBack({ type: "POP", payload: { count: 1 } })).toBe(true);
    expect(isOneStepBack({ type: "POP" })).toBe(true);
    expect(isOneStepBack({ type: "POP", payload: { count: 2 } })).toBe(false);
    // « Fermer » (router.dismissTo), un partage qui arrive, une page poussée.
    expect(isOneStepBack({ type: "POP_TO", payload: { name: "(tabs)" } })).toBe(false);
    expect(isOneStepBack({ type: "POP_TO_TOP" })).toBe(false);
    expect(isOneStepBack({ type: "NAVIGATE" })).toBe(false);
    expect(isOneStepBack(null)).toBe(false);
  });

  it("lecteur, pièce entourée : « ‹ » et le geste reviennent à la vidéo au même moment, sur place ; jamais pendant une recherche", () => {
    const spot = source("components/official-spot.tsx");
    // Recette du build 12 (point 48) : la même retenue sert aussi à rouvrir la page des résultats quittée par « Une autre
    // pièce » (tests/recette-b12-video.test.ts) ; la pièce entourée garde l'étape sur place.
    expect(spot).toContain("const backKind = playerBack({ circled: circledNow, resultBehind });");
    expect(spot).toContain('if (backKind === "step") return stepBack();');
    expect(spot).toContain('useBackStep(backKind !== "leave" && !searchUnderway(question.flow), backOne);');
    expect(spot).toContain("<SpotFlowHeader onBack={goBack} onClose={question.flow.close} />");
    const step = spot.slice(spot.indexOf("const stepBack = useCallback(() => {"), spot.indexOf("useBackStep("));
    expect(step).toContain("if (hook.card) return unfreeze();");
    expect(step).toContain("if (canPlay) return otherMoment();");
    expect(step).toContain("clearZone();");
    expect(spot).toContain("if (circledNow) return stepBack();");
    const hook = source("lib/use-back-step.ts");
    expect(hook).toContain('import { usePreventRemove } from "expo-router/react-navigation";');
    expect(hook).toContain("if (isOneStepBack(data.action)) stepRef.current();");
    expect(hook).toContain("navigation.dispatch(released as Parameters<typeof navigation.dispatch>[0]);");
  });

  it("« Entourer à nouveau » : l'écran où l'on a entouré, juste dessous, retrouvé tel quel ; sinon il s'ouvre (`again`)", () => {
    const corrections = source("components/spot-corrections.tsx");
    const reframe = corrections.slice(corrections.indexOf("function reframe()"), corrections.indexOf("const actions: Record<Correction, Action>"));
    expect(reframe).toContain('if (below === "spot/ciblage" || below === "spot/lancer") return router.back();');
    expect(reframe.indexOf("router.back()")).toBeLessThan(reframe.indexOf("router.replace("));
  });
});

describe("point 5 : « Je l'ai achetée » → la feuille commune « Dans quelle catégorie ? »", () => {
  const sheet = source("components/category-sheet.tsx");

  it("la feuille commune (croquis 27) : son titre, une ligne par catégorie ; le choix part une fois la feuille redescendue", () => {
    expect(sheet).toContain("<Sheet ref={sheet} visible={visible} onClose={onClose} title={t.result.categoryTitle}");
    expect(sheet).toContain("{VAULT_CATEGORIES.map((category) => (");
    expect(sheet).toContain("<SheetRow key={category} label={t.vaultLabels.categories[category]} onPress={() => choose(category)}");
    expect(sheet).toMatch(/sheet\.current\?\.close\(\(\) => \{\s+onClose\(\);\s+onChoose\(category\);\s+\}\);/);
    // Sur l'iPhone, la feuille monte une fois le menu d'iOS replié (une fenêtre demandée pendant son repli n'est pas montrée).
    expect(sheet).toContain('if (Platform.OS === "ios") setTimeout(run, NATIVE_MENU_CLOSE_MS);');
  });

  it("résultat : « Plus » et l'appui long sur une carte ; refusé : un sous-menu des catégories", () => {
    const screen = source("app/(app)/spot/result.tsx");
    expect(screen).toContain("afterMenuCloses(() => setCategoryTarget({ piece: target, hold }));");
    expect(screen).toContain("<CategorySheet");
    expect(screen).toContain("void handleBought(categoryShown.piece, category);");
    expect(screen).not.toContain("VAULT_CATEGORIES");
    expect(screen).not.toMatch(/submenu: categoryActions/);
  });

  it("la fiche d'une envie : la même feuille, depuis sa case ; plus de menu déroulant ici et une feuille là", () => {
    const bought = source("components/wish-bought-button.tsx");
    expect(bought).toMatch(/<ActionCell\s+icon=\{\(tint\) => <BagCheckIcon size=\{ACTION_ROW_ICON_SIZE\} tint=\{tint\} strokeWidth=\{1\.5\} \/>\}\s+label=\{t\.result\.markAsBought\}\s+onPress=\{\(\) => setChoosing\(true\)\}\s+busy=\{adding\}\s+testID="envie-je-l-ai-achetee"\s+\/>/);
    expect(bought).toContain("<CategorySheet visible={choosing} onClose={() => setChoosing(false)} onChoose={(category) => void handleChoose(category)} />");
    expect(bought).not.toContain("ActionCellMenu");
  });
});

describe("point 7 : « Gardée » se touche pour retirer la pièce des Envies (croquis 41)", () => {
  const unkeep = source("lib/use-unkeep-piece.ts");

  it("« Annuler » 4 s : retirée à l'écran tout de suite, le serveur ne l'efface qu'à la fin du message", () => {
    expect(unkeep).toContain('kind: "wish",');
    expect(unkeep).toContain("send: () => deleteWishlistItem(id),");
    expect(unkeep).toContain("message: t.wishlistItem.removed,");
    expect(unkeep).toContain("onUndone: handlers.onRestored,");
    expect(unkeep.indexOf("handlers.onRemoved(id);\n      removeWithUndo({")).toBeGreaterThan(-1);
  });

  it("sa publication partirait aussi : l'alerte au centre d'abord (R3), rien n'est retiré avant le bouton rouge", () => {
    expect(unkeep).toContain("withPost = (await fetchWishlistItem(wishId)).sharedPost !== null;");
    const confirm = unkeep.slice(unkeep.indexOf("if (withPost) {"), unkeep.indexOf("Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});\n      handlers.onRemoved(id);"));
    expect(confirm).toContain("confirmDestructive({");
    expect(confirm).toContain("message: t.wishlistItem.removeConfirmWithPost,");
    expect(confirm.indexOf("onConfirm:")).toBeLessThan(confirm.indexOf("handlers.onRemoved(id);"));
  });

  it("l'Envie d'une pièce gardée avant cette visite est retrouvée par le serveur (« Garder » rend la même), sans route nouvelle", () => {
    expect(unkeep).toContain("wishId ??= (await addToWishlist(withoutReadPrice(piece)))?.id ?? null;");
    expect(unkeep).not.toMatch(/\bfetch\(|authorizedFetch/);
  });

  it("résultat : la case « Gardée » allumée, occupée le temps de retrouver l'Envie ; « Garder » pendant les 4 s vaut « Annuler »", () => {
    const screen = source("app/(app)/spot/result.tsx");
    expect(screen).toContain("if (kept.has(piece.id)) return void handleUnkeep(piece);");
    expect(screen).toContain('if (pendingWish && removals.cancel("wish", pendingWish)) return keptWishes.get(shown.id) ?? { wishId: pendingWish, alert: "none" };');
    // Le retrait en attente est annulé dès qu'on garde la pièce, d'où qu'on la garde (« Publier sur mon profil » compris).
    const keep = screen.slice(screen.indexOf("async function keepPiece("), screen.indexOf("const piece = withoutReadPrice(shown);"));
    expect(keep).toContain("removals.cancel(\"wish\", pendingWish)");
    expect(screen).toContain("accessibilityHint={kept.has(piece.id) ? t.result.keptRemoveHint : undefined}");
    expect(screen).toContain('{ key: "keep", label: t.wishlistItem.remove, systemImage: "minus.circle", onPress: () => void handleUnkeep(target) }');
    expect(fr.result.keptRemoveHint).toBe("Touchez deux fois pour la retirer de vos Envies.");
    expect(en.result.keptRemoveHint).toBe("Double-tap to remove it from your Wishlist.");
  });

  it("« Garder » puis « Gardée » touchées vite (recette du build 12) : le retrait attend l'Envie en cours de création ; la ligne « Ajoutée à vos Envies » jamais sous « Garder »", () => {
    const screen = source("app/(app)/spot/result.tsx");
    const unkeep = screen.slice(screen.indexOf("async function handleUnkeep("), screen.indexOf("async function keepCard("));
    expect(unkeep).toContain("const keeping = keepsInFlight.current.get(target.id);");
    // La case occupée pendant l'attente ; « Garder » en échec : rien à retirer.
    expect(unkeep).toContain("setUnkeepBusy(target.id);");
    expect(unkeep).toContain("if (!saved) return;");
    expect(unkeep.indexOf("const saved = await keeping;")).toBeLessThan(unkeep.indexOf("await unkeepPiece(target, {"));
    // L'attente se termine quand « Garder » a fini : l'Envie et la ligne posées (réussite), ou « Garder » revenu (échec).
    const keep = screen.slice(screen.indexOf("async function keepPiece("), screen.indexOf("function startKeep("));
    expect(keep).toContain("const settle = startKeep(shown.id);");
    expect(keep.indexOf("settle(saved);")).toBeGreaterThan(keep.indexOf("setKeptSaved((prev) => new Set(prev).add(piece.id));"));
    expect(keep.indexOf("settle(null);")).toBeGreaterThan(keep.indexOf("} catch {"));
    // Pas de proposition des notifications pour une pièce qu'on est en train de retirer.
    expect(keep).toContain('if (origin === "save" && !asked && alert && !tryonOpen.current && !unkeepAfterKeep.current.has(piece.id)) {');
    expect(screen).toContain("{kept.has(piece.id) && keptSaved.has(piece.id) ? (");
  });

  // Ménage d'avant le build 16 (erreurs-7) : l'annulation était juste, mais « Retirée de vos Envies · Annuler » restait
  // jusqu'à 4 s à côté d'une pièce « Gardée », et son bouton ne faisait plus rien. Comme la carte du Fil (post-card.tsx).
  it("« Garder » de nouveau pendant les 4 s : « Gardée » remplace « Retirée… · Annuler », une seule fois, et jamais pour une vraie nouvelle garde", () => {
    const screen = source("app/(app)/spot/result.tsx");
    const button = screen.slice(screen.indexOf("async function handleKeep()"), screen.indexOf("function onKeptNoticeLayout("));
    expect(button).toContain('if (pendingWish && removals.cancel("wish", pendingWish)) return void showToast(t.result.kept);');
    // Le seul message de « Garder » sur la grande carte : une pièce qui vient d'être gardée a déjà la ligne « Ajoutée à vos Envies ».
    // 30 décembre 2026 : l'autre est l'échec, seulement quand la cabine de l'essayage couvre la page.
    expect(button.match(/showToast\(/g)).toHaveLength(2);
    expect(button).toContain("if (tryonOpen.current) showToast(t.result.keepError);");
    // Pas dans keepPiece : l'appui long sur une carte et « Publier sur mon profil » ont déjà leur propre message.
    const keep = screen.slice(screen.indexOf("async function keepPiece("), screen.indexOf("function startKeep("));
    expect(keep).not.toContain("showToast(");
    const actions = source("components/recent-search-actions.tsx");
    const tile = actions.slice(actions.indexOf("keep: (entry) => {"), actions.indexOf("send: (entry) => {"));
    expect(tile).toContain('if (pendingWish && removals.cancel("wish", pendingWish)) return showToast(t.result.kept);');
    const publish = actions.slice(actions.indexOf("async function publish("), actions.indexOf("async function shareLink("));
    expect(publish).not.toContain("t.result.kept)");
  });

  it("« Récemment spottées » : « Retirer de mes Envies » dans le menu d'une case gardée (accueil et recherche), jamais en rouge", () => {
    const actions = source("components/recent-search-actions.tsx");
    expect(actions).toContain("unkeep: (entry) => {");
    expect(actions).toContain("kept: (entry.kept === true || keptHere.has(entry.piece.id)) && !unkeptHere.has(entry.piece.id),");
    expect(source("lib/native-menus.ts")).toContain('if (handlers.unkeep) actions.push({ key: "unkeep", label: t.wishlistItem.remove, systemImage: "minus.circle", onPress: handlers.unkeep });');
    for (const file of ["components/recent-searches.tsx", "components/history-search-mode.tsx"])
      expect(source(file), file).toContain('unkeep: pieceActions.unkeep && (state?.kind === "kept" || state?.kind === "drop") ? () => pieceActions.unkeep?.(entry) : undefined,');
  });
});

describe("point 21 et point 23", () => {
  it("la photo s'ouvre en grand d'un toucher ; la page rouverte par l'effet « zoom » ne se referme que depuis le bord gauche", () => {
    expect(source("components/image-viewer.tsx")).toContain("onPress={onOpen}");
    const screen = source("app/(app)/spot/result.tsx");
    expect(screen).toContain('import { useLocalSearchParams, useNavigation, usePreventZoomTransitionDismissal, useRouter } from "expo-router";');
    expect(screen).toContain("usePreventZoomTransitionDismissal({ unstable_dismissalBoundsRect: ZOOM_DISMISS_EDGE });");
  });

  it("les premières propositions d'abord ; la ligne dit que d'autres boutiques arrivent", () => {
    expect(fr.result.shopsPending).toBe("D'autres boutiques arrivent…");
    expect(en.result.shopsPending).toBe("More shops on the way…");
  });
});
