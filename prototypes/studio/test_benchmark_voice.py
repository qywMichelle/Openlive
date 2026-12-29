import json
import unittest
from unittest.mock import Mock

from benchmark_voice import SAMPLE, measure


def segment(start, end, rate):
    return json.dumps({"start": start, "end": end, "rate": rate, "pcm": "AAAAAA=="})


class VoiceBenchmarkTests(unittest.TestCase):
    def test_first_pcm_and_total_use_distinct_timestamps(self):
        voice = Mock()
        voice.stream.return_value = [
            segment(0, 6, 8000),
            segment(6, len(SAMPLE), 16000),
            '{"done":true}',
        ]
        result = measure(voice, iter([0, 0.001, 0.002, 0.003]).__next__)
        voice.stream.assert_called_once_with(SAMPLE)
        self.assertEqual(result["first_pcm_ms"], 1)
        self.assertEqual(result["elapsed_ms"], 3)
        self.assertEqual(result["rtf"], 8)

    def test_incomplete_stream_has_no_result(self):
        for stream in (
            ['{"failed":true}'],
            ['{"done":true}'],
            [segment(0, len(SAMPLE), 8000)],
            [segment(0, 4, 8000), '{"done":true}'],
            [segment(1, len(SAMPLE), 8000), '{"done":true}'],
        ):
            with self.subTest(stream=stream), self.assertRaises(RuntimeError):
                voice = Mock()
                voice.stream.return_value = stream
                measure(voice)
