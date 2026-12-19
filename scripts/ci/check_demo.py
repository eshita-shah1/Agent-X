"""Runs one whole session of an already open historical demo and checks that it ends with the known result.

    python scripts/ci/check_demo.py            (the demo must be open; standard library only)

Used by .github/workflows/macos-demo.yml. It controls the demo as a presenter would, through http://127.0.0.1:8090, and
compares every fill, the fees, the final balance and the loaded dataset's fingerprints. Exits non-zero on any difference.
"""

import json
import pathlib
import sys
import time
import urllib.request
from decimal import Decimal

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8090"
ROOT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else pathlib.Path(__file__).resolve().parents[2]
SPEED = 120
READY_TIMEOUT, RUN_TIMEOUT = 20 * 60, 40 * 60

# bar time (UTC) | share | side | quantity | price | fee
FILLS = """
2026-12-18T04:15 INFY BUY 180 1102.751051 235.69
2026-12-18T04:15 TCS BUY 79 2494.246500 233.99
2026-12-18T04:20 AXISBANK BUY 140 1423.711500 236.68
2026-12-18T04:45 AXISBANK SELL 140 1422.088648 221.88
2026-12-18T05:00 RELIANCE BUY 159 1249.724526 235.95
2026-12-18T05:15 LT BUY 46 4350.874546 237.64
2026-12-18T05:30 RELIANCE SELL 159 1259.669898 223.12
2026-12-18T05:40 SBIN BUY 183 1093.446475 237.60
2026-12-18T08:05 AXISBANK BUY 140 1417.308276 235.60
2026-12-18T09:10 AXISBANK SELL 140 1418.790250 206.06
2026-12-18T09:50 INFY SELL 180 1103.448000 221.39
2026-12-18T09:50 LT SELL 46 4338.829500 222.40
2026-12-18T09:50 SBIN SELL 183 1105.646851 225.23
2026-12-18T09:50 TCS SELL 79 2506.246250 220.74
""".split("\n")[1:-1]
EQUITY, REALIZED, FEES = Decimal("1001119.64899"), Decimal("4313.61899"), Decimal("3193.97")

token = None


def call(path: str, body: dict | None = None, post: bool = False):
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    data = json.dumps(body or {}).encode() if post else None
    with urllib.request.urlopen(urllib.request.Request(f"{URL}/api/v1{path}", data=data, headers=headers), timeout=60) as r:
        return json.load(r)


def wait_until_ready() -> dict:
    deadline = time.monotonic() + READY_TIMEOUT
    while time.monotonic() < deadline:
        try:
            return call("/demo/state")
        except OSError:
            time.sleep(2)
    sys.exit("the demo did not open in time")


def check(name: str, actual, expected) -> bool:
    print(f"{'ok      ' if actual == expected else 'DIFFERS '} {name}: {actual}" + ("" if actual == expected else f", expected {expected}"))
    return actual == expected


state = wait_until_ready()
print(f"{state['label']}, session {state['session_date']}: {state['status']}", flush=True)
if state["status"] != "READY":
    sys.exit("the demo must be freshly opened")
with urllib.request.urlopen(f"{URL}/simulation", timeout=30) as page:
    results = [check("the page is served", page.status == 200 and b"Historical Paper Trading Simulation" in page.read(), True)]

shipped = json.loads((ROOT / "backend/app/demo/dataset/manifest.json").read_text(encoding="utf-8"))
prepared = json.loads((ROOT / "data/demo/manifest.json").read_text(encoding="utf-8"))
results += [check(f"dataset {key}", prepared.get(key), value) for key, value in shipped.items()]

token = call("/demo/session", post=True)["access_token"]
call("/demo/speed", {"speed": SPEED}, post=True)
call("/demo/start", post=True)
started = time.monotonic()
while (state := call("/demo/state"))["status"] == "RUNNING":
    if time.monotonic() - started > RUN_TIMEOUT:
        sys.exit(f"the session did not finish in time (candle {state['ticks']} of {state['total_ticks']})")
    time.sleep(2)
print(f"session finished in {time.monotonic() - started:.0f} s", flush=True)

symbols = {q["instrument_id"]: q["symbol"] for q in call("/market/quotes")["quotes"]}
fills = sorted(
    f"{f['price_as_of'][:16]} {symbols[f['instrument_id']]} {f['side']} {f['quantity']} {Decimal(f['price']):.6f} {Decimal(f['fee']):.2f}"
    for f in call("/portfolio/fills?limit=1000"))
account = call("/portfolio/summary")
results += [
    check("status", (state["status"], state["ticks"], state["error"]), ("FINISHED", 75, None)),
    check("fills", fills, FILLS),
    check("open positions", len(account["holdings"]), 0),
    check("profit before fees", Decimal(account["realized_pnl"]), REALIZED),
    check("fees", Decimal(account["fees_paid"]), FEES),
    check("final balance", Decimal(account["equity"]), EQUITY),
]
if not all(results):
    sys.exit("the demo did NOT reproduce the known result")
print("the demo reproduced the known result exactly")
