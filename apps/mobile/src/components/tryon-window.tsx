import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";
import { TryonAccessSheet } from "@/components/tryon-access-sheet";
import { TryonCabin } from "@/components/tryon-cabin";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { useAuth } from "@/lib/auth-context";
import type { TryonPiece } from "@/lib/tryon-cabin";
import { stepForStatus } from "@/lib/tryon-flow";
import { refreshTryonStatus, tryonStatus } from "@/lib/tryon-status";

// L'essayage d'une pièce, dans l'app iPhone (site : tryon-window.web.tsx, la fenêtre d'avant). Deux fenêtres, jamais
// ensemble : la feuille du premier essayage (components/tryon-access-sheet.tsx) quand le serveur demande encore l'âge ou
// l'accord, puis la cabine (components/tryon-cabin.tsx). L'une attend que l'autre soit partie : l'iPhone n'ouvre pas une
// fenêtre pendant qu'une autre se ferme (lib/after-sheet-close.ts).

export interface TryonKeep {
  kept: boolean;
  busy: boolean;
  onPress: () => void;
}

export interface TryonWindowProps {
  /** La proposition à essayer (lib/use-tryon-entry.ts) ; null : rien n'est ouvert. */
  openFor: string | null;
  piece: TryonPiece;
  keep?: TryonKeep;
  /** « Voir chez … », le bouton même de la fiche ; absent sans boutique. */
  shop: ReactNode;
  onClose: () => void;
}

type Shown = "access" | "cabin" | null;

export function TryonWindow({ openFor, piece, keep, shop, onClose }: TryonWindowProps) {
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [view, setView] = useState<Shown>(null);
  // La pièce reste affichée pendant que la fenêtre se ferme.
  const [item, setItem] = useState(openFor);
  if (openFor && openFor !== item) setItem(openFor);
  const [next] = useState(() => afterSheetClose(Platform.OS !== "ios"));
  const owner = useRef(userId);
  const opened = openFor !== null;

  useEffect(() => () => next.cancel(), []);

  useEffect(() => {
    next.cancel();
    if (!opened) return setView(null);
    owner.current = userId;
    // L'état connu ouvre tout de suite ; il est relu en même temps (essais restants, accord retiré ailleurs).
    setView(stepForStatus(tryonStatus()).step === "photo" ? "cabin" : "access");
    refreshTryonStatus().catch(() => {});
  }, [opened]);

  // Autre compte (ou déconnexion) : tout se ferme, rien n'est montré au compte suivant.
  useEffect(() => {
    if (opened && userId !== owner.current) onClose();
  }, [userId, opened]);

  function follow(to: Shown) {
    setView(null);
    next.schedule(() => setView(to));
  }

  /** Essais utilisés, « Voir les formules » : l'écran s'ouvre une fois la cabine partie (il serait dessous). */
  function seeFormulas() {
    setView(null);
    next.schedule(() => {
      onClose();
      router.push("/formules");
    });
  }

  /** La cabine d'abord : la publication s'ouvrirait sous elle. */
  function openPost(id: string) {
    setView(null);
    next.schedule(() => {
      onClose();
      router.push({ pathname: "/publication", params: { id } });
    });
  }

  if (!item) return null;
  return (
    <>
      <TryonAccessSheet visible={view === "access"} onClose={onClose} onDismiss={next.flush} onGranted={() => follow("cabin")} />
      <TryonCabin visible={view === "cabin"} itemId={item} piece={piece} keep={keep} shop={shop} userId={userId} onClose={onClose} onDismiss={next.flush} onAccess={() => follow("access")} onFormulas={seeFormulas} onOpenPost={openPost} />
    </>
  );
}
