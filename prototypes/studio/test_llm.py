"""Provider selection and transport contracts, without real model calls."""

import json
import os
import unittest
from unittest.mock import patch
from urllib.request import ProxyHandler

import llm
import local
from fastapi.testclient import TestClient
from test_brain import DECISION, LIVE, QS
from test_research import BATCH

BASE = "https://inference.example/team/v1/"
SECRET = "only-for-compatible"
ENV = {
    "OPENLIVE_LLM_MODEL": "org/new-model:7b",
    "OPENLIVE_LLM_BASE_URL": BASE,
    "OPENLIVE_LLM_API_KEY": SECRET,
    "OPENLIVE_QS_URL": QS.url,
    "OPENLIVE_API_KEY": QS.key,
}


def reply(value):
    return {"choices": [{"message": {"content": json.dumps(value)}}]}


class ModelSelectionTests(unittest.TestCase):
    def test_defaults_and_explicit_selection(self):
        with patch.dict(os.environ, ENV, clear=True), patch("getpass.getpass") as prompt:
            self.assertIsNone(local.configured_model(None, "kokoro"))
            self.assertIsNone(local.configured_model("offline", None))
            self.assertEqual(local.configured_model(None, None), QS)
            self.assertEqual(local.configured_model("openai-compatible", "kokoro").key, SECRET)
            prompt.assert_not_called()

    def test_cli_voice_and_compatible_provider_together(self):
        with (
            patch.dict(os.environ, ENV, clear=True),
            patch.object(local.speech, "kokoro"),
            patch.object(local.speech, "MODELS"),
            patch.object(local.uvicorn, "run") as run,
            patch.object(llm, "post", return_value=reply(DECISION)) as post,
        ):
            local.main(
                [
                    "--voice",
                    "kokoro",
                    "--llm",
                    "openai-compatible",
                    "--port",
                    "8114",
                    "--models-dir",
                    ".",
                ]
            )
            self.assertEqual(run.call_args.kwargs["host"], "127.0.0.1")
            self.assertEqual(run.call_args.kwargs["port"], 8114)
            self.assertEqual(local.speech.MODELS, local.Path.cwd())
            origin = "http://127.0.0.1:8114"
            with TestClient(run.call_args.args[0], base_url=origin) as client:
                caps = client.get("/api/brain").json()
                self.assertEqual(caps["model"], ENV["OPENLIVE_LLM_MODEL"])
                self.assertEqual(caps["voice"], "kokoro")
                self.assertEqual(client.post("/api/decide", json=LIVE).status_code, 403)
                post.assert_not_called()
                headers = {"Origin": origin, "X-OpenLive": "studio"}
                self.assertEqual(
                    client.post("/api/decide", json=LIVE, headers=headers).json(), DECISION
                )
                post.assert_called_once()
                self.assertEqual(post.call_args.args[0], BASE + "chat/completions")

    def test_legacy_alias_and_custom_qs_model(self):
        for flags in (["--deepseek"], ["--llm", "qs"]):
            with (
                patch.dict(os.environ, {**ENV, "OPENLIVE_QS_MODEL": "new-qs"}, clear=True),
                patch.object(local.speech, "kokoro"),
                patch.object(local.uvicorn, "run") as run,
                patch.object(llm, "post") as post,
            ):
                local.main(["--voice", "kokoro", *flags])
                self.assertEqual(run.call_args.kwargs["port"], 8113)
                with TestClient(run.call_args.args[0], base_url="http://127.0.0.1:8113") as client:
                    caps = client.get("/api/brain").json()
                    self.assertEqual((caps["model"], caps["voice"]), ("new-qs", "kokoro"))
                post.assert_not_called()

    def test_no_reuse_of_qs_credentials_or_arbitrary_qs_urls(self):
        with patch.dict(os.environ, ENV, clear=True):
            del os.environ["OPENLIVE_LLM_API_KEY"]
            with self.assertRaisesRegex(ValueError, "OPENLIVE_LLM_API_KEY"):
                local.configured_model("openai-compatible", None)
            self.assertEqual(os.environ["OPENLIVE_API_KEY"], QS.key)
        with self.assertRaises(ValueError):
            local.create_app(BASE + "chat/completions", QS.key)

    def test_invalid_settings_fail_before_requests(self):
        for url in (
            "",
            "http://inference.example/v1",
            "http://localhost.example/v1",
            "http://127.0.0.1@other.example/v1",
            "http://[::1]other.example/v1",
            "https://name:password@example.org/v1",
            "https://example.org:99999/v1",
            "https://example.org/v1?key=value",
            "https://example.org/v1#secret",
            "https://example.org/\n",
            BASE + "chat/completions",
            "file:///tmp/model",
        ):
            with self.subTest(url=url), self.assertRaises(ValueError):
                llm.ChatModel("openai-compatible", url, "demo", SECRET)
        for name in ("", "   ", "a\nb", SECRET):
            with self.subTest(name=name), self.assertRaises(ValueError):
                llm.ChatModel("openai-compatible", BASE, name, SECRET)


