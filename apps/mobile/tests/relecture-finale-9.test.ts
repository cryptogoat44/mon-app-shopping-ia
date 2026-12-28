import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { igCanGoForward, igForwardEndAfter, igInitialState, igLayersShown, igRevealed, igStep, type IgEvent, type IgPhase, type IgState } from "../src/lib/instagram-official";
import type { IgFrameFlags } from "../src/lib/instagram-frame-script";
import { OFFICIAL_BELOW_MIXED, OFFICIAL_NAV_HEIGHT, instagramWholeCrop, officialFrame } from "../src/lib/official-layout";
import { CONTROLS_HEIGHT } from "../src/lib/player-state";
import { STEPPER_HEIGHT } from "../src/lib/viewer-state";
import type { HostMessage } from "../src/lib/player-state";

// Build 9, relecture finale (9 décembre 2026) : les quatre défauts trouvés sur l'écran commun du lecteur officiel
// (components/official-spot.tsx, lib/use-official-driver.ts), côté Instagram. Règles pures et tests qui lisent le
// source (aucun rendu React Native ici) ; un cas permis et un cas refusé par règle. Aucun contenu réel.
const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const SCREEN = read("src/components/official-spot.tsx");
const STAGE = read("src/components/official-stage.tsx");
const DRIVER = read("src/lib/use-official-driver.ts");
const PLAYER = read("src/lib/use-instagram-player.ts");
const between = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

const at = (phase: IgPhase, needsTap: IgState["needsTap"] = null) => ({ phase, needsTap });

describe("F0-1 : Instagram, le voile et nos couches pendant le chargement", () => {
  it("permis : pendant le chargement, l'adoption et l'amorçage, le voile reste posé ET nos couches couvrent la carte", () => {
    for (const phase of ["loading", "adopting", "priming"] as const) {
      expect(igRevealed(at(phase)), phase).toBe(false);
      expect(igLayersShown(at(phase)), phase).toBe(true);
    }
    expect([igRevealed(at("ready")), igLayersShown(at("ready"))]).toEqual([true, true]);
  });

  it("refusé : nos couches ne couvrent PAS la page quand le doigt doit l'atteindre (refus de lecture, carte telle quelle)", () => {
    expect(igLayersShown(at("needsTap", "prepare"))).toBe(false);
    expect(igLayersShown(at("ready", "play"))).toBe(false);
    expect(igLayersShown(at("card"))).toBe(false);
    // Le voile est levé dans ces trois cas (le doigt voit ce qu'il touche).
    expect([igRevealed(at("needsTap")), igRevealed(at("card"))]).toEqual([true, true]);
  });

  it("la correspondance de l'écran : pendant le chargement d'Instagram, le voile est montré, la vue web cachée au doigt et à VoiceOver, la copie du moment posée", () => {
    // L'écran : revealed = hook.revealed || !hook.layersShown (le terme du 3002 de TikTok) ; nos couches suivent le pilote.
    expect(SCREEN).toContain("const layersShown = hook.layersShown || frozen;");
    expect(SCREEN).toContain("const revealed = hook.revealed || !hook.layersShown;");
    const screen = (phase: IgPhase, needsTap: IgState["needsTap"] = null) => {
      const hook = { revealed: igRevealed(at(phase, needsTap)), layersShown: igLayersShown(at(phase, needsTap)) };
      return { revealed: hook.revealed || !hook.layersShown, layersShown: hook.layersShown };
    };
    // Permis : le chargement reste sous le voile (revealed faux), nos couches posées.
    expect(screen("loading")).toEqual({ revealed: false, layersShown: true });
    expect(screen("priming")).toEqual({ revealed: false, layersShown: true });
    // Refusé : le terme du 3002 ne lève le voile que pour un toucher dans la page.
    expect(screen("needsTap", "prepare")).toEqual({ revealed: true, layersShown: false });
    // Le cadre : la vue web ne reçoit le doigt et VoiceOver que sans nos couches ; la copie du moment (image posée) est
    // dans la couche de tracé, rendue avec nos couches, et le voile ne la cache pas.
    expect(STAGE).toContain('pointerEvents={p.layersShown ? "none" : "box-none"}');
    expect(STAGE).toContain("hiddenFromAccessibility={p.layersShown}");
    expect(STAGE).toContain("const unveiled = p.revealed || p.posed !== null;");
    expect(between(STAGE, "{p.layersShown ? (", "{veilShown ? (")).toContain("zoomed={p.posed ?");
    // Le pilote d'Instagram passe par ces deux règles ; l'ancienne correspondance (vraie seulement « prête ») est retirée.
    expect(DRIVER).toContain("revealed: igRevealed(ig),");
    expect(DRIVER).toContain("layersShown: igLayersShown(ig),");
    expect(DRIVER).not.toContain('layersShown: ig.phase === "ready" && ig.needsTap === null');
  });
});

