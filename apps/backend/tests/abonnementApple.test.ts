import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Abonnement Apple (migration 0063), sans base, sans réseau et sans aucune
// donnée d'Apple : la signature (une fausse autorité fabriquée ici, voir
// fakeApple.ts), l'achat, puis les messages de l'App Store.

import { APPLE_BUNDLE_ID, readPurchase } from "../src/lib/apple/purchases.js";
import { APPLE_ROOT_FINGERPRINT, AppleDataError, readSignedData, SIGNED_DATA_MAX_LENGTH } from "../src/lib/apple/signedData.js";
import { ABONNEMENTS } from "../src/listes/abonnements.js";
import { APPLE_AUTHORITY_MARK, certificate, DAY, FAKE, fingerprint, HOUR, notification, signed, STORE_SIGNER_MARK, transaction, TRUSTED_ROOT, type CertificateOptions } from "./fakeApple.js";
import { ALICE, BOB, membershipApp, restoreSwitches, switches } from "./fakeMembership.js";

const { root, authority, signer } = FAKE;
const NOW = Date.now();
const content = { signedDate: NOW, bonjour: "là" };

/** La raison du refus, ou « accepté ». */
function refusal(read: () => unknown): string {
  try {
    read();
    return "accepté";
  } catch (error) {
    if (error instanceof AppleDataError) return error.reason;
    throw error;
  }
}
const reason = (data: string, trusted = TRUSTED_ROOT) => refusal(() => readSignedData(data, trusted));

