import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { backToSpotterForShare } from "../src/lib/spot-navigation";
import { getDraft, startDraft } from "../src/lib/spot-draft";

// Retours du build 5 (demande 9) : un nouveau partage pendant le parcours du
// Spotter fait exactement « Fermer » (même ménage du brouillon), puis
// l'accueil du Spotter ouvre l'élément comme d'habitude.
type Router = Parameters<typeof backToSpotterForShare>[0];
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

describe("nouveau partage : retour au Spotter", () => {
  it("écrans empilés : « Fermer » (brouillon effacé, retour à l'accueil du Spotter)", () => {
    startDraft({ searchId: null, localImageUri: "file:///cache/ancien.jpg" });
    expect(getDraft()).not.toBeNull();
    const router = { canDismiss: vi.fn(() => true), dismissTo: vi.fn(), navigate: vi.fn() };
    backToSpotterForShare(router as unknown as Router);
    expect(router.dismissTo).toHaveBeenCalledWith("/");
    expect(router.navigate).not.toHaveBeenCalled();
    expect(getDraft()).toBeNull();
  });

  it("aucun écran empilé (un autre onglet) : simple changement d'onglet", () => {
    const router = { canDismiss: vi.fn(() => false), dismissTo: vi.fn(), navigate: vi.fn() };
    backToSpotterForShare(router as unknown as Router);
    expect(router.navigate).toHaveBeenCalledWith("/");
    expect(router.dismissTo).not.toHaveBeenCalled();
  });

  it("la zone connectée s'en sert à l'arrivée d'un partage", () => {
    expect(read("src/lib/use-shared-item.ts")).toContain("backToSpotter: () => backToSpotterForShare(router),");
    expect(read("src/lib/spot-navigation.ts")).toContain("if (router.canDismiss()) closeSpotter(router);");
  });
});
