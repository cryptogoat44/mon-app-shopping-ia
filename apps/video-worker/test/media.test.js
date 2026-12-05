// Relais vers le lecteur de l'app (voie B, build 7) : POST /media et GET
// /media/:token, avec le faux tiktok_post.py et le faux yt-dlp. Secret,
// adresses admises, forme des réponses, codes d'erreur, requêtes partielles,
// un seul travail par publication, magasin plein, effacement, journal sans
// adresse ni jeton, limiteur partagé avec /frames. Boucle locale seulement.
import assert from "node:assert/strict";
import net from "node:net";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { imageTypeOf, isMp4, MediaStore, mediaKey, tiktokMediaFrom } from "../src/media.js";
import { parseRange } from "../src/rangeServe.js";
import { isAlive, SECRET, startWorker, tiktok } from "./helpers.js";

let nextId = 7000000000000000100n;
/** Une publication TikTok d'essai ; chaque appel a son propre identifiant
 * (le service reconnaît une publication à son identifiant). */
const post = (/** @type {string} */ scenario, /** @type {bigint} */ id = (nextId += 1n)) => ({ url: `https://www.tiktok.com/@${scenario}/video/${id}`, platform: "tiktok" });
const reel = (/** @type {string} */ code) => ({ url: `https://www.instagram.com/reel/${code}/`, platform: "instagram" });

/** @type {Awaited<ReturnType<typeof startWorker>>} */
let service;
before(async () => {
  service = await startWorker();
});
after(async () => {
  await service.stop();
});

describe("POST /media : secret, corps, adresses admises", () => {
  it("sans secret ou mauvais secret : 401, aucun programme lancé", async () => {
    for (const auth of [null, "Bearer mauvais-secret-mais-assez-long-0123456789", `Basic ${SECRET}`]) {
      const result = await service.media(post("postvideo"), { auth });
      assert.equal(result.status, 401);
      assert.deepEqual(result.body, { error: "unauthorized" });
    }
    assert.equal(service.records("tiktok-post").length, 0);
  });

  it("adresses refusées : lien court, Instagram /p/, autre site, paramètres, mauvaise plateforme — jamais transmises", async () => {
    const before = service.records("tiktok-post").length + service.records("yt-dlp").length;
    for (const body of [
      { url: "https://vm.tiktok.com/ZMabcdef/", platform: "tiktok" },
      { url: "https://www.instagram.com/p/Cabcdef12/", platform: "instagram" },
      { url: "https://www.instagram.com/reel/Cabcdef12", platform: "instagram" },
      { url: "https://www.tiktok.com/@postvideo/video/7000000000000000001?x=1", platform: "tiktok" },
      { url: "https://www.tiktok.com.evil.test/@postvideo/video/7000000000000000001", platform: "tiktok" },
      { url: "https://www.tiktok.com/@postvideo/video/7000000000000000001", platform: "instagram" },
      { url: "https://www.instagram.com/reel/scn_reel/", platform: "tiktok" },
      { url: 42, platform: "tiktok" },
    ]) {
      const result = await service.media(body);
      assert.equal(result.status, 400, JSON.stringify(body));
      assert.deepEqual(result.body, { error: "bad_request" });
    }
    assert.equal(service.records("tiktok-post").length + service.records("yt-dlp").length, before);
  });

  it("mediaKey : TikTok vidéo ou photos (identifiant), Instagram /reel/ et /tv/ seulement", () => {
    assert.equal(mediaKey("https://www.tiktok.com/@a.b/photo/7000000000000000003", "tiktok"), "tiktok:7000000000000000003");
    assert.equal(mediaKey("https://www.tiktok.com/@/video/7000000000000000003", "tiktok"), "tiktok:7000000000000000003");
    assert.equal(mediaKey("https://www.instagram.com/tv/Cabcdef12/", "instagram"), "instagram:Cabcdef12");
    assert.equal(mediaKey("https://www.instagram.com/p/Cabcdef12/", "instagram"), null);
    assert.equal(mediaKey("https://www.tiktok.com/@a/video/7000000000000000003", "youtube"), null);
  });
});

