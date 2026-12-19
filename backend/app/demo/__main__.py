"""python -m app.demo [run | prepare | stop | export]   (or Start-AgentX-Demo.cmd / start-agentx-demo.sh in the root)

run      open the simulation at 09:15 on the replayed day, always from a fresh copy; prepares it first if needed
prepare  rebuild the simulation's database, from the bundled dataset, and its UI
         (--from-archive: maintainers only; reads the development archive once, read-only, instead)
stop     shut down the simulation's database server, if a closed window left it running
export   maintainers only: rewrite the bundled dataset from the prepared database
"""

from __future__ import annotations

import argparse
import json
import signal
import sys
import threading
import time
import urllib.request
import webbrowser

from app.demo import LABEL, SESSION
from app.demo.cluster import HOST, RUN_DB, TEMPLATE_DB, DemoError, demo_settings, recreate, start, stop

WEB_PORT = 8090
URL = f"http://localhost:{WEB_PORT}/simulation"


def _keep_awake(on: bool) -> None:
    if sys.platform == "win32":
        import ctypes

        # ES_CONTINUOUS [| ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED]: only while this process runs
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000003 if on else 0x80000000)


def _already_open() -> bool:
    try:
        with urllib.request.urlopen(f"http://{HOST}:{WEB_PORT}/api/v1/demo/state", timeout=2) as r:
            return json.load(r).get("label") == LABEL
    except (OSError, ValueError):
        return False


def _open_when_ready() -> None:
    for _ in range(120):
        if _already_open():
            print(f"\n  {LABEL} is ready: {URL}\n  Keep this window open. Press Ctrl+C here to close it.\n", flush=True)
            webbrowser.open(URL)
            return
        time.sleep(0.5)


def run(open_browser: bool) -> None:
    import uvicorn

    from app.demo.prepare import UI_DIR, prepare, ready_manifest
    from app.demo.replay import Replay
    from app.demo.server import create_demo_app

    if _already_open():
        print(f"The simulation is already open: {URL}")
        webbrowser.open(URL)
        return
    if ready_manifest() is None:
        print("First run: copying candles and building the UI. This takes a few minutes...", flush=True)
        prepare()
    print(f"{LABEL}\nReplaying {SESSION:%A, %d %B %Y}. Starting...", flush=True)
    if hasattr(signal, "SIGBREAK"):  # Ctrl+Break: by default it would end the process without the clean-up below
        signal.signal(signal.SIGBREAK, signal.default_int_handler)
    start()
    replay = None
    try:
        recreate(RUN_DB, template=TEMPLATE_DB)
        settings = demo_settings()
        replay = Replay(settings)
        app = create_demo_app(settings, replay, UI_DIR)
        replay.launch()
        _keep_awake(True)
        if open_browser:
            threading.Thread(target=_open_when_ready, daemon=True).start()
        uvicorn.run(app, host=HOST, port=WEB_PORT, log_level="warning", access_log=False, timeout_graceful_shutdown=3)
    finally:
        _keep_awake(False)
        if replay is not None:
            replay.close()
        stop()


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.demo", description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("command", nargs="?", default="run", choices=["run", "prepare", "stop", "export"])
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--from-archive", action="store_true")
    args = parser.parse_args()
    try:
        if args.command == "run":
            run(not args.no_browser)
        elif args.command == "stop":
            stop()
            print("The simulation's database server is stopped.")
        else:
            from app.demo.prepare import export_dataset, prepare

            if _already_open():
                raise DemoError("close the running simulation first")
            try:
                print(json.dumps(export_dataset() if args.command == "export" else prepare(args.from_archive), indent=2))
            finally:
                stop()
    except KeyboardInterrupt:
        pass
    except DemoError as exc:
        print(f"\nThe simulation could not start: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
