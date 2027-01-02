import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRemovalQueue, collectionWishKey, SETTLE_AFTER_SEND_MS, UNDO_WINDOW_MS, type Removal } from "../src/lib/undo-removal";
import { sheetActionCost, successCorrections, successSheetActions, type CorrectionContext } from "../src/lib/spot-corrections";
import { previousZone, zoneFromCrop, WHOLE_IMAGE_ZONE } from "../src/lib/piece-trace";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

// Croquis 41 « Annuler plutôt que confirmer » et 42 « Mauvais résultat : un seul endroit » (validés par le fondateur le
// 16 décembre 2026 ; analyse « expérience » n° 11 et n° 13).

/** Une file avec une horloge à la main : les minuteries ne partent que quand le test le dit. */
function queueWithClock() {
  const timers: { run: () => void; ms: number }[] = [];
  const queue = createRemovalQueue((run, ms) => timers.push({ run, ms }));
  return { queue, flushTimers: () => timers.splice(0).forEach((timer) => timer.run()), timers };
}

function removal(overrides: Partial<Removal> = {}) {
  const calls: string[] = [];
  const value: Removal = {
    kind: "wish",
    id: "w1",
    send: async () => {
      calls.push("send");
    },
    onUndone: () => calls.push("undone"),
    onSent: () => calls.push("sent"),
    onFailed: () => calls.push("failed"),
    ...overrides,
  };
  return { value, calls };
}

describe("croquis 41 : retirer tout de suite, « Annuler » 4 s, l'appel à la fin du message (lib/undo-removal.ts)", () => {
  it("4 s pour « Annuler » : le temps du message court (croquis 56, 5 s avant)", () => {
    expect(UNDO_WINDOW_MS).toBe(4000);
  });

  it("caché tout de suite, rien n'est envoyé avant la fin du message ; « Annuler » le rend sans aucun appel", async () => {
    const { queue } = queueWithClock();
    const { value, calls } = removal();
    const handle = queue.begin(value);
    expect(queue.hidden("wish", "w1")).toBe(true);
    expect(calls).toEqual([]);
    expect(handle.undo()).toBe(true);
    expect(queue.hidden("wish", "w1")).toBe(false);
    // Le message s'en va ensuite (« Annuler » touché l'efface) : plus rien ne part.
    expect(await handle.send()).toBe("undone");
    expect(calls).toEqual(["undone"]);
  });

  it("la fin du message envoie l'appel une seule fois ; trop tard pour « Annuler » ensuite", async () => {
    const { queue } = queueWithClock();
    const { value, calls } = removal();
    const handle = queue.begin(value);
    const [first, second] = await Promise.all([handle.send(), handle.send()]);
    expect([first, second]).toEqual(["sent", "sent"]);
    expect(calls).toEqual(["send", "sent"]);
    expect(handle.undo()).toBe(false);
  });

  it("une envie effacée reste cachée (une liste relue pendant les 4 s la contient encore, son identifiant ne revient jamais)", async () => {
    const { queue, timers } = queueWithClock();
    await queue.begin(removal().value).send();
    expect(queue.hidden("wish", "w1")).toBe(true);
    expect(timers).toEqual([]);
  });

  it("les autres sortes (publication enregistrée, vidéo gardée, envie d'une collection) : cachées le temps que leur liste se relise, puis rendues", async () => {
    for (const kind of ["savedPost", "media", "collectionWish"] as const) {
      const { queue, flushTimers, timers } = queueWithClock();
      await queue.begin(removal({ kind, id: "x" }).value).send();
      expect(queue.hidden(kind, "x")).toBe(true);
      expect(timers.map((timer) => timer.ms)).toEqual([SETTLE_AFTER_SEND_MS]);
      flushTimers();
      // Enregistrée de nouveau, gardée de nouveau : elle peut revenir dans la liste.
      expect(queue.hidden(kind, "x")).toBe(false);
    }
  });

  it("l'appel échoue (réseau, serveur) : l'élément revient, l'écran le dit ; rien n'est perdu", async () => {
    const { queue } = queueWithClock();
    const { value, calls } = removal({
      send: async () => {
        throw new Error("hors ligne");
      },
    });
    expect(await queue.begin(value).send()).toBe("failed");
    expect(queue.hidden("wish", "w1")).toBe(false);
    expect(calls).toEqual(["failed"]);
  });

  it("enregistrée de nouveau pendant les 4 s : le retrait en attente est abandonné (cancel), sans aucun appel", async () => {
    const { queue } = queueWithClock();
    const { value, calls } = removal({ kind: "savedPost", id: "p1" });
    const handle = queue.begin(value);
    expect(queue.cancel("savedPost", "p1")).toBe(true);
    expect(await handle.send()).toBe("undone");
    expect(calls).toEqual(["undone"]);
    expect(queue.cancel("savedPost", "p1")).toBe(false);
  });

  it("l'app passe en arrière-plan : tout ce qui attend part tout de suite", async () => {
    const { queue } = queueWithClock();
    const a = removal({ id: "a" });
    const b = removal({ kind: "media", id: "b" });
    queue.begin(a.value);
    queue.begin(b.value);
    await queue.sendAll();
    expect([a.calls, b.calls]).toEqual([
      ["send", "sent"],
      ["send", "sent"],
    ]);
  });

  it("le même élément déjà en attente : la même attente ; chaque changement prévenu ; les listes apprennent ce qui est parti", async () => {
    const { queue } = queueWithClock();
    let changes = 0;
    const stop = queue.subscribe(() => (changes += 1));
    const sentIds: string[] = [];
    const stopSent = queue.onRemovalSent("savedPost", (id) => sentIds.push(id));
    const first = queue.begin(removal({ kind: "savedPost", id: "p1" }).value);
    expect(queue.begin(removal({ kind: "savedPost", id: "p1" }).value)).toBe(first);
    const version = queue.version();
    await first.send();
    expect(queue.version()).toBeGreaterThan(version);
    expect(sentIds).toEqual(["p1"]);
    expect(changes).toBeGreaterThan(0);
    stop();
    stopSent();
  });

  it("une envie d'une collection : une clé par collection", () => {
    expect(collectionWishKey("c1", "w1")).not.toBe(collectionWishKey("c2", "w1"));
  });
});

