"""Offline AVA-01 media service. No player, network, files or background tasks."""

import json
from dataclasses import dataclass
from hashlib import sha256

_ENVELOPE = {"version", "type", "session_id", "turn_id", "seq"}
_PLAYBACK = {"playback.progress", "playback.paused", "playback.resumed", "playback.ended"}
_TERMINAL = {"cancelled", "ended", "error"}
_DURATION = 1800


@dataclass
class _Turn:
    start_ms: int
    request: bytes | None = None
    state: str = "queued"
    runtime_seq: int = 0
    player_seq: int = 0
    service_seq: int = 0
    played_ms: int = 0


def _fingerprint(msg):
    # Remember identity even for rejected assets, never retain their values.
    payload = {k: v for k, v in msg.items() if k not in _ENVELOPE}
    return sha256(json.dumps(payload, sort_keys=True).encode()).digest()


def _fixture(msg):
    return (
        msg.keys() == _ENVELOPE | {"avatar_id", "speech"}
        and msg["avatar_id"] == "fixture"
        and msg["speech"] == {"mode": "asset", "audio_id": "fixture-01"}
    )


class MediaMock:
    """One fake clock in milliseconds. Keep terminal records until release(session_id)."""

    def __init__(self):
        self._now = 0
        self._turns: dict[tuple[str, str], _Turn] = {}
        self._closed: set[str] = set()
        self._output: list[dict] = []

    @property
    def active(self):
        return {key for key, turn in self._turns.items() if turn.state not in _TERMINAL}

    @property
    def sessions(self):
        return self._closed | {session for session, _ in self._turns}

    def state(self, session_id, turn_id):
        turn = self._turns.get((session_id, turn_id))
        return turn.state if turn else None

    def drain(self):
        """Transfer all pending events to the caller, including any it chooses to delay."""
        output, self._output = self._output, []
        return output

    def _emit(self, key, kind, *, replay=False, **fields):
        turn = self._turns[key]
        if not replay:
            turn.service_seq += 1
        self._output.append(
            dict(
                version="0.1",
                type=kind,
                session_id=key[0],
                turn_id=key[1],
                seq=turn.service_seq,
                **fields,
            )
        )

    def advance(self, ms):
        """At +10 ms generation starts, at +30 ms the clip is available. Never end playback."""
        if type(ms) is not int or ms < 0:
            raise ValueError("Expected non-negative integer milliseconds")
        self._now += ms
        for key, turn in self._turns.items():
            elapsed = self._now - turn.start_ms
            if turn.state == "queued" and elapsed >= 10:
                turn.state = "generating"
            if turn.state == "generating" and elapsed >= 30:
                turn.state = "ready"
                self._emit(
                    key,
                    "turn.ready",
                    media_id="clip-" + key[1],
                    audio_owner="media",
                    duration_ms=_DURATION,
                )

    def submit(self, msg):
        """Accept Runtime commands or player receipts. Return a local disposition, not a wire event."""
        if not isinstance(msg, dict) or not _ENVELOPE <= msg.keys():
            return "ignore"
        kind, seq = msg["type"], msg["seq"]
        key = msg["session_id"], msg["turn_id"]
        if (
            msg["version"] != "0.1"
            or type(seq) is not int
            or seq < 1
            or not isinstance(kind, str)
            or not all(isinstance(x, str) and x for x in key)
            or key[0] in self._closed
        ):
            return "ignore"
        turn = self._turns.get(key)
        if kind in _PLAYBACK:
            if not turn or msg.keys() != _ENVELOPE | {"played_ms"}:
                return "ignore"
            # A queued ready cannot yet have a matching playback receipt.
            if turn.state == "ready" and any(
                (m["session_id"], m["turn_id"]) == key for m in self._output
            ):
                return "ignore"
            return self._playback(turn, kind, seq, msg["played_ms"])
        if kind == "turn.start":
            if turn:
                if turn.request is not None and turn.request != _fingerprint(msg):
                    return "conflict"
                if turn.state not in _TERMINAL:
                    turn.runtime_seq = max(turn.runtime_seq, seq)
                return "ignore"
            self._turns[key] = _Turn(self._now, request=_fingerprint(msg), runtime_seq=seq)
            if not _fixture(msg):
                self.fail(*key, "missing_asset")
            return "accept"
        if kind != "turn.cancel" or msg.keys() != _ENVELOPE:
            return "ignore"
        if not turn:
            turn = self._turns[key] = _Turn(self._now)
        if seq < turn.runtime_seq:
            return "ignore"
        if turn.state == "cancelled":
            turn.runtime_seq = seq
            self._cancel(key)
            return "ignore"
        if seq == turn.runtime_seq or turn.state in _TERMINAL:
            return "ignore"
        turn.runtime_seq = seq
        self._cancel(key)
        return "accept"

    @staticmethod
    def _playback(turn, kind, seq, ms):
        if (
            seq <= turn.player_seq
            or turn.state not in {"ready", "playing", "paused"}
            or type(ms) is not int
            or not turn.played_ms <= ms <= _DURATION
        ):
            return "ignore"
        if kind == "playback.resumed":
            if turn.state != "paused" or ms != turn.played_ms:
                return "ignore"
            turn.state = "playing"
        elif turn.state == "paused":
            return "ignore"
        elif kind == "playback.ended":
            if turn.state != "playing" or ms != _DURATION:
                return "ignore"
            turn.state = "ended"
        elif kind == "playback.paused":
            turn.state = "paused"
        else:
            turn.state = "playing"
        turn.played_ms, turn.player_seq = ms, seq
        return "accept"

    def _discard(self, key):
        self._output = [m for m in self._output if (m["session_id"], m["turn_id"]) != key]

    def _cancel(self, key):
        turn = self._turns[key]
        self._discard(key)
        replay = turn.state == "cancelled"
        turn.state = "cancelled"
        self._emit(key, "turn.cancelled", replay=replay)

    def fail(self, session_id, turn_id, code):
        """Inject a service failure without touching the playback clock."""
        if code not in ("timeout", "internal", "missing_asset"):
            raise ValueError("Unknown media failure")
        key = session_id, turn_id
        turn = self._turns.get(key)
        if not turn or turn.state in _TERMINAL:
            return False
        self._discard(key)
        turn.state = "error"
        self._emit(key, "turn.error", code=code, retryable=code != "missing_asset")
        return True

    def disconnect(self, session_id):
        self._closed.add(session_id)
        for key, turn in self._turns.items():
            if key[0] == session_id and turn.state not in _TERMINAL:
                self._cancel(key)

    def release(self, session_id):
        """Forget even deduplication records after the session transport is gone."""
        self._closed.discard(session_id)
        self._output = [m for m in self._output if m["session_id"] != session_id]
        for key in list(self._turns):
            if key[0] == session_id:
                del self._turns[key]
