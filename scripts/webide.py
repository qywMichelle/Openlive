#!/usr/bin/env python3
"""Launch a WebIDE tab with a single trusted loopback Studio. No model credentials here."""

import fcntl
import hashlib
import hmac
import json
import os
import re
import secrets
import subprocess
import sys
import time
from contextlib import contextmanager
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
HOST = "rai.devops.xiaohongshu.com"
PAIR = ROOT / "approved"
TTL = 7200
UPSTREAM = ("127.0.0.1", 8111)


@contextmanager
def locked():
    with (ROOT / "debug.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def valid(file, code, ttl):
    try:
        with file.open() as f:
            age = time.time() - os.fstat(f.fileno()).st_mtime
            return 0 <= age < ttl and hmac.compare_digest(f.read(), code)
    except FileNotFoundError:
        return False


def issue():
    ticket = secrets.token_hex(32)
    with locked():
        (ROOT / "ticket").write_text(digest(ticket))
    return ticket


def redeem(ticket):
    if not re.fullmatch("[a-f0-9]{64}", ticket):
        return None
    with locked():
        file = ROOT / "ticket"
        if not valid(file, digest(ticket), 120):
            return None
        file.unlink()
        session = secrets.token_hex(32)
        (ROOT / "debug").write_text(digest(session))
        return session


def revoke():
    with locked():
        for name in ("ticket", "debug", "approved"):
            (ROOT / name).unlink(missing_ok=True)


def launch(link_only=False):
    if not sys.stdout.isatty():
        raise SystemExit("请在 WebIDE 交互终端运行 openlive-next。")
    base = (ROOT / "url").read_text().strip()
    if not re.fullmatch(r"https://" + re.escape(HOST) + r"/aicode/[a-z0-9]+/p/8112/", base):
        raise SystemExit("请检查本机预览地址。")
    url = base + "#launch=" + issue()
    browser = os.environ.get("BROWSER")
    if (
        not link_only
        and browser
        and os.environ.get("VSCODE_IPC_HOOK_CLI")
        and Path(browser).is_file()
    ):
        try:
            result = subprocess.run([browser, url], check=False, capture_output=True, timeout=6)
            if result.returncode == 0:
                print("已请求打开试播间。若浏览器未打开，请用 openlive-next link。")
                return
        except (OSError, subprocess.TimeoutExpired):
            pass
    print("按住 Ctrl 或 ⌘ 点击下方一次性链接。两分钟内有效，请勿转发。")
    print(url)


def approve(code):
    if not re.fullmatch("[a-f0-9]{24}", code):
        raise SystemExit("请复制当前试播页面上的完整配对命令。")
    PAIR.write_text(code)
    print("已配对，请返回 OpenLive 标签页。两小时后失效。")


def authorized(token):
    if not re.fullmatch("[a-f0-9]{64}", token):
        return False
    return valid(ROOT / "debug", digest(token), 8 * 3600) or valid(PAIR, digest(token)[:24], TTL)


def studio_html():
    page = (ROOT / "studio.html").read_text()
    page = page.replace("location.hostname === '127.0.0.1' ? 50000 : 30000", "50000")
    marker = "const headers = { 'Content-Type': 'application/json', 'X-OpenLive': 'studio' }"
    start = "refreshBrain()\nsetInterval(refreshBrain, 15000)"
    if page.count(marker) != 1 or page.count(start) != 1:
        raise ValueError("Unexpected Studio version")
    page = page.replace(start, (ROOT / "debug.js").read_text() + "\nconnectStudio()")
    page = page.replace(
        "location.protocol === 'file:' || brain.disabled",
        "location.protocol === 'file:' || !headers['X-Studio-Session'] || brain.disabled",
    )
    page = page.replace("DeepSeek · 未连接", "DeepSeek · 终端运行 openlive-next")
    page = page.replace(
        "<h3>试一次互动</h3>",
        "<p>离线模拟可直接开播。需要 DeepSeek 时，在本人 WebIDE 终端运行 "
        "<code>openlive-next</code>，在打开的新页面选择 DeepSeek Agent。"
        "刷新可复用授权，八小时后失效。运行 <code>openlive-next stop</code> 可撤销调试权限。</p>"
        "<h3>试一次互动</h3>",
    )
    return page


class Preview(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data=b"", mime="text/plain"):
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get("Host") != HOST:
            return self.reply(403)
        if self.path == "/":
            return self.reply(200, self.server.studio, "text/html")
        if not authorized(self.headers.get("X-Studio-Session", "")):
            return self.reply(403)
        if self.path == "/studio":
            return self.reply(200, self.server.studio, "text/html")
        if self.path == "/api/brain":
            return self.forward(None)
        return self.reply(404)

    def do_POST(self):
        if (
            self.path not in ("/api/decide", "/api/research", "/api/open")
            or self.headers.get("Host") != HOST
            or self.headers.get("Origin") != "https://" + HOST
            or self.headers.get("X-OpenLive") != "studio"
            or self.headers.get_content_type() != "application/json"
            or (
                self.path != "/api/open"
                and not authorized(self.headers.get("X-Studio-Session", ""))
            )
        ):
            return self.reply(403)
        size = self.headers.get("Content-Length", "")
        if not re.fullmatch("[0-9]{1,5}", size) or not 0 < int(size) <= 65536:
            return self.reply(413)
        body = self.rfile.read(int(size))
        if self.path == "/api/open":
            if body != b"{}":
                return self.reply(400)
            session = redeem(self.headers.get("X-Studio-Launch", ""))
            if not session:
                return self.reply(403)
            return self.reply(200, json.dumps({"session": session}).encode(), "application/json")
        if len(body) == int(size):
            return self.forward(body)
        return self.reply(400)

    def forward(self, body):
        conn = HTTPConnection(*UPSTREAM, timeout=50)
        headers = {
            "Origin": "http://127.0.0.1:8111",
            "Content-Type": "application/json",
            "X-OpenLive": "studio",
        }
        try:
            conn.request(self.command, self.path, body, headers)
            result = conn.getresponse()
            data = result.read(65537)
            if len(data) > 65536 or result.status != 200:
                return self.reply(result.status if result.status >= 400 else 502)
            return self.reply(200, data, "application/json")
        except TimeoutError:
            return self.reply(504)
        except (HTTPException, OSError):
            return self.reply(503)
        finally:
            conn.close()


if __name__ == "__main__":
    os.umask(0o077)
    if Path(sys.argv[0]).name == "openlive-next":
        if sys.argv[1:] == ["stop"]:
            revoke()
            print("已撤销调试授权。")
        elif sys.argv[1:] in ([], ["link"]):
            launch(link_only=len(sys.argv) > 1)
        else:
            raise SystemExit("用法 openlive-next [link|stop]")
    elif sys.argv[1:] == ["serve"]:
        with ThreadingHTTPServer(("127.0.0.1", 8112), Preview) as server:
            server.studio = studio_html().encode()
            server.serve_forever()
    elif len(sys.argv) == 2:
        approve(sys.argv[1])
    else:
        raise SystemExit("请复制当前试播页面上的配对命令。")
