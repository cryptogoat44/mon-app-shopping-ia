import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ConversationSummary, MemberRow } from "@monapp/shared-types";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import {
  peopleMatching,
  rememberedPeople,
  rememberPeople,
  searchedPeople,
  sendPeople,
  sendRequest,
  sendRoute,
  SEND_PEOPLE_SHOWN,
  type SendPerson,
} from "../src/lib/send-sheet";

// Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience » n° 12 : « cinq
// façons d'envoyer une pièce et deux boîtes de réception ») : une seule feuille « Envoyer » pour une pièce, partout
// (un résultat, une envie, une pièce reçue, une publication) ; une personne → la pièce part dans vos Messages ; puis
// « Publier sur mon profil », « Copier le lien », « Partager vers… ». Sous un résultat : « Garder · Envoyer · Plus ».
// Pas de rendu de composants ici (vitest.config.ts) : la logique, puis les fichiers lus.

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const sheet = read("components/send-sheet.tsx");
const result = read("app/(app)/spot/result.tsx");
const envie = read("app/(app)/envie.tsx");
const postCard = read("components/post-card.tsx");
const received = read("components/received-pieces.tsx");

const profile = (id: string, displayName = id, username = id): SendPerson => ({ id, displayName, username, avatarUrl: null });
const conversation = (id: string, state: ConversationSummary["state"] = "open"): ConversationSummary => ({
  id: `c-${id}`,
  other: profile(id),
  state,
  lastMessage: null,
  lastMessageAt: "2026-12-16T10:00:00.000Z",
  unread: false,
});
const member = (id: string, isMe = false): MemberRow => ({ ...profile(id), isFollowing: true, isPrivate: false, followState: "following", isMe });

afterEach(() => rememberPeople(null, []));

describe("par où la pièce part (lib/send-sheet.ts)", () => {
  it("messagerie disponible : dans une conversation ; une publication seulement avec la migration 0044", () => {
    expect(sendRoute({ kind: "wish", id: "w" }, { enabled: true })).toBe("messages");
    expect(sendRoute({ kind: "match", id: "m" }, { enabled: true })).toBe("messages");
    expect(sendRoute({ kind: "post", id: "p" }, { enabled: true, actions: true })).toBe("messages");
    expect(sendRoute({ kind: "post", id: "p" }, { enabled: true, actions: false })).toBeNull();
    expect(sendRoute({ kind: "post", id: "p" }, { enabled: true })).toBeNull();
  });

  it("serveur sans messagerie : une envie part encore dans les « Reçues » (seul chemin qui reste) ; rien d'autre ne part", () => {
    expect(sendRoute({ kind: "wish", id: "w" }, { enabled: false })).toBe("received");
    expect(sendRoute({ kind: "match", id: "m" }, { enabled: false })).toBeNull();
    expect(sendRoute({ kind: "post", id: "p" }, { enabled: false, actions: true })).toBeNull();
  });

  it("le message porte la carte seule, par le chemin d'« Envoyer dans une conversation » (une seule carte à la fois)", () => {
    expect(sendRequest({ kind: "wish", id: "w-1" }, "u-2")).toEqual({ recipientId: "u-2", wishId: "w-1" });
    expect(sendRequest({ kind: "match", id: "m-1" }, "u-2")).toEqual({ recipientId: "u-2", matchId: "m-1" });
    expect(sendRequest({ kind: "post", id: "p-1" }, "u-2")).toEqual({ recipientId: "u-2", postId: "p-1" });
  });

  // Croquis 59 « Réactions comme Instagram » (validé par le fondateur le 18 décembre 2026) : « Transférer » un message.
  it("un message transféré : son texte et sa publication, tels quels, seulement dans les Messages (la publication avec 0044)", () => {
    expect(sendRequest({ kind: "forward", text: "Elle existe en noir.", postId: null }, "u-2")).toEqual({ recipientId: "u-2", text: "Elle existe en noir." });
    expect(sendRequest({ kind: "forward", text: "Regarde", postId: "p-1" }, "u-2")).toEqual({ recipientId: "u-2", text: "Regarde", postId: "p-1" });
    expect(sendRequest({ kind: "forward", text: null, postId: "p-1" }, "u-2")).toEqual({ recipientId: "u-2", postId: "p-1" });
    expect(sendRoute({ kind: "forward", text: "a", postId: null }, { enabled: true })).toBe("messages");
    expect(sendRoute({ kind: "forward", text: null, postId: "p-1" }, { enabled: true, actions: true })).toBe("messages");
    expect(sendRoute({ kind: "forward", text: null, postId: "p-1" }, { enabled: true })).toBeNull();
    // Jamais dans les « Reçues » : ce n'est pas une envie.
    expect(sendRoute({ kind: "forward", text: "a", postId: null }, { enabled: false })).toBeNull();
  });
});

