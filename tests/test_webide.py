import hashlib
import os
import sys
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path
from threading import Thread
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import webide

sys.path.pop(0)

SESSION = "a" * 64
CODE = hashlib.sha256(SESSION.encode()).hexdigest()[:24]
HEADERS = {
    "Host": webide.HOST,
    "Origin": "https://" + webide.HOST,
    "X-Studio-Session": SESSION,
    "X-OpenLive": "studio",
    "Content-Type": "application/json",
}


@pytest.fixture
def preview(tmp_path, monkeypatch):
    monkeypatch.setattr(webide, "PAIR", tmp_path / "approved")
    monkeypatch.setattr(webide, "ROOT", tmp_path)
    with webide.ThreadingHTTPServer(("127.0.0.1", 0), webide.Preview) as srv:
        srv.studio = b"mock studio"
        Thread(target=srv.serve_forever, daemon=True).start()

        def request(method, path, headers=HEADERS, body=None):
            with closing(HTTPConnection(*srv.server_address, timeout=3)) as conn:
                conn.request(method, path, body, headers)
                result = conn.getresponse()
                return result.status, result.read()

        try:
            yield request
        finally:
            srv.shutdown()


def test_pairing_only_unlocks_one_tab_until_expiry(preview):
    assert preview("GET", "/")[0] == 200
    assert preview("GET", "/studio")[0] == 403
    assert preview("GET", "/api/brain")[0] == 403
    assert preview("POST", "/api/decide", body=b"{}")[0] == 403
    webide.approve(CODE)
    assert preview("GET", "/studio") == (200, b"mock studio")
    assert preview("GET", "/studio", {"Host": webide.HOST})[0] == 403
    webide.approve("f" * 24)
    assert preview("GET", "/studio")[0] == 403
    webide.approve(CODE)
    os.utime(webide.PAIR, (1, 1))
    assert preview("GET", "/studio")[0] == 403


def test_denied_routes_and_headers(preview):
    webide.approve(CODE)
    with patch.object(webide, "HTTPConnection") as upstream:
        assert preview("GET", "/worker.py")[0] == 404
        assert preview("POST", "/api/next", body=b"{}")[0] == 403
        for name in HEADERS:
            assert preview("POST", "/api/decide", {**HEADERS, name: "bad"}, b"{}")[0] == 403
        assert preview("POST", "/api/decide", body=b"x" * 65537)[0] == 413
        upstream.assert_not_called()


def test_forward_only_selected_headers(preview):
    webide.approve(CODE)
    with patch.object(webide, "HTTPConnection") as upstream:
        conn = upstream.return_value
        result = conn.getresponse.return_value
        result.status = 200
        result.read.return_value = b"{}"
        headers = {**HEADERS, "Cookie": "private", "Authorization": "private"}
        assert preview("POST", "/api/decide", headers, b"{}") == (200, b"{}")
        method, path, body, sent = conn.request.call_args.args
        assert (method, path, body) == ("POST", "/api/decide", b"{}")
        assert sent == {
            "Origin": "http://127.0.0.1:8111",
            "X-OpenLive": "studio",
            "Content-Type": "application/json",
        }
        conn.request.side_effect = TimeoutError
        assert preview("GET", "/api/brain")[0] == 504
        conn.request.side_effect = ConnectionError
        assert preview("GET", "/api/brain")[0] == 503


def test_offline_preview_and_unauthorized_endpoints(preview):
    anonymous = {"Host": webide.HOST}
    assert preview("GET", "/", anonymous) == (200, b"mock studio")
    assert preview("GET", "/", {"Host": "other"})[0] == 403
    with patch.object(webide, "HTTPConnection") as upstream:
        for route in ("decide", "research", "open"):
            assert preview("POST", "/api/" + route, body=b"{}")[0] == 403
        upstream.assert_not_called()


