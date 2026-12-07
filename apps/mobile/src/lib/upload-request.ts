// Le lancement d'une recherche envoyé par XMLHttpRequest (build 8, lot « attente », 1 bis) : la seule façon de savoir,
// sur le téléphone et sans rien changer au serveur, quand la photo est entièrement partie. Le XMLHttpRequest de React
// Native envoie des événements « progress » sur `xhr.upload` (loaded, total ; node_modules/react-native/Libraries/
// Network/XMLHttpRequest.js, __didUploadProgress, écouteur posé dans send) ; il n'y a pas d'événement « load » sur
// `upload` : la photo est partie quand loaded >= total. Sur le site, c'est le XMLHttpRequest du navigateur.
// Pour CET appel seulement (lib/api.ts, authorizedFetch avec `upload`), à la place de fetch, et rendant EXACTEMENT ce
// que rend fetch : une Response (même statut, même corps, mêmes en-têtes), la même erreur quand le réseau manque (la
// reprise d'une recherche coupée, lib/spot-recovery.ts, la reconnaît comme aujourd'hui), le même abandon par
// `signal` (« Annuler », délais de l'app). En-têtes, ApiError, « mise à jour obligatoire » et mesure de la première
// réponse restent faits par authorizedFetch, commun aux deux chemins. Ce module ne télécharge rien : il envoie une
// requête à notre serveur et lit sa réponse en texte (JSON).
// Logique sans écran, testée avec un faux XMLHttpRequest. Imports relatifs : vitest.
import type { UploadWatch } from "./upload-steps";

/** À faux : le lancement repart par fetch, comme au build 7, et la ligne des étapes n'apparaît jamais. */
export const UPLOAD_STEPS_ENABLED = true;

/** Le chemin par XMLHttpRequest est-il possible ici ? Sinon (aucun XMLHttpRequest), fetch, comme avant. */
export function uploadStepsAvailable(): boolean {
  return UPLOAD_STEPS_ENABLED && typeof XMLHttpRequest !== "undefined";
}

/** Ce qui dépend de la plateforme (lib/upload-body.ts, upload-body.web.ts) : le corps tel que fetch l'aurait envoyé,
 * et les erreurs que fetch lèverait (réseau absent ; abandon). */
export interface UploadPorts {
  createXhr: () => XMLHttpRequest;
  encode: (body: RequestInit["body"]) => Promise<{ body: XMLHttpRequestBodyInit | null; contentType: string | null }>;
  networkError: (description: string) => Error;
  abortError: () => Error;
}

/** XMLHttpRequest de React Native : le numéro de la requête native arrive après `send`. Un abandon d'ici là ne
 * l'annule pas (XMLHttpRequest.js, abort : `if (this._requestId)`) ; le numéro arrivé, on l'annule. */
type NativeXhr = XMLHttpRequest & { __didCreateRequest?: (requestId: number) => void };

function headerEntries(headers: RequestInit["headers"]): [string, string][] {
  if (!headers) return [];
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    const entries: [string, string][] = [];
    headers.forEach((value, name) => entries.push([name, value]));
    return entries;
  }
  if (Array.isArray(headers)) return headers.map(([name, value]) => [name, value] as [string, string]);
  return Object.entries(headers as Record<string, string>);
}

function responseHeaders(raw: string | null): Headers {
  const headers = new Headers();
  for (const line of (raw ?? "").split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at <= 0) continue;
    try {
      headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim());
    } catch {
      // En-tête illisible : ignoré, comme fetch le ferait d'un nom refusé.
    }
  }
  return headers;
}

/** Statuts qu'une Response ne peut porter avec un corps. */
const NULL_BODY_STATUS = new Set([101, 103, 204, 205, 304]);

function readText(xhr: XMLHttpRequest): string {
  try {
    return xhr.responseText ?? "";
  } catch {
    return "";
  }
}

function safely(callback: () => void): void {
  try {
    callback();
  } catch {
    // L'écran ne fait jamais échouer la recherche.
  }
}

/** fetch(url, init), envoyé par XMLHttpRequest, qui signale l'envoi de la photo à `watch` : `onSending` au premier
 * événement de progression utilisable, `onUploaded` une fois quand loaded >= total, `onFailed` si elle finit avant
 * sans réponse réussie. Un événement sans total connu (total <= 0) ne dit rien : aucune étape ne peut rester bloquée.
 * Plus rien n'est signalé une fois la requête finie ou abandonnée. */
export async function fetchWithUploadSteps(url: string, init: RequestInit, watch: UploadWatch, ports: UploadPorts): Promise<Response> {
  const signal = init.signal ?? null;
  // Comme fetch : le corps d'abord (sa lecture peut échouer, la même erreur remonte), puis l'abandon déjà demandé.
  const encoded = await ports.encode(init.body);
  if (signal?.aborted) throw ports.abortError();

  return new Promise<Response>((resolve, reject) => {
    const xhr = ports.createXhr() as NativeXhr;
    let finished = false;
    let abandoned = false;
    let sending = false;
    let uploaded = false;

    // Fini sans réponse réussie (coupure, délai, abandon, réponse en erreur) avant que la photo soit entièrement partie :
    // `onFailed`, l'étape revient à « none » (jamais « Envoi de la photo… » pendant la relecture de la reprise).
    const finish = (settle: () => void, answered = false) => {
      if (finished) return;
      finished = true;
      signal?.removeEventListener("abort", onAbort);
      if (!answered && !uploaded) safely(watch.onFailed);
      settle();
    };
    function onAbort() {
      finish(() => {
        abandoned = true;
        xhr.abort();
        reject(ports.abortError());
      });
    }
    const failed = () => finish(() => reject(ports.networkError(readText(xhr))));

    const created = xhr.__didCreateRequest;
    if (typeof created === "function") {
      xhr.__didCreateRequest = function (this: XMLHttpRequest, requestId: number) {
        created.call(this, requestId);
        if (abandoned) this.abort();
      };
    }

    xhr.open(init.method ?? "GET", url);
    // Comme le fetch d'Expo pour un FormData : son type (avec la frontière) remplace un type donné par l'appelant.
    for (const [name, value] of headerEntries(init.headers)) if (!(encoded.contentType && name.toLowerCase() === "content-type")) xhr.setRequestHeader(name, value);
    if (encoded.contentType) xhr.setRequestHeader("Content-Type", encoded.contentType);

    xhr.upload.addEventListener("progress", (event: ProgressEvent) => {
      if (finished || uploaded || !(event.total > 0)) return;
      if (event.loaded >= event.total) {
        uploaded = true;
        safely(watch.onUploaded);
      } else if (!sending) {
        sending = true;
        safely(watch.onSending);
      }
    });
    xhr.addEventListener("load", () => {
      const status = xhr.status;
      // Aucun statut HTTP (réponse sans en-tête), ou réponse illisible : fetch échouerait comme sans réseau.
      if (!(status >= 200 && status <= 599)) return failed();
      let response: Response;
      try {
        response = new Response(NULL_BODY_STATUS.has(status) ? null : readText(xhr), { status, statusText: xhr.statusText ?? "", headers: responseHeaders(xhr.getAllResponseHeaders()) });
      } catch {
        return failed();
      }
      finish(() => resolve(response), response.ok);
    });
    xhr.addEventListener("error", failed);
    xhr.addEventListener("timeout", failed);
    // Abandonnée sans « Annuler » ni délai de l'app (par le système) : comme une coupure du réseau.
    xhr.addEventListener("abort", failed);
    signal?.addEventListener("abort", onAbort);
    try {
      xhr.send(encoded.body);
    } catch {
      failed();
    }
  });
}
