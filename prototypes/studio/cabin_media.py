"""Load the single approved AVA-09 take from disk or an operator's loopback tunnel."""

import re
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
from pathlib import Path
from time import monotonic

C4_SHA256 = "43219cfe12fa900c2313929ad020d48d17d4fd0da435e782e94f14dc7e15eba1"
COAT_SHA256 = "d5d84ef3db5b65058085263273635db2809a2e4af442ffb3c5ba47965495e18b"
MAX_BYTES = 64 * 1024 * 1024
TIMEOUT = 10
ROUTE = "/v1/cabin/c4.mp4"
TUNNEL = re.compile(r"http://127\.0\.0\.1:([1-9][0-9]{0,4})" + re.escape(ROUTE))


def _download(port: int) -> bytes:
    # HTTPConnection uses a direct socket, without proxy handling or redirects.
    deadline = monotonic() + TIMEOUT
    client = HTTPConnection("127.0.0.1", port, timeout=TIMEOUT)
    try:
        client.request("GET", ROUTE)
        with client.getresponse() as response:
            if response.status != 200:
                raise ValueError
            size = response.getheader("Content-Length")
            if size is not None and (not size.isdecimal() or not 0 < int(size) <= MAX_BYTES):
                raise ValueError
            data = bytearray()
            while True:
                part = response.read1(min(256 * 1024, MAX_BYTES + 1 - len(data)))
                if monotonic() >= deadline or len(data) + len(part) > MAX_BYTES:
                    raise ValueError
                if not part:
                    break
                data.extend(part)
            if size is not None and len(data) != int(size):
                raise ValueError
            return bytes(data)
    finally:
        client.close()


def load_c4(source: str) -> bytes:
    """Return verified bytes. Never expose local paths or upstream details in errors."""
    try:
        if not isinstance(source, str):
            raise TypeError
        tunnel = TUNNEL.fullmatch(source)
        if tunnel and int(tunnel[1]) <= 65535:
            data = _download(int(tunnel[1]))
        else:
            path = Path(source)
            if (
                not path.is_absolute()
                or source.startswith("//")
                or path.suffix.lower() != ".mp4"
                or not path.is_file()
            ):
                raise ValueError
            with path.open("rb") as file:
                data = file.read(MAX_BYTES + 1)
        if 0 < len(data) <= MAX_BYTES and sha256(data).hexdigest() == C4_SHA256:
            return data
    except (OSError, HTTPException, ValueError, TypeError, OverflowError):
        pass
    raise ValueError("Approved C4 recording unavailable or invalid")


def load_coat(source):
    """One local, verified AVA-22 clip. Never accept a web address or arbitrary file."""
    path = Path(source)
    if path.is_absolute() and path.suffix.lower() == ".mp4" and path.is_file():
        with path.open("rb") as file:
            data = file.read(4 * 1024 * 1024 + 1)
        if sha256(data).hexdigest() == COAT_SHA256:
            return data
    raise ValueError("Invalid coat clip")
