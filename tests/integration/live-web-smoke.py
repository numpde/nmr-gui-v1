#!/usr/bin/env python3
"""Probe the production web image through its default nginx process."""

from __future__ import annotations

import gzip
import http.client
import os
import re
import socket
import subprocess
import tempfile
import time
from html.parser import HTMLParser


HOST = "127.0.0.1"
PORT = 8080
READINESS_SECONDS = 5.0
RESPONSE_LIMIT_BYTES = 8 * 1024 * 1024
EXPECTED_ORIGIN = os.environ["EXPECTED_NMR_API_ORIGIN"]
EXPECTED_REVISION = os.environ["EXPECTED_NMR_GUI_ADMITTED_REVISION"]
WORKSPACE_CANONICAL = '<https://nmr.dapp32.com/>; rel="canonical"'
EXPECTED_CSP = (
    "default-src 'self'; "
    f"connect-src 'self' {EXPECTED_ORIGIN}; "
    "img-src 'self' data:; "
    "object-src 'none'; "
    "base-uri 'none'; "
    "frame-ancestors 'none'; "
    f"form-action {EXPECTED_ORIGIN}"
)
ASSET_RE = re.compile(
    r'(?:src|href)="(?P<path>/assets/[A-Za-z0-9._-]+-'
    r'[A-Za-z0-9_-]{8,}\.(?P<extension>js|css))"'
)


class SmokeFailure(AssertionError):
    pass


