"""Contract tests for the first cabin chapter. No real clocks, audio or network."""

import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CASES = json.loads((ROOT / "docs/tasks/ava-01-cabin-media.json").read_text(encoding="utf8"))
START = CASES[0]["steps"][0][1]
READY = CASES[0]["steps"][1][1]


@pytest.fixture
def media(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT))
    from services.media.mock import MediaMock

    service = MediaMock()
    yield service
    assert not service.active
    service.advance(1000)
    assert service.drain() == []
    for session in service.sessions:
        service.release(session)
    assert not service.sessions


def event(kind, seq, turn="t1", session="demo", **fields):
    return dict(version="0.1", type=kind, session_id=session, turn_id=turn, seq=seq, **fields)


def receipt(kind, seq, ms, **ids):
    return event("playback." + kind, seq, played_ms=ms, **ids)


class Player:
    """One test session. Runtime retires the old turn before sending its cancellation."""

    def __init__(self, session="demo"):
        self.session = session
        self.current = None
        self.source = None
        self.last = {}
        self.played = 0
        self.completed = []
        self.actions = []

    def start(self, turn):
        assert self.current is None and self.source is None
        self.current = turn
        self.played = 0

    def retire(self):
        self.source = self.current = None

    def receive(self, message):
        if message["session_id"] != self.session:
            return "ignore"
        turn, seq = message["turn_id"], message["seq"]
        if seq <= self.last.get(turn, 0):
            return "ignore"
        self.last[turn] = seq
        if message["type"] == "turn.cancelled":
            assert turn != self.current
            return "accept"
        if turn != self.current:
            return "ignore"
        if message["type"] == "turn.ready":
            assert self.source is None
            self.source = message["media_id"]
        else:
            assert message["type"] == "turn.error"
            self.retire()
            self.actions.append("prompt" if self.played else "fallback")
        return "accept"

    def playback(self, service, msg):
        if (
            msg["session_id"] != self.session
            or msg["turn_id"] != self.current
            or self.source is None
        ):
            return "ignore"
        result = service.submit(msg)
        if result == "accept":
            self.played = msg["played_ms"]
            if msg["type"] == "playback.ended":
                self.completed.append(self.current)
                self.retire()
        return result


@pytest.fixture
def player():
    driver = Player()
    yield driver
    assert driver.current is None and driver.source is None


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["case"])
def test_timeline(media, player, case):
    delayed = None
    for action, msg in case["steps"]:
        kind = msg["type"]
        if kind == "turn.start":
            player.start(msg["turn_id"])
            assert media.submit(msg) == action
        elif kind == "turn.cancel":
            # The service already sent seq 1. The wire holds it until after the cancellation.
            media.advance(30)
            [delayed] = media.drain()
            player.retire()
            assert media.submit(msg) == action
        elif kind.startswith("playback."):
            assert player.playback(media, msg) == action
        else:
            if action == "ignore":
                output, delayed = delayed, None
            else:
                if kind == "turn.ready":
                    media.advance(30)
                [output] = media.drain()
            assert output == msg
            assert player.receive(output) == action
            assert not player.completed
            assert player.source == (
                msg["media_id"] if action == "accept" and kind == "turn.ready" else None
            )
    assert delayed is None
    assert player.completed == case["completed"]
    assert len(media.active) == case["active"]


def ready(media):
    assert media.submit(START) == "accept"
    media.advance(30)
    assert media.drain() == [READY]


def test_replay_conflict_and_sender_order(media):
    assert media.submit(START) == "accept"
    media.advance(15)
    assert media.submit(START) == "ignore"
    assert media.submit(START | {"seq": 2}) == "ignore"
    assert media.submit(START | {"avatar_id": "other"}) == "conflict"
    assert media.submit(START | {"seq": 3, "speech": {}}) == "conflict"
    assert media.submit(event("turn.cancel", 1)) == "ignore"
    media.advance(15)
    assert media.drain() == [READY]
    assert media.submit(START | {"seq": 4}) == "ignore"
    assert media.submit(receipt("progress", 1, 400)) == "accept"
    assert media.submit(receipt("progress", 1, 600)) == "ignore"
    assert media.submit(receipt("progress", 3, 500)) == "accept"
    assert media.submit(receipt("ended", 2, 1800)) == "ignore"
    assert media.submit(receipt("ended", 4, 1800)) == "accept"
    assert media.submit(receipt("ended", 5, 1800)) == "ignore"
    assert media.submit(START | {"seq": 5}) == "ignore"
    assert media.submit(event("turn.cancel", 6)) == "ignore"


