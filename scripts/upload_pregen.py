#!/usr/bin/env python3
"""Upload the pre-rendered pages and RSC payloads from .local/prerender/pages.

Reads manifest.json / rsc-manifest.json produced by
scripts/Prerender-DashboardPages.sh and pushes everything to the PREGEN KV
namespace with `wrangler kv bulk put` (fast, one call per batch).

Usage: python3 scripts/upload_pregen.py [--pages DIR]
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")


def read_env(path: str) -> dict[str, str]:
    values: dict[str, str] = {}
    if not os.path.exists(path):
        return values
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip()
    return values


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pages", default=os.path.join(ROOT, ".local", "prerender", "pages"))
    parser.add_argument("--batch", type=int, default=120)
    args = parser.parse_args()

    env = read_env(os.path.join(ROOT, ".local", "cloudflare-deploy.env"))
    namespace = env.get("CF_KV_ID", "")
    if not namespace:
        print("CF_KV_ID missing from .local/cloudflare-deploy.env", file=sys.stderr)
        return 1

    entries: list[dict[str, str]] = []
    for manifest_name in ("manifest.json", "rsc-manifest.json"):
        path = os.path.join(args.pages, manifest_name)
        if not os.path.exists(path):
            continue
        for item in json.load(open(path, encoding="utf-8")):
            file_path = item["file"]
            if not os.path.exists(file_path):
                continue
            with open(file_path, encoding="utf-8") as handle:
                entries.append({"key": item["key"], "value": handle.read()})

    if not entries:
        print("nothing to upload", file=sys.stderr)
        return 1

    uploaded = 0
    for start in range(0, len(entries), args.batch):
        chunk = entries[start : start + args.batch]
        payload = json.dumps(chunk)
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as handle:
            handle.write(payload)
            temp_path = handle.name
        try:
            subprocess.run(
                ["npx", "wrangler", "kv", "bulk", "put", temp_path, "--namespace-id", namespace, "--remote"],
                cwd=WEB,
                check=True,
                stdout=subprocess.DEVNULL,
            )
            uploaded += len(chunk)
            print(f"uploaded {uploaded}/{len(entries)}", flush=True)
        finally:
            os.unlink(temp_path)
    print(f"done: {uploaded} KV entries")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
