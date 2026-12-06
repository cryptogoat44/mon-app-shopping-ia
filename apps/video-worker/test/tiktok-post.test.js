// tiktok_post.py (relais TikTok vers le lecteur de l'app) avec un FAUX
// yt-dlp en Python (test/fakes/python) : règle « lecteur » identique à celle
// de ytdlp.js (mêmes cas), page de publication de photos FABRIQUÉE (aucune
// vraie n'a pu être sondée), refus 403 puis fichier suivant, erreurs fixes,
// rien d'autre que des tailles et dimensions dans la ligne JSON. Jamais de
// réseau. Sans python3 sur la machine, ces essais sont sautés (le Python du
// service ne sert qu'en production, dans l'image Docker).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { choosePlayerFormats } from "../src/ytdlp.js";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const HARNESS = fileURLToPath(new URL("./fakes/python/essai_tiktok_post.py", import.meta.url));
const FIXTURE_PATH = fileURLToPath(new URL("./fixtures/formats-lecteur.json", import.meta.url));
const FIXTURE = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));
const PYTHON = spawnSync("python3", ["--version"]).status === 0;

/** @type {Record<string, any> | null} */
let cached = null;
function results() {
  if (cached) return cached;
  const run = spawnSync("python3", ["-I", "-B", HARNESS, SRC, FIXTURE_PATH], { encoding: "utf8", timeout: 30_000 });
  assert.equal(run.status, 0, run.stderr);
  cached = JSON.parse(run.stdout);
  return cached;
}

describe("règle « lecteur » : la même en JavaScript et en Python", () => {
  for (const [index, testCase] of FIXTURE.cases.entries()) {
    it(`JavaScript — ${testCase.name}`, () => {
      const chosen = choosePlayerFormats({ durationSeconds: 10, isLive: false, formats: testCase.formats, playlistIndex: null });
      assert.deepEqual(
        chosen.map((format) => format.formatId),
        testCase.expect
      );
    });
    it(`Python — ${testCase.name}`, { skip: !PYTHON && "python3 absent" }, () => {
      assert.deepEqual(results().formats[index], testCase.expect);
    });
  }
});

describe("tiktok_post.py : règles pures", { skip: !PYTHON && "python3 absent" }, () => {
  it("adresse : TikTok canonique seulement, page toujours lue sous sa forme /video/", () => {
    const pages = results().page_of;
    assert.deepEqual(pages["https://www.tiktok.com/@compte.essai/photo/7000000000000000003"], ["https://www.tiktok.com/@compte.essai/video/7000000000000000003", "7000000000000000003", "photo"]);
    assert.deepEqual(pages["https://www.tiktok.com/@/video/7000000000000000001"][2], "video");
    for (const refused of ["https://vm.tiktok.com/ZMabcdef/", "https://www.instagram.com/reel/Cabcdef/", "http://www.tiktok.com/@a/video/7000000000000000001"]) assert.equal(pages[refused], "refusée", refused);
  });

  it("adresse d'un fichier : https et nom de domaine public seulement (même règle que urls.js)", () => {
    assert.deepEqual(results().acceptable, {
      "https://v16.example-cdn.test/a.jpeg": true,
      "http://v16.example-cdn.test/a.jpeg": false,
      "https://10.0.0.5/a.jpeg": false,
      "https://user@v16.example-cdn.test/a": false,
      "https://v16.example-cdn.test:8443/a": false,
      "https://autre-service/a": false,
      "https://x.internal/a": false,
      "https://v16.example-cdn.test:443/a": true,
    });
  });

  it("page de photos FABRIQUÉE : les photos dans l'ordre ; toute forme inattendue → « no_media », jamais une photo manquante au milieu", () => {
    const shapes = results().photos_shape;
    assert.deepEqual(
      shapes.ok.map((/** @type {{ width: number, height: number, urls: string[] }} */ photo) => [photo.width, photo.height, photo.urls.length]),
      [
        [1080, 1440, 2],
        [1080, 1440, 2],
      ]
    );
    for (const name of ["sans_imagePost", "images_vides", "taille_absente", "adresses_http", "image_texte", "pas_un_objet"]) assert.equal(shapes[name], "no_media", name);
    // Relecture finale : 20 photos au plus, le plafond du lecteur de l'app (permis : 20 ; refusé : 21, avant tout téléchargement).
    assert.equal(shapes.vingt, 20);
    assert.equal(shapes.trop, "too_many_photos");
  });

  it("nom du compte : seulement une forme sûre, en minuscules", () => {
    assert.deepEqual(results().handle, ["compte.essai", null, null, null, null]);
  });
});

