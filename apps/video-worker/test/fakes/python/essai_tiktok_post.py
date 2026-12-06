"""Essais de tiktok_post.py avec un FAUX yt-dlp (ce dossier) : jamais de réseau.

Lancé par test/tiktok-post.test.js :
  python3 -I -B essai_tiktok_post.py <dossier src> <test/fixtures/formats-lecteur.json>
Écrit UNE ligne JSON (les résultats) sur la sortie standard. La page de
publication de photos est FABRIQUÉE d'après la forme décrite par l'étude
(itemStruct.imagePost.images[].imageURL.urlList, imageWidth, imageHeight) :
aucune vraie publication n'a pu être sondée (sondes du 5 décembre 2026).
"""
import contextlib
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, sys.argv[1]]

import tiktok_post  # noqa: E402
import yt_dlp  # noqa: E402  (le faux)

with open(sys.argv[2], encoding="utf-8") as handle:
    FIXTURE = json.load(handle)

CDN = "https://v16.example-cdn.test"
VIDEO_URL = "https://www.tiktok.com/@compte.essai/video/7000000000000000001"
PHOTO_URL = "https://www.tiktok.com/@compte.essai/photo/7000000000000000003"
MP4 = b"\x00\x00\x00\x18ftypisom" + b"." * 500


def tiktok_formats():
    formats = [dict(fmt) for fmt in FIXTURE["cases"][0]["formats"]]
    for fmt in formats:
        fmt["http_headers"] = {"Referer": "https://www.tiktok.com/", "User-Agent": "essai", "Cookie": "ttwid=essai"}
    return formats


def image(index, urls=None, width=1080, height=1440):
    return {"imageURL": {"urlList": urls if urls is not None else [f"{CDN}/p{index}-a.jpeg", f"{CDN}/p{index}-b.jpeg"]}, "imageWidth": width, "imageHeight": height}


def item(images, author=None):
    """Une page de publication de photos FABRIQUÉE (aucun contenu réel)."""
    return {
        "id": "7000000000000000003",
        "desc": "texte d'essai",
        "author": author if author is not None else {"uniqueId": "Compte.Essai", "nickname": "Essai"},
        "imagePost": {"images": images, "cover": {"imageURL": {"urlList": [f"{CDN}/cover.jpeg"]}}, "title": ""},
        "music": {"playUrl": f"{CDN}/music.mp3", "duration": 30},
        "video": {"duration": 0},
        "stats": {"playCount": 1},
    }


def run(scenario, url=VIDEO_URL, extra=None):
    yt_dlp.SCENARIO.clear()
    yt_dlp.SCENARIO.update(scenario)
    yt_dlp.CALLS.clear()
    out, meta, err = io.BytesIO(), io.StringIO(), io.StringIO()
    with contextlib.redirect_stderr(err):
        code = tiktok_post.run((extra or []) + [url], out, meta)
    line = meta.getvalue().strip()
    return {
        "code": code,
        "meta": json.loads(line) if line else None,
        "bytes": len(out.getvalue()),
        "head": out.getvalue()[:12].hex(),
        "stderr": err.getvalue(),
        "calls": [list(call) for call in yt_dlp.CALLS],
    }


