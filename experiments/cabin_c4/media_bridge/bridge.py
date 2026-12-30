"""One explicit, loopback-only transfer of the verified AVA-09 C4 file."""

import argparse
import hashlib
import os
import re
import socketserver
import stat
import time
from pathlib import Path

DIGEST = "43219cfe12fa900c2313929ad020d48d17d4fd0da435e782e94f14dc7e15eba1"
LIMIT = 64 * 1024 * 1024
HOST = "127.0.0.1"
REQUEST = b"GET /v1/cabin/c4.mp4 HTTP/1.1"
# A forwarded local port can differ from the server's listening port.
LOCAL = re.compile(rb"(?:127\.0\.0\.1|localhost)(?::([1-9][0-9]{0,4}))?", re.IGNORECASE)


def snapshot(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= LIMIT:
            raise ValueError("Expected a regular file of 1 byte to 64 MiB")
        data = stream.read(LIMIT + 1)
    if len(data) != info.st_size or hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError("C4 length changed or SHA-256 mismatch")
    return data


def valid(head):
    lines = head.split(b"\r\n")
    if lines[0] != REQUEST:
        return False
    seen = set()
    for line in lines[1:]:
        name, _, value = line.partition(b":")
        name = name.lower()
        if not re.fullmatch(rb"[a-z0-9-]+", name) or name in seen or not value.isascii():
            return False
        if not re.fullmatch(rb"[ -~]+", value):
            return False
        seen.add(name)
        if name in {b"content-length", b"transfer-encoding", b"expect", b"range", b"upgrade"}:
            return False
        if name == b"host":
            match = LOCAL.fullmatch(value.strip())
            if not match or int(match[1] or b"80") > 65535:
                return False
    return b"host" in seen


class Handler(socketserver.BaseRequestHandler):
    def handle(self):
        end = min(self.server.deadline, time.monotonic() + 5)
        buf = bytearray()
        try:
            while b"\r\n\r\n" not in buf and len(buf) < 8192:
                left = end - time.monotonic()
                if left <= 0:
                    return
                self.request.settimeout(left)
                data = self.request.recv(8192 - len(buf))
                if not data:
                    return
                buf.extend(data)
            head, sep, rest = bytes(buf).partition(b"\r\n\r\n")
            if not sep or rest or not valid(head):
                self.request.sendall(
                    b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                )
                return
            self.server.claimed = True
            media = self.server.media
            self.request.settimeout(30)
            self.request.sendall(
                b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\n"
                b"Cache-Control: no-store\r\nConnection: close\r\n"
                + f"Content-Length: {len(media)}\r\n\r\n".encode("ascii")
            )
            self.request.sendall(media)
            self.server.sent = True
        except OSError:
            # An interrupted transfer also consumes the one allowed request.
            return


def serve(path, port, *, lifetime=120):
    if not 1 <= port <= 65535:
        raise ValueError("Select an explicit TCP port")
    media = snapshot(path)
    with socketserver.TCPServer((HOST, port), Handler) as server:
        server.media = media
        server.claimed = server.sent = False
        server.deadline = time.monotonic() + lifetime
        print("Ready", flush=True)
        while not server.claimed:
            server.timeout = server.deadline - time.monotonic()
            if server.timeout <= 0:
                break
            server.handle_request()
        return server.sent


def main():
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument("--file", required=True, type=Path)
    cli.add_argument("--port", required=True, type=int)
    args = cli.parse_args()
    try:
        if not serve(args.file, args.port):
            raise SystemExit("No complete transfer")
    except ValueError as exc:
        raise SystemExit(str(exc)) from None
    except OSError as exc:
        raise SystemExit(f"Could not open file or bind socket (errno {exc.errno})") from None


if __name__ == "__main__":
    main()
