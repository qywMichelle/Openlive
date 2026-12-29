"""No external services or credentials."""

import io
import json
import unittest
from unittest.mock import Mock, patch

import cabin_host
import local
from fastapi.testclient import TestClient

BRIEF = {
    "goal": "搭配",
    "focus": "领口",
    "detail": "红线",
    "question": "",
    "resume": False,
    "previous": [],
}
HEADERS = {"origin": "http://127.0.0.1:8111", "x-openlive": "studio"}


def stream(*choices):
    return b"".join(
        b"data: " + json.dumps({"choices": [choice]}).encode() + b"\n\n" for choice in choices
    )


class CabinTests(unittest.TestCase):
    def setUp(self):
        self.model = Mock()
        self.model.name = "room"
        self.client = TestClient(
            local.create_app(cabin=True, cabin_model=self.model), base_url=HEADERS["origin"]
        )

    def submit(self, **overrides):
        return self.client.post("/api/cabin/line", headers=HEADERS, json=BRIEF | overrides)

    def test_separate_provider(self):
        self.model.complete.return_value = "把浅驼色翻出来看看。"
        self.assertFalse(self.client.get("/api/brain").json()["online"])
        self.assertEqual(self.client.post("/api/decide", headers=HEADERS, json={}).status_code, 404)
        self.assertEqual(self.submit().json(), {"text": "把浅驼色翻出来看看。"})
        self.assertEqual(self.model.complete.call_args.args[0], BRIEF)
        other = TestClient(local.create_app(model=self.model), base_url=HEADERS["origin"])
        self.assertEqual(
            other.post("/api/cabin/line", headers=HEADERS, json=BRIEF).status_code, 404
        )

    def test_rejects_unknown_fields_and_no_origin(self):
        self.assertEqual(self.client.post("/api/cabin/line", json=BRIEF).status_code, 403)
        self.assertEqual(self.submit(image="private").status_code, 422)
        self.assertEqual(self.submit(previous=["a"] * 4).status_code, 422)
        self.assertEqual(self.submit(goal="x" * 9000).status_code, 413)
        self.model.complete.assert_not_called()

    def test_bad_lines_are_not_sent_to_player(self):
        for value in [
            "<think>秘密",
            "成分是羊绒",
            "这条围巾是纯棉的，今天只要九十九元。",
            "今天只需九十九元。",
            "它是纯棉的。",
            "今天买一送一。",
            "售价只要99元",
            "买一送一，马上下单",
            "https://example.org",
            "字" * 181,
        ]:
            self.model.complete.return_value = value
            result = self.submit()
            self.assertEqual(result.status_code, 502)
            self.assertNotIn(value, result.text)
        self.model.complete.side_effect = TimeoutError()
        self.assertEqual(self.submit().status_code, 504)

    def test_sse_final_only(self):
        body = stream(
            {"delta": {"reasoning_content": "hidden"}},
            {"delta": {"content": "驼色"}},
            {"delta": {"content": "细线"}, "finish_reason": "stop"},
        )
        with patch.object(cabin_host, "HTTPConnection") as conn:
            response = conn.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.readline.side_effect = io.BytesIO(body + b"data: [DONE]\n").readline
            model = cabin_host.DirectStream("127.0.0.1:8118")
            self.assertEqual(model.complete(BRIEF, "prompt"), "驼色细线")
            method, path, payload, headers = conn.return_value.request.call_args.args
            self.assertEqual((method, path), ("POST", "/v1/chat/completions"))
            self.assertNotIn("Authorization", headers)
            self.assertTrue(json.loads(payload)["stream"])
            self.assertFalse(json.loads(payload)["chat_template_kwargs"]["enable_thinking"])

    def test_no_truncated_speech(self):
        for reason in ("length", "stop", None, "tool_calls"):
            body = stream({"delta": {"content": "first"}, "finish_reason": reason})
            if reason != "stop":
                body += b"data: [DONE]\n"
            with self.assertRaises(ValueError):
                cabin_host.read_stream(io.BytesIO(body))