def test_progress_needs_a_live_clock_and_exact_end(media, player):
    player.start("t1")
    assert media.submit(receipt("progress", 1, 5)) == "ignore"
    ready(media)
    assert player.receive(READY) == "accept"
    media.advance(30000)
    assert media.active == {("demo", "t1")}
    assert player.completed == []
    for seq, (kind, ms, expected) in enumerate(
        [
            ("ended", 1800, "ignore"),
            ("progress", 400, "accept"),
            ("progress", 399, "ignore"),
            ("progress", 1801, "ignore"),
            ("progress", 400.5, "ignore"),
            ("paused", 400, "accept"),
            ("ended", 1800, "ignore"),
            ("progress", 401, "ignore"),
            ("resumed", 401, "ignore"),
            ("resumed", 400, "accept"),
            ("ended", 1799, "ignore"),
            ("progress", 1800, "accept"),
            ("ended", 1800, "accept"),
        ],
        1,
    ):
        assert player.completed == []
        assert player.playback(media, receipt(kind, seq, ms)) == expected
    assert player.completed == ["t1"]


@pytest.mark.parametrize("stage", ["queued", "generating", "ready", "playing", "paused"])
def test_cancel_at_each_stage(media, stage):
    media.submit(START)
    media.advance({"queued": 0, "generating": 10}.get(stage, 30))
    if stage in {"playing", "paused"}:
        assert media.drain() == [READY]
        media.submit(receipt("progress", 1, 300))
    if stage == "paused":
        media.submit(receipt("paused", 2, 300))
    assert media.state("demo", "t1") == stage
    cancel = event("turn.cancel", 2)
    assert media.submit(cancel) == "accept"
    assert not media.active
    ack = event("turn.cancelled", 1 if stage in {"queued", "generating"} else 2)
    assert media.drain() == [ack]
    assert media.submit(cancel) == "ignore"
    assert media.submit(cancel | {"seq": 3}) == "ignore"
    assert media.drain() == [ack]
    assert media.submit(receipt("ended", 3, 1800)) == "ignore"
    assert not media.fail("demo", "t1", "internal")


def test_cancel_arrives_before_start(media):
    assert media.submit(event("turn.cancel", 2)) == "accept"
    assert media.drain() == [event("turn.cancelled", 1)]
    for seq in (1, 3):
        assert media.submit(START | {"seq": seq}) == "ignore"
    assert not media.active


@pytest.mark.parametrize(
    "patch",
    [
        {"avatar_id": "../avatar"},
        {"speech": {"mode": "asset", "audio_id": "https://example.invalid/audio"}},
        {"speech": {"mode": "asset", "audio_id": "unknown"}},
        {"speech": {"mode": "path", "audio_id": "fixture-01"}},
        {"speech": START["speech"] | {"path": "file"}},
        {"extra": "unexpected"},
    ],
)
def test_reject_unknown_resources_without_echo(media, patch):
    media.submit(START | patch)
    assert media.drain() == [event("turn.error", 1, code="missing_asset", retryable=False)]
    assert not media.active


@pytest.mark.parametrize(
    "patch",
    [
        {"version": 0.1},
        {"seq": 0},
        {"seq": True},
        {"turn_id": ""},
        {"session_id": 42},
        {"type": "turn.ready"},
        {"type": "playback.unknown"},
    ],
)
def test_malformed_envelope_creates_nothing(media, patch):
    assert media.submit(START | patch) == "ignore"
    assert not media.sessions


def test_disconnect_is_session_local_and_clears_pending_output(media):
    media.submit(START)
    media.submit(START | {"session_id": "other"})
    media.advance(30)
    media.submit(START | {"turn_id": "t2"})
    media.disconnect("demo")
    media.disconnect("demo")
    assert media.active == {("other", "t1")}
    assert media.drain() == [
        READY | {"session_id": "other"},
        event("turn.cancelled", 2),
        event("turn.cancelled", 1, turn="t2"),
    ]
    assert media.submit(START | {"turn_id": "t3"}) == "ignore"
    media.release("demo")
    assert media.sessions == {"other"}
    assert media.state("demo", "t1") is None
    assert media.submit(receipt("progress", 1, 10, session="other")) == "accept"
    assert media.submit(receipt("ended", 2, 1800, session="other")) == "accept"


def test_release_discards_queued_work_and_output(media):
    media.submit(START)
    media.advance(30)
    media.submit(START | {"turn_id": "next"})
    media.release("demo")
    media.release("demo")
    assert not media.sessions
    assert media.state("demo", "t1") is None