describe("POST /media puis GET /media/:token : TikTok", () => {
  it("vidéo : jeton, type, taille exacte, durée, dimensions, nom du compte ; le fichier se relit en entier ou par parties", async () => {
    const result = await service.media(post("postvideo"));
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const { token, ...rest } = result.body;
    assert.match(token, /^[0-9a-f]{32}$/);
    assert.deepEqual(rest, { kind: "video", contentType: "video/mp4", bytes: 4096, durationSeconds: 12.7, width: 1080, height: 1920, creatorHandle: "compte.essai" });
    const args = service.records("tiktok-post").at(-1).args;
    assert.deepEqual(args.slice(0, -1), ["--max-video-bytes", "41943040", "--max-photo-bytes", "4194304", "--max-photos", "35", "--max-total-bytes", "41943040", "--max-seconds", "90"]);

    const part = await service.read(token, { range: "bytes=0-99" });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 0-99/4096");
    assert.equal(part.headers.get("content-type"), "video/mp4");
    assert.equal(part.headers.get("cache-control"), "no-store");
    assert.equal(part.headers.get("x-content-type-options"), "nosniff");
    assert.equal(part.data.length, 100);
    assert.equal(part.data.toString("latin1", 4, 8), "ftyp");
    const tail = await service.read(token, { range: "bytes=-96" });
    assert.equal(tail.headers.get("content-range"), "bytes 4000-4095/4096");
    const head = await service.read(token, { method: "HEAD" });
    assert.equal(head.headers.get("content-length"), "4096");
    const past = await service.read(token, { range: "bytes=5000-" });
    assert.equal(past.status, 416);
    assert.equal(past.headers.get("content-range"), "bytes */4096");
    // Lue par morceaux (fin comprise) : rien n'est effacé ; lue en entier d'un seul tenant : effacée.
    const whole = await service.read(token);
    assert.equal(whole.status, 200);
    assert.equal(whole.data.length, 4096);
    await sleep(20);
    const gone = await service.read(token);
    assert.equal(gone.status, 404);
  });

  it("photos : une entrée par photo, dans l'ordre, type reconnu par les premiers octets", async () => {
    const result = await service.media(post("postphotos"));
    assert.equal(result.status, 200);
    assert.equal(result.body.kind, "photos");
    assert.equal(result.body.creatorHandle, "compte.essai");
    assert.deepEqual(
      result.body.photos.map((/** @type {Record<string, unknown>} */ photo) => [photo.contentType, photo.bytes, photo.width, photo.height]),
      [
        ["image/jpeg", 1500, 1080, 1440],
        ["image/png", 900, 1080, 1441],
        ["image/webp", 700, 1080, 1442],
      ]
    );
    const tokens = result.body.photos.map((/** @type {{ token: string }} */ photo) => photo.token);
    assert.equal(new Set(tokens).size, 3);
    const second = await service.read(tokens[1]);
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("content-type"), "image/png");
    assert.equal(second.data.length, 900);
    assert.equal(second.data[0], 0x89);
  });

  it("codes d'erreur : privée, supprimée, IP bloquée, rien d'exploitable, trop de photos, trop longue, refus du fichier, photo d'un type inconnu, réponse incohérente", async () => {
    const cases = [
      ["postprivate", 404, "private"],
      ["postremoved", 404, "not_found"],
      ["postblocked", 451, "blocked"],
      ["postnomedia", 422, "unsupported"],
      ["posttoomany", 422, "unsupported"],
      ["postlong", 413, "too_long"],
      ["postforbidden", 451, "blocked"],
      ["postgif", 422, "unsupported"],
      ["postbadmeta", 502, "unavailable"],
      ["postnotmp4", 502, "unavailable"],
      ["postunknown", 502, "unavailable"],
      ["inconnu", 502, "unavailable"],
    ];
    for (const [scenario, status, code] of cases) {
      const result = await service.media(post(scenario));
      assert.equal(result.status, status, scenario);
      assert.deepEqual(result.body, { error: code }, scenario);
    }
  });

  it("nom du compte de forme douteuse : absent de la réponse", async () => {
    const result = await service.media(post("posthandle"));
    assert.equal(result.status, 200);
    assert.equal("creatorHandle" in result.body, false);
  });

  it("jeton inconnu, mal formé ou sans secret : 404 / 401, rien d'autre", async () => {
    assert.equal((await service.read("0".repeat(32))).status, 404);
    const malformed = await fetch(`${service.base}/media/abc`, { headers: { authorization: `Bearer ${SECRET}` } });
    assert.equal(malformed.status, 404);
    await malformed.arrayBuffer();
    const created = await service.media(post("postvideo"));
    assert.equal((await service.read(created.body.token, { auth: null })).status, 401);
    const wrongMethod = await fetch(`${service.base}/media/${created.body.token}`, { method: "POST", headers: { authorization: `Bearer ${SECRET}` } });
    assert.equal(wrongMethod.status, 405);
    await wrongMethod.arrayBuffer();
  });
});