describe("F0-2 : carrousel d'Instagram, « ‹ › » jamais bloqués par une flèche qui ne fait rien", () => {
  const MIXED: IgFrameFlags = { playable: true, kind: "mixed", items: 3, itemKinds: ["photo", "video", "photo"], aspect: 0.8, durationSeconds: null, lockedItems: [], muted: false };
  const msg = (message: HostMessage): IgEvent => ({ type: "message", message });
  const play = (events: IgEvent[]) => events.reduce((state, event) => igStep(state, event).state, igInitialState({ scripted: true }));

  it("la machine dit la réponse du script même quand l'élément n'a pas changé (flèche introuvable) : navigating retombe", () => {
    const ready = [msg({ kind: "embedReady" }), msg({ kind: "igFlags", flags: MIXED }), msg({ kind: "igAdopted", currentTime: 0 })];
    const asked = play([...ready, { type: "goToItem", index: 1 }]);
    expect(asked.navigating).toBe(true);
    const stayed = igStep(asked, msg({ kind: "igItem", index: 0, media: "photo" })).state;
    expect(stayed).toMatchObject({ navigating: false, item: { index: 0, count: 3 }, phase: "ready" });
    // Le crochet donne `navigating` au pilote, qui libère la photo demandée dès sa retombée, quel que soit l'élément.
    expect(PLAYER).toContain("navigating: state.navigating,");
    expect(DRIVER).toContain("if (ig.navigating && ig.phase !== \"card\") {");
    expect(DRIVER).not.toContain('if (pending !== null && (ig.item.index === pending || ig.phase === "card")) setPending(null);');
  });

  it("permis : resté avant l'élément demandé sans nombre connu → « › » s'éteint au-delà ; refusé : une borne quand le nombre est connu, ou en reculant", () => {
    expect(igForwardEndAfter({ requested: 3, shown: 2, count: null, forwardEnd: null })).toBe(2);
    expect(igForwardEndAfter({ requested: 3, shown: 2, count: null, forwardEnd: 5 })).toBe(2);
    expect(igForwardEndAfter({ requested: 3, shown: 3, count: null, forwardEnd: null })).toBeNull();
    expect(igForwardEndAfter({ requested: 3, shown: 2, count: 8, forwardEnd: null })).toBeNull();
    expect(igForwardEndAfter({ requested: 1, shown: 2, count: null, forwardEnd: null })).toBeNull();
    expect(igCanGoForward({ index: 2, count: null }, 2)).toBe(false);
    expect(igCanGoForward({ index: 1, count: null }, 2)).toBe(true);
    expect(igCanGoForward({ index: 5, count: null }, null)).toBe(true);
    expect(igCanGoForward({ index: 7, count: 8 }, null)).toBe(false);
    expect(igCanGoForward({ index: 6, count: 8 }, 2)).toBe(true);
    expect(DRIVER).toContain("canGoForward: igCanGoForward(ig.item, forwardEnd),");
    expect(DRIVER).not.toContain("canGoForward: count === null ? true");
  });
});

