"""Opt-in rundown text only, isolated from ordinary Agent and cabin settings."""

import io
import json
import unittest
from unittest.mock import Mock, patch

import llm
import local
from fastapi.testclient import TestClient

HEADERS = {"origin": "http://127.0.0.1:8111", "x-openlive": "studio"}
LINE = {
    "question": "",
    "tone": "简明教学",
    "topic": "粉水比",
    "line": "我们先称十五克咖啡粉，看看秤归零没有。",
    "cue": "十五克",
    "previous": [],
}
MATCH = {"question": "冲出来好苦，怎么调？", "choices": ["粉水比怎么选？", "味道太苦怎么办？"]}


class ProgramTests(unittest.TestCase):
    def setUp(self):
        self.model = Mock()
        self.model.name = "example"
        self.client = TestClient(
            local.create_app(program_model=self.model), base_url=HEADERS["origin"]
        )

    def submit(self, data):
        return self.client.post("/api/program/line", headers=HEADERS, json=data)

    def test_narrate_only_from_validated_fields(self):
        self.model.complete.return_value = "看看秤是不是归零了？咱们先称十五克咖啡粉。"
        self.assertEqual(self.submit(LINE).json(), {"text": self.model.complete.return_value})
        self.assertEqual(self.model.complete.call_args.args[0], LINE)
        self.assertNotIn("围巾", self.model.complete.call_args.args[1])

    def test_casual_question_at_end_of_coffee_intro_is_not_a_prohibition(self):
        original = "今天咱们一起冲一杯咖啡。先称十五克咖啡粉，看看手边的秤归零了没有。"
        for reply in [
            "先看秤归零了吗？再称十五克咖啡粉。",
            "称十五克咖啡粉，记得确认秤有没有归零。",
        ]:
            self.model.complete.return_value = reply
            self.assertEqual(self.submit(LINE | {"line": original}).json(), {"text": reply})

    def test_tones_change_the_request_without_changing_the_source(self):
        self.model.complete.return_value = LINE["line"]
        prompts = set()
        for tone in ["自然聊天", "简明教学", "活泼互动"]:
            self.submit(LINE | {"tone": tone})
            data, prompt = self.model.complete.call_args.args
            self.assertEqual(data["line"], LINE["line"])
            prompts.add(prompt)
        self.assertEqual(len(prompts), 3)

    def test_unusable_narration_preserves_original(self):
        for bad in [
            "把粉放在电子秤上。",
            "十五克粉加300克水。",
            "十五克粉加三百克水。",
            "十五克下单立减。",
            "十五克\n额外一段",
            "十五克" * 80,
        ]:
            self.model.complete.return_value = bad
            self.assertEqual(self.submit(LINE).json(), {"text": LINE["line"], "original": True})

    def test_quantities_proportions_and_negation_are_preserved(self):
        for line, changed in [
            ("称15克粉。", "称15斤粉。"),
            ("粉水比一比十五。", "粉水比一比十六。"),
            ("不要加水。", "现在加水。"),
            ("浓度是5%。", "浓度是5。"),
        ]:
            self.model.complete.return_value = changed
            self.assertEqual(self.submit(LINE | {"line": line, "cue": ""}).json()["text"], line)

    def test_private_viewer_details_do_not_reach_model(self):
        for text in ["请联系 138 0013 8000", "１３８-００１３-８０００", "加微信", "a@example.org"]:
            self.assertEqual(self.submit(MATCH | {"question": text}).json(), {"match": 0})
        self.model.complete.assert_not_called()

    def test_match_returns_only_an_in_range_index(self):
        for output, index in [("2", 2), ("0", 0), ("3", 0), ("-1", 0), ("2，自己编的答案", 0)]:
            self.model.complete.return_value = output
            self.assertEqual(self.submit(MATCH).json(), {"match": index})
            self.assertEqual(self.model.complete.call_args.args[0], MATCH)

    def test_invalid_and_cross_origin_requests_do_not_call_provider(self):
        for data in [
            LINE | {"author": "小林"},
            LINE | {"tone": "other"},
            LINE | {"previous": ["a"] * 3},
            MATCH | {"choices": ["q"] * 13},
            MATCH | {"question": ""},
            MATCH | {"answers": ["a"]},
            MATCH | {"endpoint": "http://localhost"},
        ]:
            self.assertEqual(self.submit(data).status_code, 422)
        self.assertEqual(self.submit(LINE | {"line": "a" * 8193}).status_code, 413)
        self.assertEqual(self.client.post("/api/program/line", json=LINE).status_code, 403)
        self.model.complete.assert_not_called()

    def test_provider_is_not_shared_implicitly(self):
        for path in ["/api/cabin/line", "/api/decide", "/api/research"]:
            self.assertEqual(self.client.post(path, headers=HEADERS, json=LINE).status_code, 404)
        for options in [{"model": self.model}, {"cabin": True, "cabin_model": self.model}, {}]:
            other = TestClient(local.create_app(**options), base_url=HEADERS["origin"])
            self.assertNotIn("programModel", other.get("/api/brain").json())
            response = other.post("/api/program/line", headers=HEADERS, json=LINE)
            self.assertEqual(response.status_code, 404)
        self.model.complete.assert_not_called()

    def test_program_maas_does_not_enable_other_services_or_send_idle_requests(self):
        with (
            patch("getpass.getpass", return_value="fake-key"),
            patch.object(local.uvicorn, "run") as run,
            patch.object(llm.urllib.request, "build_opener") as opener,
        ):
            local.main(["--program-maas"])
            client = TestClient(run.call_args.args[0], base_url=HEADERS["origin"])
            caps = client.get("/api/brain").json()
            self.assertEqual(caps["programModel"], "DeepSeek-V4.1-Flash")
            self.assertFalse(caps["online"] or caps["research"])
            self.assertNotIn("qsIdle", caps)
            self.assertNotIn("cabinModel", caps)
            opener.assert_not_called()
            choice = {"delta": {"content": "2"}, "finish_reason": "stop"}
            data = json.dumps({"choices": [choice]}).encode()
            opener.return_value.open.return_value = io.BytesIO(
                b"data: " + data + b"\ndata: [DONE]\n"
            )
            response = client.post("/api/program/line", headers=HEADERS, json=MATCH)
            self.assertEqual(response.json(), {"match": 2})
