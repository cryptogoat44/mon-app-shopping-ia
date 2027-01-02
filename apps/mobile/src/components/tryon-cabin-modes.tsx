import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { TryonLiveAccessSheet } from "@/components/tryon-live-access-sheet";
import { TryonModesRow } from "@/components/tryon-modes-row";
import type { TryonKeep } from "@/components/tryon-window";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { confirmDestructive } from "@/lib/confirm";
import type { TryonPiece } from "@/lib/tryon-cabin";
import { allowanceOf, liveConsent, modeToOpen, offeredModes, rememberMode, type CabinMode, type NewCabinMode, type TryonAllowance } from "@/lib/tryon-modes";
import { modePresent } from "@/lib/tryon-native";
import { tryonStatus } from "@/lib/tryon-status";
import { videoWaits } from "@/lib/tryon-waiting-store";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { color } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les façons d'essayer (croquis validés par le fondateur le 30 décembre 2026) : la rangée « Photo · Vidéo · Miroir » au bas de
// la cabine, et le mode choisi au-dessus. Sans mode de plus proposé par le serveur ET connu de ce build, il n'y a que la
// photo, telle quelle : ni rangée, ni demande de plus, ni module natif regardé.
//
// QUI FAIT QUOI
// - La photo (`Scene`, components/tryon-cabin.tsx) reste montée sous les autres modes : sa photo, son essai en cours et son
//   image attendent le retour. Cachée, elle ne parle plus, ne vibre plus, ne prend plus le doigt.
// - La vidéo et le miroir (components/tryon-video.tsx, components/tryon-mirror.tsx) ne sont chargés qu'à leur premier
//   affichage, et quittent l'écran quand on passe à un autre mode : ce qui doit survivre vit dans leur propre fichier de lib/.
// - Chacun dessine tout son écran : avec `ModeScreen` (components/tryon-mode-screen.tsx), qui pose la barre du haut, la glace,
//   le bas de la même hauteur que la photo et la rangée ; ou, caméra allumée, en plein écran avec sa propre barre.
// - Ici : la question avant de partir, l'accord de Decart, le mode retenu tant que l'app est ouverte, l'accès aux formules. La
//   barre d'état claire est tenue par la photo, toujours montée.

/** Ce que font la croix, le retour d'Android, le geste d'échappement de VoiceOver et un autre mode choisi, tant que ce mode
 * est à l'écran. `ask` : la question d'abord, puis `onLeave`, puis la cabine se ferme (ou change de mode). `own` : le mode
 * s'en occupe lui-même et rien ne se ferme (caméra en plein écran : sa croix éteint, on revient à son premier écran). */
export type LeaveRule = { kind: "ask"; title: string; message: string; confirmLabel: string; onLeave?: () => void } | { kind: "own"; onLeave: () => void };

/** Ce que la cabine prête à un mode. */
export interface CabinHandle {
  /** La rangée des modes, à poser au bas de l'écran (`ModeScreen` le fait) ; jamais en plein écran. */
  row: ReactNode;
  /** La croix. Passe par la règle posée avec `setLeave`. */
  askLeave: () => void;
  /** null (le départ) : la cabine se ferme sans question. À remettre à null dès que plus rien n'est en cours. */
  setLeave: (rule: LeaveRule | null) => void;
  /** L'accord de Decart propre à ce mode, au premier vrai départ : true tout de suite s'il est donné, sinon la feuille s'ouvre
   * et la promesse répond une fois la feuille partie. `acceptLabel` : « Accepter et filmer », « Accepter et allumer ». Refusé :
   * false, et la photo s'ouvre. */
  askConsent: (acceptLabel: string) => Promise<boolean>;
  /** Ferme la cabine puis ouvre les formules ; à montrer seulement si l'écran existe (`ModeInvitation` s'en charge). */
  openFormulas: () => void;
}

/** Ce que reçoivent TryonVideo et TryonMirror. */
export interface TryonModeProps {
  mode: NewCabinMode;
  /** Le droit du membre, tenu à jour. Jamais absent : si le serveur retire le mode en route, le dernier connu. */
  allowance: TryonAllowance;
  /** La pièce depuis laquelle la cabine s'est ouverte. */
  itemId: string;
  piece: TryonPiece;
  /** « Garder » cette pièce ; absent là où elle ne se garde pas. */
  keep?: TryonKeep;
  /** « Voir chez … » cette pièce, le bouton de la fiche. */
  shop: ReactNode;
  userId: string | null;
  cabin: CabinHandle;
}

type ModeComponent = ComponentType<TryonModeProps>;
type Loaded = Partial<Record<NewCabinMode, ModeComponent>>;

const load: Record<NewCabinMode, () => Promise<ModeComponent>> = {
  video: () => import("@/components/tryon-video").then((module) => module.TryonVideo),
  miroir: () => import("@/components/tryon-mirror").then((module) => module.TryonMirror),
};
/** Gardés d'une ouverture de la cabine à l'autre : au retour, le mode est là tout de suite. */
let everLoaded: Loaded = {};

export interface CabinModesProps extends Omit<TryonModeProps, "mode" | "allowance" | "cabin"> {
  /** Le mode demandé à l'ouverture ; absent : le dernier choisi. */
  asked?: CabinMode;
  onClose: () => void;
  onFormulas: () => void;
  /** Le retour d'Android (Modal) passe par ici. */
  leave: { current: () => void };
  /** La cabine photo : la rangée à poser à son pied, et si elle est à l'écran. Sa propre question de départ va dans `leave`. */
  photo: (place: { row: ReactNode; shown: boolean; leave: { current: () => void } }) => ReactNode;
}