describe("les visages proposés d'office", () => {
  it("les conversations ouvertes d'abord (l'ordre du serveur), puis les comptes suivis ; chacun une fois, jamais vous", () => {
    const people = sendPeople([conversation("nora"), conversation("me"), conversation("lou")], [member("jules"), member("nora"), member("me", true), member("ines")], "me");
    expect(people.map((p) => p.id)).toEqual(["nora", "lou", "jules", "ines"]);
  });

  it("une invitation en attente n'est pas proposée (le serveur refuserait l'envoi)", () => {
    const people = sendPeople([conversation("sam", "invitation_sent"), conversation("lea")], null, "me");
    expect(people.map((p) => p.id)).toEqual(["lea"]);
  });

  it("deux rangées de quatre au plus ; rien de lu : aucun visage", () => {
    expect(SEND_PEOPLE_SHOWN).toBe(8);
    const many = Array.from({ length: 12 }, (_, i) => member(`m${i}`));
    expect(sendPeople(null, many, "me")).toHaveLength(8);
    expect(sendPeople(null, null, "me")).toEqual([]);
  });

  it("seulement ce qu'il faut afficher (ni l'état d'abonnement, ni le compte privé)", () => {
    expect(sendPeople(null, [member("lou")], "me")).toEqual([{ id: "lou", username: "lou", displayName: "lou", avatarUrl: null }]);
  });

  it("gardés en mémoire pour la session et pour CE compte seulement", () => {
    rememberPeople("me", [profile("lou")]);
    expect(rememberedPeople("me")?.map((p) => p.id)).toEqual(["lou"]);
    expect(rememberedPeople("someone-else")).toBeNull();
    expect(rememberedPeople(null)).toBeNull();
  });
});

describe("la recherche dans la feuille", () => {
  const known = [profile("1", "Élise Martin", "elise.m"), profile("2", "Jules", "jules"), profile("3", "Nora", "atelier.nora")];

  it("les visages connus répondent tout de suite, sans accents ni majuscules, par le nom ou le pseudo (@ permis)", () => {
    expect(peopleMatching(known, "elise").map((p) => p.id)).toEqual(["1"]);
    expect(peopleMatching(known, "ATELIER").map((p) => p.id)).toEqual(["3"]);
    expect(peopleMatching(known, "@jul").map((p) => p.id)).toEqual(["2"]);
    expect(peopleMatching(known, "  ")).toHaveLength(3);
  });

  it("puis ceux du serveur, sans doublon ni vous-même, au plus huit", () => {
    const found = [profile("2", "Jules", "jules"), profile("me"), profile("4", "Julie", "julie")];
    expect(searchedPeople(peopleMatching(known, "jul"), found, "me").map((p) => p.id)).toEqual(["2", "4"]);
    expect(searchedPeople([], null, "me")).toEqual([]);
    expect(searchedPeople([], Array.from({ length: 20 }, (_, i) => profile(`s${i}`)), "me")).toHaveLength(8);
  });
});

