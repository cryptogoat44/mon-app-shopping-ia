import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { APPLE_PURCHASE_INVALID_ERROR, APPLE_PURCHASE_OTHER_MEMBER_ERROR, type AppleTransactionResponse, type MembershipStatus } from "@monapp/shared-types";
import { ApiError } from "../src/lib/api-error";
import { createPurchaseFlow, SETTLING_MS, type StorePort, type StorePurchase } from "../src/lib/purchase-flow";

// L'abonnement, avec un faux App Store : ce qui part au serveur, quand un achat est marqué reçu, et ce qu'on dit au membre.
const CAMILLE = "11111111-2222-4333-8444-555555555555";
const NORA = "99999999-8888-4777-8666-555555555555";
const VIDEO = "essai.video";
const MIROIR = "essai.miroir";

const purchase = (over: Partial<StorePurchase> = {}): StorePurchase => ({ id: "1", productId: VIDEO, signed: "en-tete.achat.signature", owner: CAMILLE, willRenew: true, source: null, ...over });
const storeError = (code: string) => Object.assign(new Error(code), { code });
const offline = () => new TypeError("Network request failed");
/** Laisse passer ce qui se fait sans être attendu (la boutique qui s'ouvre, les achats en attente). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function world() {
  let announce: (one: StorePurchase) => void = () => {};
  const stopListening = vi.fn();
  const port = {
    products: vi.fn(async () => [{ productId: VIDEO, price: "12,34 €" }]),
    request: vi.fn(async (): Promise<StorePurchase | null> => purchase()),
    unfinished: vi.fn(async (): Promise<StorePurchase[]> => []),
    owned: vi.fn(async (): Promise<StorePurchase[]> => []),
    sync: vi.fn(async () => {}),
    finish: vi.fn(async (_one: StorePurchase) => {}),
    listen: vi.fn((onPurchase: (one: StorePurchase) => void) => {
      announce = onPurchase;
      return stopListening;
    }),
  } satisfies StorePort;
  const store = vi.fn(async (): Promise<StorePort> => port);
  const send = vi.fn(async (_signed: string): Promise<AppleTransactionResponse> => ({ result: "applied", formula: "video" }));
  const refresh = vi.fn(async () => {});
  // Ce que le serveur a dit en dernier : `null` tant qu'un test ne le change pas.
  const server: { said: MembershipStatus | null } = { said: null };
  const onBought = vi.fn();
  const pause = vi.fn(async (_ms: number) => {});
  const flow = createPurchaseFlow({ store, send, refresh, known: () => server.said, onBought, pause });
  return { port, store, send, refresh, server, onBought, pause, stopListening, announce: (one: StorePurchase) => announce(one), flow };
}

const status = (over: Partial<MembershipStatus> = {}): MembershipStatus => ({
  formula: "gratuit",
  periodEnd: "2027-01-13T23:00:00.000Z",
  resetsOn: "2027-01-14",
  willRenew: null,
  searches: null,
  photos: null,
  videos: null,
  live: null,
  purchaseBonus: null,
  offers: [
    { formula: "video", productId: VIDEO, photos: 100, videos: 30, liveMinutes: 0, fairUseSearches: 500 },
    { formula: "miroir", productId: MIROIR, photos: 200, videos: 50, liveMinutes: 30, fairUseSearches: 500 },
  ],
  ...over,
});
const invalid = () => new ApiError(422, { error: APPLE_PURCHASE_INVALID_ERROR, message: "Achat non vérifié." });
const linkedElsewhere = () => new ApiError(409, { error: APPLE_PURCHASE_OTHER_MEMBER_ERROR, message: "Lié à un autre compte." });

let w: ReturnType<typeof world>;
beforeEach(() => {
  w = world();
});

async function signedIn(member = CAMILLE) {
  const stop = w.flow.start(member);
  await settle();
  return stop;
}

describe("un achat", () => {
  it("part au serveur avec le numéro du membre, puis est marqué reçu, et la formule est relue", async () => {
    await signedIn();
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "active", formula: "video" });
    expect(w.port.request).toHaveBeenCalledWith(VIDEO, CAMILLE);
    expect(w.send).toHaveBeenCalledWith("en-tete.achat.signature");
    expect(w.port.finish).toHaveBeenCalledTimes(1);
    expect(w.send.mock.invocationCallOrder[0]!).toBeLessThan(w.port.finish.mock.invocationCallOrder[0]!);
    expect(w.refresh).toHaveBeenCalledTimes(1);
  });

  it("annoncé en même temps par la boutique : envoyé une seule fois", async () => {
    await signedIn();
    w.port.request.mockImplementation(async () => {
      w.announce(purchase());
      return purchase();
    });
    await w.flow.buy(VIDEO);
    w.announce(purchase());
    await settle();
    expect(w.send).toHaveBeenCalledTimes(1);
    // Un achat qui change est signé à nouveau : le serveur l'apprend. (Pas un remboursement : la boutique ne l'annonce jamais à
    // l'app, expo-iap passe les achats remboursés ; c'est Apple qui le dit au serveur.)
    w.announce(purchase({ signed: "en-tete.change.signature" }));
    await settle();
    expect(w.send).toHaveBeenLastCalledWith("en-tete.change.signature");
  });

  it("feuille d'Apple refermée : rien à dire, rien d'envoyé", async () => {
    await signedIn();
    w.port.request.mockRejectedValueOnce(storeError("user-cancelled"));
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "cancelled" });
    w.port.request.mockResolvedValueOnce(null);
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "cancelled" });
    expect(w.send).not.toHaveBeenCalled();
  });

  it("« Demander à acheter » : une demande est partie ; accepté plus tard, l'achat s'enregistre tout seul", async () => {
    await signedIn();
    w.port.request.mockRejectedValueOnce(storeError("deferred-payment"));
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "approval" });
    w.announce(purchase({ id: "2" }));
    await settle();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.port.finish).toHaveBeenCalledTimes(1);
  });

  it("achats bloqués sur l'iPhone, boutique absente ou en panne : dit, sans rien envoyer", async () => {
    await signedIn();
    w.port.request.mockRejectedValueOnce(storeError("iap-not-available"));
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "blocked" });
    w.port.request.mockRejectedValueOnce(storeError("service-error"));
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "failed" });
    w.store.mockRejectedValueOnce(new Error("store_unavailable"));
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "failed" });
    expect(w.send).not.toHaveBeenCalled();
  });

  it("personne de connecté : rien ne s'achète", async () => {
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "failed" });
    expect(w.store).not.toHaveBeenCalled();
  });
});

describe("quand un achat est marqué reçu", () => {
  it("réseau coupé, serveur en panne, vente éteinte, trop d'appels, session finie : gardé, dit, puis renvoyé", async () => {
    await signedIn();
    const failures = [offline(), ...[503, 500, 404, 429, 401].map((status) => new ApiError(status, { error: "indisponible", message: "Non" }))];
    for (const [index, failure] of failures.entries()) {
      const one = purchase({ id: `attente-${index}`, signed: `en-tete.attente-${index}.signature` });
      w.port.request.mockResolvedValueOnce(one);
      w.send.mockRejectedValueOnce(failure);
      expect(await w.flow.buy(VIDEO)).toEqual({ kind: "kept" });
      expect(w.port.finish).not.toHaveBeenCalled();
      expect(w.flow.waiting()).toBe(true);
      w.port.unfinished.mockResolvedValueOnce([one]);
      await w.flow.retry();
      expect(w.port.finish).toHaveBeenCalledWith(one);
      expect(w.flow.waiting()).toBe(false);
      w.port.finish.mockClear();
    }
  });

  it("« Restaurer » hors ligne : l'achat déjà marqué reçu se renvoie aussi ; fini entre-temps, plus rien n'attend", async () => {
    await signedIn();
    await w.flow.buy(VIDEO);
    w.port.owned.mockResolvedValueOnce([purchase()]);
    w.send.mockRejectedValueOnce(offline());
    expect(await w.flow.restore()).toEqual({ kind: "kept" });
    w.port.owned.mockResolvedValueOnce([purchase()]);
    await w.flow.retry();
    expect(w.send).toHaveBeenCalledTimes(3);
    expect(w.flow.waiting()).toBe(false);

    w.port.owned.mockResolvedValueOnce([purchase()]);
    w.send.mockRejectedValueOnce(offline());
    await w.flow.restore();
    expect(w.flow.waiting()).toBe(true);
    await w.flow.retry();
    expect(w.flow.waiting()).toBe(false);
  });

  it("un 422 ou un 409 qui ne vient pas de notre réponse n'est pas définitif", async () => {
    await signedIn();
    for (const status of [422, 409]) {
      w.send.mockRejectedValueOnce(new ApiError(status, { error: "autre", message: "Non" }));
      expect(await w.flow.buy(VIDEO)).toEqual({ kind: "kept" });
    }
    expect(w.port.finish).not.toHaveBeenCalled();
  });

  // Relecture : l'ancienne issue « refused » marquait reçu un achat payé que le serveur n'avait pas pu vérifier (un réglage suffit :
  // clés d'Apple, essai hors production). Perdu pour le membre. « Autre membre » et « terminé », eux, sont définitifs.
  it("lié à un autre membre, ou déjà terminé : définitif, marqué reçu", async () => {
    await signedIn();
    w.send.mockRejectedValueOnce(new ApiError(409, { error: APPLE_PURCHASE_OTHER_MEMBER_ERROR, message: "Lié à un autre compte." }));
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "otherMember" });
    w.send.mockResolvedValueOnce({ result: "not_active", formula: "gratuit" });
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "ended" });
    expect(w.port.finish).toHaveBeenCalledTimes(2);
  });

  it("pas vérifié par le serveur : jamais marqué reçu, pas renvoyé en boucle, repris au départ suivant ou par « Restaurer »", async () => {
    const stop = await signedIn();
    w.send.mockRejectedValueOnce(invalid());
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "unverified" });
    expect(w.port.finish).not.toHaveBeenCalled();
    expect(w.flow.waiting()).toBe(false);
    // Dans la même visite, ni l'annonce ni le retour dans l'app ne le renvoient.
    w.port.unfinished.mockResolvedValue([purchase()]);
    w.announce(purchase());
    await w.flow.retry();
    expect(w.send).toHaveBeenCalledTimes(1);
    // « Restaurer mes achats » le représente.
    w.port.owned.mockResolvedValueOnce([purchase()]);
    w.send.mockRejectedValueOnce(invalid());
    expect(await w.flow.restore()).toEqual({ kind: "unverified" });
    // Le membre insiste : représenté, jamais payé une deuxième fois.
    w.port.request.mockClear();
    w.port.owned.mockResolvedValueOnce([purchase({ willRenew: null })]);
    w.send.mockRejectedValueOnce(invalid());
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "unverified" });
    expect(w.port.request).not.toHaveBeenCalled();
    // Au lancement suivant, le réglage du serveur corrigé : l'achat ouvre la formule.
    stop();
    await signedIn();
    expect(w.send).toHaveBeenCalledTimes(4);
    expect(w.port.finish).toHaveBeenCalledTimes(1);
  });

  it("Apple une seconde en avance sur le serveur : la formule est redemandée une fois avant de dire « terminé »", async () => {
    await signedIn();
    w.server.said = status();
    w.send.mockResolvedValueOnce({ result: "not_active", formula: "gratuit" });
    w.pause.mockImplementationOnce(async () => {
      w.server.said = status({ formula: "video" });
    });
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "active", formula: "video" });
    expect(w.pause).toHaveBeenCalledWith(SETTLING_MS);
    // Une formule au-dessus commence tout de suite : même attente. Au-dessous, elle commence vraiment plus tard : aucune.
    w.pause.mockClear();
    w.pause.mockImplementationOnce(async () => {
      w.server.said = status({ formula: "miroir" });
    });
    w.port.request.mockResolvedValueOnce(purchase({ id: "2", productId: MIROIR, signed: "en-tete.miroir.signature" }));
    expect(await w.flow.buy(MIROIR)).toEqual({ kind: "active", formula: "miroir" });
    expect(w.pause).toHaveBeenCalledTimes(1);
    w.port.request.mockResolvedValueOnce(purchase({ id: "3", signed: "en-tete.descend.signature" }));
    w.send.mockResolvedValueOnce({ result: "applied", formula: "miroir" });
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "active", formula: "miroir" });
    expect(w.pause).toHaveBeenCalledTimes(1);
  });

  it("un achat fait : ce que le serveur disait du renouvellement date d'avant lui", async () => {
    await signedIn();
    await w.flow.buy(VIDEO);
    expect(w.onBought).toHaveBeenCalledTimes(1);
    w.port.request.mockResolvedValueOnce(null);
    await w.flow.buy(VIDEO);
    expect(w.onBought).toHaveBeenCalledTimes(1);
  });

  it("app fermée avant la réponse : repris au lancement suivant ; sans signature d'Apple, jamais envoyé", async () => {
    w.port.unfinished.mockResolvedValueOnce([purchase({ id: "7" }), purchase({ id: "8", signed: null })]);
    await signedIn();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(w.port.finish.mock.calls.map(([one]) => one.id)).toEqual(["7"]);
  });
});

describe("à chacun son achat", () => {
  it("compte changé entre l'achat et sa confirmation : ni envoyé, ni marqué reçu ; il part au retour du bon membre", async () => {
    const stop = await signedIn();
    w.port.request.mockImplementationOnce(async () => {
      stop();
      w.flow.start(NORA);
      return purchase();
    });
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "otherMember" });
    expect(w.send).not.toHaveBeenCalled();
    expect(w.port.finish).not.toHaveBeenCalled();

    w.port.unfinished.mockResolvedValueOnce([purchase()]);
    await signedIn(CAMILLE);
    expect(w.send).toHaveBeenCalledTimes(1);
  });

  it("l'achat d'un autre membre annoncé ou en attente sur cet iPhone : laissé tel quel, sans rien dire", async () => {
    w.port.unfinished.mockResolvedValueOnce([purchase()]);
    await signedIn(NORA);
    w.announce(purchase({ id: "2" }));
    await settle();
    expect(w.send).not.toHaveBeenCalled();
    expect(w.port.finish).not.toHaveBeenCalled();
    expect(w.flow.waiting()).toBe(false);
  });

  // C'est maintenant le serveur qui le dit : lui seul sait si le compte qui a payé existe encore.
  it("ce compte Apple a l'abonnement d'un autre membre : la feuille d'Apple ne s'ouvre pas", async () => {
    await signedIn(NORA);
    for (const productId of [MIROIR, VIDEO]) {
      w.port.owned.mockResolvedValueOnce([purchase({ productId })]);
      w.send.mockRejectedValueOnce(linkedElsewhere());
      expect(await w.flow.buy(VIDEO)).toEqual({ kind: "otherMember" });
    }
    // Sans réponse du serveur : on ne paie pas, et rien n'est promis (l'achat est peut-être à quelqu'un).
    w.port.owned.mockResolvedValueOnce([purchase({ productId: MIROIR })]);
    w.send.mockRejectedValueOnce(offline());
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "failed" });
    expect(w.flow.waiting()).toBe(false);
    expect(w.port.request).not.toHaveBeenCalled();
    // Il attend son membre : jamais marqué reçu, jamais renvoyé tout seul.
    expect(w.port.finish).not.toHaveBeenCalled();
    w.port.unfinished.mockResolvedValue([purchase({ productId: MIROIR })]);
    await w.flow.retry();
    expect(w.send).toHaveBeenCalledTimes(3);
    expect(w.port.finish).not.toHaveBeenCalled();
  });

  it("le compte qui a payé a été supprimé, Apple prélève toujours : « Restaurer » rend l'abonnement au nouveau compte", async () => {
    await signedIn(NORA);
    w.port.owned.mockResolvedValueOnce([purchase()]);
    expect(await w.flow.restore()).toEqual({ kind: "active", formula: "video" });
    expect(w.send).toHaveBeenCalledWith("en-tete.achat.signature");
    expect(w.port.finish).toHaveBeenCalledTimes(1);
    expect(w.refresh).toHaveBeenCalledTimes(1);
    // Sans être passé par « Restaurer » : la même formule n'est pas payée une seconde fois, une autre se prend avec le nouveau compte.
    w.port.owned.mockResolvedValueOnce([purchase()]);
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "active", formula: "video" });
    expect(w.port.request).not.toHaveBeenCalled();
    w.port.owned.mockResolvedValueOnce([purchase()]);
    w.port.request.mockResolvedValueOnce(purchase({ id: "2", productId: MIROIR, owner: NORA, signed: "en-tete.miroir.signature" }));
    w.send.mockResolvedValueOnce({ result: "applied", formula: "video" }).mockResolvedValueOnce({ result: "applied", formula: "miroir" });
    expect(await w.flow.buy(MIROIR)).toEqual({ kind: "active", formula: "miroir" });
    expect(w.port.request).toHaveBeenCalledWith(MIROIR, NORA);
  });

  it("repris au compte supprimé : réactiver le renouvellement ou baisser de formule rend l'achat en cours, et ce n'est pas « lié à un autre compte »", async () => {
    await signedIn(NORA);
    // Apple rend l'achat en cours, qui porte toujours le numéro du compte supprimé.
    const running = purchase({ productId: MIROIR, willRenew: false });
    for (const productId of [MIROIR, VIDEO]) {
      w.port.owned.mockResolvedValueOnce([running]);
      w.port.request.mockResolvedValueOnce(running);
      w.send.mockResolvedValue({ result: "applied", formula: "miroir" });
      expect(await w.flow.buy(productId), productId).toEqual({ kind: "active", formula: "miroir" });
    }
    expect(w.port.request).toHaveBeenCalledTimes(2);
    // Le compte qui a payé existe toujours : le serveur le dit, et l'achat l'attend.
    w.port.request.mockResolvedValueOnce(running);
    w.send.mockRejectedValueOnce(linkedElsewhere());
    w.port.finish.mockClear();
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "otherMember" });
    expect(w.port.finish).not.toHaveBeenCalled();
  });

  it("déconnecté : la boutique n'est plus écoutée, et rien ne reste affiché", async () => {
    const stop = await signedIn();
    w.send.mockRejectedValueOnce(offline());
    await w.flow.buy(VIDEO);
    stop();
    expect(w.stopListening).toHaveBeenCalledTimes(1);
    expect(w.flow.waiting()).toBe(false);
    await w.flow.retry();
    expect(w.send).toHaveBeenCalledTimes(1);
  });
});

describe("la boutique qui n'ouvre pas au départ", () => {
  it("elle s'ouvre plus tard : les achats sont suivis à partir de là, une seule fois", async () => {
    w.store.mockRejectedValueOnce(new Error("store_unavailable"));
    await signedIn();
    expect(w.port.listen).not.toHaveBeenCalled();
    await w.flow.retry();
    expect(w.port.listen).toHaveBeenCalledTimes(1);
    w.announce(purchase());
    await settle();
    expect(w.send).toHaveBeenCalledTimes(1);
    await w.flow.prices([VIDEO]);
    await w.flow.retry();
    expect(w.port.listen).toHaveBeenCalledTimes(1);
  });
});

describe("déjà abonné, changer, restaurer", () => {
  it("abonné avec un autre compte Apple : sa feuille ne s'ouvre pas, il paierait deux fois", async () => {
    await signedIn();
    w.server.said = status({ formula: "video", willRenew: true });
    expect(await w.flow.buy(MIROIR)).toEqual({ kind: "otherApple" });
    expect(w.port.request).not.toHaveBeenCalled();
    // Payé chez Apple, renouvellement pas encore connu du serveur : il paierait peut-être deux fois aussi.
    w.server.said = status({ formula: "video", willRenew: null, paidWithApple: true });
    expect(await w.flow.buy(MIROIR)).toEqual({ kind: "otherApple" });
    expect(w.port.request).not.toHaveBeenCalled();
    // Miroir offert par-dessus une Vidéo payée ailleurs : Apple prélève toujours, même si la formule montrée est offerte.
    w.server.said = status({ formula: "miroir", willRenew: null, paidWithApple: true });
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "otherApple" });
    expect(w.port.request).not.toHaveBeenCalled();
    // Résilié là-bas, formule donnée à la main, ou serveur qui ne sait pas les distinguer : la vente reste ouverte.
    for (const over of [{ willRenew: false, paidWithApple: true }, { willRenew: null, paidWithApple: false }, { willRenew: null }]) {
      w.server.said = status({ formula: "video", ...over });
      await w.flow.buy(MIROIR);
    }
    expect(w.port.request).toHaveBeenCalledTimes(3);
    // Le même compte Apple change de formule : sa feuille s'ouvre.
    for (const over of [{ willRenew: true }, { willRenew: null, paidWithApple: true }]) {
      w.server.said = status({ formula: "video", ...over });
      w.port.owned.mockResolvedValueOnce([purchase()]);
      await w.flow.buy(MIROIR);
    }
    expect(w.port.request).toHaveBeenCalledTimes(5);
  });

  it("un abonnement sans numéro de membre : le serveur dit à qui il est, avant de payer", async () => {
    await signedIn();
    w.port.owned.mockResolvedValueOnce([purchase({ owner: null, productId: MIROIR })]);
    w.send.mockRejectedValueOnce(new ApiError(409, { error: APPLE_PURCHASE_OTHER_MEMBER_ERROR, message: "Lié à un autre compte." }));
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "otherMember" });
    w.port.owned.mockResolvedValueOnce([purchase({ id: "2", owner: null, productId: MIROIR, signed: "en-tete.sans-nom.signature" })]);
    w.send.mockRejectedValueOnce(offline());
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "kept" });
    expect(w.port.request).not.toHaveBeenCalled();
    // Le sien : la feuille d'Apple s'ouvre.
    w.port.owned.mockResolvedValueOnce([purchase({ id: "2", owner: null, productId: MIROIR, signed: "en-tete.sans-nom.signature" })]);
    await w.flow.buy(VIDEO);
    expect(w.port.request).toHaveBeenCalledTimes(1);
  });

  it("la même formule qui se renouvelle : présentée au serveur, jamais payée deux fois ; résiliée, elle se reprend", async () => {
    await signedIn();
    w.port.owned.mockResolvedValueOnce([purchase()]);
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "active", formula: "video" });
    expect(w.port.request).not.toHaveBeenCalled();
    w.port.owned.mockResolvedValueOnce([purchase({ willRenew: false })]);
    await w.flow.buy(VIDEO);
    expect(w.port.request).toHaveBeenCalledTimes(1);
  });

  it("Apple répond « déjà abonné » : l'abonnement en cours est présenté", async () => {
    await signedIn();
    w.port.owned.mockRejectedValueOnce(new Error("illisible")).mockResolvedValueOnce([purchase()]);
    w.port.request.mockRejectedValueOnce(storeError("already-owned"));
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "active", formula: "video" });
  });

  it("passer à une formule moins chère : la formule en cours est rendue telle que le serveur la connaît", async () => {
    await signedIn();
    w.port.owned.mockResolvedValueOnce([purchase({ productId: MIROIR })]);
    w.port.request.mockResolvedValueOnce(purchase({ productId: MIROIR }));
    w.send.mockResolvedValueOnce({ result: "applied", formula: "miroir" });
    expect(await w.flow.buy(VIDEO)).toEqual({ kind: "active", formula: "miroir" });
  });

  it("restaurer : l'abonnement en cours revient ; sinon, la vraie raison", async () => {
    await signedIn();
    expect(await w.flow.restore()).toEqual({ kind: "nothing" });
    expect(w.port.sync).toHaveBeenCalledTimes(1);
    // Un produit que le serveur ne propose plus (retiré de la vente) se restaure aussi : il est payé.
    w.port.owned.mockResolvedValueOnce([purchase({ productId: "ancien.produit" })]);
    expect(await w.flow.restore()).toEqual({ kind: "active", formula: "video" });
    w.port.owned.mockResolvedValueOnce([purchase({ owner: NORA, signed: "en-tete.nora.signature" })]);
    w.send.mockRejectedValueOnce(linkedElsewhere());
    expect(await w.flow.restore()).toEqual({ kind: "otherMember" });
    w.port.owned.mockResolvedValueOnce([purchase()]);
    w.send.mockRejectedValueOnce(offline());
    expect(await w.flow.restore()).toEqual({ kind: "kept" });
    w.port.sync.mockRejectedValueOnce(storeError("user-cancelled"));
    expect(await w.flow.restore()).toEqual({ kind: "cancelled" });
  });

  it("les prix : ceux de l'App Store, ou aucun", async () => {
    expect(await w.flow.prices([VIDEO, MIROIR])).toEqual({ [VIDEO]: "12,34\u00a0€" });
    w.port.products.mockResolvedValueOnce([]);
    expect(await w.flow.prices([VIDEO])).toBeNull();
    w.port.products.mockRejectedValueOnce(storeError("network-error"));
    expect(await w.flow.prices([VIDEO])).toBeNull();
  });
});

describe("l'App Store de l'iPhone", () => {
  const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
  const module = () => ({
    initConnection: vi.fn(async () => true),
    fetchProducts: vi.fn(async () => [{ id: VIDEO, displayPrice: "12,34 €" }]),
    getPendingTransactionsIOS: vi.fn(async (): Promise<unknown[]> => []),
    getAvailablePurchases: vi.fn(async (): Promise<unknown[]> => []),
    requestPurchase: vi.fn(async (_props: unknown): Promise<unknown> => null),
    restorePurchases: vi.fn(async () => {}),
    finishTransaction: vi.fn(async (_args: unknown) => {}),
    purchaseUpdatedListener: vi.fn(() => ({ remove: () => {} })),
    deepLinkToSubscriptions: vi.fn(async () => {}),
  });

  async function iphone(present: boolean) {
    vi.resetModules();
    const iap = module();
    const send = vi.fn(async (_signed: string) => ({ result: "applied", formula: "video" }));
    const openURL = vi.fn(async (_url: string) => true);
    vi.doMock("react-native", () => ({ Platform: { OS: "ios" }, Linking: { openURL } }));
    vi.doMock("expo", () => ({ requireOptionalNativeModule: () => (present ? {} : null) }));
    vi.doMock("expo-iap", () => iap);
    vi.doMock("../src/lib/membership", () => ({ refreshMembership: async () => null, membership: () => null, renewalUnknownAfterPurchase: () => {} }));
    vi.doMock("../src/lib/membership-api", () => ({ sendApplePurchase: send }));
    return { iap, send, openURL, store: await import("../src/lib/store-purchase") };
  }

  it("build sans le module natif : aucune boutique, aucun appel, et les abonnements s'ouvrent chez Apple", async () => {
    const { iap, openURL, store } = await iphone(false);
    expect(store.storeAvailable()).toBe(false);
    expect(await store.loadPrices([VIDEO])).toBeNull();
    store.startPurchases(CAMILLE);
    expect(await store.buyFormula(VIDEO)).toEqual({ kind: "failed" });
    await store.manageSubscription();
    expect(openURL).toHaveBeenCalledWith("https://apps.apple.com/account/subscriptions");
    expect(iap.initConnection).not.toHaveBeenCalled();
  });

  it("un achat : abonnement, numéro du membre, signature, et l'objet du magasin rendu tel quel pour le marquer reçu", async () => {
    const { iap, send, openURL, store } = await iphone(true);
    expect(await store.loadPrices([VIDEO])).toEqual({ [VIDEO]: "12,34\u00a0€" });
    const bought = { id: "42", productId: VIDEO, purchaseToken: "aaa.bbb.ccc", appAccountToken: CAMILLE.toUpperCase(), renewalInfoIOS: { willAutoRenew: true } };
    iap.requestPurchase.mockResolvedValueOnce(bought);
    store.startPurchases(CAMILLE);
    expect(await store.buyFormula(VIDEO)).toEqual({ kind: "active", formula: "video" });
    expect(iap.requestPurchase).toHaveBeenCalledWith({ request: { apple: { sku: VIDEO, appAccountToken: CAMILLE } }, type: "subs" });
    expect(send).toHaveBeenCalledWith("aaa.bbb.ccc");
    expect(iap.finishTransaction).toHaveBeenCalledWith({ purchase: bought, isConsumable: false });
    // Sans signature, expo-iap met le numéro de l'achat à la place du jeton : jamais envoyé.
    iap.requestPurchase.mockResolvedValueOnce({ ...bought, id: "43", purchaseToken: "43" });
    expect(await store.buyFormula(VIDEO)).toEqual({ kind: "kept" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(iap.initConnection).toHaveBeenCalledTimes(1);
    await store.manageSubscription();
    expect(iap.deepLinkToSubscriptions).toHaveBeenCalledTimes(1);
    expect(openURL).not.toHaveBeenCalled();
  });

  // Relecture : app ouverte hors ligne ou serveur en panne, la formule n'était jamais redemandée, et aucun achat n'était suivi.
  it("retour dans l'app, retour de la connexion : la formule d'abord, puis les achats qui attendent", () => {
    const watcher = read("lib/use-store-purchases.ts");
    expect(watcher).toContain("ensureMembership(userId).then(retryPurchases)");
    expect(watcher).toContain("useForegroundReturn(wake);");
    expect(watcher).toContain("connectivity.onRecovered(wake)");
  });

  it("un seul fichier connaît expo-iap ; le site ne le charge jamais ; aucun jeton dans un journal", () => {
    expect(read("lib/store-purchase.ts")).toContain('import type { Purchase, PurchaseIOS } from "expo-iap";');
    expect(read("lib/store-purchase.ts")).not.toMatch(/import (?!type)[^;]*from "expo-iap"/);
    expect(read("lib/store-purchase.web.ts")).not.toContain('"expo-iap"');
    for (const file of ["lib/store-purchase.ts", "lib/store-purchase.web.ts", "lib/purchase-flow.ts", "lib/use-store-purchases.ts", "app/(app)/formules.tsx", "app/(app)/ma-formule.tsx"]) {
      expect(read(file), file).not.toMatch(/console\.|\btrack\(|reportError|captureException/);
      if (file !== "lib/store-purchase.ts") expect(read(file), file).not.toContain('from "expo-iap"');
    }
  });
});
