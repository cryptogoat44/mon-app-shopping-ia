import { useEffect, useState } from "react";
import { View } from "react-native";
import type { MembershipStatus, TryonStatus } from "@monapp/shared-types";
import { Button } from "@/components/button";
import { CheckboxRow } from "@/components/checkbox-row";
import { CabinPill } from "@/components/tryon-cabin-frame";
import type { TryonModeProps } from "@/components/tryon-cabin-modes";
import { MirrorChooseSheet } from "@/components/tryon-mirror-choose-sheet";
import { MirrorDone } from "@/components/tryon-mirror-done";
import { LiveMirror } from "@/components/tryon-mirror-live";
import { ReadyTray } from "@/components/tryon-mirror-tray";
import { DecartReminder, ModeIntro, ModeInvitation, ModeScreen } from "@/components/tryon-mode-screen";
import { getActiveLocale } from "@/i18n";
import { tryonLiveText } from "@/i18n/tryon-live";
import { useAnnounce } from "@/lib/accessibility";
import { formatSeconds, leftText, noneLeftText, returnDay } from "@/lib/tryon-left";
import { liveFailureView } from "@/lib/tryon-live-flow";
import type { MirrorState } from "@/lib/tryon-mirror";
import { modeAccess } from "@/lib/tryon-modes";
import { useMembership } from "@/lib/use-membership";
import { useTryonMirror } from "@/lib/use-tryon-mirror";
import { useMirrorTray } from "@/lib/use-tryon-mirror-pieces";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le mode « Miroir » de la cabine (croquis validés par le fondateur le 30 décembre 2026) : la caméra en direct, la pièce posée
// sur soi, et jusqu'à 5 pièces qu'on change d'un toucher. Chargé seulement quand on l'ouvre (components/tryon-cabin-modes.tsx).
// Trois écrans : les pièces préparées, le miroir (tryon-mirror-live.tsx), les photos (tryon-mirror-done.tsx). Ce qui se passe de
// l'un à l'autre : lib/tryon-mirror.ts ; ce qui éteint le miroir : lib/use-tryon-mirror.ts.

/** Ce que dit la glace éteinte à la place de l'invitation : pourquoi le miroir ne s'est pas allumé, ou s'est éteint tout seul. */
function darkWords({ trouble, end }: MirrorState, status: TryonStatus, member: MembershipStatus | null): { title: string; body: string; blocked: boolean } | null {
  const { dark, ended } = tryonLiveText.mirror;
  if (trouble && trouble.kind !== "denied") {
    if (trouble.kind !== "server") return { title: dark.title, body: dark[trouble.kind], blocked: false };
    const view = liveFailureView("miroir", trouble.failure, status, member, getActiveLocale());
    return { title: dark.title, body: view.message, blocked: view.action === "later" };
  }
  if (!end || end.why === "member") return null;
  return { title: ended.title, body: end.why === "time" ? ended.time(formatSeconds(end.maxSeconds)) : ended[end.why], blocked: false };
}

const RUNNING: ReadonlySet<MirrorState["phase"]> = new Set(["countdown", "connecting", "live"]);

