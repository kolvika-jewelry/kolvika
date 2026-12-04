#!/usr/bin/env python3
"""Compare existing lead contents against a server-side SQLite backup, read-only."""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3
import sys


def verify(backup: Path, current: Path) -> tuple[int, int]:
    # The backup is a closed SQLite backup() snapshot, never the live WAL database.
    with closing(sqlite3.connect(backup.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)) as before, \
            closing(sqlite3.connect(current.resolve().as_uri() + "?mode=ro", uri=True)) as after:
        # Keep a consistent read snapshot while the delivery worker updates statuses.
        after.execute("BEGIN")
        checked = 0
        for request_id, received_at, payload_json, payload_hash in before.execute(
                "SELECT request_id, received_at, payload_json, payload_hash FROM leads"):
            row = after.execute(
                "SELECT received_at, payload_json, payload_hash FROM leads WHERE request_id = ?",
                (request_id,),
            ).fetchone()
            if row != (received_at, payload_json, payload_hash):
                # Do not put request IDs, contacts, payloads or secrets in output.
                raise ValueError("Existing lead missing or changed; stop rollout and investigate locally")
            checked += 1
        total = after.execute("SELECT COUNT(*) FROM leads").fetchone()[0]
        return checked, total


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path)
    parser.add_argument("current", type=Path)
    args = parser.parse_args()
    try:
        checked, total = verify(args.backup, args.current)
    except (sqlite3.Error, ValueError):
        print("Lead preservation check failed. Inspect the database locally; do not publish its contents.", file=sys.stderr)
        return 1
    print(f"Preserved existing leads: {checked}; current total: {total}. Read-only verification.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
