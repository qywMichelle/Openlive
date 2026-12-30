"""Private loopback probe. Report aggregate timing, never print IDs or save frames."""

import argparse
import hashlib
import os
import socket
import time
import wave
from pathlib import Path

import numpy as np
import olv1


def request(port, source, cancel_after=None):
    with wave.open(str(source)) as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (24000, 1, 2):
            raise ValueError("Expected 24 kHz mono PCM16")
        count = wav.getnframes()
        audio = wav.readframes(count)
        if not 1 <= count <= olv1.MAX_SAMPLES or len(audio) != count * 2:
            raise ValueError("Unexpected audio length")
    header = olv1.HEADER.pack(b"OLV1", os.urandom(16), hashlib.sha256(audio).digest(), count)
    frames = (count + 959) // 960
    times = []
    unique = set()
    start = time.monotonic()
    status = "incomplete"
    with socket.create_connection(("127.0.0.1", port), timeout=2) as client:

        def receive(n):
            return olv1._recv(client, n, start + 13)

        try:
            client.sendall(header + audio)
            if receive(56) != header:
                raise ValueError("OLV1 header mismatch")
            if cancel_after is not None:
                time.sleep(cancel_after)
                status = "cancel"
            else:
                for _ in range(frames):
                    (size,) = olv1.SIZE.unpack(receive(4))
                    if not 0 < size <= olv1.MAX_JPEG:
                        raise ValueError("Out-of-range frame")
                    data = receive(size)
                    olv1._validate(data)
                    times.append(time.monotonic() - start)
                    unique.add(hashlib.sha256(data).digest())
                client.settimeout(max(0.01, start + 13 - time.monotonic()))
                if client.recv(1):
                    raise ValueError("Trailing data")
                status = "complete"
        except OSError:
            status = "closed"
    end = time.monotonic()
    result = {
        "status": status,
        "t0": start,
        "t1": end,
        "elapsed": end - start,
        "samples": count,
        "expected": frames,
        "received": len(times),
        "unique": len(unique),
    }
    if times:
        result.update(
            first=times[0],
            last=times[-1],
            on_time=sum(t <= i / 25 for i, t in enumerate(times)),
            advance=max(t - i / 25 for i, t in enumerate(times)),
        )
    if len(times) > 1:
        result.update(
            fps=(len(times) - 1) / (times[-1] - times[0]),
            p95_ms=float(np.percentile(np.diff(times), 95) * 1000),
            max_ms=max(np.diff(times)) * 1000,
        )
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", type=Path, required=True)
    p.add_argument("--port", type=int, required=True)
    p.add_argument("--cancel-after", type=float)
    a = p.parse_args()
    print(request(a.port, a.source, a.cancel_after))
