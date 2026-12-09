#!/usr/bin/env python3
"""Export the dashboard payloads the client-rendered pages consume.

Stage 1 of the client-rendering migration: the pages will fetch these JSON files
from the Worker's static assets (`/data/*.json`) instead of asking the server to
render React on every request, which is what exceeds the Workers free plan's
10ms CPU budget.

The export runs against the local worker that already holds an export of the
production D1 (see scripts/Prerender-DashboardPages.sh), then writes the files
into web/dist/client/data so the next `wrangler deploy` publishes them as assets.

Usage: python3 scripts/export_client_data.py [--state DIR] [--out DIR]
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
PORT = int(os.environ.get("PRERENDER_PORT", "8787"))
CATEGORIES = ["pressure_washers", "sump_pumps", "pressure_washer_accessories", "garden_hoses"]


def request(path: str) -> str | None:
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=180)
    try:
        conn.request("GET", path, headers={"Accept": "application/json"})
        response = conn.getresponse()
        body = response.read().decode("utf-8", "replace")
        return body if response.status == 200 else None
    except Exception:
        return None
    finally:
        conn.close()


def start_server(state_dir: str) -> subprocess.Popen:
    log = open(os.path.join(state_dir, "..", "export.log"), "a", encoding="utf-8")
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
        if request("/api/health"):
            return process
        time.sleep(1)
    raise RuntimeError("local worker did not become ready")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", default=os.path.join(ROOT, ".local", "prerender", "state"))
    parser.add_argument("--out", default=os.path.join(WEB, "dist", "client", "data"))
    args = parser.parse_args()
    os.makedirs(args.out, exist_ok=True)

    process = start_server(args.state)
    written = 0
    try:
        overview = request("/api/public/overview")
        if not overview:
            print("overview export failed", file=sys.stderr)
            return 1
        json.loads(overview)  # validate
        with open(os.path.join(args.out, "overview.json"), "w", encoding="utf-8") as handle:
            handle.write(overview)
        written += 1

        for category in CATEGORIES:
            body = request(f"/api/public/rankings?category={category}")
            if not body:
                print(f"rankings export failed: {category}", file=sys.stderr)
                continue
            json.loads(body)
            with open(os.path.join(args.out, f"rankings-{category}.json"), "w", encoding="utf-8") as handle:
                handle.write(body)
            written += 1

        # Raw tables: the client-side store rebuilds the dashboard with the same
        # pure helpers the pages already use, so the payloads must match the
        # DashboardStore rows rather than the trimmed public API.
        for name, query in (
            ("snapshots", "SELECT market_date, observed_at, complete_category_count FROM snapshots"),
            ("category-days", "SELECT market_date, category_key, observation_count, complete, missing_ranks_json FROM category_days"),
            ("observations", "SELECT o.market_date, o.category_key, o.rank, o.asin, o.title, o.url, o.price, o.rating, o.reviews, d.has_discount, d.discounts_json FROM observations o LEFT JOIN observation_discounts d ON d.market_date = o.market_date AND d.category_key = o.category_key AND d.rank = o.rank"),
        ):
            result = subprocess.run(
                ["npx", "wrangler", "d1", "execute", "DB", "--local",
                 "--config", "dist/server/wrangler.json", "--persist-to", args.state,
                 "--json", "--command", query],
                cwd=WEB, capture_output=True, text=True,
            )
            if result.returncode != 0:
                print(f"{name} export failed", file=sys.stderr)
                continue
            try:
                payload = json.loads(result.stdout)
                rows = payload[0]["results"] if isinstance(payload, list) else payload["results"]
            except Exception as exc:  # noqa: BLE001
                print(f"{name} parse failed: {exc}", file=sys.stderr)
                continue
            with open(os.path.join(args.out, f"{name}.json"), "w", encoding="utf-8") as handle:
                json.dump(rows, handle, ensure_ascii=False)
            written += 1

        # The public API strips product metadata, but brand / product-type UI needs it.
        metadata = subprocess.run(
            ["npx", "wrangler", "d1", "execute", "DB", "--local",
             "--config", "dist/server/wrangler.json", "--persist-to", args.state,
             "--json", "--command", "SELECT asin, marketplace, product_type, normalized_brand, raw_brand FROM product_metadata"],
            cwd=WEB, capture_output=True, text=True,
        )
        if metadata.returncode == 0:
            try:
                payload = json.loads(metadata.stdout)
                rows = payload[0]["results"] if isinstance(payload, list) else payload["results"]
                with open(os.path.join(args.out, "product-metadata.json"), "w", encoding="utf-8") as handle:
                    json.dump(rows, handle, ensure_ascii=False)
                written += 1
            except Exception as exc:  # noqa: BLE001
                print(f"metadata export failed: {exc}", file=sys.stderr)
        else:
            print("metadata export command failed", file=sys.stderr)

        index = {
            "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "categories": CATEGORIES,
            "tables": ["snapshots", "category-days", "observations", "product-metadata"],
        }
        with open(os.path.join(args.out, "index.json"), "w", encoding="utf-8") as handle:
            json.dump(index, handle)
        written += 1
    finally:
        process.terminate()
    print(f"exported {written} payloads to {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
