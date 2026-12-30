// Le modèle de l'iPhone et sa version d'iOS, pour l'e-mail de « Nous
// contacter » seulement (contact-details.ts). Le site n'en dit rien :
// device-label.web.ts, choisi automatiquement.
import * as Device from "expo-device";

/** « iPhone 15 Pro, iOS 18.5 » ; null si l'iPhone ne dit rien. */
export function deviceLabel(): string | null {
  const system = [Device.osName, Device.osVersion].filter(Boolean).join(" ");
  return [Device.modelName, system].filter(Boolean).join(", ") || null;
}
