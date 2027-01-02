import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Croquis 58 « Messages : Principal et Demandes » (validé par le fondateur le 16 décembre 2026 ; retour du build 11
// n° 10 : voir à part les personnes qui écrivent sans être de vos amis). Lecture du code de l'écran (aucun rendu).
const code = (path: string) =>
  readFileSync(join(__dirname, "../src", path), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const screen = code("app/(app)/(tabs)/messages.tsx");

describe("croquis 58 : deux onglets sous la recherche, « Principal » et « Demandes N »", () => {
  it("version 6 : les onglets communs (components/text-tabs.tsx), sous le champ ; cachés sans aucune demande et pendant une recherche", () => {
    expect(screen).toMatch(/<TextTabs\s+testID="messages-onglets"\s+label=\{t\.messages\.boxesLabel\}/);
    expect(screen).not.toContain("SegmentedChoice");
    expect(screen).toContain('{ value: "main", label: t.messages.main },');
    expect(screen).toContain('{ value: "requests", label: t.messages.requests, count: requestCount, accessibilityLabel: t.messages.requestsLabel(requestCount) },');
    expect(screen).toContain("const requestCount = page?.invitations.length ?? 0;");
    expect(screen).toContain("searching || requestCount === 0 ? null : (");
    expect(screen.indexOf("{isEmpty ? null : searchField}")).toBeLessThan(screen.indexOf("{isEmpty ? null : boxes}"));
    // La dernière demande acceptée ou refusée : l'écran revient sur « Principal ».
    expect(screen).toContain('const shownBox: MessagesBox = box === "requests" && requestCount > 0 ? "requests" : "main";');
    // … et y reste : une demande arrivée plus tard ne rouvre pas « Demandes » d'elle-même (relecture finale du build 12).
    expect(screen).toContain('if (box === "requests" && page !== null && requestCount === 0) setBox("main");');
  });

  it("« Demandes » : la phrase du croquis puis les invitations reçues ; « Principal » : les conversations (invitations envoyées comprises)", () => {
    const requests = screen.slice(screen.indexOf(') : shownBox === "requests" ? ('), screen.indexOf(") : shownConversations.length === 0 ? ("));
    expect(requests).toContain("{t.messages.invitationsHint}");
    expect(requests).toContain("{invitationRows}");
    expect(requests).not.toContain("{conversationRows}");
    const main = screen.slice(screen.indexOf(") : shownConversations.length === 0 ? ("), screen.indexOf("</ScrollView>"));
    expect(main).toContain("{conversationRows}");
    expect(main).not.toContain("{invitationRows}");
    // La suite des conversations plus anciennes reste dans « Principal ».
    expect(main).toContain("label={t.messages.loadMore}");
    // Toucher une demande l'ouvre (« Accepter » / « Refuser » en bas, comme avant).
    // Fluidité (30 décembre 2026) : son nom et sa photo sont gardés avant, pour l'en-tête (lib/known-content.ts).
    expect(screen).toMatch(/const open = \(summary: ConversationSummary\) => \{[^}]*knownPeople\.keep\(viewerId, summary\.id, summary\.other\);\s+router\.push\(\{ pathname: "\/conversation", params: \{ id: summary\.id \} \}\);\s+\};/);
  });

  it("pendant une recherche : les demandes puis les conversations qui répondent, comme avant", () => {
    const search = screen.slice(screen.indexOf(") : searching ? ("), screen.indexOf(') : shownBox === "requests" ? ('));
    expect(search.indexOf("{invitationRows}")).toBeLessThan(search.indexOf("{conversationRows}"));
    expect(search).toContain("{t.messages.invitations}");
  });

  it("les textes : la phrase du croquis, exacte (une demande vient d'un membre qui n'est pas de vos amis)", () => {
    expect(fr.messages.main).toBe("Principal");
    // Version 6 : le mot de l'onglet, son nombre à côté ; VoiceOver lit la phrase entière.
    expect([fr.messages.requests, en.messages.requests]).toEqual(["Demandes", "Requests"]);
    expect(fr.messages.requestsLabel(2)).toBe("Demandes, 2 en attente");
    expect(fr.messages.invitations).toBe("Demandes");
    expect(fr.messages.invitationsHint).toBe("Ces personnes ne font pas partie de vos amis. Elles ne savent pas que vous avez lu leur message tant que vous ne l'acceptez pas.");
    expect(en.messages.invitationsHint).toContain("won't know you've read their message");
  });
});