export function CabinModes({ asked, onClose, onFormulas, leave, photo, ...scene }: CabinModesProps) {
  const { userId } = scene;
  const status = useTryonStatus();
  const offered = offeredModes(status, modePresent);
  // Une vidéo de cette pièce se prépare, ou attend d'être vue : la cabine s'ouvre sur elle (« elle vous attendra ici »).
  const [chosen, setChosen] = useState<CabinMode>(() => modeToOpen(offered, userId, asked ?? (offered.includes("video") && videoWaits(userId, scene.itemId) ? "video" : undefined)));
  const [components, setComponents] = useState<Loaded>(everLoaded);
  const [asking, setAsking] = useState<string | null>(null);
  const [next] = useState(() => afterSheetClose(Platform.OS !== "ios"));
  const answer = useRef<((granted: boolean) => void) | null>(null);
  const rule = useRef<LeaveRule | null>(null);
  const photoLeave = useRef(onClose);

  // Le mode choisi reste même si le serveur le retire en route (ce qui tourne se termine) : le dernier droit connu le porte.
  const current = chosen === "photo" ? null : allowanceOf(status, chosen);
  const [last, setLast] = useState<TryonAllowance | null>(current);
  if (current && current !== last) setLast(current);
  const allowance = current ?? last;
  const Mode = chosen === "photo" ? undefined : components[chosen];
  // Le temps de lire son code, la photo reste à l'écran : jamais un instant de noir.
  const shown = Mode && allowance ? chosen : "photo";

  useEffect(() => {
    if (chosen === "photo" || everLoaded[chosen]) return;
    let live = true;
    load[chosen]().then(
      (component) => {
        everLoaded = { ...everLoaded, [chosen]: component };
        if (live) setComponents(everLoaded);
      },
      () => {
        if (live) setChosen("photo");
      }
    );
    return () => {
      live = false;
    };
  }, [chosen]);

  useEffect(
    () => () => {
      next.cancel();
      answer.current?.(false);
    },
    []
  );

  /** La question du mode à l'écran, s'il en a une, puis `then`. */
  function afterRule(then: () => void) {
    const now = shown === "photo" ? null : rule.current;
    if (!now) return then();
    if (now.kind === "own") return now.onLeave();
    confirmDestructive({
      title: now.title,
      message: now.message,
      confirmLabel: now.confirmLabel,
      onConfirm: () => {
        rule.current = null;
        now.onLeave?.();
        then();
      },
    });
  }

  function choose(to: CabinMode) {
    afterRule(() => {
      rule.current = null;
      rememberMode(userId, to);
      const known = to === "photo" ? null : allowanceOf(tryonStatus(), to);
      if (known) setLast(known);
      setChosen(to);
    });
  }

  // Rien en cours dans le mode à l'écran : reste l'essai photo qui peut tourner dessous, et qui a sa question.
  const askLeave = () => afterRule(() => photoLeave.current());
  useEffect(() => {
    leave.current = askLeave;
  });

  /** `then` : la suite d'un refus (la photo). */
  function settle(granted: boolean, then?: () => void) {
    setAsking(null);
    const reply = answer.current;
    answer.current = null;
    // Une fenêtre (l'autorisation de la caméra) ne s'ouvre pas pendant que celle-ci se ferme (lib/after-sheet-close.ts).
    if (reply)
      next.schedule(() => {
        reply(granted);
        then?.();
      });
  }

  const row = offered.length > 1 || chosen !== "photo" ? <TryonModesRow modes={offered.includes(chosen) ? offered : [...offered, chosen]} value={chosen} onChange={choose} /> : null;
  const cabin: CabinHandle = {
    row,
    askLeave,
    setLeave: (to) => {
      rule.current = to;
    },
    askConsent: (acceptLabel) => {
      const consent = chosen === "photo" ? null : liveConsent(tryonStatus(), chosen);
      if (consent && !consent.required) return Promise.resolve(true);
      answer.current?.(false);
      return new Promise((resolve) => {
        answer.current = resolve;
        setAsking(acceptLabel);
      });
    },
    openFormulas: () => afterRule(onFormulas),
  };
  // Les mots du bouton restent pendant que la feuille se ferme.
  const [acceptLabel, setAcceptLabel] = useState<string | null>(null);
  if (asking && asking !== acceptLabel) setAcceptLabel(asking);

  return (
    <View style={styles.fill}>
      <View
        style={[styles.fill, shown === "photo" ? null : styles.under]}
        pointerEvents={shown === "photo" ? "auto" : "none"}
        accessibilityElementsHidden={shown !== "photo"}
        importantForAccessibility={shown === "photo" ? "auto" : "no-hide-descendants"}
      >
        {photo({ row, shown: shown === "photo", leave: photoLeave })}
      </View>
      {Mode && allowance && shown !== "photo" ? (
        <View key={shown} style={styles.over} accessibilityViewIsModal onAccessibilityEscape={askLeave}>
          <Mode {...scene} mode={shown} allowance={allowance} cabin={cabin} />
        </View>
      ) : null}
      {acceptLabel && chosen !== "photo" ? (
        <TryonLiveAccessSheet
          mode={chosen}
          visible={asking !== null}
          acceptLabel={acceptLabel}
          onClose={() => settle(false)}
          onPhoto={() => settle(false, () => choose("photo"))}
          onDismiss={next.flush}
          onGranted={() => settle(true)}
        />
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  fill: { flex: 1 },
  under: { opacity: 0 },
  over: { ...StyleSheet.absoluteFill, backgroundColor: color.nuit },
}));