describe("la feuille commune (components/send-sheet.tsx)", () => {
  it("la feuille partagée (R1, croquis 27) : titre « Envoyer », UN bouton principal en bas, jamais une Modal à part", () => {
    expect(sheet).toContain("<Sheet");
    // Croquis 59 : « Transférer » titre la même feuille (`title`) ; sans lui, « Envoyer ».
    expect(sheet).toContain("title={title ?? t.sendSheet.title}");
    expect(sheet).toContain("footer={footer}");
    expect(sheet).not.toContain("<Modal");
    expect(sheet).toContain(
      "label={selected.length > 1 ? t.sendSheet.sendToMany(selected.length) : selected[0] ? t.sendSheet.sendTo(selected[0].displayName) : t.sendSheet.title}"
    );
    // R28 : grisé tant que personne n'est choisi, et il dit pourquoi à VoiceOver ; un envoi en cours ne se ferme pas.
    expect(sheet).toContain("disabled={selected.length === 0 || route === null}");
    expect(sheet).toContain("accessibilityHint={selected.length > 0 ? undefined : t.sendSheet.chooseFirst}");
    expect(sheet).toContain("dismissible={!sending}");
  });

  it("une personne : la carte part dans ses Messages (sinon, sans messagerie, une envie dans ses « Reçues ») ; le refus reste affiché", () => {
    expect(sheet).toContain("const sent = await sendMessage(sendRequest(card, to.id));");
    expect(sheet).toContain('if (route === "received" && card.kind === "wish") {\n          await sendPiece(card.id, to.id);');
    expect(sheet).toContain("const reason = loadErrorMessage(e, t.messages.sendError);");
    expect(sheet).toContain("closeThen(() => showToast(message));");
    // Choisie : un anneau autour du visage (une forme, R22), et l'état pour VoiceOver.
    expect(sheet).toContain("accessibilityState={{ selected: chosen }}");
    // Une seule personne, sauf un message transféré (croquis 59) : chaque toucher ajoute ou retire un visage.
    expect(sheet).toContain('const many = multiple && card?.kind === "forward";');
    expect(sheet).toContain("setSelected(chosen ? selected.filter((person) => person.id !== candidate.id) : many ? [...selected, candidate] : [candidate])");
    // Plusieurs personnes : l'une après l'autre ; un refus dit pour qui, et rien ne repart vers celles déjà servies.
    expect(sheet).toContain("for (const to of recipients) {");
    expect(sheet).toContain("setSelected(recipients.slice(done.length));");
    expect(sheet).toContain("setError(recipients.length > 1 && failed ? t.sendSheet.failedFor(failed.displayName, reason) : reason);");
    expect(sheet).toContain("<View style={[styles.ring, chosen ? styles.ringOn : null]}>");
  });

  it("ce qui suit la feuille attend la fin de sa fermeture sur l'iPhone, et part dans le geste sur le site", () => {
    expect(sheet).toContain('const after = useMemo(() => afterSheetClose(Platform.OS === "web"), []);');
    expect(sheet).toContain("onDismiss={() => after.flush()}");
    expect(sheet).toContain("onPress={() => closeThen(copyLink)}");
    expect(sheet).toContain("onPress={() => closeThen(shareTo)}");
  });

  it("« Publier sur mon profil » : la visibilité dans le menu d'iOS (R2), la vôtre par défaut cochée", () => {
    expect(sheet).toContain("PRIVACY_LEVELS.map((level) => ({");
    expect(sheet).toContain("checked: level === publish.defaultPrivacy,");
    expect(sheet).toContain("onPress: () => closeThen(() => publish.onPublish(level)),");
    // Nouveau look (version 6) : la rangée d'actions commune (components/action-row.tsx), sans ronds ; un mot sous l'icône
    // (« Publier »), la phrase entière pour VoiceOver et pour le menu.
    const actions = sheet.slice(sheet.indexOf("<ActionRow labels={actionLabels}"), sheet.indexOf("</ActionRow>"));
    expect(actions).toMatch(/<ActionCellMenu\s+icon=\{[^\n]*\}\s+label=\{t\.sendSheet\.publish\}\s+menuLabel=\{t\.wishlistItem\.republish\}/);
    expect(actions).toContain("actions={publishActions}");
    expect(fr.sendSheet.publish).toBe("Publier");
    expect(fr.wishlistItem.republish).toBe("Publier sur mon profil");
    const row = read("components/action-row.tsx");
    const cellMenu = row.slice(row.indexOf("export function ActionCellMenu({"));
    expect(cellMenu).toContain("<ActionMenu label={menuLabel}");
  });

  it("le champ de recherche : jamais la bulle « Remplir » d'iOS, le clavier aux couleurs de l'app, un nom pour VoiceOver", () => {
    // Nouveau look (version 6) : le champ de recherche commun (components/search-field.tsx) porte ces réglages.
    expect(sheet).toMatch(/<SearchField\s+value=\{search\.query\}\s+onChangeText=\{search\.search\}/);
    expect(sheet).toContain("accessibilityLabel={t.messages.chooseSearchLabel}");
    const field = read("components/search-field.tsx");
    for (const prop of ['textContentType="none"', 'autoComplete="off"', 'returnKeyType="search"', "keyboardAppearance={getActiveScheme()}", "accessibilityLabel={accessibilityLabel}"]) {
      expect(field, prop).toContain(prop);
    }
  });

  it("R12 : aucune couleur écrite à la main", () => {
    expect(sheet).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
  });
});

