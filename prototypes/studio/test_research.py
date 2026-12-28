import json
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import llm
import local
import research
from fastapi.testclient import TestClient

ENDPOINT = "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
URL = "/api/research"
ORIGIN = f"http://{local.ADDRESS}"
HEADERS = {"Origin": ORIGIN, "X-OpenLive": "studio"}
BATCH = {
    "topic": "机械键盘选购指南",
    "messages": [
        {"id": 1, "text": "你好"},
        {"id": 2, "text": "打字很吵吗？"},
        {"id": 3, "text": "办公室怎么买静音键盘？"},
        {"id": 4, "text": "能无线连接吗"},
    ],
}


class ResearchTests(unittest.TestCase):
    def setUp(self):
        research.encyclopedia.cache_clear()
        self.addCleanup(research.encyclopedia.cache_clear)
        self.complete = self.enterContext(patch.object(llm.ChatModel, "complete"))
        self.opener = self.enterContext(patch.object(research.urllib.request, "build_opener"))
        self.client = self.enterContext(
            TestClient(local.create_app(ENDPOINT, "test-only"), base_url=ORIGIN)
        )

    def query(self, **overrides):
        response = self.client.post(URL, headers=HEADERS, json={**BATCH, **overrides})
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_default_uses_no_network_and_merges(self):
        self.assertTrue(self.client.get("/api/brain").json()["research"])
        result = self.query()
        self.assertEqual([s["ids"] for s in result["suggestions"]], [[2, 3], [4]])
        self.assertEqual(self.query(messages=BATCH["messages"][:1], web=True)["suggestions"], [])
        self.complete.assert_not_called()
        self.opener.assert_not_called()

    def test_origin_and_bounded_schema_before_any_work(self):
        batch = {**BATCH, "smart": True, "web": True}
        for headers in ({}, {**HEADERS, "Host": "other"}, {**HEADERS, "Origin": "https://other"}):
            self.assertEqual(self.client.post(URL, headers=headers, json=batch).status_code, 403)
        for invalid in [
            {"topic": "不支持"},
            {"smart": 1},
            {"web": "yes"},
            {"messages": []},
            {"messages": BATCH["messages"] * 3},
            {"messages": [{"id": 2, "text": "a"}] * 2},
            {"messages": [{"id": 2, "text": "a", "author": "me"}]},
            {"messages": [{"id": 1, "text": "a" * 121}]},
            {"messages": [{"id": 0, "text": "a"}]},
        ]:
            response = self.client.post(URL, headers=HEADERS, json={**batch, **invalid})
            self.assertEqual(response.status_code, 422)
        response = self.client.post(URL, headers=HEADERS, content=b"x" * 16385)
        self.assertEqual(response.status_code, 413)
        self.complete.assert_not_called()
        self.opener.assert_not_called()

    def test_model_selects_relevant_comments_only(self):
        self.complete.return_value = '[{"query":"无线连接","ids":[4]}]'
        result = self.query(smart=True)
        self.assertEqual(result["suggestions"], [{"query": "无线连接", "ids": [4], "hits": []}])
        self.complete.assert_called_once()
        self.opener.assert_not_called()

    def test_invalid_model_selection_uses_rules_and_never_echoes_errors(self):
        for raw in [
            "bad",
            '[{"query":"无关内容","ids":[1]}]',
            '[{"query":"静音办公","ids":[999]}]',
            '[{"query":"无线连接","ids":[4],"name":"speak"}]',
        ]:
            self.complete.return_value = raw
            result = self.query(smart=True)
            self.assertIn("关键词", result["notice"])
            self.assertEqual(result["suggestions"][0]["ids"], [2, 3])
        self.complete.side_effect = TimeoutError("private")
        self.assertNotIn("private", str(self.query(smart=True)))
        self.opener.assert_not_called()

    def test_public_term_only_no_credentials_bounded_hits_and_cache(self):
        pages = [
            {"key": "机械键盘", "title": "键盘", "excerpt": "<span>键盘</span>" + "中" * 300},
            {"key": "../fake", "title": "无", "excerpt": "错"},
            {"key": "其他", "title": "无", "excerpt": "错"},
        ]
        call = self.opener.return_value.open
        call.return_value.__enter__.return_value.read.return_value = json.dumps({"pages": pages})
        result = self.query(web=True)
        self.assertEqual(self.query(web=True), result)
        self.complete.assert_not_called()
        self.opener.assert_called_once()
        self.assertIsInstance(self.opener.call_args.args[0], llm.NoRedirect)
        call.assert_called_once()
        request = call.call_args.args[0]
        host = urlsplit(request.full_url)
        self.assertEqual(host.scheme, "https")
        self.assertEqual(host.netloc, "zh.wikipedia.org")
        self.assertEqual(parse_qs(host.query), {"q": ["机械键盘"], "limit": ["2"]})
        self.assertEqual(set(request.headers), {"User-agent"})
        self.assertIsNone(request.data)
        hits = result["suggestions"][0]["hits"]
        self.assertEqual(len(hits), 1)
        self.assertLessEqual(len(hits[0]["text"]), 160)
        self.assertNotIn("<", hits[0]["text"])
        self.assertTrue(hits[0]["url"].startswith("https://zh.wikipedia.org/wiki/"))

    def test_failure_of_web_does_not_drop_suggestions(self):
        self.opener.return_value.open.side_effect = TimeoutError("secret")
        result = self.query(
            topic="手冲咖啡入门", messages=[{"id": 5, "text": "水温几度？"}], web=True
        )
        self.assertIn("不可用", result["notice"])
        self.assertNotIn("secret", str(result))
        self.assertEqual(result["suggestions"], [{"query": "注水和水温", "ids": [5], "hits": []}])

    def test_no_parallel_research_while_previous_job_is_still_busy(self):
        assistant = research.Assistant()
        batch = research.Batch.model_validate({**BATCH, "web": True, "smart": True})
        with assistant.busy:
            self.assertEqual(
                assistant.run(batch, llm.ChatModel.qs(ENDPOINT, "test-only"))["suggestions"], []
            )
        self.complete.assert_not_called()
        self.opener.assert_not_called()

    def test_backoff_after_rate_limit(self):
        from urllib.error import HTTPError

        self.opener.return_value.open.side_effect = HTTPError("test", 403, "", {}, None)
        self.assertIn("限流", self.query(web=True)["notice"])
        self.assertIn("冷却", self.query(web=True)["notice"])
        self.opener.assert_called_once()
