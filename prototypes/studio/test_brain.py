import asyncio
import json
import unittest
from unittest.mock import AsyncMock, patch

import llm
import worker
from fastapi import HTTPException
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from relay.app import Link, app, links

QS = llm.ChatModel.qs(
    "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions",
    "sample",
)
CUE = {"topic": "咖啡", "segment": "开场", "question": None, "history": []}


class ModelTests(unittest.TestCase):
    def test_bounded_reply_and_only_final_content(self):
        with patch.object(llm, "post") as post:
            post.return_value = {
                "choices": [{"message": {"content": "你好！", "reasoning_content": "不要显示"}}]
            }
            self.assertEqual(worker.generate(CUE, QS), "你好！")
            url, headers, data = post.call_args.args
            self.assertEqual(url, QS.url)
            self.assertEqual(headers, {"api-key": "sample"})
            self.assertEqual(data["model"], "DeepSeek-V4.1-Flash")
            self.assertEqual(data["chat_template_kwargs"], {"enable_thinking": False})
            self.assertNotIn("sample", str(data))

    def test_qs_options_are_specific_to_deepseek(self):
        other = llm.ChatModel.qs(QS.url, "sample", "other")
        self.assertEqual(other.generation_options(), {})
        self.assertEqual(
            llm.ChatModel(
                "openai-compatible", "http://localhost", QS.name, ""
            ).generation_options(),
            {},
        )

    def test_bad_result(self):
        with patch.object(llm, "post") as post:
            for text in ["", "  ", None, "<think>hidden", "sample"]:
                post.return_value = {"choices": [{"message": {"content": text}}]}
                with self.assertRaises(ValueError):
                    worker.generate(CUE, QS)


class SessionTests(unittest.TestCase):
    def test_no_anonymous_and_no_cross_user(self):
        with TestClient(app) as client:
            self.assertEqual(client.get("/api/brain").status_code, 401)
            headers = {"Decrypted-Userinfo": '{"userId":"bob"}', "X-OpenLive": "studio"}
            links["alice"] = Link()
            links["alice"].seen = float("inf")
            try:
                self.assertFalse(client.get("/api/brain", headers=headers).json()["online"])
                self.assertEqual(
                    client.post("/api/line", headers=headers, json=CUE).status_code, 503
                )
                self.assertEqual(
                    client.post("/api/answer/a", headers=headers, json={"text": "x"}).status_code,
                    410,
                )
                self.assertEqual(client.get("/worker.py", headers=headers).status_code, 404)
                self.assertEqual(client.get("/ai.properties", headers=headers).status_code, 404)
            finally:
                links.clear()


class RelayTests(unittest.IsolatedAsyncioTestCase):
    async def test_delivery_and_late_answer(self):
        link = Link()
        take = asyncio.create_task(link.take())
        await asyncio.sleep(0)
        request = AsyncMock()
        request.is_disconnected.return_value = False
        answer = asyncio.create_task(link.ask(CUE, request))
        job = await asyncio.wait_for(take, timeout=1)
        self.assertEqual(job["input"], CUE)
        link.answer(job["id"], "回答")
        self.assertEqual(await answer, "回答")
        with self.assertRaises(HTTPException):
            link.answer(job["id"], "过期")
        self.assertFalse(link.pending)

    async def test_disconnect_releases_slot(self):
        link = Link()
        link.seen = float("inf")
        request = AsyncMock()
        request.is_disconnected.return_value = True
        with self.assertRaises(HTTPException):
            await link.ask(CUE, request)
        self.assertFalse(link.pending)


OBSERVATION = {
    "topic": "机械键盘",
    "goal": "帮助新手选择键盘",
    "time": 12,
    "plan": ["开场", "对比"],
    "done": ["开场"],
    "memory": "观众关心声音",
    "history": [],
    "pending": 1,
    "messages": [{"id": 1, "author": "小林", "text": "哪款更安静？"}],
    "changes": "有新问题",
    "speaking": None,
    "results": [],
    "products": ["A", "B"],
    "reason": "弹幕",
}
DECISION = {
    "summary": "查询两款键盘参数",
    "calls": [{"name": "get_product", "id": "A"}, {"name": "get_product", "id": "B"}],
}