describe("partout où une pièce part", () => {
  it("résultat : « Garder · Envoyer · Plus » ; « Je l'ai achetée » et « Partager » dans « Plus » ; la question au retour de la boutique reste", () => {
    expect(result).toContain("const actionLabels = [t.result.keep, ...(tryonItem ? [tryonText.entry.button] : []), t.sendSheet.title, t.result.moreShort];");
    const row = result.slice(result.indexOf("<ActionRow labels={actionLabels}"), result.indexOf("</ActionRow>"));
    expect(row.match(/<ActionCell\b/g)).toHaveLength(2);
    expect(row.match(/<ActionCellMenu\b/g)).toHaveLength(1);
    expect(row.indexOf("onPress={handleKeep}")).toBeLessThan(row.indexOf("onPress={handleSend}"));
    expect(row.indexOf("onPress={handleSend}")).toBeLessThan(row.indexOf("actions={moreActions(piece, true)}"));
    expect(result).toContain("<PurchaseQuestionSheet question={purchase.question}");
    // La question « Vous l'avez achetée ? » ne s'ouvre jamais par-dessus la feuille « Envoyer ».
    // 30 décembre 2026 : ni par-dessus la cabine de l'essayage.
    expect(result).toContain("sheetOpen: correctionsOpen || stockReport !== null || sendTarget !== null || tryon.openFor !== null,");
    // L'appui long sur une carte (R4) : « Envoyer » aussi.
    expect(result).toContain('{ key: "send", label: t.sendSheet.title, systemImage: "paperplane"');
  });

  it("résultat : « Publier sur mon profil » garde d'abord la pièce (une publication part d'une Envie)", () => {
    const publish = result.slice(result.indexOf("async function publishPiece("), result.indexOf("async function shareFor("));
    expect(publish).toContain('(await keepPiece(target, "save"))?.wishId');
    // Gardée avant cette visite (résultat rouvert) : la même Envie, rendue par le serveur, sans rallumer son alerte.
    expect(publish).toContain("? await addToWishlist(withoutReadPrice(target)).then((wish) => wish?.id ?? null, () => null)");
    expect(publish).not.toContain("turnOnKeepAlert");
    expect(publish).toContain("await republishWish(wishId, privacy);");
  });

  it("fiche d'une envie : « Envoyer » ouvre la feuille ; plus de menu « Partager » ni de chemin vers « Envoyer à… »", () => {
    expect(envie).toContain("onPress={() => send.open(item)}");
    expect(envie).toContain("{send.sheet}");
    for (const gone of ["wishShareActions", "/envoyer-envie", "/choisir-conversation"]) expect(envie, gone).not.toContain(gone);
    // Déjà publiée : plus de « Publier sur mon profil » (l'état réel reste sur la fiche).
    expect(sheet).toContain("publish: shown.sharedPost ? undefined :");
    expect(envie).toContain("t.wishlistItem.sharedState(");
  });

  it("grille des Envies : l'appui long a « Envoyer » (la même feuille que la fiche, R4), plus le sous-menu « Partager › »", () => {
    const panel = read("components/wishlist-panel.tsx");
    expect(panel).toContain("const send = useWishSendSheet();");
    // Vitesse (31 décembre 2026) : la même action, écrite hors de l'écran pour la case mémorisée ; son geste ouvre la même feuille.
    expect(panel).toContain('key: "send",\n      label: t.sendSheet.title,\n      systemImage: "paperplane",\n      onPress: () => gestures.send(item),');
    expect(panel).toContain("send: (item) => send.open({ id: item.id, title: item.name, merchantName: item.merchantName, merchantUrl: item.merchantUrl, affiliateUrl: item.affiliateUrl }),");
    expect(panel).toContain("{send.sheet}");
    for (const gone of ["wishShareActions", "/envoyer-envie", "/choisir-conversation"]) expect(panel, gone).not.toContain(gone);
  });

  it("publication : l'avion en papier ouvre la feuille, posée au premier toucher seulement", () => {
    expect(postCard).toContain("{sendMounted ? (\n        <SendSheet");
    expect(postCard).toContain('card={{ kind: "post", id: post.id }}');
    expect(postCard).not.toContain("sendPostHref");
  });

  it("pièce reçue : « Envoyer » dans son menu, avec un lien de boutique ; personne à qui la faire suivre tant que le serveur ne le sait pas", () => {
    expect(received).toContain('...(piece.merchantUrl ? [{ key: "send", label: t.sendSheet.title, systemImage: "paperplane" as const, onPress: () => setSendTarget(piece) }] : []),');
    expect(received).toContain("card={null}");
    // Le lien partagé est celui de la boutique (30 décembre 2026) ; la mention ne suit que s'il est inconnu.
    expect(received).toContain("affiliateUrl: piece.isAffiliate ? piece.merchantUrl : null,\n    merchantUrl: piece.isAffiliate ? (piece.directUrl ?? null) : piece.merchantUrl,");
  });
});

