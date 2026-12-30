"""Exercise scheduling with a fake clock and no upstream network."""

import unittest
from threading import Event
from unittest.mock import call, patch
from urllib.error import HTTPError

import llm
import qs_idle
from qs_idle import WarmQS

QS = llm.ChatModel.qs(
    "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions",
    "dummy-test-only",
)
OK = {"choices": [{"message": {"content": "OK"}}]}


class IdleTests(unittest.TestCase):
    def setUp(self):
        self.now = 0
        self.wall_offset = 0
        self.enterContext(patch.object(qs_idle, "monotonic", lambda: self.now))
        self.enterContext(patch.object(qs_idle, "time", lambda: self.now + self.wall_offset))
        self.post = self.enterContext(patch.object(llm, "post", return_value=OK))
        self.warm = WarmQS(QS)
        self.addCleanup(self.warm.stop)

    def advance(self, delay):
        self.assertGreater(delay, 0)
        self.now += delay

    def run_worker(self, wait=None):
        with patch.object(qs_idle, "Thread") as thread:
            self.warm.start()
            self.warm.start()
            thread.assert_called_once()
            self.assertTrue(thread.call_args.kwargs["daemon"])
            with patch.object(self.warm._cancel, "wait", side_effect=wait or self.advance):
                thread.call_args.kwargs["target"]()

    def test_opt_in_and_expiry(self):
        self.assertEqual(self.warm.name, QS.name)
        self.assertEqual(self.warm.status(), {"state": "idle", "pings": 0})
        self.post.assert_not_called()
        self.run_worker()
        self.assertEqual(self.now, 28800)
        self.assertEqual(self.warm.status(), {"state": "expired", "pings": 5})
        self.assertEqual(
            self.post.call_args_list,
            [
                call(
                    QS.url,
                    {"api-key": QS.key},
                    {
                        "model": QS.name,
                        "chat_template_kwargs": {"enable_thinking": False},
                        "messages": [{"role": "user", "content": "只回复OK"}],
                        "max_tokens": 8,
                    },
                )
            ]
            * 5,
        )

    def test_only_qs_and_bounded_intervals(self):
        other = llm.ChatModel("openai-compatible", "http://localhost/v1", "test", "")
        with self.assertRaises(ValueError):
            WarmQS(other)
        for value in (0, -1, float("nan"), float("inf"), 28801):
            with self.assertRaises(ValueError):
                WarmQS(QS, lifetime_seconds=value)
            with self.assertRaises(ValueError):
                WarmQS(QS, idle_seconds=value)

    def test_normal_use_resets_delay_without_resending_content(self):
        def wait(delay):
            if not self.now:
                self.advance(delay - 1)
                self.assertEqual(self.warm.complete({"question": "私有问题"}, "提示"), "OK")
            self.advance(1 if self.now == 5399 else delay)

        sends = []

        def record(*args):
            sends.append(self.now)
            return OK

        self.post.side_effect = record
        self.run_worker(wait)
        self.assertEqual(sends[:2], [5399, 10799])
        self.assertNotIn("私有问题", str(self.post.call_args_list[1:]))

    def test_machine_sleep_does_not_extend_lifetime(self):
        def wait(delay):
            self.advance(delay)
            self.wall_offset += 28800

        self.run_worker(wait)
        self.assertEqual(self.warm.status()["state"], "expired")
        self.post.assert_not_called()

    def test_worker_failure_stops_without_retry_or_disclosing_details(self):
        self.post.side_effect = HTTPError(QS.url, 401, QS.key, {}, None)
        self.run_worker()
        self.post.assert_called_once()
        self.assertEqual(self.warm.status(), {"state": "auth", "pings": 0})
        self.warm.start()
        self.assertEqual(self.warm.status()["state"], "auth")

    def test_bad_response_stops_after_first_request(self):
        self.post.return_value = {}
        self.run_worker()
        self.post.assert_called_once()
        self.assertEqual(self.warm.status()["state"], "failed")

    def test_business_failure_propagates_and_disables_idle_requests(self):
        self.post.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            self.warm.complete({}, "提示")
        self.assertEqual(self.warm.status()["state"], "failed")
        self.post.assert_called_once()

    def test_busy_request_suppresses_idle_call(self):
        def busy(*args):
            self.run_worker()
            self.assertEqual(self.now, 28800)
            return OK

        self.post.side_effect = busy
        self.assertEqual(self.warm.complete({}, "提示"), "OK")
        self.post.assert_called_once()
        self.assertEqual(self.warm.status()["pings"], 0)

    def test_stop_wakes_real_worker_and_preserves_foreground(self):
        done = Event()
        original = self.warm._run

        def worker():
            original()
            done.set()

        with patch.object(self.warm, "_run", worker):
            self.warm.start()
            self.warm.stop()
            self.assertTrue(done.wait(2))
        self.assertEqual(self.warm.status()["state"], "stopped")
        self.post.assert_not_called()
        self.assertEqual(self.warm.complete({}, "提示"), "OK")

    def test_cancelled_inflight_ping_cannot_restart(self):
        def cancel(*args):
            self.warm.stop()
            return OK

        self.post.side_effect = cancel
        self.run_worker()
        self.assertEqual(self.warm.status(), {"state": "stopped", "pings": 0})
        self.post.assert_called_once()