describe("tiktok_post.py : une lecture de page, puis le fichier dans le même processus", { skip: !PYTHON && "python3 absent" }, () => {
  const opened = (/** @type {{ calls: any[][] }} */ run) => run.calls.filter((call) => call[0] === "open").map((call) => call[1]);

  it("vidéo : le 1080p H.265 avec son, téléchargé avec les en-têtes et cookies de la page ; la ligne JSON ne contient ni adresse ni titre", () => {
    const run = results().video_ok;
    assert.equal(run.code, 0);
    assert.deepEqual(run.meta, { kind: "video", bytes: 512, width: 1080, height: 1920, durationSeconds: 40, codec: "hevc", attempts: 1, handle: "compte.essai" });
    assert.equal(run.bytes, 512);
    assert.equal(run.head.slice(8, 16), Buffer.from("ftyp").toString("hex"));
    const open = run.calls.find((/** @type {any[]} */ call) => call[0] === "open");
    assert.equal(open[2].Referer, "https://www.tiktok.com/");
    assert.equal(open[2].Cookie, "ttwid=essai");
    assert.doesNotMatch(JSON.stringify(run.meta), /https?:|example-cdn|jamais lu/);
    // Jamais d'essai de format ni de cache : rien sur le disque.
    const options = run.calls.find((/** @type {any[]} */ call) => call[0] === "options");
    assert.equal(options[2], false);
    assert.equal(options[3], false);
    assert.equal(run.calls.filter((/** @type {any[]} */ call) => call[0] === "extract").length, 1);
  });

  it("vidéo refusée (403) : un second essai sur le fichier suivant ; deux refus : « media_forbidden »", () => {
    const retry = results().video_403_puis_suivant;
    assert.equal(retry.code, 0);
    assert.equal(retry.meta.attempts, 2);
    assert.equal(retry.meta.width, 720);
    assert.deepEqual(opened(retry), ["https://v16.example-cdn.test/4.mp4", "https://v16.example-cdn.test/3.mp4"]);
    const twice = results().video_refusee_deux_fois;
    assert.deepEqual([twice.code, twice.meta], [2, { error: "media_forbidden" }]);
    assert.equal(opened(twice).length, 2, "deux essais au plus");
  });

  it("vidéo trop longue (avant tout téléchargement), annoncée trop lourde, ou plus lourde que la limite en vrai : erreurs fixes", () => {
    const long = results().video_trop_longue;
    assert.deepEqual([long.code, long.meta, opened(long).length], [2, { error: "too_long" }, 0]);
    assert.deepEqual(results().video_annoncee_trop_lourde.meta, { error: "media_too_large" });
    assert.deepEqual(results().video_trop_lourde_en_vrai.meta, { error: "media_too_large" });
  });

  it("publication de photos (son seulement, ou aucun format, ou adresse /photo/) : les photos dans l'ordre, sans musique, second essai sur la seconde adresse d'une photo", () => {
    for (const name of ["diaporama", "diaporama_sans_format", "photo_directe"]) {
      const run = results()[name];
      assert.equal(run.code, 0, name);
      assert.deepEqual(run.meta, {
        kind: "photos",
        photos: [
          { bytes: 103, width: 1080, height: 1440 },
          { bytes: 203, width: 1080, height: 1440 },
          { bytes: 62, width: 1440, height: 1920 },
        ],
        handle: "compte.essai",
      });
      assert.equal(run.bytes, 368);
      assert.ok(!opened(run).some((url) => url.includes("music")), "jamais la musique");
    }
    // Adresse /photo/ : aucune extraction de vidéo, la page lue sous sa forme /video/.
    const direct = results().photo_directe;
    assert.equal(direct.calls.filter((/** @type {any[]} */ call) => call[0] === "extract").length, 0);
    assert.equal(direct.calls.find((/** @type {any[]} */ call) => call[0] === "page")[1], "https://www.tiktok.com/@compte.essai/video/7000000000000000003");
  });

  it("une photo introuvable, une forme inattendue, trop de photos, trop lourd en tout : erreur fixe, jamais de résultat partiel", () => {
    assert.deepEqual(results().photo_manquante.meta, { error: "media_not_found" });
    assert.deepEqual(results().photo_forme_inattendue.meta, { error: "no_media" });
    assert.deepEqual(results().photo_trop_nombreuses.meta, { error: "too_many_photos" });
    assert.deepEqual(results().photo_trop_lourde_en_tout.meta, { error: "media_too_large" });
  });

  it("publication privée, adresse IP bloquée, supprimée, erreur de yt-dlp : « ERROR: … » sur la sortie d'erreur (classé par le service), code 1", () => {
    assert.match(results().photo_privee.stderr, /^ERROR: You do not have permission to view this post/);
    assert.match(results().photo_ip_bloquee.stderr, /^ERROR: Your IP address is blocked/);
    assert.match(results().photo_supprimee.stderr, /^ERROR: Video not available, status code 10231/);
    const ytdlp = results().erreur_ytdlp;
    assert.equal(ytdlp.code, 1);
    assert.match(ytdlp.stderr, /^ERROR: \[TikTok\] \d+: Your IP address is blocked/);
    assert.equal(ytdlp.meta, null);
  });

  it("adresse non TikTok ou arguments invalides : refus, sans rien lancer", () => {
    for (const [name, code] of [
      ["adresse_refusee", "bad_url"],
      ["arguments_refuses", "bad_arguments"],
    ]) {
      const run = results()[name];
      assert.deepEqual([run.code, run.meta], [2, { error: code }], name);
      assert.deepEqual(run.calls, [], name);
    }
  });
});

describe("tiktok_post.py : rien d'autre que le programme attendu", () => {
  const source = readFileSync(new URL("../src/tiktok_post.py", import.meta.url), "utf8");
  it("aucune écriture sur le disque, aucun shell, aucune dépendance autre que yt-dlp", () => {
    assert.doesNotMatch(source, /\bopen\(|subprocess|os\.system|shutil|tempfile|pickle|requests\b/);
    const imports = [...source.matchAll(/^\s*(?:import|from)\s+([\w.]+)/gm)].map((match) => match[1].split(".")[0]);
    assert.deepEqual([...new Set(imports)].sort(), ["json", "os", "re", "sys", "yt_dlp"]);
  });
});