def main():
    results = {}
    results["formats"] = [[entry["format"]["format_id"] for entry in tiktok_post.choose_player_formats(case["formats"], FIXTURE["maxFileBytes"])] for case in FIXTURE["cases"]]
    results["page_of"] = {
        url: (lambda: list(tiktok_post.page_of(url)))() if tiktok_post.PAGE.match(url) else "refusée"
        for url in [VIDEO_URL, PHOTO_URL, "https://www.tiktok.com/@/video/7000000000000000001", "https://vm.tiktok.com/ZMabcdef/", "https://www.instagram.com/reel/Cabcdef/", "http://www.tiktok.com/@a/video/7000000000000000001"]
    }
    results["acceptable"] = {
        url: tiktok_post.acceptable_media_url(url)
        for url in [f"{CDN}/a.jpeg", "http://v16.example-cdn.test/a.jpeg", "https://10.0.0.5/a.jpeg", "https://user@v16.example-cdn.test/a", "https://v16.example-cdn.test:8443/a", "https://autre-service/a", "https://x.internal/a", "https://v16.example-cdn.test:443/a"]
    }
    results["photos_shape"] = {
        "ok": tiktok_post.photos_from_item(item([image(1), image(2)]), 35),
        "sans_imagePost": _stop(lambda: tiktok_post.photos_from_item({"video": {}}, 35)),
        "images_vides": _stop(lambda: tiktok_post.photos_from_item(item([]), 35)),
        "taille_absente": _stop(lambda: tiktok_post.photos_from_item(item([image(1), {"imageURL": {"urlList": [f"{CDN}/x.jpeg"]}}]), 35)),
        "adresses_http": _stop(lambda: tiktok_post.photos_from_item(item([image(1, urls=["http://v16.example-cdn.test/x.jpeg"])]), 35)),
        "image_texte": _stop(lambda: tiktok_post.photos_from_item(item(["pas une image"]), 35)),
        "vingt": len(tiktok_post.photos_from_item(item([image(i) for i in range(20)]), 20)),
        "trop": _stop(lambda: tiktok_post.photos_from_item(item([image(i) for i in range(21)]), 20)),
        "pas_un_objet": _stop(lambda: tiktok_post.photos_from_item(["liste"], 35)),
    }
    results["handle"] = [tiktok_post.handle_of(value) for value in ["Compte.Essai", "a b", "x" * 31, None, 12]]

    fmts = tiktok_formats()
    by_id = {fmt["format_id"]: fmt["url"] for fmt in fmts}
    info = {"id": "7000000000000000001", "duration": 40, "uploader": "Compte.Essai", "title": "jamais lu", "formats": fmts}
    results["video_ok"] = run({"info": info, "files": {by_id["bytevc1_1080p_4"]: MP4}})
    results["video_403_puis_suivant"] = run({"info": info, "files": {by_id["bytevc1_1080p_4"]: 403, by_id["bytevc1_720p_3"]: MP4}})
    results["video_refusee_deux_fois"] = run({"info": info, "files": {by_id["bytevc1_1080p_4"]: 403, by_id["bytevc1_720p_3"]: 403, by_id["h264_540p_1-0"]: MP4}})
    results["video_trop_longue"] = run({"info": {**info, "duration": 120}, "files": {by_id["bytevc1_1080p_4"]: MP4}})
    results["video_annoncee_trop_lourde"] = run({"info": info, "files": {by_id["bytevc1_1080p_4"]: (MP4, 50 * 1024 * 1024)}})
    # Taille annoncée fausse (1 octet) : la limite tient pendant la copie elle-même.
    results["video_trop_lourde_en_vrai"] = run({"info": info, "files": {by_id["play"]: (MP4, 1)}}, extra=["--max-video-bytes", "100"])
    audio_only = {"id": "7000000000000000003", "duration": None, "formats": [fmts[0]]}
    photos_files = {f"{CDN}/p0-a.jpeg": b"\xff\xd8\xff" + b"0" * 100, f"{CDN}/p1-a.jpeg": 403, f"{CDN}/p1-b.jpeg": b"\xff\xd8\xff" + b"1" * 200, f"{CDN}/p2-a.jpeg": b"RIFF\x00\x00\x00\x00WEBP" + b"2" * 50}
    page = (item([image(0), image(1), image(2, width=1440, height=1920)]), 0)
    results["diaporama"] = run({"info": audio_only, "page": page, "files": photos_files})
    results["diaporama_sans_format"] = run({"info": yt_dlp.utils.DownloadError("ERROR: [TikTok] 7000000000000000003: No video formats found!"), "page": page, "files": photos_files})
    results["photo_directe"] = run({"page": page, "files": photos_files}, url=PHOTO_URL)
    results["photo_manquante"] = run({"page": page, "files": {**photos_files, f"{CDN}/p1-b.jpeg": 404}}, url=PHOTO_URL)
    results["photo_forme_inattendue"] = run({"page": ({"imagePost": {"images": "pas une liste"}}, 0), "files": photos_files}, url=PHOTO_URL)
    results["photo_trop_nombreuses"] = run({"page": (item([image(i) for i in range(36)]), 0)}, url=PHOTO_URL)
    results["photo_privee"] = run({"page": ({}, 10222)}, url=PHOTO_URL)
    results["photo_ip_bloquee"] = run({"page": ({}, 10204)}, url=PHOTO_URL)
    results["photo_supprimee"] = run({"page": ({}, 10231)}, url=PHOTO_URL)
    results["photo_trop_lourde_en_tout"] = run({"page": page, "files": photos_files}, url=PHOTO_URL, extra=["--max-total-bytes", "150"])
    results["erreur_ytdlp"] = run({"info": yt_dlp.utils.DownloadError("ERROR: [TikTok] 7000000000000000001: Your IP address is blocked from accessing this post")})
    results["adresse_refusee"] = run({"info": info}, url="https://www.instagram.com/reel/Cabcdef/")
    results["arguments_refuses"] = run({"info": info}, extra=["--max-video-bytes", "beaucoup"])
    sys.stdout.write(json.dumps(results) + "\n")


def _stop(action):
    try:
        action()
        return "aucune erreur"
    except tiktok_post.Stop as stop:
        return stop.code


main()
