// Données signées par Apple (un achat donné par l'iPhone, un message de
// l'App Store) : trois morceaux séparés par des points, « en-tête.contenu.
// signature » (JWS). L'app est entre les mains de n'importe qui : rien de ce
// qu'elle envoie n'est cru avant d'avoir vérifié ici que c'est bien Apple qui
// l'a écrit. Toutes les conditions, sinon refus :
// - signature ES256, et rien d'autre (jamais « none ») ;
// - trois certificats joints, chacun signé par le suivant ; le dernier est la
//   racine d'Apple, reconnue à son empreinte écrite ici, jamais à son nom ;
// - les deux premiers portent les marques d'Apple pour l'App Store : Apple
//   émet aussi, sous la même racine, des certificats pour d'autres usages ;
// - tous valables le jour où la donnée a été signée (un achat ancien reste
//   vérifiable après le renouvellement des certificats).
// La révocation d'un certificat (OCSP) n'est pas demandée à Apple : ce serait
// un appel au réseau à chaque achat. Aucun paquet ajouté : node:crypto suffit.
import { verify, X509Certificate } from "node:crypto";
import { z } from "zod";

/** Empreinte SHA-256 du certificat racine « Apple Root CA - G3 » (valable
 * jusqu'au 30 avril 2039), publié sur https://www.apple.com/certificateauthority/.
 * Recoupée le 30 décembre 2026 entre trois sources indépendantes, et recalculée. */
export const APPLE_ROOT_FINGERPRINT =
  "63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79";

/** Les marques d'Apple, telles qu'écrites dans un certificat : 1.2.840.113635.100.6.11.1
 * (signe pour l'App Store) et 1.2.840.113635.100.6.2.1 (autorité intermédiaire d'Apple). */
const STORE_SIGNER_MARK = "2a864886f76364060b01";
const APPLE_AUTHORITY_MARK = "2a864886f76364060201";

/** Un vrai message fait moins de 30 000 caractères (deux données signées dans une troisième). */
export const SIGNED_DATA_MAX_LENGTH = 100_000;

export type AppleRefusal = "format" | "certificates" | "dates" | "signature" | "content" | "other_app" | "product" | "environment";

/** Donnée refusée. La raison est un mot fixe : rien du contenu ne va au journal. */
export class AppleDataError extends Error {
  constructor(readonly reason: AppleRefusal) {
    super(`Donnée d'Apple refusée (${reason})`);
    this.name = "AppleDataError";
  }
}

/** Une date d'Apple : des millisecondes depuis 1970. */
export const APPLE_DATE = z
  .number()
  .int()
  .min(0)
  .max(8_640_000_000_000_000)
  .transform((value) => new Date(value));

const PART = /^[A-Za-z0-9_-]+$/;
// « crit » : une règle supplémentaire à respecter ; Apple n'en met pas, et on n'en connaît aucune.
const HEADER = z.object({ alg: z.literal("ES256"), x5c: z.array(z.string().min(1).max(8_000)).length(3), crit: z.undefined().optional() });
const SIGNED_AT = z.object({ signedDate: APPLE_DATE });

/** Un élément d'un certificat (DER) : son type et son contenu. Lève une erreur si la longueur déborde. */
function derElement(bytes: Buffer, at: number): { tag: number; content: Buffer; end: number } {
  let start = at + 2;
  let length = bytes.readUInt8(at + 1);
  if (length >= 0x80) {
    const size = length - 0x80;
    length = bytes.readUIntBE(start, size);
    start += size;
  }
  if (start + length > bytes.length) throw new RangeError("certificat tronqué");
  return { tag: bytes.readUInt8(at), content: bytes.subarray(start, start + length), end: start + length };
}

function derElements(bytes: Buffer): { tag: number; content: Buffer }[] {
  const elements = [];
  for (let at = 0; at < bytes.length; ) {
    const element = derElement(bytes, at);
    elements.push(element);
    at = element.end;
  }
  return elements;
}

/** Le certificat porte-t-il cette marque parmi ses extensions ? Lu à sa place
 * exacte : les mêmes octets ailleurs (dans une clé, un nom) ne comptent pas. */
function hasMark(certificate: X509Certificate, mark: string): boolean {
  const signedPart = derElements(derElement(certificate.raw, 0).content)[0];
  const extensions = signedPart && derElements(signedPart.content).find((element) => element.tag === 0xa3);
  if (!extensions) return false;
  return derElements(derElement(extensions.content, 0).content).some((extension) => derElement(extension.content, 0).content.toString("hex") === mark);
}

function chainIsTrusted(leaf: X509Certificate, authority: X509Certificate, root: X509Certificate, trustedRoot: string): boolean {
  return (
    root.fingerprint256 === trustedRoot &&
    authority.ca &&
    !leaf.ca &&
    authority.checkIssued(root) &&
    authority.verify(root.publicKey) &&
    leaf.checkIssued(authority) &&
    leaf.verify(authority.publicKey) &&
    hasMark(leaf, STORE_SIGNER_MARK) &&
    hasMark(authority, APPLE_AUTHORITY_MARK) &&
    leaf.publicKey.asymmetricKeyDetails?.namedCurve === "prime256v1"
  );
}

/** Une étape de lecture : toute erreur (JSON, certificat illisible…) devient un refus. */
function step<T>(reason: AppleRefusal, read: () => T): T {
  try {
    return read();
  } catch {
    throw new AppleDataError(reason);
  }
}

/** Le contenu d'une donnée signée par Apple, une fois tout vérifié ; sinon
 * AppleDataError. `trustedRoot` : l'empreinte de la racine admise (les tests
 * fabriquent la leur ; le serveur n'en passe jamais). */
export function readSignedData(signed: string, trustedRoot: string = APPLE_ROOT_FINGERPRINT): unknown {
  const parts = signed.length <= SIGNED_DATA_MAX_LENGTH ? signed.split(".") : [];
  if (parts.length !== 3 || !parts.every((part) => PART.test(part))) throw new AppleDataError("format");
  const [head, body, seal] = parts as [string, string, string];
  const json = (part: string): unknown => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

  const header = step("format", () => HEADER.parse(json(head)));
  const chain = step("certificates", () => header.x5c.map((der) => new X509Certificate(Buffer.from(der, "base64"))));
  const [leaf, authority, root] = chain as [X509Certificate, X509Certificate, X509Certificate];
  if (!step("certificates", () => chainIsTrusted(leaf, authority, root, trustedRoot))) throw new AppleDataError("certificates");

  const signature = Buffer.from(seal, "base64url");
  const genuine = step("signature", () => verify("sha256", Buffer.from(`${head}.${body}`), { key: leaf.publicKey, dsaEncoding: "ieee-p1363" }, signature));
  if (!genuine) throw new AppleDataError("signature");

  const content = step("content", () => json(body));
  const signedAt = step("content", () => SIGNED_AT.parse(content)).signedDate.getTime();
  if (chain.some((certificate) => !(Date.parse(certificate.validFrom) <= signedAt && signedAt <= Date.parse(certificate.validTo)))) throw new AppleDataError("dates");
  return content;
}
