"""Faux yt_dlp.networking (tests)."""


class Request:
    def __init__(self, url, headers=None):
        self.url = url
        self.headers = headers or {}


class HTTPError(Exception):
    def __init__(self, status):
        super().__init__(f"HTTP Error {status}")
        self.status = status
