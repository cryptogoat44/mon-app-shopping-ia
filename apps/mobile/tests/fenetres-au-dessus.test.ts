import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

import { countHolds } from "../src/lib/windows-above";
import { offsetAfterShift, threadEndOffset } from "../src/lib/message-thread";

// Essai dans le simulateur du 29 décembre 2026 (ba72117) : « + » touché puis l'écran balayé aussitôt, l'app ne répondait
// plus. Le menu du message se fermait pendant que la grille des émojis s'ouvrait par-dessus.

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

describe("une fenêtre ne se ferme jamais tant qu'une autre est par-dessus (lib/windows-above.ts)", () => {
  it("retenue dès la demande, rendue une seule fois par fenêtre", () => {
    const changes: boolean[] = [];
    const { hold, above } = countHolds((held) => changes.push(held));
    expect(above()).toBe(false);
    const first = hold();
    // Lu au moment même du geste, sans attendre un rendu.
    expect(above()).toBe(true);
    const second = hold();
    first();
    first();
    expect(above()).toBe(true);
    second();
    expect(above()).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it("le menu d'un message : « + » touché, aucun geste ne le ferme plus, et il part après la grille", () => {
    const menu = read("components/message-actions-sheet.tsx");
    expect(menu).toContain("const busyAbove = () => askedMore.current || above();");
    expect(menu).toMatch(/function dismiss\(\) \{\s*if \(visible && !busyAbove\(\)\) onClose\(\);/);
    expect(menu).toMatch(/function choose\(action: MessageAction\) \{\s*if \(!visible \|\| busyAbove\(\)\) return;/);
    expect(menu).toContain("<Pressable style={StyleSheet.absoluteFill} onPress={dismiss}");
    expect(menu).toContain("onAccessibilityEscape={dismiss}");
    // Toucher une réaction passe par la même garde que le glissé.
    expect(menu).toContain("onPress: (event: GestureResponderEvent) => slideLatest.current.pickSpot(aimed(spot, event)),");
    expect(menu).toMatch(/function pickSpot\(spot: CapsuleSpot\) \{\s*if \(busyAbove\(\)\) return;/);
    expect(menu).toContain("{...slide.press(kind)}");
    expect(menu).toContain("visible={visible || leaving || held}");
  });

  it("la feuille commune : elle retient la fenêtre qui la porte, et n'écoute plus rien sous une autre", () => {
    const sheet = read("components/sheet.tsx");
    expect(sheet).toContain("const windowGone = useHoldBelow(visible || shown || held);");
    expect(sheet).toMatch(/function dismissByMember\(\) \{\s*if \(!latest\.current\.dismissible\) return;\s*if \(above\(\)\) return;/);
    expect(sheet).toContain("<WindowBelow.Provider value={hold}>");
  });
});

describe("au texte très agrandi, le titre d'une feuille reste à l'écran : c'est le reste qui défile", () => {
  it.each(["action-menu", "avatar-photo-flow", "spot-corrections", "offer-mark", "offer-line", "push-offer-sheet"])("%s", (file) => {
    expect(read(`components/${file}.tsx`)).toContain("<SheetScroll");
  });
});

describe("le clavier ne cache plus les derniers messages (lib/message-thread.ts, threadEndOffset)", () => {
  it("la fin est calculée sur la place que la conversation aura, clavier compris", () => {
    expect(threadEndOffset(2000, 700)).toBe(1300);
    expect(threadEndOffset(2000, 400)).toBe(1600);
  });
  it("une conversation qui tient ne bouge pas ; pas encore mesurée, rien n'est dit", () => {
    expect(threadEndOffset(300, 700)).toBe(0);
    expect(threadEndOffset(0, 700)).toBeNull();
    expect(threadEndOffset(300, 0)).toBeNull();
  });

  it("« Pas de connexion » arrive ou s'en va : la fin reste en vue, ou la ligne qu'on lisait", () => {
    // À la fin (ou tout près) : la fin est redemandée, même si un message est arrivé en même temps.
    expect(offsetAfterShift(60, 1300, 1300)).toBeNull();
    expect(offsetAfterShift(-60, 1285, 1300)).toBeNull();
    // Plus haut : la ligne lue reste où elle est ; tout en haut, le premier message se lit sous la capsule.
    expect(offsetAfterShift(60, 400, 1300)).toBe(460);
    expect(offsetAfterShift(-60, 40, 1300)).toBe(0);
    expect(offsetAfterShift(60, 0, 1300)).toBe(0);
    // Rien n'a changé en haut, ou pas encore mesurée : comme d'habitude.
    expect(offsetAfterShift(0, 400, 1300)).toBeNull();
    expect(offsetAfterShift(60, 400, null)).toBeNull();
  });
});
