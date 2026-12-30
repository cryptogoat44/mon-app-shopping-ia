import { Button } from "@/components/button";
import type { TryonModeProps } from "@/components/tryon-cabin-modes";
import { ModeIntro, ModeInvitation, ModePieceLine, ModeScreen } from "@/components/tryon-mode-screen";
import { tryonLiveText } from "@/i18n/tryon-live";
import { modeAccess } from "@/lib/tryon-modes";

// Le mode « Miroir » de la cabine (croquis validés par le fondateur le 30 décembre 2026) : la caméra en direct, la pièce posée
// sur soi, et jusqu'à 5 pièces qu'on change d'un toucher. Chargé seulement quand on l'ouvre (components/tryon-cabin-modes.tsx).

export function TryonMirror(props: TryonModeProps) {
  const { mode, allowance, piece, cabin } = props;
  const access = modeAccess(allowance);
  if (access === "not_included" || access === "none_left") return <ModeInvitation {...props} />;

  const { intro, mirror } = tryonLiveText;

  /** Rien ne part, et la caméra ne s'allume pas, avant l'accord. */
  async function start() {
    if (!(await cabin.askConsent(mirror.acceptAndTurnOn))) return;
  }

  return (
    <ModeScreen
      cabin={cabin}
      frame={(room) => <ModeIntro room={room} title={intro.miroir.title} body={intro.miroir.body} note={intro.sentTo} />}
      foot={
        <>
          <ModePieceLine mode={mode} allowance={allowance} piece={piece} />
          <Button label={mirror.turnOn} onPress={() => void start()} fullWidth testID="allumer-le-miroir" />
        </>
      }
    />
  );
}
