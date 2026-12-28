import unittest
from http.client import IncompleteRead
from unittest.mock import patch

import llm
import worker


class TransportTests(unittest.TestCase):
    def test_incomplete_http_response_does_not_exit_worker_or_replay_inference(self):
        endpoint = (
            "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
        )
        job = {"id": "a" * 32, "input": {}}
        cut = IncompleteRead(b"partial")
        with (
            patch.object(
                llm, "post", side_effect=[cut, job, cut, cut, {}, KeyboardInterrupt]
            ) as post,
            patch.object(worker.time, "sleep") as sleep,
            patch("builtins.print") as output,
            self.assertRaises(KeyboardInterrupt),
        ):
            worker.serve("https://cowork.xiaohongshu.com/s/example/", endpoint, "test", "cookie")
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [2, 4])
        self.assertEqual(sum(c.args[0] == endpoint for c in post.call_args_list), 1)
        self.assertEqual(post.call_args_list[3].args[2], {"text": None})
        self.assertNotIn("partial", str(output.call_args_list))
