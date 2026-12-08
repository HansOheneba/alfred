"""Runs a copy of the "Send to Alfred" shortcut on this Mac, before every new shared link.

    python3 shortcuts/check-send-to-alfred.py --import   # build, sign and open the check copy; click Add Shortcut
    python3 shortcuts/check-send-to-alfred.py            # run it

macOS checks a shortcut's actions the way iOS does, so a broken action ("Please choose a value
for each parameter") fails here before anyone's iPhone sees it. The check copy is built by
build-send-to-alfred.py with two changes only: it posts to a local recorder on 127.0.0.1, and a made-up
link is built in where the real one asks "Paste what Alfred copied" on import. The made-up key is kept in
~/.cache/alfred-shortcut-check.json between --import and the run. It is named "Send to Alfred Check"; the
real "Send to Alfred" is never run. Import a fresh copy after every change to the builder. Shortcuts can
keep the old copy beside the new one ("Replace" sometimes adds a second): pass --name with a new name, or an
identifier from `shortcuts list --show-identifiers`. A new copy's first run may wait on a Shortcuts
permission prompt on screen ("still running"); allow it once, then run the check again.

It runs, in order:
  a. Link to my account (input "alfred-link"): sends the link ping with the built-in key;
  b. a payment text: posts the masked text with the key, without the link header;
  c. an empty run: sends the empty ping;
  d. a one-time code: sends nothing.
The key is made up for the check and never printed.
"""

import argparse
import importlib.util
import json
import secrets
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
NAME = "Send to Alfred Check"
STATE = Path.home() / ".cache/alfred-shortcut-check.json"
CODE = "Your verification code is 482913. Do not share it. Balance GHS 40.00."
PAYMENT = "Payment made for GHS 25.00 to AKUA SAMPLE Current Balance: GHS 100.00 Available Balance: GHS 100.00. Reference: lunch. Transaction ID: 52100000001. Fee charged: GHS0.25 TAX charged: 0."

requests: list[dict] = []


class Recorder(BaseHTTPRequestHandler):
    def _record(self) -> None:
        length = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(length) if length else b""
        requests.append({"method": self.command, "path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"ok":true}')

    do_GET = do_POST = _record

    def log_message(self, *_args) -> None:
        pass


def builder():
    spec = importlib.util.spec_from_file_location("build_send_to_alfred", HERE / "build-send-to-alfred.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def import_copy(port: int, name: str) -> None:
    import plistlib

    work = Path(tempfile.mkdtemp(prefix="alfred-check-"))
    unsigned, signed = work / "check.unsigned.shortcut", work / f"{name}.shortcut"
    with open(unsigned, "wb") as handle:
        key = f"alf_{secrets.token_urlsafe(24)}"
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps({"key": key}))
        plistlib.dump(builder().build(f"http://127.0.0.1:{port}", link(key, secrets.token_hex(8))), handle, fmt=plistlib.FMT_XML)
    subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", str(unsigned), "--output", str(signed)], check=True)
    subprocess.run(["open", str(signed)], check=True)
    print(f'Shortcuts is open on "{name}". Click Add Shortcut (delete any older copy first), then run this again without --import.')


def run(name: str, payload: str | None, timeout: int) -> str:
    """Runs the check copy with the payload as a text file. Returns "done", "failed: …" or "still running"."""
    command = ["shortcuts", "run", name]
    if payload is not None:
        source = Path(tempfile.mkdtemp(prefix="alfred-check-")) / "input.txt"
        source.write_text(payload)
        command += ["--input-path", str(source)]
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return "still running"
    return "done" if result.returncode == 0 else f"failed: {(result.stderr or result.stdout).strip()}"


def link(key: str, account: str) -> str:
    return "alfred-link:" + json.dumps({"key": key, "account": account}, separators=(",", ":"))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--import", dest="import_", action="store_true", help="build, sign and open the check copy")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--name", default=NAME, help="the check copy's name or identifier (shortcuts list --show-identifiers), when there is more than one")
    args = parser.parse_args()
    if args.import_:
        import_copy(args.port, args.name)
        return 0
    listed = subprocess.run(["shortcuts", "list", "--show-identifiers"], capture_output=True, text=True, check=True).stdout.splitlines()
    if not any(line.startswith(f"{args.name} (") or line.endswith(f"({args.name})") for line in listed):
        print(f'"{args.name}" isn\'t in Shortcuts yet. Run with --import first.')
        return 2

    if not STATE.exists():
        print("No check key yet. Run with --import first.")
        return 2
    key = json.loads(STATE.read_text())["key"]
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Recorder)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    failures: list[str] = []

    def expect(label: str, ok: bool) -> None:
        print(f"{'ok  ' if ok else 'FAIL'} {label}")
        if not ok:
            failures.append(label)

    def posts() -> list[dict]:
        return [item for item in requests if item["method"] == "POST" and item["path"] == "/api/ingest/sms"]

    try:
        outcome = run(args.name, "alfred-link", 60)
        expect(f"a. Link to my account runs ({outcome})", outcome == "done")
        expect("a. sends the link ping with the built-in key", len(posts()) == 1 and posts()[0]["headers"].get("x-alfred-link") == "1"
               and posts()[0]["headers"].get("authorization") == f"Bearer {key}" and not posts()[0]["body"])

        requests.clear()
        outcome = run(args.name, PAYMENT, 60)
        sent = [json.loads(item["body"]) for item in posts() if item["body"]]
        expect(f"b. a payment text runs ({outcome})", outcome == "done")
        expect("b. posts the masked text with the key", len(sent) == 1 and "AKUA SAMPLE" in sent[0].get("text", "") and "52100000001" not in sent[0].get("text", "")
               and posts()[0]["headers"].get("authorization") == f"Bearer {key}" and "x-alfred-link" not in posts()[0]["headers"])

        requests.clear()
        outcome = run(args.name, None, 60)
        expect(f"c. an empty run sends the empty ping ({outcome})", outcome == "done" and len(posts()) == 1 and not posts()[0]["body"])

        requests.clear()
        outcome = run(args.name, CODE, 60)
        expect(f"d. a one-time code sends nothing ({outcome})", outcome == "done" and not posts())
    finally:
        server.shutdown()

    print("All good." if not failures else f"{len(failures)} failed.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
