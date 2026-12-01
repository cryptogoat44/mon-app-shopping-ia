// Précision par écrit avec l'IA (lot 7B) : l'accord du membre, lu seulement
// quand le serveur annonce la fonction ; « Accepter » et « Non merci »
// l'enregistrent (POST /api/consents, sous son propre texte). Lecture ou
// enregistrement en échec : rien n'est demandé, la recherche part sans IA.
import { useEffect, useState } from "react";
import { fetchConsentStatus, recordNamedPieceChoice } from "./api";
import { namedPieceChoice, type NamedPieceChoice } from "./named-piece-ai";

export function useNamedPieceAi(on: boolean) {
  const [choice, setChoice] = useState<NamedPieceChoice | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    fetchConsentStatus()
      .then((statuses) => alive && setChoice(namedPieceChoice(statuses)))
      .catch(() => alive && setChoice(null));
    return () => {
      alive = false;
    };
  }, [on]);
  /** true : accord enregistré (l'IA peut être demandée) ; false : la recherche part sans IA. */
  async function record(granted: boolean): Promise<boolean> {
    setSaving(true);
    try {
      await recordNamedPieceChoice(granted);
      setChoice(granted ? "granted" : "declined");
      return granted;
    } catch {
      // Refus : jamais redemandé dans cet écran, même s'il n'a pas pu être enregistré.
      if (!granted) setChoice("declined");
      return false;
    } finally {
      setSaving(false);
    }
  }
  return { choice, saving, accept: () => record(true), decline: () => record(false) };
}