describe("textes FR / EN", () => {
  it("les mêmes clés, dans le même ordre ; le glossaire : « Envoyer » à un membre, « Partager » hors de l'app", () => {
    expect(Object.keys(en.sendSheet)).toEqual(Object.keys(fr.sendSheet));
    expect(fr.sendSheet.title).toBe("Envoyer");
    expect(fr.sendSheet.sendTo("Lou")).toBe("Envoyer à Lou");
    expect(fr.sendSheet.copyLink).toBe("Copier le lien");
    expect(fr.sendSheet.shareTo).toBe("Partager vers…");
    expect(en.sendSheet.title).toBe("Send");
    expect(en.sendSheet.shareTo).toBe("Share to…");
    expect(fr.sendSheet.postSent("Lou")).toBe("Publication envoyée à Lou");
    // Croquis 59 : « Transférer » ; les messages courts, des groupes nominaux sans point (glossaire).
    expect(fr.sendSheet.sendToMany(3)).toBe("Envoyer à 3 personnes");
    expect(fr.sendSheet.forwarded("Lou")).toBe("Message transféré à Lou");
    expect(fr.sendSheet.forwardedMany(3)).toBe("Message transféré à 3 personnes");
    expect(fr.sendSheet.failedFor("Lou", "Réessayez.")).toBe("Lou\u00a0: Réessayez.");
    expect(en.sendSheet.forwardedMany(3)).toBe("Message forwarded to 3 people");
    expect(fr.messageActions.forward).toBe("Transférer");
    expect(fr.messageActions.copy).toBe("Copier");
    expect(fr.messageActions.copied).toBe("Message copié");
    expect(en.messageActions.copied).toBe("Message copied");
  });
});
