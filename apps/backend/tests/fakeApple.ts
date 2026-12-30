import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";
import { APPLE_BUNDLE_ID } from "../src/lib/apple/purchases.js";

// Fausse autorité d'Apple, fabriquée à chaque lancement des tests : une racine,
// une autorité intermédiaire et un signataire, avec les mêmes marques que les
// vrais certificats. Aucune clé rangée dans le dépôt, aucune donnée d'Apple.

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const content = Buffer.concat(parts);
  const size = content.length;
  const length = size < 0x80 ? [size] : size < 0x100 ? [0x81, size] : [0x82, size >> 8, size & 0xff];
  return Buffer.concat([Buffer.from([tag, ...length]), content]);
};
const oid = (hex: string) => der(0x06, Buffer.from(hex, "hex"));
const ECDSA_SHA256 = der(0x30, oid("2a8648ce3d040302"));
const name = (text: string) => der(0x30, der(0x31, der(0x30, oid("550403"), der(0x0c, Buffer.from(text)))));
const time = (date: Date) => der(0x18, Buffer.from(date.toISOString().replace(/[-:T]|\.\d{3}/g, "")));
const extension = (id: string, value: Buffer) => der(0x30, oid(id), der(0x04, value));

export const STORE_SIGNER_MARK = "2a864886f76364060b01";
export const APPLE_AUTHORITY_MARK = "2a864886f76364060201";
/** Un usage que le serveur ne demande pas (le commentaire Netscape), pour y cacher les octets d'une marque. */
const OTHER_MARK = "6086480186f842010d";

export interface Party {
  subject: string;
  privateKey: KeyObject;
  certificate: Buffer;
}

export interface CertificateOptions {
  subject: string;
  /** Absent : signé par lui-même (une racine). */
  issuer?: Party;
  authority?: boolean;
  marks?: string[];
  /** La marque écrite ailleurs qu'à sa place : ne doit pas compter. */
  hiddenMark?: string;
  curve?: "P-256" | "P-384";
  from?: Date;
  to?: Date;
}

export function certificate(options: CertificateOptions): Party {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: options.curve ?? "P-256" });
  const extensions = [
    ...(options.authority ? [extension("551d13", der(0x30, der(0x01, Buffer.from([0xff]))))] : []),
    ...(options.marks ?? []).map((mark) => extension(mark, der(0x05))),
    ...(options.hiddenMark ? [extension(OTHER_MARK, oid(options.hiddenMark))] : []),
  ];
  const signedPart = der(
    0x30,
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([1 + Math.floor(Math.random() * 120)])),
    ECDSA_SHA256,
    name(options.issuer?.subject ?? options.subject),
    der(0x30, time(options.from ?? new Date("2024-01-01T00:00:00Z")), time(options.to ?? new Date("2050-01-01T00:00:00Z"))),
    name(options.subject),
    publicKey.export({ type: "spki", format: "der" }),
    ...(extensions.length > 0 ? [der(0xa3, der(0x30, ...extensions))] : [])
  );
  const signature = sign("sha256", signedPart, options.issuer?.privateKey ?? privateKey);
  return { subject: options.subject, privateKey, certificate: der(0x30, signedPart, ECDSA_SHA256, der(0x03, Buffer.from([0]), signature)) };
}

export const fingerprint = (party: Party): string => createHash("sha256").update(party.certificate).digest("hex").toUpperCase().match(/../g)!.join(":");

const ROOT = certificate({ subject: "Fausse racine", authority: true });
const AUTHORITY = certificate({ subject: "Fausse autorite", issuer: ROOT, authority: true, marks: [APPLE_AUTHORITY_MARK] });
const SIGNER = certificate({ subject: "Faux signataire", issuer: AUTHORITY, marks: [STORE_SIGNER_MARK] });
export const FAKE = { root: ROOT, authority: AUTHORITY, signer: SIGNER };
/** À passer au serveur à la place de l'empreinte d'Apple. */
export const TRUSTED_ROOT = fingerprint(ROOT);

const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Une donnée signée, comme l'iPhone ou l'App Store en donnent. */
export function signed(content: unknown, options: { chain?: Party[]; key?: KeyObject; header?: Record<string, unknown> } = {}): string {
  const chain = options.chain ?? [SIGNER, AUTHORITY, ROOT];
  const head = encoded({ alg: "ES256", x5c: chain.map((party) => party.certificate.toString("base64")), ...options.header });
  const body = encoded(content);
  const seal = sign("sha256", Buffer.from(`${head}.${body}`), { key: options.key ?? chain[0]!.privateKey, dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${seal.toString("base64url")}`;
}

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** Un achat de « Vidéo », commencé hier, encore 29 jours. */
export function transaction(changes: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Date.now();
  return {
    bundleId: APPLE_BUNDLE_ID,
    environment: "Production",
    type: "Auto-Renewable Subscription",
    productId: "spotto.video.mensuel",
    transactionId: "3001",
    originalTransactionId: "3000",
    purchaseDate: now - DAY,
    expiresDate: now + 29 * DAY,
    signedDate: now,
    ...changes,
  };
}

/** Un message de l'App Store, avec son achat et ses informations de renouvellement. */
export function notification(
  type: string,
  options: { transaction?: Record<string, unknown> | null; renewal?: Record<string, unknown> | null; event?: Record<string, unknown>; data?: Record<string, unknown> } = {}
): string {
  const purchase = options.transaction === null ? null : transaction(options.transaction);
  const renewal = options.renewal === null || !purchase ? null : { originalTransactionId: purchase.originalTransactionId, autoRenewStatus: 1, signedDate: Date.now(), ...options.renewal };
  return signed({
    notificationType: type,
    notificationUUID: randomUUID(),
    version: "2.0",
    signedDate: Date.now(),
    data: {
      bundleId: APPLE_BUNDLE_ID,
      environment: "Production",
      ...(purchase ? { signedTransactionInfo: signed(purchase) } : {}),
      ...(renewal ? { signedRenewalInfo: signed(renewal) } : {}),
      ...options.data,
    },
    ...options.event,
  });
}
