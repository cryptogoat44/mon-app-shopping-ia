import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { configExpo } from "./expo-config";

// Mission « liens vidéo », étape 7 : recherche d'image d'iOS (« Visual
// Intelligence », iOS 26). Le plugin ajoute le fichier Swift à la cible
// principale et écrit dans Info.plist le groupe d'apps et le schéma des liens
// que ce Swift relit. Vérifié sans Xcode.
const require = createRequire(import.meta.url);
const plugin = require("../plugins/recherche-image.js") as {
  FICHIER: string;
  SOURCE: string;
  CLE_GROUPE: string;
  CLE_SCHEMA: string;
  reglages: (props: unknown) => { groupe: string; schema: string };
  completerInfoPlist: (infoPlist: Record<string, unknown>, valeurs: { groupe: string; schema: string }) => Record<string, unknown>;
};
const swift = readFileSync(plugin.SOURCE, "utf8");
/** Code Swift sans ses commentaires. */
const code = swift.replace(/\/\/.*$/gm, "");

describe("plugin de la recherche d'image : réglages", () => {
  it("refuse un réglage absent, vide ou resté entre accolades (repère non complété)", () => {
    for (const props of [undefined, null, {}, { groupe: "group.x" }, { schema: "x" }, { groupe: "", schema: "x" }, { groupe: "{groupeApple}", schema: "x" }, { groupe: "group.x", schema: "{schemaLiens}" }, { groupe: 3, schema: "x" }]) {
      expect(() => plugin.reglages(props), JSON.stringify(props)).toThrow(/réglage/);
    }
    expect(plugin.reglages({ groupe: "group.fr.exemple", schema: "exemple" })).toEqual({ groupe: "group.fr.exemple", schema: "exemple" });
  });

  it("Info.plist : les deux clés relues par le Swift, le reste gardé", () => {
    expect(plugin.CLE_GROUPE).toBe("SpottoAppGroup");
    expect(plugin.CLE_SCHEMA).toBe("SpottoScheme");
    expect(plugin.completerInfoPlist({ CFBundleName: "x" }, { groupe: "group.a", schema: "b" })).toEqual({ CFBundleName: "x", SpottoAppGroup: "group.a", SpottoScheme: "b" });
    expect(swift).toContain('forInfoDictionaryKey: "SpottoAppGroup"');
    expect(swift).toContain('forInfoDictionaryKey: "SpottoScheme"');
  });

  it("inscrit dans app.json avec les repères du fichier de la marque, complétés par app.config.js", () => {
    const appJson = JSON.parse(readFileSync(join(__dirname, "../app.json"), "utf8")) as { expo: { plugins: unknown[] } };
    expect(appJson.expo.plugins).toContainEqual(["./plugins/recherche-image.js", { groupe: "{groupeApple}", schema: "{schemaLiens}" }]);
    const config = configExpo() as { plugins: unknown[]; scheme: string; ios: { bundleIdentifier: string } };
    const entry = config.plugins.find((p) => Array.isArray(p) && p[0] === "./plugins/recherche-image.js") as [string, { groupe: string; schema: string }];
    expect(plugin.reglages(entry[1])).toEqual({ groupe: expect.stringMatching(/^group\./), schema: config.scheme });
  });
});

describe("fichier Swift de la recherche d'image", () => {
  it("sans effet avant iOS 26, ni sans le cadre VisualIntelligence", () => {
    expect(swift).toContain("#if canImport(VisualIntelligence)");
    expect(swift).toContain("import VisualIntelligence");
    expect(swift.trimEnd().endsWith("#endif")).toBe(true);
    for (const declaration of ["enum SpottoCaptures", "struct SpottoCaptureEntity", "struct SpottoCaptureEntityQuery", "struct SpottoVisualSearchQuery", "struct OpenSpottoCaptureIntent"]) {
      expect(swift).toMatch(new RegExp(`@available\\(iOS 26\\.0, \\*\\)\\n${declaration}`));
    }
  });

  it("aucun appel réseau : la capture est seulement rangée, puis l'app ouverte", () => {
    for (const forbidden of ["URLSession", "URLRequest", "dataTask", "NWConnection", "Data(contentsOf: URL(string"]) expect(code, forbidden).not.toContain(forbidden);
  });

  it("JPEG de 1 600 px au plus, qualité 0,8, dans « recherche-image/ » du groupe d'apps ; identifiant toujours un UUID", () => {
    expect(code).toContain("static let maxSide: CGFloat = 1600");
    expect(code).toContain("static let quality: CGFloat = 0.8");
    expect(code).toContain("jpegRepresentation");
    expect(code).toContain('static let folder = "recherche-image"');
    expect(code).toContain('static let pendingFile = "recherche-image-en-attente.txt"');
    expect(code).toContain("guard UUID(uuidString: id) != nil");
    // Dans le texte brut : « // » d'une adresse n'est pas un commentaire.
    expect(swift).toContain('"\\(scheme)://recherche-image?fichier=\\(id.lowercased())"');
  });

  it("les noms partagés avec l'app sont les mêmes des deux côtés", async () => {
    const link = await import("../src/lib/visual-search-link");
    expect(code).toContain(`static let folder = "${link.VISUAL_SEARCH_FOLDER}"`);
    expect(code).toContain(`static let pendingFile = "${link.PENDING_VISUAL_SEARCH_FILE}"`);
  });
});