export function TryonMirror(props: TryonModeProps) {
  const { mode, allowance, itemId, piece, shop, userId, cabin } = props;
  const trayed = useMirrorTray(userId, itemId, piece);
  const { tray, seen, refuse } = trayed;
  const { mirror, state } = useTryonMirror(userId, refuse);
  const [choosing, setChoosing] = useState(false);
  const [attested, setAttested] = useState(false);
  /** Les photos dont le sort est réglé. */
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set());
  const status = useTryonStatus();
  const member = useMembership();
  const dark = darkWords(state, status, member);
  const { phase, pictures, end, counted, maxSeconds } = state;
  const running = RUNNING.has(phase);
  // La case obligatoire : à cocher pour chaque séance. Le miroir en marche l'a utilisée.
  useEffect(() => {
    if (running) setAttested(false);
  }, [running]);
  useAnnounce(dark && !running ? `${dark.title}. ${dark.body}` : null);
  // Le direct a duré, ou n'a pas pris mais le serveur l'a compté : dit sur la glace éteinte comme au-dessus des photos. Au bout
  // du temps, la phrase dit déjà combien.
  const text = tryonLiveText.mirror;
  const lost = counted ? text.dark.counted(formatSeconds(counted), counted) : null;
  const spent = lost ?? (end?.seconds && end.why !== "time" ? text.done.used(formatSeconds(end.seconds), end.seconds) : null);
  useAnnounce(lost);
  // Une photo prise toute seule en changeant de pièce n'a été demandée par personne : elle s'en va sans question. Et une photo
  // enregistrée, c'est le choix fait : les autres aussi.
  const unsaved = pictures.some(({ id, auto }) => !auto && !settled.has(id));
  // La croix et la rangée des modes : devant le miroir, elles l'éteignent ; des photos à perdre, la question d'abord.
  useEffect(() => {
    const { title, body, confirm } = text.leave;
    cabin.setLeave(running ? { kind: "own", onLeave: () => void mirror.turnOff() } : unsaved ? { kind: "ask", title, message: body, confirmLabel: confirm } : null);
  }, [running, unsaved]);

  if (running)
    return <LiveMirror mirror={mirror} state={state} tray={tray} cap={maxSeconds !== null && maxSeconds < allowance.remaining ? text.live.cap(formatSeconds(maxSeconds)) : null} />;
  const access = modeAccess(allowance);
  const nothing = access === "not_included" || access === "none_left";
  // Plus de temps : les photos encore là restent à portée.
  if (phase === "done" || (nothing && phase === "off" && pictures.length > 0))
    return (
      <MirrorDone
        {...props}
        pictures={pictures}
        spent={spent}
        pieces={seen}
        onSaved={() => setSettled(new Set(pictures.map(({ id }) => id)))}
        onRemove={mirror.removePicture}
        onAgain={() => mirror.back("off")}
        notice={access === "none_left" ? noneLeftText(mode, allowance, returnDay(status, member, getActiveLocale())) : (dark?.body ?? null)}
      />
    );

  if (nothing && phase === "off") return <ModeInvitation {...props} />;

  const { intro } = tryonLiveText;

  /** Rien ne part, et la caméra ne s'allume pas, avant l'accord. La pièce portée la dernière fois revient d'abord. */
  async function start() {
    if (!attested || !(await cabin.askConsent(text.acceptAndTurnOn))) return;
    const first = tray.find((other) => other.itemId === state.itemId) ?? tray[0]!;
    await mirror.turnOn(first.itemId);
  }

  return (
    <ModeScreen
      cabin={cabin}
      frame={(room) => (
        <View>
          <ModeIntro room={room} title={dark?.title ?? intro.miroir.title} body={dark?.body ?? intro.miroir.body} note={spent ?? undefined} />
          {pictures.length > 0 ? <CabinPill label={text.done.see} onPress={() => mirror.back("photos")} style={styles.see} testID="revoir-mes-photos" /> : null}
        </View>
      )}
      foot={
        <>
          <ReadyTray tray={tray} left={leftText(mode, allowance)} onChoose={() => setChoosing(true)} />
          {dark?.blocked ? (
            shop
          ) : (
            <>
              <CheckboxRow label={tryonLiveText.attest.miroir} checked={attested} onToggle={() => setAttested(!attested)} />
              <Button label={end ? text.turnOnAgain : text.turnOn} onPress={() => void start()} disabled={!attested} loading={phase === "opening"} fullWidth testID="allumer-le-miroir" />
              <DecartReminder />
            </>
          )}
        </>
      }
    >
      <MirrorChooseSheet visible={choosing} onClose={() => setChoosing(false)} userId={userId} itemId={itemId} cabin={trayed} />
    </ModeScreen>
  );
}

const styles = themedStyles(() => ({
  see: { top: space.cell, right: space.cell },
}));
