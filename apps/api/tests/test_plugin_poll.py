"""A status poll that times out or errors keeps the run alive and retries."""

import asyncio
import json
import threading
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import pytest

from app.config import get_settings
from app.plugins import runner


@pytest.fixture(autouse=True)
def _allow_local_stand_in(monkeypatch):
    """The stand-in listens on 127.0.0.1. CI refuses private plug-in URLs unless this is on."""
    monkeypatch.setattr(get_settings(), "plugin_allow_private_urls", True)


class _DB:
    def __init__(self, row):
        self.row = row

    async def get(self, model, ident):
        return self.row

    async def commit(self):
        return None


def _serve(handler) -> tuple[ThreadingHTTPServer, str]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address
    return server, f"http://{host}:{port}"


def _row():
    return SimpleNamespace(
        id="run_poll",
        state="running",
        phase="preparing",
        progress=0.2,
        message="Working",
        job_id="job_1",
        phases_json=[],
        started_at=None,
        updated_at=None,
        claimed_at=None,
        finished_at=None,
        error_json=None,
    )


async def _drive(base_url: str, row, *, stop_when) -> None:
    db = _DB(row)
    previous_connection = runner._connection
    previous_secret = runner._secret

    async def connection(db, row):
        return SimpleNamespace(base_url=base_url)

    runner._connection = connection
    runner._secret = lambda connection: "secret"

    async def watch():
        while not stop_when(row):
            await asyncio.sleep(0.05)
        row.state = "cancelled"

    try:
        await asyncio.gather(runner._poll(db, row), watch())
    finally:
        runner._connection = previous_connection
        runner._secret = previous_secret


def test_backoff_doubles_then_caps():
    assert runner._backoff_s(0) == 2
    assert runner._backoff_s(1) == 4
    assert runner._backoff_s(2) == 8
    assert runner._backoff_s(3) == 16
    assert runner._backoff_s(4) == 30
    assert runner._backoff_s(20) == 30


def test_a_thirty_second_stall_retries_and_the_run_stays_open():
    class Handler(BaseHTTPRequestHandler):
        calls = 0

        def do_GET(self):
            n = Handler.calls
            Handler.calls += 1
            if n == 0:
                # One status call stalls. The client times out at 5s and retries.
                import time

                time.sleep(30)
            body = json.dumps(
                {"state": "running", "phase": "preparing", "progress": 0.4, "message": "Working"}
            ).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt, *args):
            return

    server, base = _serve(Handler)
    row = _row()
    seen: list[str] = []
    original = runner._UNREACHABLE_AFTER
    try:
        assert original == timedelta(minutes=2)

        async def go():
            def stop(current) -> bool:
                if current.message == runner._RETRY_MESSAGE:
                    seen.append(current.phase or "")
                return current.message == "Working" and runner._RETRY_MESSAGE in [
                    item.get("message") for item in current.phases_json
                ]

            await _drive(base, row, stop_when=stop)

        asyncio.run(go())
    finally:
        runner._UNREACHABLE_AFTER = original
        server.shutdown()
    assert row.state == "cancelled"
    assert row.error_json is None
    assert "unreachable" not in seen
    messages = [item.get("message") for item in row.phases_json]
    assert runner._RETRY_MESSAGE in messages
    assert messages.index(runner._RETRY_MESSAGE) < messages.index("Working")


def test_errors_mark_unreachable_after_the_limit_and_a_later_answer_resumes():
    class Handler(BaseHTTPRequestHandler):
        calls = 0

        def do_GET(self):
            n = Handler.calls
            Handler.calls += 1
            if n == 0:
                body = json.dumps({"code": "INTERNAL", "message": "busy"}).encode()
                self.send_response(500)
            else:
                body = json.dumps(
                    {"state": "running", "phase": "attributes", "progress": 0.5, "message": "Measuring"}
                ).encode()
                self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt, *args):
            return

    server, base = _serve(Handler)
    row = _row()
    original = runner._UNREACHABLE_AFTER
    runner._UNREACHABLE_AFTER = timedelta(0)
    try:

        async def go():
            await _drive(
                base,
                row,
                stop_when=lambda current: current.phase == "attributes" and current.message == "Measuring",
            )

        asyncio.run(go())
    finally:
        runner._UNREACHABLE_AFTER = original
        server.shutdown()
    phases = [(item.get("phase"), item.get("message")) for item in row.phases_json]
    assert ("unreachable", runner._RETRY_MESSAGE) in phases
    assert phases.index(("unreachable", runner._RETRY_MESSAGE)) < phases.index(("attributes", "Measuring"))