describe("croquis 41 : le message court porte UNE action (lib/toast-context.tsx), à la place commune (R10)", () => {
  const toast = read("src/lib/toast-context.tsx");
  const hook = read("src/lib/use-undo-removal.ts");

  it("l'action et la fin du message : une fois, quelle qu'en soit la raison", () => {
    expect(toast).toContain("action?: ToastAction;");
    expect(toast).toContain("onHide?: () => void;");
    // Remplacé par un autre message, temps écoulé, écran quitté, bouton touché, app en arrière-plan.
    const show = toast.slice(toast.indexOf("const showToast = useCallback("), toast.indexOf("// Croquis 41 : l'app passe en arrière-plan"));
    expect(show).toMatch(/finish\(\);\s*ending\.current = options\?\.onHide \?\? null;/);
    expect(show).toContain("if (shown.current?.id === id) finish();");
    const navigation = toast.slice(toast.indexOf("const pathname = usePathname();"), toast.indexOf("}, [pathname, opacity]);"));
    expect(navigation).toMatch(/shown\.current = null;\s*\/\/[^\n]*\n\s*finish\(\);/);
    expect(toast).toMatch(/toast\.action\?\.onPress\(\);\s*hideNow\(\);/);
    expect(toast).toContain('if (state === "background" || (Platform.OS === "ios" && state === "inactive")) {');
    // Une seule fois : la fin est vidée avant d'être appelée.
    expect(toast).toMatch(/const pending = ending\.current;\s*ending\.current = null;\s*pending\?\.\(\);/);
  });

  it("le bouton : touchable dans la couche du message (le reste de la ligne laisse passer le doigt), 44 pt, nommé pour VoiceOver", () => {
    // Croquis 56 : la ligne laisse passer le doigt ; la capsule, elle, se touche (glisser vers le bas l'efface).
    expect(toast).toContain('<Animated.View pointerEvents="box-none" style={[styles.place, { opacity, bottom }]}>');
    expect(toast).toContain("{...swipe.panHandlers}");
    expect(toast).toContain("accessibilityElementsHidden={ios && !action}");
    expect(toast).toMatch(/<Pressable\s+onPress=\{onAction\}\s+accessibilityRole="button"\s+accessibilityHint=\{action\.accessibilityHint\}\s+hitSlop=\{ACTION_HIT_SLOP\}\s+style=\{withPressed\(styles\.action\)\}/);
    // 40 pt dessinés dans la capsule du croquis 56, et les 4 pt qui manquent sous le doigt : 44 pt.
    expect(toast).toContain("action: { minHeight: CAPSULE_HEIGHT, minWidth: size.touchTarget,");
    expect(toast).toContain("const ACTION_HIT_SLOP = { top: (size.touchTarget - CAPSULE_HEIGHT) / 2, bottom: (size.touchTarget - CAPSULE_HEIGHT) / 2 };");
    // VoiceOver allumé : le temps d'aller jusqu'au bouton.
    expect(toast).toContain("action && screenReader.current ? Math.max(wait, ACTION_WITH_SCREEN_READER_MS) : wait");
    // Mêmes couleurs que le message (jetons : le texte clair de la capsule sombre), la même place calculée (toastBottom).
    const style = toast.slice(toast.indexOf("toastWithAction: {"), toast.indexOf("}));"));
    expect(style).not.toMatch(/#[0-9a-f]{3,6}|rgba?\(/i);
    expect(style).toContain("color: color.surNuit");
  });

  it("le crochet des écrans : « Annuler » pendant UNDO_WINDOW_MS, l'appel à la fin du message, filet en arrière-plan", () => {
    expect(hook).toContain("durationMs: UNDO_WINDOW_MS,");
    expect(hook).toContain("action: { label: t.common.undo, accessibilityHint: t.common.undoHint, onPress: () => void handle.undo() },");
    expect(hook).toContain("onHide: () => void handle.send(),");
    expect(hook).toContain("void removals.sendAll();");
  });
});

describe("croquis 41 : les retraits qui se défont", () => {
  it("une envie (sa fiche) : sans publication, tout de suite et « Annuler » ; avec sa publication (définitif), l'alerte au centre (R3)", () => {
    const screen = read("src/app/(app)/envie.tsx");
    const ask = screen.slice(screen.indexOf("function askRemove(wish: WishlistItemDetail)"), screen.indexOf("function questionActions("));
    expect(ask).toMatch(/if \(wish\.sharedPost\) \{\s*confirmDestructive\(\{[\s\S]*?message: t\.wishlistItem\.removeConfirmWithPost,[\s\S]*?return;\s*\}/);
    expect(ask).toContain('kind: "wish",');
    expect(ask).toContain("send: () => deleteWishlistItem(wish.id),");
    expect(ask).toContain("message: t.wishlistItem.removed,");
    // Le retour aux Envies : le message passe une fois sur l'écran d'arrivée (toastOnNavigation), « Annuler » compris.
    expect(ask.indexOf("removeWithUndo(")).toBeLessThan(ask.indexOf("goBack();"));
  });

  it("une envie (grille) : la même règle ; la grille cache ce qui attend ; « Retirer de cette collection » dans une collection", () => {
    const panel = read("src/components/wishlist-panel.tsx");
    const ask = panel.slice(panel.indexOf("async function askRemove(item: WishlistItem)"), panel.indexOf("async function removeWish("));
    expect(ask).toMatch(/if \(!withPost\) \{[\s\S]*?kind: "wish",[\s\S]*?send: \(\) => deleteWishlistItem\(item\.id\),[\s\S]*?return;\s*\}\s*confirmDestructive\(\{/);
    expect(panel).toContain('!removalHidden("wish", item.id)');
    expect(panel).toContain('removalHidden("collectionWish", collectionWishKey(selectedKey, item.id))');
    // Vitesse (31 décembre 2026) : la case mémorisée reçoit l'identifiant de la collection ouverte (aucune : pas d'action) ;
    // le geste retire de CETTE collection, avec « Annuler ».
    expect(panel).toMatch(/\.\.\.\(collectionId !== null\s+\? \[\{ key: "uncollect", label: t\.collections\.removeFromCollection, systemImage: "minus\.circle" as const, onPress: \(\) => gestures\.uncollect\(item, collectionId\) \}\]/);
    expect(panel).toContain("collectionId={selectedKey}");
    expect(panel).toMatch(/uncollect: \(item, collectionId\) => \{\s+const collection = collections\?\.find\(\(each\) => each\.id === collectionId\);\s+if \(collection\) removeFromCollection\(item, collection\);/);
    expect(panel).toContain("remove: (item) => void askRemove(item),");
    // Seulement la collection retirée : ses collections relues, renvoyées sans elle.
    expect(panel).toContain("if (current.includes(collection.id)) await setWishCollections(item.id, current.filter((id) => id !== collection.id));");
    expect(panel).toContain("message: t.collections.removedFromCollection(collection.name),");
  });

  it("« Mes vidéos et photos » : plus de question pour une publication ; « Tout effacer » (Réglages) garde l'alerte au centre", () => {
    const row = read("src/components/my-videos-row.tsx");
    expect(row).not.toContain("confirmMediaRemove");
    expect(row).toContain("message: t.retrouverPieces.library.removedOne,");
    expect(read("src/components/media-remove-sheet.tsx")).toContain("confirmDestructive({");
  });

  it("une publication enregistrée : la carte et la grille ; enregistrée de nouveau pendant les 4 s, le retrait est abandonné", () => {
    const card = read("src/components/post-card.tsx");
    const unsave = card.slice(card.indexOf("function unsave() {"), card.indexOf("function handleBookmarkPress()"));
    expect(unsave).toContain('dispatchSave({ type: "unsave" });');
    expect(unsave).toContain("send: () => unsavePost(post.id),");
    expect(unsave).toContain('onUndone: () => dispatchSave({ type: "rollback", state: before }),');
    expect(unsave).toContain('onFailed: () => dispatchSave({ type: "rollback", state: before }),');
    // Un simple toucher pendant les 4 s : le retrait est abandonné et rien d'autre ne part (jamais un état d'avant périmé).
    expect(card).toContain('if (removals.cancel("savedPost", post.id) && action === "save") {');
    expect(card).toContain("onRemove={unsave}");
    expect(card).not.toContain('changeSave("unsave")');
    const grid = read("src/components/saved-posts-grid.tsx");
    expect(grid).toContain('kind: "savedPost",');
    expect(grid).toContain('useRemovalSent("savedPost", dropSent);');
  });

  it("ce qui reste définitif garde l'alerte au centre (R3) : supprimer une collection, une pièce reçue, une pièce de Mes achats", () => {
    expect(read("src/components/collection-settings-sheet.tsx")).toContain("confirmDestructive({");
    expect(read("src/components/received-pieces.tsx")).toContain("confirmDestructive({");
    expect(read("src/app/(app)/vault-item/[id].tsx")).toContain("confirmDestructive({");
  });

  it("textes FR et EN, mot pour mot", () => {
    expect([fr.common.undo, en.common.undo]).toEqual(["Annuler", "Undo"]);
    expect(fr.common.undoHint).toBe("Remet ce qui vient d'être retiré.");
    expect(fr.wishlistItem.removed).toBe("Retirée de vos Envies");
    expect(fr.collections.removeFromCollection).toBe("Retirer de cette collection");
    expect(fr.collections.removedFromCollection("Montres")).toBe("Retirée de « Montres »");
    expect(en.collections.removedFromCollection("Watches")).toBe("Removed from “Watches”");
    expect(fr.collections.removeFromCollectionError).toBe("L'envie n'a pas pu être retirée de la collection. Réessayez.");
  });
});

describe("croquis 42 : « Ce n'est pas la bonne pièce ? », un seul endroit, de la moins chère à la plus chère", () => {
  const photo: CorrectionContext = { hasDraft: true, hasVideo: false, fromLink: false };
  const video: CorrectionContext = { hasDraft: true, hasVideo: true, fromLink: false };
  const reopened: CorrectionContext = { hasDraft: false, hasVideo: false, fromLink: false };

  it("les mots (gratuit), puis les corrections (1 recherche chacune) ; 30 décembre 2026 : plus de « Voir les pièces sans prix »", () => {
    expect(successSheetActions(successCorrections(photo), true)).toEqual(["describe", "reframe"]);
    // Décision du fondateur du 16 décembre 2026 (au soir) : plus de moments proposés par l'IA (« Essayer un autre moment »).
    expect(successSheetActions(successCorrections(video), true)).toEqual(["describe", "reframe", "choose_myself"]);
    expect(successSheetActions(successCorrections(photo), false)).toEqual(["reframe"]);
    expect(sheetActionCost("describe")).toBe("free");
    expect((["reframe", "choose_myself"] as const).map(sheetActionCost)).toEqual(["search", "search"]);
  });

  it("résultat rouvert : les mots seuls suffisent au lien ; sans rien à proposer, pas de lien", () => {
    expect(successSheetActions(successCorrections(reopened), true)).toEqual(["describe"]);
    expect(successSheetActions(successCorrections(reopened), false)).toEqual([]);
  });

  it("« Entourer à nouveau » garde le cercle : son tracé s'il a donné ce rectangle, sinon le rectangle ; l'image entière sans tracé", () => {
    const crop = { x: 0.2, y: 0.3, width: 0.4, height: 0.5 };
    const trace = [
      { x: 0.25, y: 0.35 },
      { x: 0.55, y: 0.4 },
      { x: 0.4, y: 0.75 },
    ];
    expect(previousZone(crop, { crop: { ...crop }, trace })).toEqual({ crop, trace });
    // Le tracé d'une autre zone (la zone a changé depuis) : jamais redessiné.
    expect(previousZone(crop, { crop: { ...crop, x: 0.1 }, trace })).toEqual(zoneFromCrop(crop));
    expect(previousZone(crop, null)).toEqual(zoneFromCrop(crop));
    expect(previousZone({ x: 0, y: 0, width: 1, height: 1 }, null)).toEqual(WHOLE_IMAGE_ZONE);
    expect(previousZone(null, null)).toBeNull();
  });

  it("l'écran où l'on entoure : le cercle d'avant seulement depuis les résultats (`again`), et il garde le nouveau", () => {
    const ciblage = read("src/app/(app)/spot/ciblage.tsx");
    expect(ciblage).toContain('useState<PieceZone | null>(() => (again === "1" && draft ? previousZone(draft.crop, draft.circle) : null));');
    // Croquis 48 « Un seul écran, un seul verbe » (16 décembre 2026) : le nouveau tracé est gardé avec sa zone, et la zone
    // est celle du membre ; la recherche part par le bloc partagé (launchPhoto : la zone, puis les drapeaux des mots
    // recalculés d'après ce qui est affiché au lancement).
    expect(ciblage).toMatch(/const changeZone = \(next: PieceZone\) => \{\s*setZone\(next\);\s*updateDraft\(\{ circle: next, zoneByAi: false \}\);/);
    // Nouveau look (version 8) : en grand pour entourer (`largePhoto`), puis l'image se réduit sous les questions.
    expect(ciblage).toContain("useSpotQuestion({ media, params: NO_PARAMS, zone, imageSize, largePhoto: true })");
    expect(ciblage).not.toContain("/spot/analysis");
    expect(read("src/app/(app)/spot/lancer.tsx")).toMatch(/const changeZone = \(next: PieceZone\) => \{\s*setZone\(next\);\s*\/\/[^\n]*\n\s*updateDraft\(\{ circle: next \}\);/);
    expect(read("src/components/spot-corrections.tsx")).toContain('router.replace({ pathname: "/spot/ciblage", params: { again: "1" } })');
  });

  it("l'écran du résultat : un seul lien en haut ; la feuille aux lignes communes ; « Que cherchez-vous ? » plus affiché d'office", () => {
    const screen = read("src/app/(app)/spot/result.tsx");
    // (Celui de l'attente, invisible et intouchable, ne fait que garder sa place : onPress={noop}.)
    expect(screen.match(/<CorrectionsLink (?![^>]*onPress=\{noop\})/g)).toHaveLength(1);
    expect(screen).toContain("const sheetActions = successSheetActions(successList, describeOffered);");
    expect(screen).toContain("const describeOffered = Boolean(result.searchId && result.complement?.suggestText) && !autoTextRunning;");
    expect(screen).toContain("{describeOpen || autoTextRunning || textSearchUsed ? textSearch(!describeOpen) : null}");
    expect(screen).not.toContain("{textSearch(true)}");
    expect(screen).toContain("label: again ? t.result.circleAgain : correction.label,");
    expect(screen).toContain("cost: sheetActionCost(action),");
    // Plus de « Entourer une autre pièce » sous le bloc des mots : la feuille suffit.
    const words = screen.slice(screen.indexOf("<WordsOutcome"), screen.indexOf("{showBigCard ? (", screen.indexOf("<WordsOutcome")));
    expect(words).not.toContain("onReframe");
    const sheet = read("src/components/spot-corrections.tsx");
    expect(sheet).toContain("<SheetRows>");
    expect(sheet).toContain("trailing={option.busy ? <ActivityIndicator color={color.acier} /> : <Text style={styles.cost}>{cost}</Text>}");
    expect(sheet).not.toMatch(/correctionsLead|WithoutPrice/);
    expect(read("src/components/sheet.tsx")).toContain("rowDetail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },");
  });

  it("textes FR et EN, mot pour mot (insécables comme les voisins)", () => {
    expect([fr.result.notRightDescribe, fr.result.circleAgain]).toEqual(["Décrire avec des mots", "Entourer à nouveau"]);
    expect(fr.result.notRightDescribeDetail).toBe("ex. « talons noirs vernis »");
    expect(fr.result.notRightCircleAgainDetail).toBe("Votre cercle est gardé, ajustez-le");
    expect([fr.result.notRightFree, fr.result.notRightOneSearch]).toEqual(["Gratuit", "1 recherche"]);
    expect([en.result.notRightFree, en.result.notRightOneSearch]).toEqual(["Free", "1 search"]);
  });
});