class ApiCatalogLinks(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.hrefs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "link":
            return
        attributes = dict(attrs)
        if "api-catalog" in (attributes.get("rel") or "").split():
            self.hrefs.append(attributes.get("href") or "")


def expected_runtime_config() -> bytes:
    """Render expected bytes through the same serializer shipped in the image."""

    with tempfile.NamedTemporaryFile() as rendered:
        subprocess.run(
            ["/probe/write-runtime-config.sh", rendered.name],
            check=True,
            env={
                **os.environ,
                "NMR_API_ORIGIN": EXPECTED_ORIGIN,
                "NMR_GUI_ADMITTED_REVISION": EXPECTED_REVISION,
            },
        )
        rendered.seek(0)
        return rendered.read()


def fetch(
    path: str, request_headers: dict[str, str] | None = None
) -> tuple[int, dict[str, str], bytes]:
    connection = http.client.HTTPConnection(HOST, PORT, timeout=1.0)
    try:
        connection.request("GET", path, headers={"Connection": "close", **(request_headers or {})})
        response = connection.getresponse()
        headers = {name.lower(): value for name, value in response.getheaders()}
        body = response.read(RESPONSE_LIMIT_BYTES + 1)
    finally:
        connection.close()
    if len(body) > RESPONSE_LIMIT_BYTES:
        raise SmokeFailure(
            f"{path}: response exceeded {RESPONSE_LIMIT_BYTES} bytes"
        )
    return response.status, headers, body


def await_index() -> tuple[int, dict[str, str], bytes]:
    deadline = time.monotonic() + READINESS_SECONDS
    last_error: BaseException | None = None
    while time.monotonic() < deadline:
        try:
            return fetch("/")
        except (ConnectionError, http.client.HTTPException, socket.timeout) as error:
            last_error = error
            time.sleep(0.05)
    raise SmokeFailure(
        f"web process did not serve / within {READINESS_SECONDS:g}s: "
        f"{last_error}"
    )


def require_status(path: str, status: int) -> None:
    if status != 200:
        raise SmokeFailure(f"{path}: expected status 200, got {status}")


def require_header(
    path: str, headers: dict[str, str], name: str, expected: str
) -> None:
    actual = headers.get(name.lower())
    if actual != expected:
        raise SmokeFailure(
            f"{path}: expected {name} {expected!r}, got {actual!r}"
        )


def require_content_type(
    path: str, headers: dict[str, str], allowed: set[str]
) -> None:
    actual = headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if actual not in allowed:
        raise SmokeFailure(
            f"{path}: expected Content-Type in {sorted(allowed)!r}, got {actual!r}"
        )


def require_security_headers(path: str, headers: dict[str, str]) -> None:
    require_header(path, headers, "Content-Security-Policy", EXPECTED_CSP)
    require_header(path, headers, "Referrer-Policy", "no-referrer")
    require_header(path, headers, "X-Content-Type-Options", "nosniff")
    require_header(path, headers, "X-Nmr-Gui-Topology", "web")


def require_asset_compression(path: str, identity: bytes) -> None:
    for request_headers in (
        {"Accept-Encoding": "gzip"},
        {"Accept-Encoding": "gzip", "Via": "1.1 test-proxy"},
        {"Accept-Encoding": "gzip;q=0"},
    ):
        status, headers, body = fetch(path, request_headers)
        require_status(path, status)
        require_security_headers(path, headers)
        require_header(path, headers, "Cache-Control", "public, max-age=31536000, immutable")
        accepts_gzip = request_headers["Accept-Encoding"] == "gzip"
        if accepts_gzip:
            require_header(path, headers, "Content-Encoding", "gzip")
            if "accept-encoding" not in {value.strip().lower() for value in headers.get("vary", "").split(",")}:
                raise SmokeFailure(f"{path}: compressed asset did not vary by Accept-Encoding")
            if gzip.decompress(body) != identity:
                raise SmokeFailure(f"{path}: compressed response did not decode to the original asset")
            if len(body) >= len(identity):
                raise SmokeFailure(f"{path}: compression did not reduce the text asset's transfer size")
        elif "content-encoding" in headers or body != identity:
            raise SmokeFailure(f"{path}: gzip;q=0 did not return the original uncompressed asset")

        # Reusing the same immutable file must preserve each representation's
        # validator, including identity responses produced through gunzip.
        etag = headers.get("etag")
        if not etag:
            raise SmokeFailure(f"{path}: asset response did not include an ETag")
        status, conditional_headers, conditional_body = fetch(
            path, {**request_headers, "If-None-Match": etag}
        )
        if status != 304 or conditional_body:
            raise SmokeFailure(f"{path}: matching ETag expected an empty 304 response, got status {status}")
        require_security_headers(path, conditional_headers)
        require_header(path, conditional_headers, "Cache-Control", "public, max-age=31536000, immutable")


def main() -> int:
    index_status, index_headers, index_body = await_index()
    require_status("/", index_status)
    require_content_type("/", index_headers, {"text/html"})
    require_security_headers("/", index_headers)
    require_header("/", index_headers, "Cache-Control", "no-store")
    require_header("/", index_headers, "Link", WORKSPACE_CANONICAL)
    index_text = index_body.decode("utf-8", errors="strict")
    if '<div id="root">' not in index_text:
        raise SmokeFailure("/: missing application root")
    if 'src="/runtime-config.js"' not in index_text:
        raise SmokeFailure("/: missing runtime-config.js script")
    root_path = "/"
    root_status, root_headers, root_body = fetch(root_path)
    require_status(root_path, root_status)
    require_content_type(root_path, root_headers, {"text/html"})
    catalog_links = ApiCatalogLinks()
    catalog_links.feed(root_body.decode("utf-8", errors="strict"))
    if catalog_links.hrefs != ["/.well-known/api-catalog"]:
        raise SmokeFailure(f"{root_path}: expected one API catalog link, got {catalog_links.hrefs!r}")

    for path, target in (
        ("/index.html", "/"),
        ("/about/", "/about"),
        ("/about.html", "/about"),
        ("/about.html/", "/about"),
        ("/providers/", "/providers"),
        ("/providers.html", "/providers"),
        ("/providers.html/", "/providers"),
    ):
        requested = f"{path}?source=crawl-check"
        status, headers, _ = fetch(requested)
        if status != 308:
            raise SmokeFailure(f"{requested}: expected a permanent redirect, got {status}")
        require_header(requested, headers, "Location", f"{target}?source=crawl-check")
        require_security_headers(requested, headers)
        require_header(requested, headers, "Cache-Control", "no-store")

    workspace_paths = ("/?source=crawl-check", "/v1b", "/v1b/", "/v1b?source=crawl-check")
    for path in (*workspace_paths, "/v1a", "/v1a/",
                 "/v1b/jobs/job:smoke/analysis-results/analysis_result:sha256:" + "a" * 64):
        status, headers, body = fetch(path)
        require_status(path, status)
        require_security_headers(path, headers)
        if path in workspace_paths:
            require_header(path, headers, "Link", WORKSPACE_CANONICAL)
        elif "canonical" in headers.get("link", ""):
            raise SmokeFailure(f"{path}: unexpected canonical link {headers['link']!r}")
        if body != index_body:
            raise SmokeFailure(f"{path}: expected the application document")

    for path in ("/missing-page", "/about/missing", "/providers/missing",
                 "/src/missing.js", "/v1a/missing", "/v1b/missing", "/provider.html"):
        status, headers, _ = fetch(path)
        if status != 404:
            raise SmokeFailure(f"{path}: expected status 404, got {status}")
        if "canonical" in headers.get("link", ""):
            raise SmokeFailure(f"{path}: unexpected canonical link {headers['link']!r}")
        require_security_headers(path, headers)
        require_header(path, headers, "Cache-Control", "no-store")

    about_path = "/about"
    about_status, about_headers, about_body = fetch(about_path)
    require_status(about_path, about_status)
    require_content_type(about_path, about_headers, {"text/html"})
    require_security_headers(about_path, about_headers)
    require_header(about_path, about_headers, "Cache-Control", "no-store")
    about_text = about_body.decode("utf-8", errors="strict")
    if 'src="/runtime-config.js"' not in about_text:
        raise SmokeFailure(f"{about_path}: missing runtime-config.js script")

    missing_path = "/assets/missing.js"
    missing_status, missing_headers, _ = fetch(missing_path)
    if missing_status != 404:
        raise SmokeFailure(f"{missing_path}: expected status 404, got {missing_status}")
    require_security_headers(missing_path, missing_headers)
    require_header(
        missing_path,
        missing_headers,
        "Cache-Control",
        "public, max-age=31536000, immutable",
    )

    runtime_path = "/runtime-config.js"
    runtime_status, runtime_headers, runtime_body = fetch(runtime_path)
    require_status(runtime_path, runtime_status)
    require_content_type(
        runtime_path,
        runtime_headers,
        {"application/javascript", "text/javascript"},
    )
    require_security_headers(runtime_path, runtime_headers)
    require_header(runtime_path, runtime_headers, "Cache-Control", "no-store")
    expected_runtime_body = expected_runtime_config()
    if runtime_body != expected_runtime_body:
        raise SmokeFailure(f"{runtime_path}: runtime config body did not match")

    assets = {
        match.group("path"): match.group("extension")
        for match in ASSET_RE.finditer(index_text + about_text)
    }
    index_extensions = {match.group("extension") for match in ASSET_RE.finditer(index_text)}
    if "js" not in index_extensions:
        raise SmokeFailure("/: no hash-named JavaScript asset found")
    about_extensions = {match.group("extension") for match in ASSET_RE.finditer(about_text)}
    if not {"js", "css"}.issubset(about_extensions):
        raise SmokeFailure(f"{about_path}: missing bundled JavaScript or stylesheet")
    for asset_path, extension in assets.items():
        asset_status, asset_headers, asset_body = fetch(asset_path)
        require_status(asset_path, asset_status)
        require_content_type(
            asset_path,
            asset_headers,
            {"application/javascript", "text/javascript"}
            if extension == "js"
            else {"text/css"},
        )
        require_security_headers(asset_path, asset_headers)
        require_header(
            asset_path,
            asset_headers,
            "Cache-Control",
            "public, max-age=31536000, immutable",
        )
        if not asset_body:
            raise SmokeFailure(f"{asset_path}: asset body was empty")
        if len(asset_body) >= 1024:
            require_asset_compression(asset_path, asset_body)

    for path in ("/", "/about", "/runtime-config.js", "/runtime-config.json"):
        status, headers, _ = fetch(path, {"Accept-Encoding": "gzip"})
        require_status(path, status)
        require_security_headers(path, headers)
        require_header(path, headers, "Cache-Control", "no-store")
        if "content-encoding" in headers:
            raise SmokeFailure(f"{path}: compression escaped the public asset boundary")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SmokeFailure as error:
        raise SystemExit(f"live web smoke failed: {error}") from error
