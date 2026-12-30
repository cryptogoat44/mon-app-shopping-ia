// L'appareil, en mots de listes fermées : jamais l'identité complète qu'un
// navigateur annonce. Indicatif seulement (un pirate écrit ce qu'il veut) :
// aucun contrôle ne s'appuie dessus. Le pays, lui, vient du laissez-passer signé.
const MACHINES: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Macintosh/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux|CrOS/, "Linux"],
];
const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

export function deviceOf(userAgent: string | undefined): string | null {
  const text = userAgent ?? "";
  const machine = MACHINES.find(([pattern]) => pattern.test(text))?.[1];
  const browser = BROWSERS.find(([pattern]) => pattern.test(text))?.[1];
  return machine ? (browser ? `${machine}, ${browser}` : machine) : null;
}

const COUNTRIES = new Intl.DisplayNames(["fr"], { type: "region", fallback: "code" });

/** « France » pour « FR ». */
export function countryName(code: string | null): string | null {
  if (!code) return null;
  try {
    return COUNTRIES.of(code) ?? null;
  } catch {
    return null;
  }
}
