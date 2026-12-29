"""Line-oriented test adapter for a single offline MediaMock instance."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from services.media.mock import MediaMock

service = MediaMock()
for line in sys.stdin:
    command, value = json.loads(line)
    if command == "submit":
        result = service.submit(value)
    elif command == "advance":
        service.advance(value)
        result = service.drain()
    elif command == "release":
        service.release(value)
        result = len(service.sessions)
    else:
        raise ValueError("Unknown test command")
    print(json.dumps([result, len(service.active)]), flush=True)
