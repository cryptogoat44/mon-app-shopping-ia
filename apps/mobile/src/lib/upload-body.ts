import type { UploadPorts } from "./upload-request";

// Le lancement envoyé par XMLHttpRequest (lib/upload-request.ts) — iPhone (version site : upload-body.web.ts).
// Le XMLHttpRequest de React Native ne joint à un FormData que des fichiers { uri } (Libraries/Network/FormData.js) :
// le File d'expo-file-system et l'image gardée en mémoire (data-uri.ts) n'y passent pas. Le corps est donc écrit en
// octets par la fonction même du fetch d'Expo, celle que fetch appelle pour un FormData
// (node_modules/expo/src/winter/fetch/RequestUtils.ts, normalizeBodyInitAsync) : les mêmes octets et le même en-tête
// « multipart/form-data; boundary=… » que le fetch du build 7. Lue à la demande (jamais au chargement : les tests
// n'en ont pas besoin).
// Les erreurs sont celles du fetch d'Expo (FetchError, expo/src/winter/fetch/FetchErrors.ts) : « fetch failed: »
// puis la description d'iOS, que lib/network-error.ts reconnaît (tests/network-error.test.ts épingle ce format).

type ConvertFormData = (formData: FormData) => Promise<{ body: Uint8Array; boundary: string }>;

function convertFormData(): ConvertFormData {
  return (require("expo/src/winter/fetch/convertFormData") as { convertFormDataAsync: ConvertFormData }).convertFormDataAsync;
}

export const uploadPorts: UploadPorts = {
  createXhr: () => new XMLHttpRequest(),
  encode: async (body) => {
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      const { body: bytes, boundary } = await convertFormData()(body);
      return { body: bytes as Uint8Array<ArrayBuffer>, contentType: `multipart/form-data; boundary=${boundary}` };
    }
    return { body: (body ?? null) as XMLHttpRequestBodyInit | null, contentType: null };
  },
  networkError: (description) => new Error(`fetch failed: ${description}`),
  abortError: () => new Error("fetch failed: The operation was aborted."),
};