def test_open_once_refresh_and_revocation(preview):
    import json

    ticket = webide.issue()
    headers = {**HEADERS, "X-Studio-Launch": ticket}
    for name in ("Host", "Origin", "X-OpenLive", "Content-Type"):
        assert preview("POST", "/api/open", {**headers, name: "bad"}, b"{}")[0] == 403
    assert preview("POST", "/api/open", headers, b"bad")[0] == 400
    status, body = preview("POST", "/api/open", headers, b"{}")
    assert status == 200
    assert preview("POST", "/api/open", headers, b"{}")[0] == 403
    session = json.loads(body)["session"]
    assert session != ticket
    assert session not in (webide.ROOT / "debug").read_text()
    auth = {**HEADERS, "X-Studio-Session": session}
    assert preview("GET", "/studio", auth)[0] == 200
    assert preview("GET", "/studio", auth)[0] == 200
    webide.approve(CODE)
    pending = webide.issue()
    webide.revoke()
    assert not webide.authorized(SESSION)
    assert not webide.redeem(pending)
    for route in ("decide", "research"):
        assert preview("POST", "/api/" + route, auth, b"{}")[0] == 403


def test_ticket_and_session_expiry(preview):
    ticket = webide.issue()
    os.utime(webide.ROOT / "ticket", (1, 1))
    assert not webide.redeem(ticket)
    old = webide.redeem(webide.issue())
    token = webide.redeem(webide.issue())
    assert not webide.authorized(old)
    assert webide.authorized(token)
    os.utime(webide.ROOT / "debug", (1, 1))
    assert not webide.authorized(token)


def test_launch_uses_configured_ide_browser(preview, monkeypatch, capsys):
    (webide.ROOT / "url").write_text("https://" + webide.HOST + "/aicode/dev/p/8112/")
    monkeypatch.setenv("BROWSER", sys.executable)
    monkeypatch.setenv("VSCODE_IPC_HOOK_CLI", "mock")
    with (
        patch.object(sys.stdout, "isatty", return_value=True),
        patch.object(webide.subprocess, "run") as browser,
    ):
        browser.return_value.returncode = 0
        webide.launch()
        link = browser.call_args.args[0][1]
        assert "#launch=" in link and "#launch=" not in capsys.readouterr().out
        assert webide.redeem(link.split("#launch=")[1])


def test_standalone_and_webide_integration(tmp_path, monkeypatch):
    import runpy

    scripts = Path(__file__).resolve().parents[1] / "scripts"
    standalone = runpy.run_path(str(scripts / "export_studio.py"))["standalone"]
    page = standalone()
    assert 'data-program="coffee"' not in page
    assert standalone(coffee=True) == page.replace("<body>", '<body data-program="coffee">')
    assert "class ProgramHost" in page and "function installProgramEditor" in page
    assert "<script src=" not in page and "data:image/svg+xml;base64," in page
    assert "X-Studio-Session" not in page
    (tmp_path / "studio.html").write_text(page)
    (tmp_path / "debug.js").write_bytes((scripts / "debug.js").read_bytes())
    monkeypatch.setattr(webide, "ROOT", tmp_path)
    preview = webide.studio_html()
    assert "openlive-next" in preview and "X-Studio-Session" in preview
    assert "refreshBrain()\nsetInterval(refreshBrain, 15000)" not in preview


def test_ticket_pair_and_session_exact_lifetimes(tmp_path, monkeypatch):
    monkeypatch.setattr(webide, "PAIR", tmp_path / "approved")
    monkeypatch.setattr(webide, "ROOT", tmp_path)
    now = 1_900_000_000
    with patch.object(webide.time, "time", return_value=now):
        ticket = webide.issue()
        os.utime(tmp_path / "ticket", (now - 120,) * 2)
        assert not webide.redeem(ticket)
        ticket = webide.issue()
        os.utime(tmp_path / "ticket", (now - 119,) * 2)
        session = webide.redeem(ticket)
        assert session and not webide.redeem(ticket)
        webide.approve(CODE)
        for file, token, limit in (
            (webide.PAIR, SESSION, 2 * 3600),
            (tmp_path / "debug", session, 8 * 3600),
        ):
            os.utime(file, (now - limit + 1,) * 2)
            assert webide.authorized(token)
            os.utime(file, (now - limit,) * 2)
            assert not webide.authorized(token)