VIEWER = {"author": "小林", "count": 2, "last_text": "安静吗？", "memory": "预算300元"}
ROOM = {"recent": 3, "participants": 2, "quiet_seconds": 1.5}
LIVE = {
    **OBSERVATION,
    "reason": "准备下一段",
    "room": ROOM,
    "viewers": [VIEWER, {**VIEWER, "author": "阿远", "count": 1, "memory": "预算800元"}],
    "pending": 2,
    "messages": [
        {
            "id": 2,
            "author": "阿远",
            "text": "安静吗？",
            "count": 2,
            "ids": [2, 3],
            "authors": ["阿远", "小林"],
        }
    ],
    "speaking": {"step": "对比", "text": "先看两款的配列。", "spoken": "先看", "reply_to": []},
    "history": [{"spoken": "先说用途。", "authors": ["小林"]}],
}


class DecisionTests(unittest.TestCase):
    def test_only_public_decision(self):
        content = json.dumps({**DECISION, "extra": "not for display"})
        with patch.object(llm, "post") as post:
            post.return_value = {
                "choices": [{"message": {"content": content, "reasoning_content": "hidden"}}]
            }
            self.assertEqual(worker.decide(OBSERVATION, QS), DECISION)
            _, headers, data = post.call_args.args
            self.assertEqual(headers, {"api-key": "sample"})
            self.assertEqual(json.loads(data["messages"][1]["content"]), OBSERVATION)
            self.assertIn("update_plan", data["messages"][0]["content"])
            self.assertNotIn("sample", str(data))

    def test_viewer_tools_only_for_new_runtime(self):
        tool_names = ("update_viewer_memory", "get_viewer_history", "dismiss_messages")
        with patch.object(llm, "post") as post:
            post.return_value = {"choices": [{"message": {"content": json.dumps(DECISION)}}]}
            for cue in (LIVE, OBSERVATION):
                worker.decide(cue, QS)
                messages = post.call_args.args[2]["messages"]
                self.assertEqual(json.loads(messages[1]["content"]), cue)
                for name in tool_names:
                    self.assertEqual(name in messages[0]["content"], cue is LIVE)

    def test_worker_advertises_capability_and_returns_decision(self):
        base = "https://cowork.xiaohongshu.com/s/example/"
        endpoint = (
            "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
        )
        job = {"agent": True, "id": "a" * 32, "input": OBSERVATION}
        model = {"choices": [{"message": {"content": json.dumps(DECISION)}}]}
        with (
            patch.object(llm, "post", side_effect=[job, model, {}, KeyboardInterrupt]) as post,
            patch("builtins.print"),
            self.assertRaises(KeyboardInterrupt),
        ):
            worker.serve(base, endpoint, "sample", "sample-cookie")
        take, inference, answer, _ = post.call_args_list
        self.assertEqual(take.args[1]["X-OpenLive-Agent"], "1")
        self.assertEqual(inference.args[:2], (endpoint, {"api-key": "sample"}))
        self.assertEqual(answer.args[0], base + "api/answer/" + job["id"])
        self.assertEqual(json.loads(answer.args[2]["text"]), DECISION)
        self.assertNotIn("api-key", answer.args[1])

    def test_invalid_decisions(self):
        with patch.object(llm, "post") as post:
            for content in [
                "台词",
                "[]",
                json.dumps({**DECISION, "summary": "sample"}),
                json.dumps({**DECISION, "summary": "<think>hidden"}),
                json.dumps({**DECISION, "calls": []}),
                json.dumps({**DECISION, "calls": DECISION["calls"] * 4}),
                json.dumps({**DECISION, "calls": [{}]}),
            ]:
                post.return_value = {"choices": [{"message": {"content": content}}]}
                with self.assertRaises((ValueError, TypeError)):
                    worker.decide(OBSERVATION, QS)


class AgentRelayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://studio",
            headers={"Decrypted-Userinfo": '{"userId":"alice"}', "X-OpenLive": "studio"},
        )

    async def asyncTearDown(self):
        await self.client.aclose()
        links.clear()

    async def test_full_decision_round_trip(self):
        client = self.client
        take = asyncio.create_task(client.post("/api/next", headers={"X-OpenLive-Agent": "1"}))
        await asyncio.sleep(0)
        self.assertTrue((await client.get("/api/brain")).json()["agent"])
        answer = asyncio.create_task(client.post("/api/decide", json=OBSERVATION))
        job = (await asyncio.wait_for(take, timeout=2)).json()
        self.assertTrue(job["agent"])
        self.assertEqual(job["input"], OBSERVATION)
        url = "/api/answer/" + job["id"]
        other = {"Decrypted-Userinfo": '{"userId":"bob"}'}
        self.assertFalse((await client.get("/api/brain", headers=other)).json()["agent"])
        payload = {"text": json.dumps(DECISION)}
        self.assertEqual((await client.post(url, headers=other, json=payload)).status_code, 410)
        self.assertEqual((await client.post(url, json=payload)).status_code, 200)
        self.assertEqual((await asyncio.wait_for(answer, timeout=2)).json(), DECISION)
        self.assertEqual((await client.post(url, json=payload)).status_code, 410)
        self.assertFalse(links["alice"].pending)

    async def test_legacy_worker_and_bounds(self):
        client = self.client
        link = links["alice"] = Link()
        link.seen = float("inf")
        self.assertFalse((await client.get("/api/brain")).json()["agent"])
        self.assertEqual((await client.post("/api/decide", json=OBSERVATION)).status_code, 503)
        link.agent_seen = link.seen
        for headers, status in [
            ({"Decrypted-Userinfo": ""}, 401),
            ({"X-OpenLive": ""}, 403),
            ({"Decrypted-Userinfo": '{"userId":"bob"}'}, 503),
        ]:
            response = await client.post("/api/decide", headers=headers, json=OBSERVATION)
            self.assertEqual(response.status_code, status)
        for size, status in [(801, 422), (65536, 413)]:
            body = {**OBSERVATION, "memory": "x" * size}
            self.assertEqual((await client.post("/api/decide", json=body)).status_code, status)
        self.assertFalse(link.pending)