describe("revue de sécurité : une capture ne reste pas (écrite avant tout choix de la personne)", () => {
  /** Corps de la fonction Swift `name` (jusqu'à la fonction suivante). */
  const body = (name: string) => code.slice(code.indexOf(`static func ${name}(`), code.indexOf("static func", code.indexOf(`static func ${name}(`) + 1));

  // Build 9 (lot 7a) : « tout effacer à chaque appel » effaçait parfois la capture que la personne choisissait (l'app
  // s'ouvrait sans rien faire). Nouvelle règle, toujours bornée : 3 captures au plus, toutes de moins de 2 minutes.
  it("build 9 : save() écrit la nouvelle capture, PUIS garde au plus 3 captures de moins de 2 minutes (la nouvelle comprise) et efface toutes les autres", () => {
    expect(code).toContain("static let keptCaptures = 3");
    expect(code).toContain("static let keptSeconds: TimeInterval = 120");
    const save = body("save");
    expect(save.indexOf("try encoded.data.write(to: url, options: .atomic)")).toBeGreaterThan(-1);
    expect(save.indexOf("keepRecent(after: id)")).toBeGreaterThan(save.indexOf("try encoded.data.write(to: url, options: .atomic)"));
    const keep = body("keepRecent");
    expect(keep).toContain("var kept = 1");
    expect(keep).toContain("for capture in storedCaptures() where capture.id != newest {");
    expect(keep).toContain("if kept < keptCaptures, isRecent(capture.date, now: now) {");
    expect(keep).toContain("remove(capture.id)");
    // Refusé : garder une capture de plus de 2 minutes (ou datée de plus de 2 minutes dans le futur).
    expect(body("isRecent")).toContain("abs(now.timeIntervalSince(date)) < keptSeconds");
    // Une capture effacée l'est entière : son image ET son petit fichier.
    const remove = body("remove");
    expect(remove).toContain("for url in [fileURL(id), infoURL(id)].compactMap({ $0 }) {");
    expect(remove).toContain("try? FileManager.default.removeItem(at: url)");
    // Les captures sont listées par leur nom d'UUID en minuscules, de la plus récente à la plus ancienne.
    const stored = body("storedCaptures");
    expect(stored).toContain("guard UUID(uuidString: id) != nil, id == id.lowercased() else { continue }");
    expect(stored).toContain(".sorted { $0.date > $1.date }");
    // L'ancien « tout effacer » n'existe plus ; aucun délai d'une heure.
    for (const gone of ["removeAll()", "maxAge", "purge()", "3600"]) expect(code, gone).not.toContain(gone);
  });

  // Build 9 (lot 7a), le cœur du correctif : l'app ouvre EXACTEMENT l'image de la ligne touchée.
  it("build 9 : perform() protège la capture de la ligne touchée, ouvre l'app sur SON identifiant, PUIS efface les autres", () => {
    const perform = code.slice(code.indexOf("func perform()"));
    const steps = [
      "let id = target.id",
      "SpottoCaptures.prepareOpening(id)",
      "if let url = SpottoCaptures.openURL(id) {",
      "SpottoCaptures.notePending(url)",
      "_ = await UIApplication.shared.open(url)",
      "SpottoCaptures.removeOthers(keeping: id)",
      "return .result()",
    ].map((step) => perform.indexOf(step));
    expect(steps.every((at) => at > -1)).toBe(true);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    // Toujours l'identifiant de la ligne touchée : jamais « la dernière capture » ni une autre.
    expect(perform).not.toMatch(/storedCaptures\(\)\.first/);
    const prepare = body("prepareOpening");
    expect(prepare).toContain("try? FileManager.default.setAttributes([.modificationDate: now], ofItemAtPath: url.path)");
    const removeOthers = body("removeOthers");
    expect(removeOthers).toContain("for capture in storedCaptures() where capture.id != kept {");
    expect(removeOthers).toContain("remove(capture.id)");
    // La ligne d'iOS se résout par son identifiant tant que son fichier existe (gardé par la règle des 3 captures).
    expect(code).toContain("identifiers.filter { SpottoCaptures.exists($0) }.map { SpottoCaptureEntity(id: $0) }");
  });

  it("build 9 : le petit fichier « <id>.json » contient des nombres (taille d'origine, rang et nombre des appels, nombre d'étiquettes, heure) et au plus 5 mots d'iOS de 40 caractères, jamais l'image", () => {
    const info = code.slice(code.indexOf("struct SpottoCaptureInfo: Codable {"), code.indexOf("enum SpottoCaptures"));
    const fields = [...info.matchAll(/let (\w+): ([\w[\]?]+)/g)].map((match) => `${match[1]}: ${match[2]}`);
    expect(fields).toEqual(["width: Int", "height: Int", "call: Int", "calls: Int", "labelsCount: Int", "labels: [String]?", "at: Int64"]);
    // Les étiquettes d'iOS : leur nombre, et au plus 5 d'entre elles coupées à 40 caractères (diagnostic local) — par
    // diagnosticLabels seulement.
    expect(code).toContain("static let keptLabels = 5");
    expect(code).toContain("static let labelMaxLength = 40");
    expect(body("diagnosticLabels")).toContain("labels.prefix(keptLabels).map { String($0.prefix(labelMaxLength)) }");
    expect(code).toContain("labelsCount: input.labels.count,\n            labels: input.labels,");
    expect(body("save")).toContain("labels: diagnosticLabels(labels),");
    expect(code.match(/input\.labels\b/g)).toHaveLength(2);
    // Deux écritures seulement : à l'appel d'iOS, puis au toucher (le nombre d'appels connus).
    expect(code.match(/JSONEncoder\(\)\.encode\(/g)).toHaveLength(2);
    const save = body("save");
    expect(save).toContain("call: call,\n      calls: call,");
    expect(save).toContain("at: Int64((at.timeIntervalSince1970 * 1000).rounded())");
    expect(save).not.toContain("lastCall(");
    expect(save).toContain("if let infoFile = infoURL(id), let infoData = try? JSONEncoder().encode(info) {");
    expect(body("prepareOpening")).toContain("var known = storedCaptures().compactMap { readInfo($0.id)?.call }");
    expect(body("prepareOpening")).toContain("if let seen = lastSeenRecentCall() {");
    expect(body("prepareOpening")).toContain("calls: total,");
    // Le rang d'un appel suit celui de la capture la plus récente de moins de 2 minutes ; sinon, un nouveau parcours.
    expect(body("lastCall")).toContain("guard let latest = storedCaptures().first, isRecent(latest.date, now: now),");
    expect(body("infoURL")).toContain('directory.appendingPathComponent("\\(id.lowercased()).json")');
    expect(body("infoURL")).toContain("guard UUID(uuidString: id) != nil, let directory else { return nil }");
  });

  // Relecture du lot 7a : deux appels d'iOS presque simultanés notaient tous deux le rang 1 (rang et heure pris après
  // l'encodage, sans verrou).
  it("build 9 : le rang et l'heure d'un appel sont pris dès son arrivée dans values(), AVANT l'encodage, sous un verrou statique", () => {
    expect(code).toContain("static let callLock = NSLock()");
    expect(code).toContain("nonisolated(unsafe) static var lastSeenCall: (call: Int, at: Date)? = nil");
    const begin = body("beginCall");
    expect(begin.indexOf("callLock.lock()")).toBeGreaterThan(-1);
    expect(begin.indexOf("defer { callLock.unlock() }")).toBe(begin.indexOf("callLock.lock()") + "callLock.lock()\n    ".length);
    expect(begin).toContain("var previous = lastCall(now: now)");
    expect(begin).toContain("if let seen = lastSeenCall, isRecent(seen.at, now: now) {");
    expect(begin).toContain("lastSeenCall = (call: call, at: now)");
    const recent = body("lastSeenRecentCall");
    expect(recent).toContain("callLock.lock()");
    expect(recent).toContain("defer { callLock.unlock() }");
    // Toute lecture ou écriture de lastSeenCall se fait dans ces deux fonctions, sous le verrou.
    const uses = [...code.matchAll(/lastSeenCall\b/g)].map((match) => match.index ?? -1);
    const inside = (at: number, name: string) => at > code.indexOf(`static func ${name}(`) && at < code.indexOf("static func", code.indexOf(`static func ${name}(`) + 1);
    expect(uses.filter((at) => !inside(at, "beginCall") && !inside(at, "lastSeenRecentCall"))).toHaveLength(1); // la déclaration
    const values = code.slice(code.indexOf("func values(for input: SemanticContentDescriptor)"));
    expect(values.indexOf("let started = SpottoCaptures.beginCall()")).toBeGreaterThan(-1);
    expect(values.indexOf("let started = SpottoCaptures.beginCall()")).toBeLessThan(values.indexOf("SpottoCaptures.save("));
    // Le verrou n'est jamais pris directement dans une fonction async (seulement dans les fonctions synchrones ci-dessus).
    expect(values.slice(0, values.indexOf("return [SpottoCaptureEntity(id: id)]"))).not.toContain("callLock");
  });

  it("build 9 : la ligne d'iOS garde sa vignette (lue dans le fichier de cette capture) et gagne seulement le sous-titre « … cherchera exactement cette image »", () => {
    const thumbnail = body("thumbnail");
    // 1er janvier 2027 (retours du fondateur, « l'image n'est pas nette » puis « B plutôt ») : la capture, dans un cadre
    // aux couleurs de l'app ; à défaut, la capture telle quelle. Plus jamais la vignette de 320 px, floue une fois agrandie.
    expect(thumbnail).toContain("guard let url = fileURL(id) else { return nil }");
    expect(thumbnail).toContain("return framed(url) ?? (try? Data(contentsOf: url))");
    expect(thumbnail).not.toContain("320");
    const framed = body("framed");
    // La capture entière, jamais rognée : ses proportions sont gardées, et elle n'est pas agrandie plus de trois fois.
    expect(framed).toContain("let fit = min(239 * unit / piece.size.width, 263 * unit / piece.size.height, 3)");
    expect(framed).toContain("piece.draw(in: place)");
    // Dessinée sur place : aucun appel réseau, rien d'écrit sur le disque.
    expect(framed).not.toMatch(/URLSession|\.write\(|createFile|http/);
    expect(swift).toContain('let text = french ? "\\(appName) cherchera exactement cette image" : "\\(appName) will search exactly this image"');
    expect(code).toContain("return DisplayRepresentation(title: SpottoCaptures.title, subtitle: SpottoCaptures.subtitle, image: image)");
    expect(code).toContain("let image = SpottoCaptures.thumbnail(id).map { DisplayRepresentation.Image(data: $0) }");
    expect(code).not.toContain("subtitle: nil");
  });

  it("1er janvier 2027 : la soie et la lettre du cadre se lisent (une image JPEG, un tracé dans son repère)", () => {
    const silk = Buffer.from(/static let silk = "([^"]+)"/.exec(swift)?.[1] ?? "", "base64");
    expect([...silk.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect([...silk.subarray(-2)]).toEqual([0xff, 0xd9]);
    const source = /static let letter: \[\[CGFloat\]\] = \[([\s\S]*?)\n {2}\]/.exec(swift)?.[1] ?? "";
    const letter = JSON.parse(`[${source.trim().replace(/,$/, "")}]`) as number[][];
    expect(letter).toHaveLength(45);
    expect(letter[0]).toEqual([516, 1549]);
    for (const step of letter) {
      expect([2, 4]).toContain(step.length);
      step.forEach((value, index) => {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(index % 2 === 0 ? 986 : 1549);
      });
    }
  });

  it("le dossier des captures est exclu des sauvegardes iCloud et ordinateur", () => {
    const directory = code.slice(code.indexOf("static var directory: URL?"), code.indexOf("static func fileURL("));
    expect(directory).toContain("URLResourceValues()");
    expect(directory).toContain("isExcludedFromBackup = true");
    expect(directory).toContain("setResourceValues(values)");
  });

  it("le commentaire d'en-tête ne promet plus « effacée au bout d'une heure », et dit la règle du build 9", () => {
    expect(swift).not.toMatch(/au bout d'une heure/);
    const header = swift.replace(/\n\/\/ ?/g, " ");
    expect(header).toContain("chaque nouvel appel garde au plus les 3 captures les plus récentes de moins de 2 minutes (la nouvelle comprise) et efface toutes les autres");
    // Refusé : l'ancienne promesse, devenue fausse.
    expect(swift).not.toContain("TOUTES les précédentes");
  });
});