describe("Instagram (/reel/) : le chemin de l'image d'un reel, avec la règle « lecteur »", () => {
  it("le MP4 avec son (720), jamais la piste vidéo seule (1080) ; deux fichiers au plus, sans secours sans son ; 40 Mo au plus", async () => {
    const result = await service.media(reel("scn_reel"));
    assert.equal(result.status, 200);
    const { token, ...rest } = result.body;
    assert.deepEqual(rest, { kind: "video", contentType: "video/mp4", bytes: 2048, durationSeconds: 12.7, width: 720, height: 1280, creatorHandle: "compte.essai" });
    const download = service.records("yt-dlp").filter((entry) => entry.scenario === "scn_reel").at(-1).args;
    // Un seul fichier par passage : le « / » de yt-dlp ne passerait pas au suivant sur un refus.
    assert.equal(download[download.indexOf("--format") + 1], "8");
    assert.equal(download[download.indexOf("--max-filesize") + 1], String(40 * 1024 * 1024));
    const file = await service.read(token);
    assert.match(file.data.toString("latin1"), /format:8;/);
  });

  it("premier fichier refusé (403) ou introuvable (404) : second passage sur le fichier suivant, dimensions de celui-ci ; tous deux refusés : refus", async () => {
    for (const code of ["scn_reel403", "scn_reel404"]) {
      const result = await service.media(reel(code));
      assert.equal(result.status, 200, code);
      const { token, ...rest } = result.body;
      assert.deepEqual(rest, { kind: "video", contentType: "video/mp4", bytes: 2048, durationSeconds: 12.7, width: 540, height: 960 });
      const formats = service.records("yt-dlp").filter((entry) => entry.scenario === code && entry.args.includes("--output")).map((entry) => entry.args[entry.args.indexOf("--format") + 1]);
      assert.deepEqual(formats, ["8", "9"]);
      assert.match((await service.read(token)).data.toString("latin1"), /format:9;/);
    }
    const refused = await service.media(reel("scn_reelboth"));
    assert.equal(refused.status, 451);
    assert.deepEqual(refused.body, { error: "blocked" });
    assert.equal(service.records("yt-dlp").filter((entry) => entry.scenario === "scn_reelboth" && entry.args.includes("--output")).length, 2);
  });

  it("pistes séparées seulement, vidéo trop longue, connexion exigée : refus, l'app passera au lecteur officiel", async () => {
    assert.deepEqual((await service.media(reel("scn_reel_mute"))).body, { error: "unsupported" });
    assert.deepEqual((await service.media(reel("scn_reel_long"))).body, { error: "too_long" });
    assert.deepEqual((await service.media(reel("scn_login"))).body, { error: "blocked" });
  });
});