class LocalStudioTests(unittest.TestCase):
    def test_live_context_and_rejected_profiles(self):
        import local

        endpoint = (
            "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
        )
        origin = f"http://{local.ADDRESS}"
        with (
            TestClient(
                local.create_app(endpoint, "sample"),
                base_url=origin,
                headers={"Origin": origin, "X-OpenLive": "studio"},
            ) as client,
            patch.object(worker, "decide", return_value=DECISION) as decide,
        ):
            for invalid in [
                {"viewers": [{**VIEWER, "memory": "测" * 201}]},
                {"viewers": [{**VIEWER, "count": "1"}]},
                {"viewers": [VIEWER, VIEWER]},
                {"viewers": [{**VIEWER, "author": str(i)} for i in range(11)]},
                {"room": {**ROOM, "quiet_seconds": -1}},
                {"room": {**ROOM, "participants": 4}},
                {"messages": [{**LIVE["messages"][0], "authors": ["小林"]}]},
            ]:
                with self.subTest(invalid=invalid):
                    response = client.post("/api/decide", json={**LIVE, **invalid})
                    self.assertEqual(response.status_code, 422)
            decide.assert_not_called()
            self.assertEqual(client.post("/api/decide", json=LIVE).json(), DECISION)
            decide.assert_called_once_with(LIVE, llm.ChatModel.qs(endpoint, "sample"))

    def test_research_context_and_retired_viewer(self):
        import local

        endpoint = (
            "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
        )
        origin = f"http://{local.ADDRESS}"
        cue = {
            **LIVE,
            "viewers": [*LIVE["viewers"], {**VIEWER, "author": "云", "last_text": None}],
            "catalog": {"A": "云雀"},
            "covered": ["上一段"],
            "ideas": ["轴体"],
            "researching": False,
            "research": [
                {
                    "query": "安静吗？",
                    "source": "本地预查",
                    "ids": [2, 3],
                    "hits": [{"title": "云雀", "text": "静音", "product": "A"}],
                }
            ],
        }
        with (
            TestClient(
                local.create_app(endpoint, "sample"),
                base_url=origin,
                headers={"Origin": origin, "X-OpenLive": "studio"},
            ) as client,
            patch.object(llm, "post") as post,
        ):
            for asset in (
                "/library.js",
                "/desk.js",
                "/program.js",
                "/shots.js",
                "/rundown.js",
                "/editor.js",
                "/vision.js",
                "/quickstart.js",
            ):
                self.assertEqual(client.get(asset).status_code, 200)
            self.assertEqual(client.get("/research.py").status_code, 404)
            post.return_value = {"choices": [{"message": {"content": json.dumps(DECISION)}}]}
            for body in (cue, LIVE):
                self.assertEqual(client.post("/api/decide", json=body).json(), DECISION)
                messages = post.call_args.args[2]["messages"]
                self.assertEqual(json.loads(messages[1]["content"]), body)
                self.assertEqual('"name":"search"' in messages[0]["content"], body is cue)

    def test_scoped_chat_reply_tool_and_bounds(self):
        import local

        endpoint = (
            "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
        )
        origin = f"http://{local.ADDRESS}"
        recent = {"ids": [1], "text": "云雀 75 的模拟价是 269 元。"}
        context = {"eligible": [2, 3], "recent": [recent]}
        decision = {
            "summary": "小助手文字补答",
            "calls": [{"name": "reply_in_chat", "reply_to": [2, 3], "text": "试试静音轴。"}],
        }
        with (
            TestClient(
                local.create_app(endpoint, "sample"),
                base_url=origin,
                headers={"Origin": origin, "X-OpenLive": "studio"},
            ) as client,
            patch.object(llm, "post") as post,
        ):
            self.assertEqual(client.get("/helper.js").status_code, 200)
            for invalid in [
                {"eligible": list(range(21))},
                {"eligible": ["2"]},
                {"recent": [recent] * 4},
                {"recent": [{**recent, "text": "文" * 121}]},
            ]:
                body = {**LIVE, "chat_helper": {**context, **invalid}}
                self.assertEqual(client.post("/api/decide", json=body).status_code, 422)
            post.assert_not_called()
            post.return_value = {"choices": [{"message": {"content": json.dumps(decision)}}]}
            for body in (LIVE, {**LIVE, "chat_helper": context}):
                self.assertEqual(client.post("/api/decide", json=body).json(), decision)
                messages = post.call_args.args[2]["messages"]
                self.assertEqual(json.loads(messages[1]["content"]), body)
                self.assertEqual("reply_in_chat" in messages[0]["content"], "chat_helper" in body)
            self.assertEqual(post.call_count, 2)

    def test_explicit_loopback_only_and_no_secret_assets(self):
        import local

        endpoint = (
            "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
        )
        origin = f"http://{local.ADDRESS}"
        headers = {"Origin": origin, "X-OpenLive": "studio"}
        with (
            TestClient(local.create_app(endpoint, "sample"), base_url=origin) as client,
            patch.object(worker, "decide", return_value=DECISION) as decide,
        ):
            self.assertIn("agent.js", client.get("/").text)
            self.assertEqual(client.get("/agent.js").status_code, 200)
            self.assertEqual(client.get("/worker.py").status_code, 404)
            self.assertTrue(client.get("/api/brain").json()["agent"])
            for bad in [{}, {**headers, "Host": "other"}, {**headers, "Origin": "http://other"}]:
                response = client.post("/api/decide", json=OBSERVATION, headers=bad)
                self.assertEqual(response.status_code, 403)
            decide.assert_not_called()
            response = client.post("/api/decide", json=OBSERVATION, headers=headers)
            self.assertEqual(response.json(), DECISION)
            decide.assert_called_once_with(OBSERVATION, llm.ChatModel.qs(endpoint, "sample"))


class LocalReplacementTests(unittest.IsolatedAsyncioTestCase):
    async def test_replacement_waits_for_old_upstream_call(self):
        import threading

        import local

        origin = f"http://{local.ADDRESS}"
        endpoint = (
            "https://rai-offline-service.devops.xiaohongshu.com/qs-offline-1-2/v1/chat/completions"
        )
        api = local.create_app(endpoint, "sample")
        started, release = threading.Event(), threading.Event()

        def slow_decision(*args):
            started.set()
            release.wait(timeout=3)
            return DECISION

        async with AsyncClient(
            transport=ASGITransport(app=api),
            base_url=origin,
            headers={"Origin": origin, "X-OpenLive": "studio"},
        ) as client:
            with patch.object(worker, "decide", side_effect=slow_decision):
                first = asyncio.create_task(client.post("/api/decide", json=OBSERVATION))
                self.assertTrue(await asyncio.to_thread(started.wait, 2))
                replacement = asyncio.create_task(client.post("/api/decide", json=OBSERVATION))
                try:
                    await asyncio.wait({replacement}, timeout=0.1)
                    self.assertFalse(replacement.done())
                finally:
                    release.set()
                self.assertEqual((await first).status_code, 200)
                self.assertEqual((await replacement).json(), DECISION)
