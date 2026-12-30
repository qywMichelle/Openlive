"""One local five-rank LiveAvatar group, cold silent take then single-flight OLV1."""

import io
import os
import queue
import subprocess
import threading
import time
import wave
from contextlib import nullcontext
from functools import lru_cache
from pathlib import Path
from unittest.mock import patch

import olv1
import torch
import torch.distributed as dist
from PIL import Image

STOP = Path("stop")
CANCEL = Path("cancel")
AUDIO = Path("current.wav")
VAE = 4


class Complete(Exception):
    """Return from the upstream single-shot entry before its automatic audio mux."""


class Cancelled(Exception):
    """All ranks leave generation at the same point in the pipeline."""


class LocalGroup:
    def __getattr__(self, name):
        return getattr(dist, name)

    def init_process_group(self, **kwargs):
        kwargs["init_method"] = Path("rendezvous").resolve().as_uri()
        dist.init_process_group(**kwargs)


class Blocks(LocalGroup):
    """Single-host, ordered DiT chain. Forward the last pending send before unwinding."""

    def __init__(self, rank):
        self.rank = rank

    def barrier(self):
        # All five workers reach this boundary after conditioning and at the end.
        flag = torch.tensor([int(CANCEL.exists())], device="cuda")
        dist.all_reduce(flag, op=dist.ReduceOp.MAX)
        if flag.item():
            raise Cancelled

    def send(self, tensor, dst):
        # Only the head of the chain can introduce a cancellation. The control
        # element travels in the same NCCL message as its corresponding block.
        cancel = self.rank == 0 and CANCEL.exists()
        packet = torch.cat((tensor.new_full((1,), int(cancel)), tensor.flatten()))
        dist.send(packet, dst)
        if cancel:
            raise Cancelled

    def recv(self, tensor, src):
        packet = tensor.new_empty(tensor.numel() + 1)
        dist.recv(packet, src)
        if packet[0].item():
            if self.rank != VAE:
                dist.send(packet, self.rank + 1)
            raise Cancelled
        tensor.copy_(packet[1:].view_as(tensor))


def jpeg(frame):
    image = Image.fromarray(frame)
    for quality in (90, 80, 65):
        buf = io.BytesIO()
        image.save(buf, format="JPEG", quality=quality, progressive=False)
        if buf.tell() <= olv1.MAX_JPEG:
            return buf.getvalue()
    raise ValueError("Frame exceeds the protocol limit")


def drive(pcm):
    samples = len(pcm) // 2
    frames = (samples + 959) // 960
    clips = (frames + 3 + 47) // 48
    raw = subprocess.check_output(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-xerror",
            "-f",
            "s16le",
            "-ar",
            "24000",
            "-ac",
            "1",
            "-i",
            "pipe:0",
            "-ar",
            "48000",
            "-f",
            "s16le",
            "pipe:1",
        ],
        input=pcm.ljust(128, b"\0"),
    )[: samples * 4]
    if len(raw) != samples * 4:
        raise ValueError("Unexpected resampled length")
    with wave.open(str(AUDIO), "wb") as out:
        out.setparams((1, 2, 48000, 0, "NONE", ""))
        out.writeframes(raw + bytes(clips * 48 * 3840 - len(raw)))
    return frames, clips


class Job:
    def __init__(self, pcm, emit, cancelled):
        self.pcm = pcm
        self.emit = emit
        self.cancelled = cancelled
        self.done = threading.Event()


def log(*fields):
    print("OL", round(time.monotonic(), 5), *fields, flush=True)


def decode_hook(decode, job, frames):
    sent = 0
    first = True

    def stream(latents):
        nonlocal first, sent
        result = decode(latents)
        if latents.shape[2] == 7:  # Upstream VAE priming input, never visible.
            return result
        block = result[0][:, -12:]
        if first:
            block = block[:, 3:]
            first = False
        if sent >= frames or (job and job.cancelled.is_set()):
            return result
        batch = block[:, : frames - sent].permute(1, 2, 3, 0)
        rgb = ((batch + 1) * 127.5).round().clamp(0, 255).byte().cpu().numpy()
        log("rgb", sent, len(rgb))
        if job:
            for frame in rgb:
                if job.cancelled.is_set():
                    break
                try:
                    job.emit(jpeg(frame))
                except (OSError, ValueError):
                    job.cancelled.set()
                    break
                sent += 1
        else:
            sent += len(rgb)
        return result

    return stream


