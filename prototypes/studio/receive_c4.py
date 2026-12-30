"""Receive the approved C4 exactly once through an operator-approved private channel."""

import argparse
import os
import re
import socket
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from hashlib import sha256
from http.client import HTTPException, HTTPResponse
from pathlib import Path

from cabin_media import C4_SHA256, ROUTE

TIMEOUT = 45
SIZE = 14_504_546
REQUEST = f"GET {ROUTE} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n".encode("ascii")


def ssh_command(alias, port):
    """One stdio forwarding, no remote shell, remote listener, or local TCP listener."""
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}", alias):
        raise ValueError("Invalid SSH alias")
    if not 1 <= port <= 65535:
        raise ValueError("Invalid port")
    return [
        "/usr/bin/ssh",
        "-T",
        "-a",
        "-x",
        "-S",
        "none",
        "-oBatchMode=yes",
        "-oStrictHostKeyChecking=yes",
        "-oConnectTimeout=10",
        "-oConnectionAttempts=1",
        "-oClearAllForwardings=yes",
        "-oPermitLocalCommand=no",
        "-oExitOnForwardFailure=yes",
        "-W",
        f"127.0.0.1:{port}",
        alias,
    ]


@contextmanager
def channel(port, alias=None):
    if not 1 <= port <= 65535:
        raise ValueError("Invalid port")
    if alias is None:
        with socket.create_connection(("127.0.0.1", port), timeout=5) as stream:
            yield stream
        return
    args = ssh_command(alias, port)
    parent, child = socket.socketpair()
    with (
        parent,
        child,
        subprocess.Popen(args, stdin=child, stdout=child, stderr=subprocess.DEVNULL) as proc,
    ):
        child.close()
        try:
            yield parent
        finally:
            parent.close()
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                proc.terminate()
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
        if proc.returncode != 0:
            raise OSError("SSH forwarding did not close normally")


@contextmanager
def bounded_channel(port, alias):
    # Socket timeouts reset on each read. Bound even a trickle of HTTP headers.
    with channel(port, alias) as stream:

        def expire():
            try:
                stream.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

        deadline = time.monotonic() + TIMEOUT
        timer = threading.Timer(TIMEOUT, expire)
        timer.start()
        try:
            yield stream
            if time.monotonic() >= deadline:
                raise TimeoutError
        finally:
            timer.cancel()
            timer.join()


def receive(dest, port, alias=None):
    """Failures leave only a private .part, never a playable destination file."""
    if not 1 <= port <= 65535:
        raise ValueError("Invalid port")
    if alias is not None:
        ssh_command(alias, port)
    target = Path(dest).resolve(strict=True)
    if (
        not target.is_dir()
        or target.is_relative_to(Path(__file__).resolve().parents[2])
        or any((base / ".git").exists() for base in (target, *target.parents))
    ):
        raise ValueError("Use a private directory outside the checkout")
    directory = Path(tempfile.mkdtemp(prefix="openlive-c4-", dir=target))
    partial = directory / "quarantine.part"
    final = directory / "c4.mp4"
    with partial.open("xb") as output, bounded_channel(port, alias) as stream:
        os.fchmod(output.fileno(), 0o600)
        stream.settimeout(15)
        stream.sendall(REQUEST)
        # Tell the forwarding client there are no more request bytes.
        if alias is not None:
            stream.shutdown(socket.SHUT_WR)
        with HTTPResponse(stream) as response:
            response.begin()
            headers = response.headers
            if (
                response.status != 200
                or response.version != 11
                or headers.get_all("Content-Type") != ["video/mp4"]
                or headers.get_all("Content-Length") != [str(SIZE)]
                or any(
                    h in headers for h in ("Transfer-Encoding", "Content-Encoding", "Content-Range")
                )
            ):
                raise ValueError("Unexpected C4 response")
            while output.tell() < SIZE:
                block = response.read1(min(256 * 1024, SIZE - output.tell()))
                if not block:
                    raise ValueError("Truncated C4")
                output.write(block)
        output.flush()
        os.fsync(output.fileno())
    if partial.stat().st_size != SIZE or sha256(partial.read_bytes()).hexdigest() != C4_SHA256:
        raise ValueError("C4 mismatch")
    partial.rename(final)
    return final


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--out", type=Path, required=True, help="Existing private parent directory")
    parser.add_argument(
        "--port",
        required=True,
        type=int,
        help="Forwarded local port, or cloud loopback port with --ssh-alias",
    )
    parser.add_argument("--ssh-alias", help="Authorized SSH alias with a known host key")
    args = parser.parse_args()
    try:
        path = receive(args.out, args.port, args.ssh_alias)
    except (HTTPException, OSError, ValueError, subprocess.SubprocessError):
        parser.exit(
            1,
            "C4 reception failed. Check the authorized channel and quarantine before a new window.\n",
        )
    print("Verified C4:", SIZE, "bytes,", C4_SHA256)
    print("Private receipt:", path.name, "in", path.parent.name)


if __name__ == "__main__":
    main()
