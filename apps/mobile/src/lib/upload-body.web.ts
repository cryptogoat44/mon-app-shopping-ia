import type { UploadPorts } from "./upload-request";

// Le lancement envoyé par XMLHttpRequest (lib/upload-request.ts) — site (version iPhone : upload-body.ts). Le
// XMLHttpRequest du navigateur envoie le FormData tel quel, comme fetch (même découpage multipart, en-tête posé par
// le navigateur). Les erreurs sont celles du fetch du navigateur : TypeError quand le réseau manque (lib/network-error.ts),
// AbortError quand la requête est abandonnée.
export const uploadPorts: UploadPorts = {
  createXhr: () => new XMLHttpRequest(),
  encode: async (body) => ({ body: (body ?? null) as XMLHttpRequestBodyInit | null, contentType: null }),
  networkError: () => new TypeError("Failed to fetch"),
  abortError: () => new DOMException("The operation was aborted.", "AbortError"),
};
