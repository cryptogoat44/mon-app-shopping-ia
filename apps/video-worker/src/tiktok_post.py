"""Relais d'une publication TikTok vers le lecteur de l'app (voie B, build 7).

UNE seule lecture de la page publique, dans UN seul processus : yt-dlp lit la
page (imitation de navigateur, défi anti-robot, trois cookies anonymes), puis
le fichier est téléchargé avec les mêmes cookies et les mêmes en-têtes — sans
eux, l'hébergeur de TikTok refuse le fichier (403, sondes du 5 décembre 2026).

- Vidéo : le meilleur MP4 en un seul fichier AVEC son, jusqu'à 1 080 px de
  petit côté, H.265 admis, 40 Mo au plus (choose_player_formats, même règle
  que choosePlayerFormats dans ytdlp.js) ; second essai sur le fichier suivant
  (autre hôte ou plus petit) après un refus 403 ou 404.
- Publication de PHOTOS : yt-dlp ne donne que la musique ; les photos sont
  lues dans les données publiques de la page (imagePost.images), dans
  l'ordre, sans musique. Lecture DÉFENSIVE : toute forme inattendue donne
  l'erreur fixe « no_media », jamais une photo manquante au milieu.

Sorties : les octets sur la sortie standard (la vidéo, ou les photos à la
suite) ; UNE ligne JSON sur le descripteur 3 (sur la sortie d'erreur s'il
n'est pas ouvert) : les tailles et dimensions, ou {"error": "<code fixe>"}.
Erreur de yt-dlp : « ERROR: … » sur la sortie d'erreur, classée par le
service (ytdlp.js, classifyYtDlpError). Aucune adresse n'est jamais écrite
dans la ligne JSON. Rien n'est écrit sur le disque (ni cache, ni fichier
temporaire, ni essai de format).

Lancé par le service vidéo (src/media.js) avec le Python de /opt/yt-dlp :
  python3 -I -B tiktok_post.py [--max-video-bytes N] [--max-photo-bytes N]
      [--max-photos N] [--max-total-bytes N] [--max-seconds N] <adresse>
Vérification de l'image Docker : python3 -I -B tiktok_post.py --self-check
"""

import json
import os
import re
import sys

PAGE = re.compile(r"^https://www\.tiktok\.com/@([a-z0-9._]{0,30})/(video|photo)/(\d{6,25})$")
FORMAT_ID = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
H264 = re.compile(r"^(?:avc\d?|h\.?264)", re.I)
HEVC = re.compile(r"^(?:hvc1|hev1|h\.?265|hevc|bytevc1)", re.I)
UNPLAYABLE = re.compile(r"bytevc2|vvc|h\.?266", re.I)
HANDLE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
LABEL = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
IPV4 = re.compile(r"^\d{1,3}(?:\.\d{1,3}){3}$")
PRIVATE_SUFFIXES = ("localhost", "local", "internal", "intranet", "lan", "home", "corp", "localdomain", "home.arpa")
MAX_SHORT_SIDE = 1080
CHUNK = 64 * 1024
RETRY_STATUSES = (403, 404)


class Stop(Exception):
    """Fin attendue, avec un code fixe (jamais un texte reçu)."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


# ---- Règles pures (essayées par test/tiktok-post.test.js, sans yt-dlp) ----


def dimension(value):
    return value if isinstance(value, int) and not isinstance(value, bool) and 0 < value <= 16384 else None


def codec_of(fmt):
    vcodec = fmt.get("vcodec") if isinstance(fmt.get("vcodec"), str) else ""
    format_id = fmt.get("format_id") if isinstance(fmt.get("format_id"), str) else ""
    if H264.search(vcodec) or (not vcodec and re.search(r"h264", format_id, re.I)):
        return "h264"
    if HEVC.search(vcodec) or (not vcodec and re.search(r"bytevc1|h265", format_id, re.I)):
        return "hevc"
    return "other" if vcodec else "unknown"


def _number(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def choose_player_formats(formats, max_file_bytes):
    """Les fichiers possibles pour le lecteur, le meilleur d'abord (voir ytdlp.js)."""
    usable = []
    for index, fmt in enumerate(formats if isinstance(formats, list) else []):
        if not isinstance(fmt, dict):
            continue
        url = fmt.get("url")
        format_id = fmt.get("format_id")
        if not isinstance(url, str) or not url.startswith("https://"):
            continue
        if not isinstance(format_id, str) or not FORMAT_ID.match(format_id):
            continue
        if fmt.get("vcodec") == "none" or fmt.get("video_ext") == "none" or fmt.get("acodec") == "none":
            continue
        if fmt.get("has_drm") is True or isinstance(fmt.get("fragments"), list):
            continue
        if UNPLAYABLE.search(str(fmt.get("vcodec") or "")) or fmt.get("format_note") in ("UNPLAYABLE", "watermarked") or format_id == "download":
            continue
        protocol = fmt.get("protocol") if isinstance(fmt.get("protocol"), str) else "https"
        ext = fmt.get("ext") if isinstance(fmt.get("ext"), str) else "mp4"
        if protocol != "https" or ext != "mp4":
            continue
        codec = codec_of(fmt)
        if codec == "other":
            continue
        width, height = dimension(fmt.get("width")), dimension(fmt.get("height"))
        if width and height and min(width, height) > MAX_SHORT_SIDE:
            continue
        size = _number(fmt.get("filesize"))
        if size is None:
            size = _number(fmt.get("filesize_approx"))
        if size is not None and size > max_file_bytes:
            continue
        short = min(width, height) if width and height else 0
        codec_rank = {"h264": 0, "hevc": 1, "unknown": 2}[codec]
        audio_known = 0 if isinstance(fmt.get("acodec"), str) and fmt.get("acodec") != "" else 1
        bitrate = _number(fmt.get("tbr")) or 0
        usable.append(((-short, codec_rank, audio_known, -bitrate, index), fmt, codec))
    usable.sort(key=lambda entry: entry[0])
    return [{"format": fmt, "codec": codec} for _, fmt, codec in usable]