def silent(video, frames):
    if video.shape[1] < frames or tuple(video.shape[2:]) != (384, 704):
        raise ValueError("Short or unexpected driver")
    log("raw", video.shape[1])
    pixels = ((video[:, :frames].permute(1, 2, 3, 0) + 1) * 127.5).round().clamp(0, 255).byte()
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-xerror",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            "704x384",
            "-r",
            "25",
            "-i",
            "pipe:0",
            "-an",
            "-c:v",
            "libx264",
            "-crf",
            "13",
            "-threads",
            "4",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            "driver.mp4",
        ],
        input=pixels.contiguous().numpy().tobytes(),
        check=True,
    )
    subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", "driver.mp4", "-f", "null", "-"],
        check=True,
    )
    log("cold_verified")


def generate(model, **settings):
    rank = dist.get_rank()
    tasks = queue.Queue(maxsize=1)

    # For the lifetime of this group, prompt, authorized image, resolution,
    # and neutral motion history are fixed. Never cache audio or generated frames.
    model.encode_prompt = lru_cache(maxsize=1)(model.encode_prompt)
    encode = model.vae.encode
    reference = {}

    def encode_fixed(inputs):
        key = tuple(inputs.shape)
        if key not in reference:
            reference[key] = encode(inputs)
        return reference[key]

    model.vae.encode = encode_fixed

    def produce(pcm, emit, cancelled):
        job = Job(pcm, emit, cancelled)
        CANCEL.unlink(missing_ok=True)
        try:
            tasks.put_nowait(job)
            while not job.done.wait(0.01):
                if cancelled.is_set():
                    CANCEL.touch()
                    job.done.wait()
                    return
        finally:
            CANCEL.unlink(missing_ok=True)

    def run(frames, clips, job=None):
        vae = model.vae
        hook = decode_hook(vae.stream_decode, job, frames)
        options = dict(settings, num_repeat=clips)
        if online:
            options["audio_path"] = str(AUDIO)
        scope = patch.object(vae, "stream_decode", hook) if rank == VAE else nullcontext()
        try:
            with patch.object(pipeline, "dist", Blocks(rank)), scope:
                video, _ = original(model, **options)
            if not online and rank == VAE:
                silent(video, frames)
        except Cancelled:
            log("cancelled", rank)
        finally:
            model.kv_cache1 = model.crossattn_cache = None
            model._sampler_timesteps = model._sampler_sigmas = None
            vae.model.clear_cache()
            vae.model.first_decode = vae.model.first_encode = True
            torch.cuda.synchronize()
            dist.barrier()
            log("peak", rank, torch.cuda.max_memory_allocated(), torch.cuda.max_memory_reserved())

    online = False
    dist.barrier()
    if rank == VAE:
        log("loaded")
    run(int(os.environ["COLD_FRAMES"]), settings["num_repeat"])
    online = True
    service = olv1.Server(int(os.environ["OL_PORT"]), produce) if rank == VAE else nullcontext()
    with service as server:
        if server:
            Path("ready").write_text(str(server.port))
            log("ready")
        while True:
            frames = clips = 0
            job = None
            if server:
                while not STOP.exists() and time.monotonic() < float(os.environ["OL_END"]):
                    try:
                        job = tasks.get(timeout=0.1)
                    except queue.Empty:
                        continue
                    if job.cancelled.is_set():
                        job.done.set()
                        del job
                        continue
                    log("start")
                    try:
                        frames, clips = drive(job.pcm)
                    except (OSError, subprocess.SubprocessError, ValueError):
                        AUDIO.unlink(missing_ok=True)
                        job.done.set()
                        del job
                        continue
                    break
            counts = torch.tensor([frames, clips], device=model.device, dtype=torch.int32)
            dist.broadcast(counts, src=VAE)
            frames, clips = counts.tolist()
            if not frames:
                break
            run(frames, clips, job)
            if job:
                AUDIO.unlink(missing_ok=True)
                job.done.set()
                log("released")
                del job
    raise Complete


if __name__ == "__main__":
    torch.cuda.set_device(int(os.environ["LOCAL_RANK"]))
    from liveavatar.models.wan import causal_s2v_pipeline_tpp as pipeline
    from minimal_inference import s2v_streaming_interact as entry

    original = pipeline.WanS2V.generate
    args = entry._parse_args()
    config = entry.training_config_parser(args.training_config)
    try:
        with (
            patch.object(entry, "dist", LocalGroup()),
            patch.object(pipeline.WanS2V, "generate", generate),
        ):
            entry.generate(args, config)
    except Complete:
        dist.destroy_process_group()