describe("un seul travail par publication, magasin, effacement", () => {
  it("deux demandes simultanées pour la même publication : un seul programme lancé, les mêmes jetons", async () => {
    const before = service.records("tiktok-post").filter((entry) => entry.scenario === "posthold").length;
    const body = post("posthold");
    const [first, second] = await Promise.all([service.media(body), sleep(100).then(() => service.media(body))]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(first.body.token, second.body.token);
    assert.equal(service.records("tiktok-post").filter((entry) => entry.scenario === "posthold").length, before + 1);
    // Deux demandes : la vidéo reste jusqu'à la seconde lecture complète.
    assert.equal((await service.read(first.body.token)).status, 200);
    assert.equal((await service.read(first.body.token)).status, 200);
    await sleep(20);
    assert.equal((await service.read(first.body.token)).status, 404);
    const joined = service.logs.filter((entry) => entry.event === "media" && entry.joined === true);
    assert.ok(joined.length >= 1);
  });

  it("magasin plein : busy, rien n'est gardé", async () => {
    const small = await startWorker({ store: new MediaStore({ maxEntries: 1 }) });
    try {
      assert.equal((await small.media(post("postvideo"))).status, 200);
      const full = await small.media(post("postphotos"));
      assert.equal(full.status, 503);
      assert.deepEqual(full.body, { error: "busy" });
      assert.equal(small.worker.store.count, 1);
    } finally {
      await small.stop();
    }
  });

  it("effacement : 60 s sans lecture, 120 s au plus, jamais pendant une lecture ; fill(0) des octets", () => {
    let now = 0;
    const store = new MediaStore({ now: () => now, ttlMs: 120_000, idleMs: 60_000 });
    const data = Buffer.alloc(16, 7);
    const group = store.add("tiktok:1", { kind: "video", items: [{ data, contentType: "video/mp4", width: 1, height: 1 }], durationSeconds: 1, creatorHandle: null, stats: {} });
    const token = group.items[0].token;
    now = 59_000;
    const reading = store.open(token);
    assert.ok(reading);
    now = 130_000;
    store.sweep();
    // Expirée, mais une lecture est en cours : rien n'est effacé sous elle.
    assert.equal(data[0], 7);
    assert.equal(store.open(token), null);
    store.close(/** @type {NonNullable<typeof reading>} */ (reading), false);
    assert.equal(data[0], 0);
    assert.equal(store.count, 0);

    const other = Buffer.alloc(8, 9);
    store.add("tiktok:2", { kind: "video", items: [{ data: other, contentType: "video/mp4", width: 1, height: 1 }], durationSeconds: 1, creatorHandle: null, stats: {} });
    now += 60_000;
    store.sweep();
    assert.equal(other[0], 0, "60 s sans lecture");
    store.clear();
  });

  it("une lecture ne prolonge jamais la vie du fichier : ouverte à 119,4 s, coupée à 120 s et le fichier effacé ; ouverte tôt, elle va jusqu'au bout", async () => {
    let offset = 0;
    const store = new MediaStore({ now: () => Date.now() + offset, ttlMs: 120_000, idleMs: 60_000, maxBytes: 96 * 1024 * 1024 });
    const local = await startWorker({ store });
    /** Une lecture qui ne lit rien (téléphone lent) : la connexion reste ouverte. */
    const slowRead = (/** @type {string} */ token) =>
      new Promise((resolve, reject) => {
        const socket = net.connect(Number(new URL(local.base).port), "127.0.0.1", () => {
          socket.write(`GET /media/${token} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${SECRET}\r\n\r\n`);
          socket.pause();
          setTimeout(() => resolve(socket), 200);
        });
        socket.on("error", () => undefined);
        socket.once("error", reject);
      });
    // Plus grand que ce que la boucle locale garde en tampon (32 Mo en réception ici, 4 Mo en envoi).
    const SIZE = 80 * 1024 * 1024;
    const big = () => Buffer.alloc(SIZE, 7);
    try {
      // Refusé : ouverte 0,6 s avant la fin de sa vie, la lecture est coupée à 120 s et le fichier effacé.
      const late = big();
      const lateGroup = store.add("tiktok:late", { kind: "video", items: [{ data: late, contentType: "video/mp4", width: 1, height: 1 }], durationSeconds: 1, creatorHandle: null, stats: {} });
      // D'autres membres demandent la même publication (store.join) à 59 s et à 110 s ; le dernier téléphone lit à 119,4 s.
      offset = 59_000;
      assert.ok(store.join("tiktok:late"));
      offset = 110_000;
      assert.ok(store.join("tiktok:late"));
      offset = 119_400;
      const cut = /** @type {net.Socket} */ (await slowRead(lateGroup.items[0].token));
      await sleep(1_300);
      assert.equal(late[0], 0, "effacé à 120 s malgré la lecture en cours");
      assert.equal(store.count, 0);
      // La lecture a été coupée vers 0,6 s (la fin de la vie du fichier), pas à son propre délai de 120 s.
      const cutLog = local.logs.filter((entry) => entry.event === "media_read").at(-1);
      assert.ok(cutLog && Number(cutLog.ms) < 1_000, "lecture coupée à la fin de la vie du fichier");
      // Refusé : une lecture que le service a coupée lui-même comptée comme complète.
      assert.equal(cutLog.complete, false);
      cut.destroy();

      // Permis : ouverte tout de suite, la lecture lente n'est pas coupée et le fichier part en entier.
      offset = 0;
      const early = big();
      const earlyGroup = store.add("tiktok:early", { kind: "video", items: [{ data: early, contentType: "video/mp4", width: 1, height: 1 }], durationSeconds: 1, creatorHandle: null, stats: {} });
      const slow = /** @type {net.Socket} */ (await slowRead(earlyGroup.items[0].token));
      await sleep(1_000);
      assert.equal(early[0], 7, "rien n'est effacé sous une lecture dans sa vie");
      let received = 0;
      slow.on("data", (chunk) => (received += chunk.length));
      slow.resume();
      while (received < SIZE && !slow.destroyed) await sleep(20);
      assert.ok(received > SIZE, "le fichier part en entier (plus les en-têtes)");
      await sleep(50);
      assert.equal(local.logs.filter((entry) => entry.event === "media_read").at(-1)?.complete, true);
      slow.destroy();
    } finally {
      await local.stop();
    }
  });

  it("une publication déjà en mémoire est resservie (une demande de plus), sans relancer le programme", async () => {
    const body = post("postphotos");
    const first = await service.media(body);
    const runs = service.records("tiktok-post").length;
    const again = await service.media(body);
    assert.equal(again.status, 200);
    assert.deepEqual(again.body, first.body);
    assert.equal(service.records("tiktok-post").length, runs);
  });
});

describe("limites et journal", () => {
  it("programme trop lent : 504 timeout au délai, programme tué ; la place commune est rendue", async () => {
    const slow = await startWorker({ limits: { mediaDeadlineMs: 1_200 } });
    try {
      const result = await slow.media(post("postslow"));
      assert.equal(result.status, 504);
      assert.deepEqual(result.body, { error: "timeout" });
      await sleep(300);
      assert.equal(isAlive(slow.records("tiktok-post").at(-1).pid), false);
      assert.equal(slow.worker.limiter.active, 0);
    } finally {
      await slow.stop();
    }
  });

  it("/frames et /media partagent les 2 places : au plus 2 programmes yt-dlp à la fois", async () => {
    const shared = await startWorker({ limits: { maxConcurrentJobs: 1, maxQueuedJobs: 0, maxQueueWaitMs: 100 } });
    try {
      const [frames, media] = await Promise.all([shared.frames(tiktok("hold")), sleep(200).then(() => shared.media(post("postvideo")))]);
      assert.equal(frames.status, 200);
      assert.equal(media.status, 503);
      assert.deepEqual(media.body, { error: "busy" });
    } finally {
      await shared.stop();
    }
  });

  it("journal : des compteurs et des codes, jamais l'adresse, l'identifiant, le jeton ni le nom du compte", async () => {
    const result = await service.media(post("postvideo"));
    await service.read(result.body.token);
    const lines = service.logs.filter((entry) => entry.event === "media" || entry.event === "media_read");
    assert.ok(lines.some((entry) => entry.event === "media" && entry.result === "ok" && entry.kind === "video" && typeof entry.mediaKb === "number"));
    assert.ok(lines.some((entry) => entry.event === "media_read" && entry.complete === true));
    const text = JSON.stringify(lines);
    assert.doesNotMatch(text, /70000000000000001\d\d|tiktok\.com|instagram\.com|example-cdn|compte\.essai|scn_reel|postvideo/);
    assert.doesNotMatch(text, new RegExp(result.body.token));
  });
});

describe("pièces du relais", () => {
  it("parseRange : entier, partie, fin, « -N », hors du fichier", () => {
    assert.deepEqual(parseRange(undefined, 10), { start: 0, end: 9, partial: false });
    assert.deepEqual(parseRange("bytes=2-4", 10), { start: 2, end: 4, partial: true });
    assert.deepEqual(parseRange("bytes=5-", 10), { start: 5, end: 9, partial: true });
    assert.deepEqual(parseRange("bytes=-3", 10), { start: 7, end: 9, partial: true });
    assert.deepEqual(parseRange("bytes=0-99", 10), { start: 0, end: 9, partial: true });
    assert.equal(parseRange("bytes=10-", 10), null);
    assert.equal(parseRange("bytes=-0", 10), null);
    assert.deepEqual(parseRange("items=1-2", 10), { start: 0, end: 9, partial: false });
  });

  it("types reconnus par les premiers octets ; MP4 par sa boîte « ftyp »", () => {
    assert.equal(imageTypeOf(Buffer.from([0xff, 0xd8, 0xff, 0xdb])), "image/jpeg");
    assert.equal(imageTypeOf(Buffer.from("GIF89a....", "latin1")), null);
    assert.equal(isMp4(Buffer.from("\0\0\0\x18ftypisom0000", "latin1")), true);
    assert.equal(isMp4(Buffer.from("<html>ftyp...", "latin1")), false);
  });

  it("tiktokMediaFrom : tailles exactes, photos complètes, sinon refus", () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(7)]);
    const ok = tiktokMediaFrom({ kind: "photos", photos: [{ bytes: 10, width: 10, height: 10 }] }, jpeg);
    assert.equal(ok.items.length, 1);
    assert.throws(() => tiktokMediaFrom({ kind: "photos", photos: [{ bytes: 9, width: 10, height: 10 }] }, jpeg), /video_worker_unavailable/);
    assert.throws(() => tiktokMediaFrom({ kind: "photos", photos: [{ bytes: 10, width: 0, height: 10 }] }, jpeg), /video_worker_unavailable/);
    assert.throws(() => tiktokMediaFrom({ kind: "photos", photos: [] }, Buffer.alloc(0)), /video_worker_unavailable/);
    assert.throws(() => tiktokMediaFrom({ kind: "autre" }, jpeg), /video_worker_unavailable/);
    assert.throws(() => tiktokMediaFrom(null, jpeg), /video_worker_unavailable/);
  });
});
