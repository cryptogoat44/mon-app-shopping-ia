import { describe, expect, it, vi } from "vitest";

// Retour du fondateur (enregistrement du 13 décembre 2026, 23:42, « encore de la latence ») : la lecture et la pause
// du lecteur agissent dès que le doigt se pose ; le lever du doigt n'agit pas une seconde fois ; VoiceOver (activation
// sans doigt posé) agit une fois.

let refs: { current: unknown }[] = [];
let index = 0;
vi.mock("react", () => ({
  useRef: (initial: unknown) => {
    if (refs[index] === undefined) refs[index] = { current: initial };
    return refs[index++];
  },
}));

const { usePressAtOnce, PRESS_AT_ONCE_STALE_MS } = await import("../src/lib/use-press-at-once");

function render(action: () => void) {
  index = 0;
  return usePressAtOnce(action);
}

describe("un bouton qui agit dès que le doigt se pose", () => {
  it("doigt posé : agit tout de suite ; doigt levé : rien de plus", () => {
    refs = [];
    const action = vi.fn();
    const press = render(action);
    press.onPressIn();
    expect(action).toHaveBeenCalledTimes(1);
    press.onPress();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("activation sans doigt posé (VoiceOver, clavier) : agit une fois", () => {
    refs = [];
    const action = vi.fn();
    const press = render(action);
    press.onPress();
    expect(action).toHaveBeenCalledTimes(1);
    // Puis un vrai appui : une seule action encore.
    press.onPressIn();
    press.onPress();
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("un appui abandonné il y a longtemps (doigt glissé hors du bouton) n'empêche pas l'activation suivante", () => {
    refs = [];
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const action = vi.fn();
    const press = render(action);
    press.onPressIn();
    vi.setSystemTime(10_000 + PRESS_AT_ONCE_STALE_MS + 1);
    press.onPress();
    expect(action).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
