#!/usr/bin/env python3
"""Pre-render dashboard documents and RSC payloads against a local worker.

Runs `wrangler dev --local` against the exported D1 state, walks the page graph
(route x category x segment, the links found in the rendered pages, and the
query variants that buttons push), captures both the HTML document and the RSC
flight payload for every URL, and writes a manifest for upload_pregen.py.

The local worker is restarted every batch because long runs exhaust its heap.

Usage: python3 scripts/prerender_capture.py [--state DIR] [--pages DIR]
"""

from __future__ import annotations

import argparse
import http.client
import itertools
import json
import os
import re
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
ROUTES = ["/", "/market", "/products", "/brands", "/rankings", "/reports", "/analysis", "/insights"]
CATEGORIES = ["pressure_washers", "sump_pumps", "pressure_washer_accessories", "garden_hoses"]
SEGMENTS = ["machines", "all"]
VARIANTS = [
    {"analysis_mode": "compare"},
    {"analysis_mode": "range", "window": "7"},
    {"analysis_mode": "range", "window": "30"},
    {"view": "movers"},
    {"view": "entrants"},
    {"signal_level": "high"},
    {"signal_level": "watch"},
]
PORT = int(os.environ.get("PRERENDER_PORT", "8787"))
BASE = f"http://127.0.0.1:{PORT}"
BATCH = int(os.environ.get("PRERENDER_BATCH", "220"))


def slug(target: str, prefix: str) -> str:
    # Hash the target: long query strings (deep product links) exceed the
    # filesystem's 255-byte filename limit.
    import hashlib
    digest = hashlib.sha1(target.encode("utf-8")).hexdigest()[:20]
    return f"{prefix}_{digest}"


def start_server(state_dir: str) -> subprocess.Popen:
    log = open(os.path.join(state_dir, "..", "dev.log"), "a", encoding="utf-8")
    process = subprocess.Popen(
        [
            "npx", "wrangler", "dev",
            "--config", "dist/server/wrangler.json",
            "--local", "--persist-to", state_dir,
            "--ip", "127.0.0.1", "--port", str(PORT),
        ],
        cwd=WEB,
        stdout=log,
        stderr=subprocess.STDOUT,
    )
    for _ in range(120):
        try:
            conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=2)
            conn.request("GET", "/api/health")
            response = conn.getresponse()
            response.read()
            conn.close()
            if response.status < 500:
                return process
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError("local worker did not become ready")


def fetch(path: str, rsc: bool) -> str | None:
    """Fetch a document or RSC payload, following vinext's 307 normalisation."""
    current = path
    for _ in range(4):
        conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=120)
        headers = {"Accept": "text/x-component", "RSC": "1"} if rsc else {"Accept": "text/html"}
        try:
            conn.request("GET", current, headers=headers)
            response = conn.getresponse()
            body = response.read().decode("utf-8", "replace")
            if response.status in (301, 302, 303, 307, 308):
                location = response.getheader("location") or ""
                if not location:
                    return None
                current = location
                continue
            if response.status != 200:
                return None
            return body
        except Exception:
            return None
        finally:
            conn.close()
    return None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", default=os.path.join(ROOT, ".local", "prerender", "state"))
    parser.add_argument("--pages", default=os.path.join(ROOT, ".local", "prerender", "pages"))
    args = parser.parse_args()
    os.makedirs(args.pages, exist_ok=True)

    doc_manifest_path = os.path.join(args.pages, "manifest.json")
    rsc_manifest_path = os.path.join(args.pages, "rsc-manifest.json")
    docs = json.load(open(doc_manifest_path)) if os.path.exists(doc_manifest_path) else []
    rscs = json.load(open(rsc_manifest_path)) if os.path.exists(rsc_manifest_path) else []
    have_doc = {item["key"][len("page:"):] for item in docs}
    have_rsc = {item["key"][len("rsc:"):] for item in rscs}

    targets: list[str] = list(ROUTES)
    for route, category, segment in itertools.product(ROUTES, CATEGORIES, SEGMENTS):
        targets.append(f"{route}?category={category}&segment={segment}")

    pending_docs = [t for t in targets if t not in have_doc]
    pending_rsc = [t for t in targets if t not in have_rsc]

    process = None
    try:
        process = start_server(args.state)
        processed = 0
        while pending_docs or pending_rsc:
            restart = False
            for target in list(pending_docs):
                body = fetch(target, rsc=False)
                if body:
                    path = os.path.join(args.pages, slug(target, "doc") + ".html")
                    open(path, "w", encoding="utf-8").write(body)
                    docs.append({"key": "page:" + target, "file": path})
                    have_doc.add(target)
                    # harvest links from the rendered document
                    for href in re.findall(r'href="(/[^"#]*)"', body):
                        if href.startswith("/_next") or href.startswith("/api"):
                            continue
                        if href not in have_doc and href not in pending_docs:
                            pending_docs.append(href)
                        if href not in have_rsc and href not in pending_rsc:
                            pending_rsc.append(href)
                        base_route, _, query = href.partition("?")
                        params = dict(pair.split("=", 1) for pair in query.split("&") if "=" in pair)
                        for variant in VARIANTS:
                            merged = {**params, **variant}
                            query_string = "&".join(f"{k}={v}" for k, v in merged.items())
                            candidate = base_route + ("?" + query_string if query_string else "")
                            if candidate not in have_rsc and candidate not in pending_rsc:
                                pending_rsc.append(candidate)
                pending_docs.remove(target)
                processed += 1
                if processed % 25 == 0:
                    json.dump(docs, open(doc_manifest_path, "w", encoding="utf-8"))
                    json.dump(rscs, open(rsc_manifest_path, "w", encoding="utf-8"))
                    print(f"docs={len(docs)} rsc={len(rscs)} pending_docs={len(pending_docs)} pending_rsc={len(pending_rsc)}", flush=True)
                if processed % BATCH == 0:
                    restart = True
                    break
            if restart:
                process.terminate()
                process.wait(timeout=30)
                process = start_server(args.state)
                continue
            for target in list(pending_rsc):
                body = fetch(target, rsc=True)
                if body:
                    path = os.path.join(args.pages, slug(target, "rsc") + ".txt")
                    open(path, "w", encoding="utf-8").write(body)
                    rscs.append({"key": "rsc:" + target, "file": path})
                    have_rsc.add(target)
                pending_rsc.remove(target)
                processed += 1
                if processed % 25 == 0:
                    json.dump(docs, open(doc_manifest_path, "w", encoding="utf-8"))
                    json.dump(rscs, open(rsc_manifest_path, "w", encoding="utf-8"))
                    print(f"docs={len(docs)} rsc={len(rscs)} pending_rsc={len(pending_rsc)}", flush=True)
                if processed % BATCH == 0:
                    restart = True
                    break
            if restart:
                process.terminate()
                process.wait(timeout=30)
                process = start_server(args.state)
        json.dump(docs, open(doc_manifest_path, "w", encoding="utf-8"))
        json.dump(rscs, open(rsc_manifest_path, "w", encoding="utf-8"))
        print(f"captured docs={len(docs)} rsc={len(rscs)}", flush=True)
        return 0
    finally:
        if process and process.poll() is None:
            process.terminate()


if __name__ == "__main__":
    raise SystemExit(main())
