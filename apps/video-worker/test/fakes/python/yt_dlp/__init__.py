"""Faux yt-dlp des tests de tiktok_post.py : jamais de réseau.

Le scénario est posé par essai_tiktok_post.py dans SCENARIO avant chaque
essai : la réponse de extract_info, celle de la lecture de la page
(_extract_web_data_and_status) et les réponses de chaque adresse.
"""
from . import networking, utils, version  # noqa: F401

SCENARIO = {}
CALLS = []


class _Response:
    def __init__(self, data, declared=None):
        self._data = data
        self.headers = {"Content-Length": str(len(data) if declared is None else declared)}
        self.status = 200

    def read(self, size):
        chunk, self._data = self._data[:size], self._data[size:]
        return chunk


class _Extractor:
    def _extract_web_data_and_status(self, url, video_id, fatal=True):
        CALLS.append(("page", url, video_id))
        page = SCENARIO.get("page")
        if isinstance(page, Exception):
            raise page
        return page

    
class YoutubeDL:
    def __init__(self, params):
        self.params = dict(params)
        self.params["http_headers"] = {"User-Agent": "essai", "Accept": "*/*"}
        CALLS.append(("options", sorted(params.keys()), params.get("check_formats"), params.get("cachedir")))

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False

    def extract_info(self, url, download=True):
        CALLS.append(("extract", url, download))
        info = SCENARIO.get("info")
        if isinstance(info, Exception):
            raise info
        return info

    def get_info_extractor(self, name):
        CALLS.append(("extractor", name))
        return _Extractor()

    def urlopen(self, request):
        CALLS.append(("open", request.url, dict(request.headers)))
        reply = SCENARIO.get("files", {}).get(request.url)
        if reply is None:
            raise networking.HTTPError(404)
        if isinstance(reply, int):
            raise networking.HTTPError(reply)
        if isinstance(reply, tuple):
            return _Response(reply[0], reply[1])
        return _Response(reply)
