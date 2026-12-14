import { describe, expect, it, vi } from "vitest";

// Retour du fondateur (enregistrement du 13 décembre 2026, 23:42, « encore de la latence ») : la lecture et la pause
// du lecteur agissent dès que le doigt se pose ; le lever du doigt du même geste n'agit pas une seconde fois, même après
// un appui long, ni sur le site où le « click » du navigateur arrive après le lever (relecture du build 10) ; VoiceOver
// (activation sans doigt posé) agit une fois. `atOnce` faux (écran d'accord) : le bouton agit au lever du doigt.

let refs: { current: unknown }[] = [];
let index = 0;
vi.mock("react", () => ({
  useRef: (initial: unknown) => {
    if (refs[index] === undefined) refs[index] = { current: initial };
    return refs[index++];
  },
}));

const { usePressAtOnce, PRESS_SAME_GESTURE_MS } = await import("../src/lib/use-press-at-once");

function render(action: () => void, atOnce = true) {
  index = 0;
  return usePressAtOnce(action, atOnce);
}

describe("un bouton qui agit dès que le doigt se pose", () => {
  it("doigt posé : agit tout de suite ; doigt levé (fin du geste annoncée avant ou après onPress) : rien de plus", () => {
    for (const outFirst of [true, false]) {
      refs = [];
      const action = vi.fn();
      const press = render(action);
      press.onPressIn();
      expect(action).toHaveBeenCalledTimes(1);
      if (outFirst) {
        press.onPressOut();
        press.onPress();
      } else {
        press.onPress();
        press.onPressOut();
      }
      expect(action, String(outFirst)).toHaveBeenCalledTimes(1);
    }
  });

  it("appui long (plus de 5 s) : le lever du doigt n'agit toujours pas une seconde fois", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    refs = [];
    const action = vi.fn();
    const press = render(action);
    press.onPressIn();
    vi.setSystemTime(18_000);
    press.onPressOut();
    press.onPress();
    expect(action).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("le site dans un téléphone : le « click » arrive après le lever du doigt, dans une autre tâche ; il n'agit pas", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    refs = [];
    const action = vi.fn();
    const press = render(action);
    press.onPressIn();
    vi.setSystemTime(10_120);
    press.onPressOut();
    vi.advanceTimersByTime(60);
    press.onPress();
    expect(action).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("activation sans doigt posé (VoiceOver, clavier) : agit une fois ; doigt sorti du bouton il y a longtemps : l'activation suivante agit", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    refs = [];
    const action = vi.fn();
    const press = render(action);
    press.onPress();
    expect(action).toHaveBeenCalledTimes(1);
    // Doigt posé puis glissé hors du bouton (pas de onPress).
    press.onPressIn();
    press.onPressOut();
    expect(action).toHaveBeenCalledTimes(2);
    vi.setSystemTime(10_000 + PRESS_SAME_GESTURE_MS + 1);
    press.onPress();
    expect(action).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it("écran d'accord (atOnce faux) : rien au doigt posé, l'action au lever du doigt", () => {
    refs = [];
    const action = vi.fn();
    const press = render(action, false);
    press.onPressIn();
    expect(action).not.toHaveBeenCalled();
    press.onPressOut();
    press.onPress();
    expect(action).toHaveBeenCalledTimes(1);
  });
});