def acceptable_media_url(url):
    """Adresse d'un fichier : https, nom de domaine public (même règle que urls.js)."""
    if not isinstance(url, str) or not url or len(url) > 8192 or re.search(r"[\s\x00-\x1f\x7f-\x9f]", url):
        return False
    match = re.match(r"^https://([^/?#]*)", url)
    if not match:
        return False
    authority = match.group(1)
    if "@" in authority:
        return False
    host, _, port = authority.partition(":")
    if port and port != "443":
        return False
    host = host.lower()
    if not host or len(host) > 253 or host.startswith("[") or IPV4.match(host):
        return False
    labels = host.split(".")
    if len(labels) < 2 or not all(LABEL.match(label) for label in labels) or not re.match(r"^[a-z]{2,63}$", labels[-1]):
        return False
    return not any(host == suffix or host.endswith("." + suffix) for suffix in PRIVATE_SUFFIXES)


def page_of(url):
    """(adresse de la page à lire, identifiant, « video » ou « photo ») ; la page est
    toujours lue sous sa forme /video/ (aucun extracteur ne reconnaît /photo/)."""
    match = PAGE.match(url) if isinstance(url, str) else None
    if not match:
        raise Stop("bad_url")
    handle, kind, post_id = match.groups()
    return f"https://www.tiktok.com/@{handle}/video/{post_id}", post_id, kind


def handle_of(value):
    """Le nom du compte, s'il a une forme sûre ; sinon None."""
    return value.lower() if isinstance(value, str) and HANDLE.match(value) else None


def photos_from_item(item, max_photos):
    """Les photos d'une publication (imagePost.images), dans l'ordre :
    [{"urls": [...], "width": w, "height": h}]. Forme inattendue : Stop("no_media")."""
    post = item.get("imagePost") if isinstance(item, dict) else None
    images = post.get("images") if isinstance(post, dict) else None
    if not isinstance(images, list) or not images:
        raise Stop("no_media")
    if len(images) > max_photos:
        raise Stop("too_many_photos")
    photos = []
    for image in images:
        if not isinstance(image, dict):
            raise Stop("no_media")
        url_list = image.get("imageURL", {}).get("urlList") if isinstance(image.get("imageURL"), dict) else None
        urls = [url for url in url_list if acceptable_media_url(url)][:2] if isinstance(url_list, list) else []
        width, height = dimension(image.get("imageWidth")), dimension(image.get("imageHeight"))
        if not urls or not width or not height:
            raise Stop("no_media")
        photos.append({"urls": urls, "width": width, "height": height})
    return photos


def author_of(item):
    author = item.get("author") if isinstance(item, dict) else None
    if isinstance(author, dict):
        return handle_of(author.get("uniqueId"))
    return handle_of(author)


# ---- Réseau (yt-dlp, seulement dans ce processus) ----


class _Silent:
    """Journal de yt-dlp coupé : rien n'est écrit (ni adresse, ni avertissement)."""

    def debug(self, _message):
        pass

    def info(self, _message):
        pass

    def warning(self, _message):
        pass

    def error(self, _message):
        pass


def _options(timeout):
    return {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "logger": _Silent(),
        "cachedir": False,
        "noplaylist": True,
        "socket_timeout": timeout,
        "retries": 1,
        "extractor_retries": 1,
        # Jamais d'essai de format : yt-dlp l'écrirait dans un fichier temporaire.
        "check_formats": False,
        "format": "best",
    }


def _status_of(error):
    status = getattr(error, "status", None)
    if status is None:
        status = getattr(getattr(error, "response", None), "status", None)
    return status if isinstance(status, int) else None