describe("F0-3 : l'élément vidéo d'un carrousel garde notre barre, son pas de 0,1 s et le son", () => {
  it("permis : une publication mêlée réserve la rangée ET notre barre dès l'ouverture, et tout tient sur l'écran", () => {
    const available = 844 - 47 - 34;
    const mixed = officialFrame(390, available, "photos", true);
    expect(mixed).toEqual({ width: 287, height: 511 });
    expect(OFFICIAL_BELOW_MIXED).toBe(4 + STEPPER_HEIGHT + CONTROLS_HEIGHT + 44);
    expect(OFFICIAL_NAV_HEIGHT + mixed.height + OFFICIAL_BELOW_MIXED).toBe(available);
    // iPhone SE : toujours au format 9:16, tout tient.
    const se = officialFrame(375, 667 - 20, "photos", true);
    expect(OFFICIAL_NAV_HEIGHT + se.height + OFFICIAL_BELOW_MIXED).toBeLessThanOrEqual(647);
    expect(se.width).toBe(Math.floor(se.height * (9 / 16)));
  });

  it("refusé : `mixed` ne change ni une vidéo seule, ni des photos seules (348 × 619 et 316 × 563 inchangés)", () => {
    expect(officialFrame(390, 763, "video", true)).toEqual({ width: 316, height: 563 });
    // Essai du 14 décembre 2026 (photos au cadre de la vidéo) retiré : « ça rétrécit beaucoup trop les photos ».
    expect(officialFrame(390, 763, "photos")).toEqual({ width: 348, height: 619 });
    expect(officialFrame(390, 763, "photos", false)).toEqual({ width: 348, height: 619 });
  });

  it("l'écran : sous « ‹ 3 / 8 › », notre barre (saut, réglage, son) pour l'élément vidéo, sa place réservée sous une photo ; la recherche garde l'instant", () => {
    const photos = between(SCREEN, ") : isPhotos ? (\n", "{/* La ligne de 44 pt");
    // Retours du build 14 : le point de la photo montrée, touché, la garde pendant que la musique joue (onHold).
    expect(photos).toContain("<PhotoDots index={tk.photoIndex} count={tk.photoCount} onGo={goTo} onHold={holdShown} forwardDisabled={!hook.canGoForward} />");
    expect(photos).toContain("{canPlay ? playerControls : tk.mixed ? <View style={styles.reserved} /> : null}");
    const controls = between(SCREEN, "const playerControls = (", "  );\n");
    // Retours du fondateur sur le build 11 (16 décembre 2026, point 16) : les pas sont « ‹ » « › » de 0,05 s (avant, les
    // capsules « −1 s » « +1 s » du croquis 23).
    for (const prop of ["onSeek={seek}", "onSound={hook.toggleSound}", "onSettled={hook.settle}", "step={FINE_STEP_SECONDS}", "fineSteps", "onDraggingChange={setScrubbing}"]) expect(controls).toContain(prop);
    expect(SCREEN).toContain("reserved: { height: CONTROLS_HEIGHT },");
    // Le message de la plateforme et la carte telle quelle prennent la même hauteur (rien ne saute).
    expect(SCREEN).toContain("const controlsHeight = isPhotos ? STEPPER_HEIGHT + (tk.mixed ? CONTROLS_HEIGHT : 0) : CONTROLS_HEIGHT;");
    expect(SCREEN.match(/minHeight: controlsHeight/g)).toHaveLength(2);
    expect(SCREEN).not.toContain("minHeight: isPhotos ? STEPPER_HEIGHT : CONTROLS_HEIGHT");
    // L'instant part avec la recherche pour un élément vidéo ; jamais pour une photo.
    expect(SCREEN).toContain("const stillPhoto = isPhotos && !canPlay;");
    // La carte d'Instagram telle quelle (script coupé) : l'instant n'est pas connu, il ne part pas non plus.
    expect(SCREEN).toContain("const momentUnknown = stillPhoto || hook.card;");
    expect(SCREEN).toContain("const seconds = momentUnknown ? null : momentOfFrame(shot.seconds);");
    expect(SCREEN).not.toContain("const seconds = isPhotos ? null : momentOfFrame(shot.seconds);");
    // Le pilote : un carrousel dont un élément est une vidéo (oui/non, ou premier élément vidéo sous le voile).
    expect(DRIVER).toContain('if (photosSeen.current && (ig.media === "video" || (flags !== null && flags.items > 1 && flags.itemKinds.includes("video")))) mixedSeen.current = true;');
    expect(DRIVER).toContain("      mixed: false,\n");
  });
});

describe("F0-4 : « Toute l'image » d'Instagram rapportée au cadre MONTRÉ", () => {
  it("permis : une photo 4:5 sous un en-tête de 51 pt, dans le cadre des photos (348 × 619) ; refusé : le cadre de la vidéo (316 × 563)", () => {
    const rect = { x: 0, y: 51, width: 348, height: 435 };
    expect(instagramWholeCrop({ width: 348, height: 619 }, 51, rect)).toEqual({ x: 0, y: 0.0824, width: 1, height: 0.7027 });
    // L'erreur relevée : le haut coupé, 48 pt de bande blanche d'Instagram ajoutés sous la photo.
    expect(instagramWholeCrop({ width: 316, height: 563 }, 51, rect)).toEqual({ x: 0, y: 0.0906, width: 1, height: 0.7726 });
  });

  it("le pilote tire le cadre de l'écran sûr avec SA sorte (photos, mêlée), par le même calcul que l'écran", () => {
    // Build 11 : avec le format de la publication mêlée retenu à l'ouverture (le cadre montré le suit).
    expect(DRIVER).toContain("const frame = officialFrame(input.safe.width, input.safe.height, kind, mixed, openingAspect);");
    expect(DRIVER).toContain("instagramWholeCrop(frame, ig.headerHeight, ig.videoRect)");
    expect(DRIVER).not.toContain("instagramWholeCrop(input.frame");
    const spot = between(SCREEN, "export function OfficialInstagramSpot(", "interface ViewProps");
    expect(spot).toContain("const safe = { width: windowWidth - insets.left - insets.right, height: windowHeight - insets.top - insets.bottom };");
    expect(spot).not.toContain("officialFrame(");
    // L'écran : le même écran sûr, la même sorte, le même `mixed`.
    expect(SCREEN).toContain("const available = windowHeight - insets.top - insets.bottom;");
    expect(SCREEN).toContain("const open = officialFrame(windowWidth - insets.left - insets.right, available, tk.kind, tk.mixed, tk.postAspect);");
  });
});
