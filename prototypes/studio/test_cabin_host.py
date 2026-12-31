"""No external services or credentials."""

import io
import json
import os
import unittest
from unittest.mock import Mock, patch

import cabin_host
import llm
import local
from fastapi.testclient import TestClient
from test_brain import QS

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

    def test_qs_for_cabin_only(self):
        answer = "把领口翻过来，露出细红线。"
        result = {"choices": [{"message": {"content": answer, "reasoning_content": "hidden"}}]}
        with (
            patch.dict(os.environ, {"OPENLIVE_QS_URL": QS.url}, clear=True),
            patch("getpass.getpass", return_value=QS.key) as prompt,
            patch.object(local, "ROOT"),
            patch.object(local.speech, "kokoro"),
            patch.object(local.uvicorn, "run") as run,
            patch.object(llm, "post", return_value=result) as post,
        ):
            local.main(["--cabin", "--voice", "kokoro", "--cabin-qs", "--port", "8111"])
            prompt.assert_called_once()
            self.assertEqual(run.call_args.kwargs["host"], "127.0.0.1")
            with TestClient(run.call_args.args[0], base_url=HEADERS["origin"]) as client:
                caps = client.get("/api/brain").json()
                self.assertEqual(caps["cabinModel"], QS.name)
                self.assertFalse(caps["online"] or caps["research"])
                for path in ["/api/decide", "/api/research"]:
                    self.assertEqual(client.post(path, headers=HEADERS, json={}).status_code, 404)
                post.assert_not_called()
                response = client.post("/api/cabin/line", headers=HEADERS, json=BRIEF)
                self.assertEqual(response.json(), {"text": answer})
                url, headers, payload = post.call_args.args
                self.assertEqual((url, headers), (QS.url, {"api-key": QS.key}))
                self.assertEqual(json.loads(payload["messages"][1]["content"]), BRIEF)
                self.assertNotIn(QS.key, str(payload))
                self.assertNotIn(QS.url, str(caps))

    def test_maas_only_sends_the_cabin_brief_to_the_fixed_gateway(self):
        key = "fake-test-value"
        body = stream(
            {"delta": {"reasoning_content": "hidden"}},
            {"delta": {"content": "看一下细红线。"}, "finish_reason": "stop"},
        )
        with (
            patch("getpass.getpass", return_value=key) as prompt,
            patch.object(local, "ROOT"),
            patch.object(local.speech, "kokoro"),
            patch.object(local.uvicorn, "run") as run,
            patch.object(cabin_host.urllib.request, "build_opener") as opener,
        ):
            opener.return_value.open.return_value = io.BytesIO(body + b"data: [DONE]\n")
            local.main(["--cabin", "--voice", "kokoro", "--cabin-maas", "--port", "8111"])
            prompt.assert_called_once()
            with TestClient(run.call_args.args[0], base_url=HEADERS["origin"]) as client:
                caps = client.get("/api/brain").json()
                self.assertEqual(caps["cabinModel"], QS.name)
                self.assertEqual(caps["cabinProvider"], "maas")
                self.assertEqual(caps["cabinModelId"], "deepseek-v4.1-flash-1214")
                self.assertNotIn(key, str(caps))
                self.assertNotIn("qsIdle", caps)
                self.assertFalse(caps["online"] or caps["research"])
                for path in ["/api/decide", "/api/research"]:
                    self.assertEqual(client.post(path, headers=HEADERS, json={}).status_code, 404)
                opener.assert_not_called()
                response = client.post("/api/cabin/line", headers=HEADERS, json=BRIEF)
                self.assertEqual(response.json(), {"text": "看一下细红线。"})
                self.assertIsInstance(opener.call_args.args[0], llm.NoRedirect)
                req = opener.return_value.open.call_args.args[0]
                self.assertEqual(
                    req.full_url,
                    "https://maas.devops.xiaohongshu.com/gateway-v2/v1/chat/completions",
                )
                self.assertEqual(req.get_header("Api-key"), key)
                self.assertFalse(req.has_header("Authorization"))
                payload = json.loads(req.data)
                self.assertEqual(payload["model"], caps["cabinModelId"])
                self.assertEqual(payload["thinking"], {"type": "disabled"})
                self.assertFalse(payload["chat_template_kwargs"]["enable_thinking"])
                self.assertTrue(payload["stream"])
                self.assertNotIn(key, str(payload))
                self.assertEqual(json.loads(payload["messages"][1]["content"]), BRIEF)

    def test_maas_requires_explicit_cabin_and_forbids_idle_pings(self):
        with patch("getpass.getpass") as prompt, patch("sys.stderr"), patch.object(local, "ROOT"):
            cabin = ["--cabin", "--voice", "kokoro"]
            for flags in [
                [],
                [*cabin, "--cabin-qs"],
                [*cabin, "--llm", "qs"],
                [*cabin, "--qs-keepalive"],
            ]:
                with self.assertRaises(SystemExit):
                    local.main(["--cabin-maas", *flags])
            prompt.assert_not_called()

    def test_maas_drops_invalid_key_and_incomplete_or_private_text(self):
        for key in ["", "bad key", "a\nb"]:
            with self.assertRaises(ValueError):
                cabin_host.MaaSStream(key)
        model = cabin_host.MaaSStream("fake-private-value")
        for text in ["fake-private-value", "<think>hidden", "半句"]:
            with patch.object(cabin_host.urllib.request, "build_opener") as opener:
                body = stream({"delta": {"content": text}, "finish_reason": "stop"})
                if text != "半句":
                    body += b"data: [DONE]\n"
                opener.return_value.open.return_value = io.BytesIO(body)
                with self.assertRaises(ValueError):
                    model.complete(BRIEF, "prompt")

    def test_cabin_qs_requires_opt_in_before_prompt(self):
        with patch("getpass.getpass") as prompt, patch("sys.stderr"):
            for flags in [[], ["--cabin-direct"], ["--llm", "qs"]]:
                with self.assertRaises(SystemExit):
                    local.main(["--cabin-qs", *flags])
            prompt.assert_not_called()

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

    def test_studio_handoff_keeps_only_known_statuses_and_rechecks_speech(self):
        response = Mock()
        self.model.complete.side_effect = lambda *_: local.read_cabin_reply(response)
        for status in (401, 403, 422, 429, 502, 503, 504, 302, 500):
            response.status = status
            result = self.submit()
            self.assertEqual(result.status_code, 503 if status in (302, 500) else status)
        response.read.assert_not_called()
        response.status = 200
        for text, status in [("领口可以留出红线。", 200), ("价格未知", 502), ("x" * 8193, 502)]:
            response.read.return_value = json.dumps({"text": text}).encode()
            self.assertEqual(self.submit().status_code, status)