class CompatibleTests(unittest.TestCase):
    def setUp(self):
        with patch.dict(os.environ, ENV, clear=True):
            self.model = local.configured_model("openai-compatible", "kokoro")
        origin = "http://" + local.ADDRESS
        self.client = self.enterContext(
            TestClient(
                local.create_app(model=self.model),
                base_url=origin,
                headers={"Origin": origin, "X-OpenLive": "studio"},
            )
        )

    def test_model_is_shared_by_decisions_and_optional_smart_research(self):
        with patch.object(llm, "post", side_effect=[reply(DECISION), reply([])]) as post:
            status = self.client.get("/api/brain")
            self.assertEqual(status.json()["model"], ENV["OPENLIVE_LLM_MODEL"])
            self.assertEqual(self.client.get("/llm.py").status_code, 404)
            for private in [BASE, SECRET]:
                self.assertNotIn(private, status.text)
                self.assertNotIn(private, repr(self.model))
            post.assert_not_called()
            self.assertEqual(self.client.post("/api/decide", json=LIVE).json(), DECISION)
            res = self.client.post("/api/research", json={**BATCH, "smart": True})
            self.assertEqual(res.json()["suggestions"], [])
            self.assertEqual(post.call_count, 2)
            for call in post.call_args_list:
                url, headers, data = call.args
                self.assertEqual(url, BASE + "chat/completions")
                self.assertEqual(headers, {"Authorization": "Bearer " + SECRET})
                self.assertEqual(data["model"], ENV["OPENLIVE_LLM_MODEL"])
                self.assertEqual([m["role"] for m in data["messages"]], ["system", "user"])
                self.assertNotIn(SECRET, str(data))

    def test_loopback_needs_no_key_or_proxy_and_does_not_follow_redirects(self):
        for host in ("127.0.0.1", "localhost", "[::1]"):
            base = f"http://{host}:11434/v1"
            model = llm.ChatModel("openai-compatible", base, "demo", "")
            with patch("urllib.request.build_opener") as build:
                response = build.return_value.open.return_value.__enter__.return_value
                response.read.return_value = json.dumps(reply(DECISION)).encode()
                self.assertEqual(json.loads(model.complete(LIVE, "prompt")), DECISION)
                redirect, proxy = build.call_args.args
                self.assertIsInstance(redirect, llm.NoRedirect)
                self.assertIsInstance(proxy, ProxyHandler)
                self.assertEqual(proxy.proxies, {})
                request = build.return_value.open.call_args.args[0]
                self.assertEqual(request.full_url, base + "/chat/completions")
                self.assertEqual(set(request.headers), {"Content-type"})

    def test_malformed_or_sensitive_response_never_reaches_the_room(self):
        for summary in (SECRET, "<THINK>hidden", "invalid"):
            content = json.dumps({**DECISION, "summary": summary})
            if summary == SECRET:
                content = content.replace(SECRET, r"\u006fnly-for-compatible")
            if summary == "invalid":
                content = "not JSON"
            with patch.object(
                llm, "post", return_value={"choices": [{"message": {"content": content}}]}
            ):
                res = self.client.post("/api/decide", json=LIVE)
                self.assertEqual(res.status_code, 502)
                self.assertNotIn(SECRET, res.text)
                self.assertNotIn(BASE, res.text)
