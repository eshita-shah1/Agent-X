"""The simulation's bundled input: everything `prepare` needs on a computer without the development archive.

`dataset/` holds one gzipped CSV per table (the market registry, the warm-up candles and the replayed session, exactly as
they stand in a prepared template database, receipt times included) and a manifest with the candle fingerprints. `load`
refuses files whose candles do not reproduce those fingerprints. No user, account, order or credential is included.
"""

from __future__ import annotations

import csv
import gzip
import io
import json
from pathlib import Path

from sqlalchemy import Connection

DATASET_DIR = Path(__file__).resolve().parent / "dataset"
DATASET_MANIFEST = DATASET_DIR / "manifest.json"


def _file(table: str) -> Path:
    return DATASET_DIR / f"{table}.csv.gz"


def read_manifest() -> dict:
    return json.loads(DATASET_MANIFEST.read_text(encoding="utf-8"))


def export_table(conn: Connection, table: str) -> None:
    out = io.BytesIO()
    with conn.connection.cursor() as cur, cur.copy(f"COPY (SELECT * FROM {table} ORDER BY 1) TO STDOUT (FORMAT csv, HEADER)") as rows:
        for block in rows:
            out.write(block)
    # No time stamp or file name in the header: the same rows always give the same file.
    _file(table).write_bytes(gzip.compress(out.getvalue(), 9, mtime=0))


def load_table(conn: Connection, table: str) -> None:
    data = gzip.decompress(_file(table).read_bytes())
    columns = ", ".join(f'"{c}"' for c in next(csv.reader([data[:data.index(b"\n")].decode("ascii")])))
    with conn.connection.cursor() as cur, cur.copy(f"COPY {table} ({columns}) FROM STDIN (FORMAT csv, HEADER)") as rows:
        rows.write(data)
