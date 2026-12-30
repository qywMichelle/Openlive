"""Synthetic CPU checks for AVA-19 timing and cancellation propagation."""

import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import torch
import worker


class PipelineTests(unittest.TestCase):
    def test_padding_and_length(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "test.wav"
            with patch.object(worker, "AUDIO", path):
                for n, frames, clips in [
                    (1, 1, 1),
                    (45 * 960, 45, 1),
                    (45 * 960 + 1, 46, 2),
                    (152436, 159, 4),
                    (153600, 160, 4),
                ]:
                    self.assertEqual(worker.drive(b"\x01\x20" * n), (frames, clips))
                    with wave.open(str(path)) as f:
                        self.assertEqual(f.getframerate(), 48000)
                        self.assertEqual(f.getnframes(), clips * 48 * 1920)
                        self.assertTrue(any(f.readframes(n * 2)))
                        self.assertFalse(any(f.readframes(f.getnframes())))

    def test_block_forward_and_cancel(self):
        # Simulate the ordered local chain, including an in-flight payload that
        # precedes the cancelled block. Never initialize a CUDA process group.
        payloads = []

        def send(tensor, dst):
            payloads.append((tensor.clone(), dst))

        def recv(tensor, src):
            data, dst = payloads.pop(0)
            self.assertEqual(src + 1, dst)
            tensor.copy_(data)

        with (
            tempfile.TemporaryDirectory() as root,
            patch.object(worker, "CANCEL", Path(root) / "cancel"),
            patch.object(worker.dist, "send", send),
            patch.object(worker.dist, "recv", recv),
        ):
            head = worker.Blocks(0)
            value = torch.arange(6).view(2, 3).float()
            head.send(value, 1)
            worker.CANCEL.touch()
            with self.assertRaises(worker.Cancelled):
                head.send(value, 1)
            for rank in range(1, 5):
                stage = worker.Blocks(rank)
                received = torch.zeros_like(value)
                stage.recv(received, rank - 1)
                self.assertTrue(torch.equal(value, received))
                if rank < 4:
                    stage.send(received, rank + 1)
                with self.assertRaises(worker.Cancelled):
                    stage.recv(received, rank - 1)
            self.assertEqual(payloads, [])


if __name__ == "__main__":
    unittest.main()
