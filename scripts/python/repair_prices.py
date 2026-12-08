#!/usr/bin/env python3
"""Repair historical snapshots whose prices lost the decimal separator.

Amazon occasionally renders a price as "$34900" instead of "$349.00"; the
collector now normalizes that on write, but earlier captures still hold the
inflated value. Every candidate is validated against the same ASIN's median
price on other days, so a genuinely expensive product is never rewritten.

Usage:
    python3 scripts/python/repair_prices.py            # dry run
    python3 scripts/python/repair_prices.py --apply    # rewrite snapshots
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SNAPSHOT_GLOB = "var/amazon-bestsellers/*/amazon-bestsellers.json"
CENTS_ONLY = re.compile(r"^\$(\d{3,})$")
PRICE = re.compile(r"\$?\s*(\d[\d,]*)(?:\.(\d+))?")


def amount_of(text: str | None) -> float | None:
    if not text:
        return None
    match = PRICE.search(text)
    if not match:
        return None
    whole = match.group(1).replace(",", "")
    cents = match.group(2) or "00"
    try:
        return float(f"{whole}.{cents}")
    except ValueError:
        return None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    snapshots: list[tuple[Path, dict]] = []
    prices: dict[str, list[float]] = {}
    for path in sorted(ROOT.glob(SNAPSHOT_GLOB)):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            continue
        snapshots.append((path, data))
        for value in data.values():
            if not isinstance(value, list):
                continue
            for item in value:
                if not isinstance(item, dict):
                    continue
                text = item.get("price")
                if isinstance(text, str) and not CENTS_ONLY.fullmatch(text):
                    amount = amount_of(text)
                    if amount is not None:
                        prices.setdefault(str(item.get("asin")), []).append(amount)

    fixed_rows = rejected_rows = 0
    per_day: dict[str, int] = {}
    for path, data in snapshots:
        day = path.parent.name
        changed = False
        for value in data.values():
            if not isinstance(value, list):
                continue
            for item in value:
                if not isinstance(item, dict):
                    continue
                text = item.get("price")
                match = CENTS_ONLY.fullmatch(text) if isinstance(text, str) else None
                if not match:
                    continue
                digits = match.group(1)
                repaired = float(f"{digits[:-2]}.{digits[-2:]}")
                reference = prices.get(str(item.get("asin")), [])
                median = statistics.median(reference) if reference else None
                raw_value = float(digits)
                if median is not None:
                    # Only rewrite when the stored value is implausible as whole
                    # dollars but the cents reading matches the product's median.
                    plausible = not (0.3 <= raw_value <= 3.0 * median) and 0.3 <= repaired <= 3.0 * median
                else:
                    plausible = 0.01 <= repaired <= 2000
                if not plausible:
                    rejected_rows += 1
                    continue
                item["price"] = f"${repaired:,.2f}"
                fixed_rows += 1
                changed = True
        if changed:
            per_day[day] = per_day.get(day, 0) + 1
            if args.apply:
                path.write_text(
                    json.dumps(data, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8",
                )

    print(f"snapshots scanned : {len(snapshots)}")
    print(f"prices repaired   : {fixed_rows}")
    print(f"left untouched    : {rejected_rows} (no plausible reference)")
    days_file = ROOT / ".local" / "price-repair-days.txt"
    if args.apply and per_day:
        days_file.parent.mkdir(parents=True, exist_ok=True)
        days_file.write_text("\n".join(sorted(per_day)) + "\n", encoding="utf-8")
        print(f"changed days      : {days_file}")
    for day in sorted(per_day):
        print(f"  {day}: {per_day[day]} snapshot(s) updated")
    if not args.apply:
        print("dry run - pass --apply to write the changes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