describe("signature d'Apple", () => {
  it("donnée vraie : son contenu, tel quel", () => {
    expect(readSignedData(signed(content), TRUSTED_ROOT)).toEqual(content);
  });

  it("la racine admise par défaut est celle d'Apple : une chaîne parfaite mais d'une autre racine est refusée", () => {
    expect(APPLE_ROOT_FINGERPRINT).toMatch(/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(refusal(() => readSignedData(signed(content)))).toBe("certificates");
    expect(refusal(() => readPurchase(signed(transaction())))).toBe("certificates");
  });

  it("contenu, signature ou en-tête modifiés après coup : refusés", () => {
    const [head, body, seal] = signed(content).split(".") as [string, string, string];
    const changed = Buffer.from(JSON.stringify({ ...content, bonjour: "ici" })).toString("base64url");
    expect(reason(`${head}.${changed}.${seal}`)).toBe("signature");
    const flipped = Buffer.from(seal, "base64url");
    flipped[10]! ^= 1;
    expect(reason(`${head}.${body}.${flipped.toString("base64url")}`)).toBe("signature");
    expect(reason(`${head}.${body}.${Buffer.alloc(64).toString("base64url")}`)).toBe("signature");
    expect(reason(signed(content, { key: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey }))).toBe("signature");
  });

  it("autre algorithme, règle inconnue, certificats absents, en trop ou en moins : refusés", () => {
    const der = [signer, authority, root].map((party) => party.certificate.toString("base64"));
    for (const header of [{ alg: "none" }, { alg: "HS256" }, { alg: "ES384" }, { alg: "es256" }, { alg: undefined }, { x5c: undefined }, { x5c: [] }, { x5c: der.slice(0, 2) }, { x5c: [...der, der[2]] }, { crit: ["exp"] }])
      expect(reason(signed(content, { header })), JSON.stringify(header).slice(0, 40)).toBe("format");
    expect(reason(signed(content, { header: { x5c: ["AAAA", der[1], der[2]] } }))).toBe("certificates");
  });

  it("texte qui n'est pas une donnée signée, ou démesuré : refusé sans être lu", () => {
    for (const text of ["", "a.b", "a.b.c.d", "é.b.c", "..", `${signed(content)}\n`, "x".repeat(SIGNED_DATA_MAX_LENGTH + 1)]) expect(reason(text), text.slice(0, 20)).toBe("format");
    expect(reason(signed("juste un texte"))).toBe("content");
    expect(reason(signed({ bonjour: "sans date" }))).toBe("content");
  });

  const chainWith = (changes: { signer?: Partial<CertificateOptions>; authority?: Partial<CertificateOptions> }) => {
    const middle = changes.authority ? certificate({ subject: "Autorite", issuer: root, authority: true, marks: [APPLE_AUTHORITY_MARK], ...changes.authority }) : authority;
    const leaf = certificate({ subject: "Signataire", issuer: middle, marks: [STORE_SIGNER_MARK], ...changes.signer });
    return signed(content, { chain: [leaf, middle, root] });
  };

  it("un certificat d'Apple fait pour un autre usage (sans sa marque) : refusé, même si les octets de la marque sont cachés ailleurs", () => {
    expect(reason(chainWith({}))).toBe("accepté");
    expect(reason(chainWith({ authority: {} }))).toBe("accepté");
    expect(reason(chainWith({ signer: { marks: [] } }))).toBe("certificates");
    expect(reason(chainWith({ signer: { marks: [APPLE_AUTHORITY_MARK] } }))).toBe("certificates");
    expect(reason(chainWith({ signer: { marks: [], hiddenMark: STORE_SIGNER_MARK } }))).toBe("certificates");
    expect(reason(chainWith({ authority: { marks: [] } }))).toBe("certificates");
    expect(reason(chainWith({ authority: { marks: [], hiddenMark: APPLE_AUTHORITY_MARK } }))).toBe("certificates");
  });

  it("chaîne rompue : maillon signé par un autre, certificat ordinaire pris pour une autorité, racine ajoutée au bout", () => {
    const stranger = certificate({ subject: "Fausse racine", authority: true });
    const forged = certificate({ subject: "Fausse autorite", issuer: stranger, authority: true, marks: [APPLE_AUTHORITY_MARK] });
    const forgedSigner = certificate({ subject: "Faux signataire", issuer: forged, marks: [STORE_SIGNER_MARK] });
    // Mêmes noms que les vrais : seule la signature les distingue.
    expect(reason(signed(content, { chain: [forgedSigner, forged, root] }))).toBe("certificates");
    expect(reason(signed(content, { chain: [forgedSigner, authority, root] }))).toBe("certificates");
    expect(reason(signed(content, { chain: [forgedSigner, forged, stranger] }))).toBe("certificates");
    expect(reason(signed(content, { chain: [forgedSigner, forged, stranger] }), fingerprint(stranger))).toBe("accepté");
    expect(reason(chainWith({ authority: { authority: false } }))).toBe("certificates");
    expect(reason(chainWith({ signer: { authority: true } }))).toBe("certificates");
    expect(reason(chainWith({ signer: { curve: "P-384" } }))).toBe("certificates");
  });

  it("dates : celles des certificats au jour de la signature, pas d'aujourd'hui", () => {
    const old = { from: new Date("2024-02-01T00:00:00Z"), to: new Date("2024-03-01T00:00:00Z") };
    const chain = [certificate({ subject: "Ancien", issuer: authority, marks: [STORE_SIGNER_MARK], ...old }), authority, root];
    expect(reason(signed({ signedDate: Date.parse("2024-02-10T00:00:00Z") }, { chain }))).toBe("accepté");
    expect(reason(signed({ signedDate: Date.parse("2024-03-02T00:00:00Z") }, { chain }))).toBe("dates");
    expect(reason(signed({ signedDate: Date.parse("2024-01-31T00:00:00Z") }, { chain }))).toBe("dates");
    expect(reason(signed({ signedDate: Date.parse("2023-12-31T00:00:00Z") }))).toBe("dates");
  });
});

describe("achat d'un abonnement", () => {
  const read = (changes: Record<string, unknown>) => readPurchase(signed(transaction(changes)), TRUSTED_ROOT);
  const why = (changes: Record<string, unknown>) => refusal(() => read(changes));

  it("les produits en vente : un numéro unique, une des deux formules, et chacune des deux est là", () => {
    const products = ABONNEMENTS.map((entry) => entry.produit);
    expect(new Set(products).size).toBe(products.length);
    for (const entry of ABONNEMENTS) {
      expect(entry.produit).toMatch(/^[A-Za-z0-9._]{1,100}$/);
      expect(["video", "miroir"]).toContain(entry.formule);
    }
    expect(ABONNEMENTS.find((entry) => entry.formule === "video")?.produit).toBe("spotto.video.mensuel");
    expect(ABONNEMENTS.find((entry) => entry.formule === "miroir")?.produit).toBe("spotto.miroir.mensuel");
  });

  it("lu en entier ; le compte Spotto de l'achat en minuscules", () => {
    expect(read({ productId: "spotto.miroir.mensuel", appAccountToken: ALICE.toUpperCase() })).toMatchObject({
      formula: "miroir",
      environment: "Production",
      transactionId: "3001",
      originalTransactionId: "3000",
      revokedAt: null,
      upgraded: false,
      ownerId: ALICE,
    });
    expect(read({}).ownerId).toBeNull();
  });

  it("autre app, autre produit, autre sorte d'achat, autre environnement, champ illisible : refusés", () => {
    expect(APPLE_BUNDLE_ID).toMatch(/^[a-z0-9]+(?:\.[a-z0-9]+)+$/);
    expect(why({ bundleId: "com.exemple.autre" })).toBe("other_app");
    expect(why({ productId: "spotto.autre" })).toBe("product");
    expect(why({ type: "Non-Consumable" })).toBe("product");
    expect(why({ environment: "Xcode" })).toBe("environment");
    expect(why({ originalTransactionId: "30 00" })).toBe("content");
    expect(why({ expiresDate: undefined })).toBe("content");
    expect(why({ expiresDate: NOW - 40 * DAY })).toBe("content");
    expect(why({ purchaseDate: "hier" })).toBe("content");
  });
});

describe("messages de l'App Store (POST /api/apple/notifications)", () => {
  beforeEach(() => switches({ SUBSCRIPTIONS_ENABLED: true }));
  afterEach(restoreSwitches);

  type World = Awaited<ReturnType<typeof membershipApp>>;
  const send = (world: World, signedPayload: string) => world.app.inject({ method: "POST", url: "/api/apple/notifications", payload: { signedPayload } });
  /** Un membre déjà abonné à « Vidéo » (son achat signé il y a deux heures). */
  const subscribed = async () => {
    const world = await membershipApp();
    const answer = await world.app.inject({ method: "POST", url: "/api/membership/apple", payload: { transaction: signed(transaction({ signedDate: NOW - 2 * HOUR })) } });
    expect(answer.json()).toEqual({ result: "applied", formula: "video" });
    return world;
  };
  const noted = (world: World) => world.fake.table("apple_notifications");

  it("renouvellement : la période avance, le message est noté une fois, avec sa sorte et sans aucun membre", async () => {
    const world = await subscribed();
    const payload = notification("DID_RENEW", { transaction: { transactionId: "3002", purchaseDate: NOW, expiresDate: NOW + 30 * DAY }, event: { subtype: "BILLING_RECOVERY" } });
    expect((await send(world, payload)).statusCode).toBe(200);
    expect(world.subscription()).toMatchObject({ user_id: ALICE, transaction_id: "3002", expires_at: new Date(NOW + 30 * DAY).toISOString(), will_renew: true });
    expect(noted(world)).toHaveLength(1);
    expect(Object.keys(noted(world)[0]!).sort()).toEqual(["kind", "notification_id", "signed_at"]);
    expect(noted(world)[0]).toMatchObject({ kind: "DID_RENEW.BILLING_RECOVERY" });
    // Le même message, renvoyé : reçu, sans effet.
    const calls = world.applied().length;
    expect((await send(world, payload)).statusCode).toBe(200);
    expect(world.applied()).toHaveLength(calls);
    expect(noted(world)).toHaveLength(1);
  });

  it("base en panne à n'importe quelle étape : 503, rien de noté, et le renvoi d'Apple passe", async () => {
    for (const broken of ["apple_notifications", "subscription_apply"]) {
      const world = await subscribed();
      const payload = notification("DID_RENEW", { transaction: { transactionId: "3002" } });
      world.down.add(broken);
      expect((await send(world, payload)).statusCode, broken).toBe(503);
      expect(noted(world), broken).toHaveLength(0);
      world.down.clear();
      expect((await send(world, payload)).statusCode, broken).toBe(200);
      expect(noted(world), broken).toHaveLength(1);
      expect(world.subscription()).toMatchObject({ transaction_id: "3002" });
    }
  });

  it("message appliqué mais pas noté : 503, puis renvoyé et noté, sans rien compter deux fois", async () => {
    let broken = true;
    const world = await membershipApp({ db: { failWrite: (table) => (broken && table === "apple_notifications" ? { message: "panne" } : null) } });
    const payload = notification("SUBSCRIBED", { transaction: { appAccountToken: ALICE } });
    expect((await send(world, payload)).statusCode).toBe(503);
    broken = false;
    expect((await send(world, payload)).statusCode).toBe(200);
    expect(noted(world)).toHaveLength(1);
    // Une ligne par transaction d'Apple (avant : une par abonnement, dans member_entitlements).
    expect(world.fake.table("apple_transactions")).toHaveLength(1);
  });

  it("résiliation et retour : l'accès reste, seul le renouvellement change ; sans information, il est inconnu", async () => {
    const world = await subscribed();
    await send(world, notification("DID_CHANGE_RENEWAL_STATUS", { renewal: { autoRenewStatus: 0, autoRenewProductId: "spotto.video.mensuel" } }));
    // Apple nomme encore le produit : aucune formule ne suivra pourtant (l'export du membre la dirait à venir).
    expect(world.subscription()).toMatchObject({ will_renew: false, renews_as: null });
    expect(Date.parse(String(world.subscription()!.expires_at))).toBeGreaterThan(NOW);
    await send(world, notification("DID_CHANGE_RENEWAL_STATUS", { renewal: { autoRenewStatus: 1, autoRenewProductId: "spotto.video.mensuel" } }));
    expect(world.subscription()).toMatchObject({ will_renew: true, renews_as: "video" });
    await send(world, notification("DID_RENEW", { renewal: null }));
    expect(world.applied().at(-1)).toMatchObject({ p_will_renew: null });
  });

  it("formule plus haute : tout de suite ; plus basse : l'achat en cours reste le même jusqu'au renouvellement", async () => {
    const world = await subscribed();
    await send(world, notification("DID_CHANGE_RENEWAL_PREF", { transaction: { transactionId: "3002", productId: "spotto.miroir.mensuel", purchaseDate: NOW }, event: { subtype: "UPGRADE" } }));
    expect(world.subscription()).toMatchObject({ entitlement: "miroir" });
    // L'ancien achat, marqué « remplacé », ne ramène jamais la formule d'avant, même signé plus tard.
    const calls = world.applied().length;
    await send(world, notification("DID_CHANGE_RENEWAL_STATUS", { transaction: { isUpgraded: true, signedDate: NOW + HOUR } }));
    expect(world.applied()).toHaveLength(calls);
    await send(world, notification("DID_CHANGE_RENEWAL_PREF", { transaction: { transactionId: "3002", productId: "spotto.miroir.mensuel", purchaseDate: NOW }, renewal: { autoRenewProductId: "spotto.video.mensuel" }, event: { subtype: "DOWNGRADE" } }));
    // Le message dit aussi la formule qui suivra : l'app la nomme encore, une fois rouverte.
    expect(world.subscription()).toMatchObject({ entitlement: "miroir", will_renew: true, renews_as: "video" });
    const next = async () => (await world.app.inject({ method: "GET", url: "/api/membership" })).json().nextFormula;
    expect(await next()).toBe("video");
    // L'achat seul, présenté par l'app, ne l'efface pas ; un changement d'avis dit par Apple, si.
    const again = { transactionId: "3002", productId: "spotto.miroir.mensuel", purchaseDate: NOW };
    await world.app.inject({ method: "POST", url: "/api/membership/apple", payload: { transaction: signed(transaction(again)) } });
    expect(await next()).toBe("video");
    await send(world, notification("DID_CHANGE_RENEWAL_PREF", { transaction: again, renewal: { autoRenewProductId: "spotto.miroir.mensuel" } }));
    expect(await next()).toBeNull();
    // Produit inconnu : rien d'annoncé, et le renouvellement compte quand même.
    await send(world, notification("DID_CHANGE_RENEWAL_PREF", { transaction: again, renewal: { autoRenewProductId: "spotto.autre" } }));
    expect(world.applied().at(-1)).toMatchObject({ p_will_renew: true, p_renews_as: null });
    expect(await next()).toBeNull();
  });

  it("compte supprimé : les messages qui suivent ne vont à personne ; l'abonnement repris, ils vont au nouveau compte", async () => {
    const world = await subscribed();
    world.deleteAccount(ALICE);
    const renewed = { transactionId: "3002", appAccountToken: ALICE };
    expect((await send(world, notification("DID_RENEW", { transaction: renewed }))).statusCode).toBe(200);
    // Reste l'achat en cours, sans personne, pour qu'il ne serve pas deux fois (avant : plus rien) ; le renouvellement n'est pas écrit.
    expect(world.fake.table("apple_transactions")).toEqual([expect.objectContaining({ transaction_id: "3001", user_id: null })]);
    expect(noted(world)).toHaveLength(0);
    world.fake.table("apple_transactions").splice(0);
    world.fake.table("apple_transactions").push({ transaction_id: "3002", original_transaction_id: "3000", user_id: BOB, entitlement: "video", started_at: new Date(NOW - DAY).toISOString(), ends_at: new Date(NOW + 29 * DAY).toISOString(), revoked_at: null, will_renew: null, signed_at: new Date(NOW - HOUR).toISOString() });
    await send(world, notification("DID_CHANGE_RENEWAL_STATUS", { transaction: renewed }));
    expect(world.subscription()).toMatchObject({ user_id: BOB, will_renew: true });
    expect(noted(world)).toHaveLength(1);
    // Même après une interruption : le compte écrit dans l'achat n'existe plus, le dernier membre connu garde l'abonnement.
    await send(world, notification("DID_RENEW", { transaction: { ...renewed, transactionId: "3003", purchaseDate: NOW + 40 * DAY, expiresDate: NOW + 70 * DAY } }));
    expect(world.fake.table("apple_transactions").map(({ user_id }) => user_id)).toEqual([BOB, BOB]);
  });

  it("paiement refusé : l'accès court jusqu'à la fin du délai de grâce ; « c'est fini » ne regarde plus ce délai", async () => {
    const world = await subscribed();
    const ended = { purchaseDate: NOW - 30 * DAY, expiresDate: NOW - HOUR };
    const grace = NOW + 16 * DAY;
    await send(world, notification("DID_FAIL_TO_RENEW", { transaction: ended, renewal: { gracePeriodExpiresDate: grace }, event: { subtype: "GRACE_PERIOD" } }));
    expect(world.subscription()).toMatchObject({ expires_at: new Date(grace).toISOString() });
    // Sans délai de grâce : la fin prévue.
    await send(world, notification("DID_FAIL_TO_RENEW", { transaction: ended }));
    expect(world.subscription()).toMatchObject({ expires_at: new Date(NOW - HOUR).toISOString() });
    for (const type of ["EXPIRED", "GRACE_PERIOD_EXPIRED"]) {
      await send(world, notification(type, { transaction: ended, renewal: { autoRenewStatus: 0, gracePeriodExpiresDate: grace } }));
      expect(world.subscription(), type).toMatchObject({ expires_at: new Date(NOW - HOUR).toISOString(), will_renew: false });
    }
  });

  it("remboursement et retrait : l'accès s'arrête, même sans date ; remboursement annulé : il revient", async () => {
    for (const type of ["REFUND", "REVOKE"]) {
      const world = await subscribed();
      const at = NOW - HOUR;
      await send(world, notification(type, { transaction: { revocationDate: at } }));
      expect(world.applied().at(-1), type).toMatchObject({ p_revoked_at: new Date(at).toISOString() });
      await send(world, notification(type, { event: { signedDate: NOW } }));
      expect(world.applied().at(-1), type).toMatchObject({ p_revoked_at: new Date(NOW).toISOString() });
      await send(world, notification("REFUND_REVERSED", { transaction: { revocationDate: at } }));
      expect(world.applied().at(-1), type).toMatchObject({ p_revoked_at: null });
      expect(Date.parse(String(world.subscription()!.expires_at)), type).toBeGreaterThan(NOW + 28 * DAY);
    }
  });

  it("achat jamais présenté par l'app : le compte écrit dans l'achat le reçoit ; sans compte : ignoré, pas noté", async () => {
    const world = await membershipApp();
    await send(world, notification("SUBSCRIBED", { transaction: { appAccountToken: BOB }, event: { subtype: "INITIAL_BUY" } }));
    expect(world.subscription()).toMatchObject({ user_id: BOB, entitlement: "video" });
    const nobody = await membershipApp();
    expect((await send(nobody, notification("SUBSCRIBED"))).statusCode).toBe(200);
    expect(nobody.fake.table("apple_transactions")).toHaveLength(0);
    expect(noted(nobody)).toHaveLength(0);
  });

  it("abonnement déjà lié : il reste à ce compte, quel que soit celui écrit dans l'achat", async () => {
    const world = await subscribed();
    await send(world, notification("DID_RENEW", { transaction: { transactionId: "3002", appAccountToken: BOB } }));
    expect(world.applied().slice(-2).map((args) => args.p_user_id)).toEqual([BOB, null]);
    expect(world.fake.table("apple_transactions").map(({ user_id }) => user_id)).toEqual([ALICE, ALICE]);
    expect(world.subscription()).toMatchObject({ user_id: ALICE, transaction_id: "3002" });
  });

  it("abonnement repris après une vraie interruption : il suit le compte qui paie", async () => {
    const world = await membershipApp();
    const over = { purchaseDate: NOW - 60 * DAY, expiresDate: NOW - 30 * DAY, signedDate: NOW - 60 * DAY, appAccountToken: ALICE };
    await send(world, notification("SUBSCRIBED", { transaction: over }));
    await send(world, notification("SUBSCRIBED", { transaction: { transactionId: "3002", appAccountToken: BOB }, event: { subtype: "RESUBSCRIBE" } }));
    expect(world.applied().map((args) => args.p_user_id)).toEqual([ALICE, BOB]);
    expect(world.subscription()).toMatchObject({ user_id: BOB, transaction_id: "3002" });
  });

  it("renouvellement signé avant la fin de la période : la période en cours reste la même jusqu'à sa date", async () => {
    const world = await subscribed();
    const end = NOW + 2 * HOUR;
    await send(world, notification("DID_CHANGE_RENEWAL_STATUS", { transaction: { expiresDate: end } }));
    await send(world, notification("DID_RENEW", { transaction: { transactionId: "3002", purchaseDate: end, expiresDate: end + 30 * DAY } }));
    expect(world.fake.table("apple_transactions").map(({ transaction_id }) => transaction_id)).toEqual(["3001", "3002"]);
    expect(world.fake.table("apple_transactions")[0]).toMatchObject({ ends_at: new Date(end).toISOString() });
    expect(world.fake.table("apple_transactions")[1]).toMatchObject({ started_at: new Date(end).toISOString() });
    // Le remboursement tardif de la première n'ôte rien à la seconde.
    await send(world, notification("REFUND", { transaction: { revocationDate: NOW } }));
    expect(world.subscription()).toMatchObject({ transaction_id: "3002", expires_at: new Date(end + 30 * DAY).toISOString() });
  });

  it("essai d'Apple, sorte inconnue, environnement de test, produit inconnu : 200, sans effet", async () => {
    const world = await subscribed();
    const calls = world.applied().length;
    const sandbox = { transaction: { environment: "Sandbox" }, data: { environment: "Sandbox" } };
    for (const payload of [
      notification("TEST", { transaction: null }),
      notification("NOUVELLE_SORTE"),
      notification("DID_RENEW", { transaction: null }),
      notification("DID_RENEW", sandbox),
      notification("DID_RENEW", { transaction: { productId: "spotto.autre" } }),
      signed({ notificationType: "RENEWAL_EXTENSION", notificationUUID: ALICE, signedDate: NOW, summary: {} }),
    ])
      expect((await send(world, payload)).statusCode).toBe(200);
    expect(world.applied()).toHaveLength(calls);
    expect(noted(world)).toHaveLength(0);
    // SUBSCRIPTIONS_SANDBOX_ENABLED allumé : les achats d'essai comptent.
    switches({ SUBSCRIPTIONS_ENABLED: true, SUBSCRIPTIONS_SANDBOX_ENABLED: true });
    await send(world, notification("DID_RENEW", sandbox));
    expect(world.applied().at(-1)).toMatchObject({ p_environment: "Sandbox" });
  });

  // TestFlight et l'examen de CHAQUE mise à jour ne font que des achats d'essai : le couper les ferait échouer.
  it("SETUP.md : l'interrupteur des achats d'essai reste allumé, avec ce qu'il ouvre et ce qui le limite", () => {
    const setup = readFileSync(join(__dirname, "../../../SETUP.md"), "utf8");
    const step = setup.slice(setup.indexOf("7. **Les achats d'essai**"), setup.indexOf("8. **En dernier**"));
    for (const words of ["**laissez-le allumé**", "CHAQUE mise à jour", "les vrais quotas", "TestFlight", "30 jours"]) expect(step, words).toContain(words);
    expect(step).not.toMatch(/`false` une fois/);
  });

  it("message faux, d'une autre app, ou qui se contredit : 400 ; rien n'est lu ni écrit", async () => {
    const world = await subscribed();
    const calls = world.applied().length;
    const [head, , seal] = notification("REFUND").split(".");
    const forged = `${head}.${Buffer.from(JSON.stringify({ notificationType: "REFUND" })).toString("base64url")}.${seal}`;
    for (const payload of [
      "bonjour",
      forged,
      notification("DID_RENEW", { data: { bundleId: "com.exemple.autre" } }),
      notification("DID_RENEW", { transaction: { bundleId: "com.exemple.autre" } }),
      notification("DID_RENEW", { data: { signedTransactionInfo: forged } }),
      notification("DID_RENEW", { data: { signedRenewalInfo: forged } }),
      notification("DID_RENEW", { renewal: { originalTransactionId: "9" } }),
      notification("DID_RENEW", { transaction: { environment: "Sandbox" } }),
    ])
      expect((await send(world, payload)).statusCode).toBe(400);
    expect((await world.app.inject({ method: "POST", url: "/api/apple/notifications", payload: {} })).statusCode).toBe(400);
    expect((await world.app.inject({ method: "POST", url: "/api/apple/notifications", payload: { signedPayload: "x".repeat(SIGNED_DATA_MAX_LENGTH + 2_000) } })).statusCode).toBe(413);
    expect(world.applied()).toHaveLength(calls);
    expect(noted(world)).toHaveLength(0);
  });

  it("le journal ne porte ni membre, ni numéro d'achat, ni donnée signée", async () => {
    const world = await subscribed();
    await send(world, notification("DID_RENEW", { transaction: { appAccountToken: ALICE } }));
    await send(world, notification("SUBSCRIBED", { transaction: { originalTransactionId: "777000777", transactionId: "777000778" } }));
    await send(world, "bonjour");
    world.down.add("subscription_apply");
    await send(world, notification("DID_RENEW"));
    const log = world.lines.join("\n");
    expect(log).toContain("Message de l'App Store");
    expect(log).not.toMatch(/a0000000|777000777|"3000"|eyJ/);
  });
});