def _download(ydl, url, headers, limit, out):
    """Copie le fichier vers `out` ; (octets, statut HTTP d'un refus avant le premier octet)."""
    from yt_dlp.networking import Request

    try:
        response = ydl.urlopen(Request(url, headers=headers))
    except Exception as error:  # noqa: BLE001 — refus du serveur de fichiers
        status = _status_of(error)
        if status in RETRY_STATUSES:
            return 0, status
        raise
    declared = response.headers.get("Content-Length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise Stop("media_too_large")
    total = 0
    while True:
        chunk = response.read(CHUNK)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise Stop("media_too_large")
        out.write(chunk)
    if total == 0:
        raise Stop("media_empty")
    return total, None


def _video(ydl, info, limits, out):
    duration = _number(info.get("duration"))
    if duration is not None and duration > limits["max_seconds"]:
        raise Stop("too_long")
    candidates = choose_player_formats(info.get("formats"), limits["max_video_bytes"])
    candidates = [entry for entry in candidates if acceptable_media_url(entry["format"]["url"])]
    if not candidates:
        return None
    for attempt, entry in enumerate(candidates[:2], start=1):
        fmt = entry["format"]
        headers = fmt.get("http_headers") if isinstance(fmt.get("http_headers"), dict) else {}
        written, refused = _download(ydl, fmt["url"], headers, limits["max_video_bytes"], out)
        if refused is None:
            return {
                "kind": "video",
                "bytes": written,
                "width": dimension(fmt.get("width")),
                "height": dimension(fmt.get("height")),
                "durationSeconds": duration if duration and duration > 0 else None,
                "codec": entry["codec"],
                "attempts": attempt,
                "handle": handle_of(info.get("uploader")),
            }
    raise Stop("media_forbidden" if refused == 403 else "media_not_found")


def _photos(ydl, page, post_id, limits, out):
    extractor = ydl.get_info_extractor("TikTok")
    item, status = extractor._extract_web_data_and_status(page, post_id)
    # Mêmes textes que l'extracteur de yt-dlp : le service les classe pareil.
    if status in (10216, 10222):
        raise RuntimeError("You do not have permission to view this post. Log into an account that has access")
    if status == 10204:
        raise RuntimeError("Your IP address is blocked from accessing this post")
    if status != 0:
        raise RuntimeError(f"Video not available, status code {status}")
    photos = photos_from_item(item, limits["max_photos"])
    headers = dict(ydl.params.get("http_headers") or {})
    headers["Referer"] = page
    done, total = [], 0
    for photo in photos:
        for url in photo["urls"]:
            written, refused = _download(ydl, url, headers, min(limits["max_photo_bytes"], limits["max_total_bytes"] - total), out)
            if refused is None:
                break
        if refused is not None:
            raise Stop("media_forbidden" if refused == 403 else "media_not_found")
        total += written
        done.append({"bytes": written, "width": photo["width"], "height": photo["height"]})
    return {"kind": "photos", "photos": done, "handle": author_of(item)}


def _meta_stream():
    try:
        os.fstat(3)
        return os.fdopen(3, "w", encoding="utf-8")
    except OSError:
        return sys.stderr


def _arguments(argv):
    limits = {"max_video_bytes": 40 * 1024 * 1024, "max_photo_bytes": 4 * 1024 * 1024, "max_photos": 20, "max_total_bytes": 40 * 1024 * 1024, "max_seconds": 90}
    url = None
    rest = list(argv)
    while rest:
        arg = rest.pop(0)
        name = arg[2:].replace("-", "_") if arg.startswith("--") else None
        if name in limits and rest and rest[0].isdigit():
            limits[name] = int(rest.pop(0))
        elif url is None and not arg.startswith("--"):
            url = arg
        else:
            raise Stop("bad_arguments")
    if url is None:
        raise Stop("bad_arguments")
    return url, limits


def run(argv, out, meta):
    try:
        url, limits = _arguments(argv)
        page, post_id, kind = page_of(url)
        import yt_dlp

        with yt_dlp.YoutubeDL(_options(8)) as ydl:
            result = None
            if kind == "video":
                try:
                    info = ydl.extract_info(page, download=False)
                except yt_dlp.utils.DownloadError as error:
                    # Publication de photos sans aucun son : aucun format du tout.
                    if not re.search(r"no video formats found", str(error), re.I):
                        raise
                    info = None
                if isinstance(info, dict):
                    result = _video(ydl, info, limits, out)
            if result is None:
                result = _photos(ydl, page, post_id, limits, out)
        out.flush()
        meta.write(json.dumps(result) + "\n")
        meta.flush()
        return 0
    except Stop as stop:
        meta.write(json.dumps({"error": stop.code}) + "\n")
        meta.flush()
        return 2
    except Exception as error:  # noqa: BLE001 — classé par le service (jamais écrit dans la ligne JSON)
        message = re.sub(r"^\s*ERROR:\s*", "", str(error)) or type(error).__name__
        sys.stderr.write(f"ERROR: {message}\n")
        sys.stderr.flush()
        return 1


def main():
    if sys.argv[1:] == ["--self-check"]:
        import yt_dlp

        sys.stdout.write(f"ok {yt_dlp.version.__version__}\n")
        return 0
    return run(sys.argv[1:], sys.stdout.buffer, _meta_stream())


if __name__ == "__main__":
    sys.exit(main())
