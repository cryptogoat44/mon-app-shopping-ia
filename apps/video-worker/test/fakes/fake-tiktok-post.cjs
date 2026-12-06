// Faux tiktok_post.py : rend une vidéo, des photos ou une erreur selon le
// scénario lu dans l'adresse (pseudo TikTok « @scenario »). Les octets sur la
// sortie standard, la ligne JSON sur le descripteur 3, comme le vrai.
// Jamais de réseau.
"use strict";
const fs = require("node:fs");
const { record, hang } = require("./common.cjs");

const args = process.argv.slice(2);
const url = args[args.length - 1] ?? "";
const scenario = /\/@([a-z0-9._]*)\//.exec(url)?.[1] ?? "unknown";
record("tiktok-post", args, { scenario });

/** Un faux MP4 : une boîte « ftyp », puis du remplissage reconnaissable. */
function mp4(size) {
  const data = Buffer.alloc(size, 0x2e);
  data.writeUInt32BE(24, 0);
  data.write("ftypisom", 4, "latin1");
  return data;
}
const JPEG = (size) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size - 4, 0x11)]);
const PNG = (size) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(size - 8, 0x22)]);
const WEBP = (size) => {
  const data = Buffer.alloc(size, 0x33);
  data.write("RIFF", 0, "latin1");
  data.write("WEBP", 8, "latin1");
  return data;
};
const GIF = (size) => Buffer.concat([Buffer.from("GIF89a", "latin1"), Buffer.alloc(size - 6, 0x44)]);

function meta(value) {
  fs.writeSync(3, `${JSON.stringify(value)}\n`);
}
function done(bytes, value) {
  process.stdout.write(bytes, () => {
    meta(value);
    process.exit(0);
  });
}
function failWith(code) {
  meta({ error: code });
  process.exit(2);
}
function ytDlpError(message) {
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(1);
}

const video = (size = 4096) => done(mp4(size), { kind: "video", bytes: size, width: 1080, height: 1920, durationSeconds: 12.7, codec: "hevc", attempts: 1, handle: "compte.essai" });

switch (scenario) {
  case "postvideo":
    video();
    break;
  case "posthold":
    setTimeout(() => video(), 800);
    break;
  case "postphotos": {
    const photos = [JPEG(1500), PNG(900), WEBP(700)];
    done(Buffer.concat(photos), { kind: "photos", photos: photos.map((photo, index) => ({ bytes: photo.length, width: 1080, height: 1440 + index })), handle: "compte.essai" });
    break;
  }
  case "postgif": {
    const photos = [JPEG(1500), GIF(900)];
    done(Buffer.concat(photos), { kind: "photos", photos: photos.map((photo) => ({ bytes: photo.length, width: 1080, height: 1440 })), handle: null });
    break;
  }
  case "postbadmeta":
    done(mp4(4096), { kind: "video", bytes: 4000, width: 1080, height: 1920, durationSeconds: 12 });
    break;
  case "postnotmp4":
    done(Buffer.alloc(4096, 0x41), { kind: "video", bytes: 4096, width: 1080, height: 1920, durationSeconds: 12 });
    break;
  case "posthandle":
    done(mp4(2048), { kind: "video", bytes: 2048, width: 576, height: 1024, durationSeconds: 9, codec: "h264", attempts: 2, handle: "https://evil.example/x" });
    break;
  case "postnomedia":
    failWith("no_media");
    break;
  case "posttoomany":
    failWith("too_many_photos");
    break;
  case "postlong":
    failWith("too_long");
    break;
  case "postforbidden":
    failWith("media_forbidden");
    break;
  case "postunknown":
    failWith("autre_chose");
    break;
  case "postprivate":
    ytDlpError("[TikTok] 7000000000000000001: You do not have permission to view this post. Log into an account that has access");
    break;
  case "postremoved":
    ytDlpError("Video not available, status code 10231");
    break;
  case "postblocked":
    ytDlpError("Your IP address is blocked from accessing this post");
    break;
  case "postslow":
    hang(60_000);
    break;
  default:
    ytDlpError(`[generic] ${scenario}: inconnu du faux tiktok_post`);
}