@pytest.mark.parametrize("already_playing", [False, True])
def test_in_flight_messages_cannot_replace_the_reply(media, player, already_playing):
    player.start("t1")
    assert media.submit(START) == "accept"
    media.advance(30)
    [old_ready] = media.drain()
    if already_playing:
        assert player.receive(old_ready) == "accept"
        assert player.playback(media, receipt("progress", 1, 450)) == "accept"
    player.retire()
    assert media.submit(event("turn.cancel", 2)) == "accept"
    player.start("t2")
    media.submit(START | {"turn_id": "t2"})
    media.advance(30)
    ack, reply = media.drain()
    assert player.receive(reply) == "accept"
    assert player.playback(media, receipt("progress", 1, 900, turn="t2")) == "accept"
    # Before the cancel ack, even a first delivery of t1 must not take over t2.
    assert player.receive(old_ready) == "ignore"
    assert player.receive(ack) == "accept"
    for late in (receipt("progress", 2, 1200), receipt("ended", 3, 1800)):
        assert player.playback(media, late) == media.submit(late) == "ignore"
    assert (player.source, player.played, player.completed) == ("clip-t2", 900, [])
    assert player.playback(media, receipt("ended", 2, 1800, turn="t2")) == "accept"
    assert player.completed == ["t2"]


@pytest.mark.parametrize("ms,code", [(0, "timeout"), (1, "internal"), (900, "timeout")])
def test_failure_is_handled_once(media, player, ms, code):
    player.start("t1")
    ready(media)
    player.receive(READY)
    assert player.playback(media, receipt("progress", 1, ms)) == "accept"
    assert media.fail("demo", "t1", code)
    assert not media.active
    [error] = media.drain()
    assert error == event("turn.error", 2, code=code, retryable=True)
    assert player.receive(error) == "accept"
    assert player.receive(error) == "ignore"
    assert not media.fail("demo", "t1", code)
    assert media.submit(receipt("ended", 2, 1800)) == "ignore"
    assert player.actions == ["prompt" if ms else "fallback"]
    assert not player.completed


def test_failed_start_still_deduplicates_the_original_payload(media):
    missing = START | {"avatar_id": "unknown"}
    assert media.submit(missing) == "accept"
    assert media.submit(missing | {"seq": 2}) == "ignore"
    assert media.submit(START | {"seq": 3}) == "conflict"
    assert media.drain() == [event("turn.error", 1, code="missing_asset", retryable=False)]


def test_no_receipts_before_ready_leaves_service(media):
    media.submit(START)
    media.advance(30)
    assert media.submit(receipt("progress", 1, 500)) == "ignore"
    assert media.submit(receipt("ended", 2, 1800)) == "ignore"
    assert media.drain() == [READY]
    assert media.submit(receipt("progress", 1, 0)) == "accept"
    assert media.submit(receipt("ended", 2, 1800)) == "accept"


def test_new_request_after_timeout_uses_new_id(media, player):
    player.start("t1")
    media.submit(START)
    media.advance(10)
    assert media.fail("demo", "t1", "timeout")
    [error] = media.drain()
    assert error == event("turn.error", 1, code="timeout", retryable=True)
    assert player.receive(error) == "accept"
    assert player.actions == ["fallback"]
    assert media.submit(START | {"seq": 2}) == "ignore"
    player.start("t2")
    assert media.submit(START | {"turn_id": "t2"}) == "accept"
    media.advance(30)
    [reply] = media.drain()
    assert player.receive(reply) == "accept"
    assert player.playback(media, receipt("progress", 1, 10, turn="t2")) == "accept"
    assert player.playback(media, receipt("ended", 2, 1800, turn="t2")) == "accept"
    assert player.completed == ["t2"]


def test_disconnect_while_paused(media, player):
    player.start("t1")
    ready(media)
    player.receive(READY)
    assert player.playback(media, receipt("progress", 1, 90)) == "accept"
    assert player.playback(media, receipt("paused", 2, 90)) == "accept"
    player.retire()
    media.disconnect("demo")
    assert media.drain() == [event("turn.cancelled", 2)]
    assert media.submit(receipt("resumed", 3, 90)) == "ignore"
    assert not player.completed


def test_invalid_clock_steps_do_not_move_deadlines(media):
    media.submit(START)
    for ms in (-1, True, 0.5):
        with pytest.raises(ValueError):
            media.advance(ms)
    media.advance(9)
    assert media.state("demo", "t1") == "queued"
    media.advance(20)
    assert media.state("demo", "t1") == "generating"
    assert media.drain() == []
    media.advance(1)
    assert media.drain() == [READY]
    media.release("demo")


def test_same_turn_in_another_session_cannot_drive_playback(media, player):
    player.start("t1")
    media.submit(START)
    media.submit(START | {"session_id": "other"})
    media.advance(30)
    ours, other = media.drain()
    assert player.receive(other) == "ignore"
    assert player.receive(ours) == "accept"
    assert player.playback(media, receipt("progress", 1, 100)) == "accept"
    assert player.playback(media, receipt("progress", 1, 800, session="other")) == "ignore"
    assert player.playback(media, receipt("ended", 2, 1800, session="other")) == "ignore"
    assert player.played == 100 and player.source == "clip-t1" and player.completed == []
    assert player.playback(media, receipt("ended", 2, 1800)) == "accept"
    media.release("other")
