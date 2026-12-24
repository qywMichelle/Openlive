"""Direct Studio provider failures, without network access."""

import json
import unittest
from http.client import IncompleteRead
from unittest.mock import patch
from urllib.error import HTTPError, URLError

import local
import worker
from fastapi.testclient import TestClient
from test_brain import DECISION, LIVE

ENDPOINT = "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
ORIGIN = f"http://{local.ADDRESS}"
MARKER = "fake-private-provider-data"


class ProviderTests(unittest.TestCase):
    def setUp(self):
        self.post = self.enterContext(patch.object(worker, "post"))
        self.client = self.enterContext(
            TestClient(
                local.create_app(ENDPOINT, MARKER),
                base_url=ORIGIN,
                headers={"Origin": ORIGIN, "X-OpenLive": "studio"},
            )
        )

    def test_transport_statuses_and_redaction(self):
        failures = [
            (TimeoutError(MARKER), 504),
            (URLError(TimeoutError(MARKER)), 504),
            (URLError(MARKER), 503),
            (IncompleteRead(MARKER.encode()), 503),
        ]
        for code, status in [
            (401, 401),
            (403, 401),
            (429, 429),
            (504, 504),
            (500, 503),
            (502, 503),
        ]:
            failures.append((HTTPError(ENDPOINT, code, MARKER, {}, None), status))
        for failure, status in failures:
            with self.subTest(failure=failure):
                self.post.side_effect = failure
                response = self.client.post("/api/decide", json=LIVE)
                self.assertEqual(response.status_code, status)
                self.assertNotIn(MARKER, response.text)
                self.assertNotIn(ENDPOINT, response.text)

    def test_invalid_input_and_bad_model_output(self):
        self.assertEqual(self.client.post("/api/decide", json={}).status_code, 422)
        self.post.assert_not_called()
        for body in [{}, {"choices": []}, {"choices": [{"message": {"content": MARKER}}]}]:
            self.post.return_value = body
            response = self.client.post("/api/decide", json=LIVE)
            self.assertEqual(response.status_code, 502)
            self.assertNotIn(MARKER, response.text)

    def test_resume_after_failure_preserves_context_and_decision(self):
        self.post.side_effect = [
            TimeoutError(),
            {"choices": [{"message": {"content": json.dumps(DECISION)}}]},
        ]
        self.assertEqual(self.client.post("/api/decide", json=LIVE).status_code, 504)
        response = self.client.post("/api/decide", json=LIVE)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), DECISION)
        messages = self.post.call_args.args[2]["messages"]
        self.assertIn("重连", messages[0]["content"])
        self.assertIn("不重复开场", messages[0]["content"])
        cue = json.loads(messages[1]["content"])
        self.assertEqual(cue["history"], LIVE["history"])
        self.assertEqual(cue["done"], LIVE["done"])
