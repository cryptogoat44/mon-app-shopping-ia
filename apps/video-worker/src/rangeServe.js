// Un fichier en mémoire servi en HTTP avec les requêtes partielles (Range) :
// fichier entier (200), une partie (206, « Content-Range »), les N derniers
// octets (« bytes=-N »), ou 416 hors du fichier. Une seule plage à la fois
// (une liste « a-b,c-d » est servie en entier, comme le permet la norme).
// Utilisé par memserve.js (ffmpeg, boucle locale) et par le relais des
// médias (GET /media/:token). Rien n'est copié : on envoie une vue du tampon.

const RANGE = /^bytes=(\d*)-(\d*)$/;

/**
 * La plage demandée, bornée au fichier.
 * @param {string | undefined} header En-tête « Range » reçu.
 * @param {number} size Taille du fichier.
 * @returns {{ start: number, end: number, partial: boolean } | null} null : 416 (hors du fichier).
 */
export function parseRange(header, size) {
  const whole = { start: 0, end: size - 1, partial: false };
  const range = typeof header === "string" ? RANGE.exec(header.trim()) : null;
  if (!range || (range[1] === "" && range[2] === "")) return whole;
  let start;
  let end = size - 1;
  if (range[1] === "") {
    // « bytes=-N » : les N derniers octets.
    const suffix = Number(range[2]);
    if (!Number.isSafeInteger(suffix) || suffix === 0) return null;
    start = Math.max(0, size - suffix);
  } else {
    start = Number(range[1]);
    if (range[2] !== "") end = Math.min(Number(range[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return null;
  return { start, end, partial: true };
}

/**
 * Répond avec le fichier (ou la partie demandée). GET et HEAD seulement
 * (l'appelant a déjà vérifié la méthode).
 * @param {import("node:http").IncomingMessage} request
 * @param {import("node:http").ServerResponse} response
 * @param {Buffer} data
 * @param {{ contentType: string, headers?: Record<string, string> }} options
 * @returns {{ status: number, start: number, end: number }} Ce qui a été envoyé (`end` inclus ; -1 si rien).
 */
export function serveRange(request, response, data, { contentType, headers = {} }) {
  const size = data.length;
  const range = parseRange(request.headers.range, size);
  if (!range) {
    response.writeHead(416, { ...headers, "content-range": `bytes */${size}`, "content-length": "0" }).end();
    return { status: 416, start: 0, end: -1 };
  }
  const { start, end, partial } = range;
  /** @type {Record<string, string>} */
  const out = { ...headers, "content-type": contentType, "accept-ranges": "bytes", "content-length": String(end - start + 1), "cache-control": "no-store" };
  if (partial) out["content-range"] = `bytes ${start}-${end}/${size}`;
  response.writeHead(partial ? 206 : 200, out);
  if (request.method === "HEAD") response.end();
  else response.end(data.subarray(start, end + 1));
  return { status: partial ? 206 : 200, start, end };
}
