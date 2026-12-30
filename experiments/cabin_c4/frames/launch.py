"""Start only on five already released GPUs. Never stop a pre-existing process."""

import argparse
import hashlib
import os
import shutil
import signal
import subprocess
import sys
import time
import wave
from pathlib import Path

import pynvml as nv

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent / "one_shot")]
import drivers
from prepare import Plan, check_image, fresh, pcm

MASTER = "531edc4441eba0c606888008f02897c206a3fbc7e89953f4fd5823cdcae02fd5"


def inputs(src, reference, run):
    check_image(src / "input.png", reference)
    shutil.copyfile(src / "input.png", run / "input.png")
    check_image(run / "input.png", reference)
    master = src / "master.wav"
    if hashlib.sha256(master.read_bytes()).hexdigest() != MASTER:
        raise ValueError("Expected the verified AVA-12 take")
    samples = pcm(master)
    plan = Plan.for_audio(len(samples))
    if plan.samples > 2 * 153600:
        raise ValueError("Too long")
    data = samples.tobytes() + bytes((plan.clips * 48 * 1920 - plan.samples) * 2)
    with wave.open(str(run / "drive.wav"), "wb") as f:
        f.setparams((1, 2, 48000, 0, "NONE", ""))
        f.writeframes(data)
    return plan


def main(a):
    devices = os.environ["CUDA_VISIBLE_DEVICES"]
    drivers.check_devices(devices)
    nv.nvmlInit()
    cards = [nv.nvmlDeviceGetHandleByIndex(int(i)) for i in devices.split(",")]

    def table():
        return [
            {p.pid: p.usedGpuMemory for p in nv.nvmlDeviceGetComputeRunningProcesses(c)}
            for c in cards
        ]

    if any(table()) or any(nv.nvmlDeviceGetMemoryInfo(c).free < 60 * 2**30 for c in cards):
        raise RuntimeError("Expected five idle devices")
    if not 0 <= a.port <= 65535 or not 0 < a.seconds <= 1800:
        raise ValueError("Invalid local port or window")
    with fresh(a.out) as run:
        plan = inputs(a.src, a.reference, run)
        if "+" in str(run):
            raise ValueError("Ambiguous upstream path")
        (run / "cache").mkdir()
        (run / "tmp").mkdir()
    args = drivers.command(a.liveavatar.resolve(), a.ckpt.resolve(), drivers.EXPRESSIVE)
    args[args.index("--num_clip") + 1] = str(plan.clips)
    cmd = [sys.executable, str(HERE / "worker.py"), *args[args.index("--ulysses_size") :]]
    start = time.monotonic()
    end = start + a.seconds
    env = dict(
        os.environ,
        PYTHONPATH=str(a.liveavatar.resolve()),
        HF_HUB_OFFLINE="1",
        TRANSFORMERS_OFFLINE="1",
        HF_HOME=str(run / "cache"),
        HOME=str(run),
        TMPDIR=str(run / "tmp"),
        TORCH_COMPILE_DISABLE="1",
        ENABLE_COMPILE="false",
        TOKENIZERS_PARALLELISM="false",
        NCCL_SOCKET_IFNAME="lo",
        NCCL_IB_DISABLE="1",
        WORLD_SIZE="5",
        OMP_NUM_THREADS="2",
        PYTHONDONTWRITEBYTECODE="1",
        OL_END=str(end - 20),
        OL_PORT=str(a.port),
        COLD_FRAMES=str(plan.frames),
    )
    workers = []
    try:
        (run / "start").write_text(str(start))
        for rank in range(5):
            with (run / f"rank{rank}.log").open("xb") as log:
                workers.append(
                    subprocess.Popen(
                        cmd,
                        env=dict(env, RANK=str(rank), LOCAL_RANK=str(rank)),
                        cwd=run,
                        stdout=log,
                        stderr=subprocess.STDOUT,
                        start_new_session=True,
                    )
                )
        pids = {p.pid for p in workers}
        with (run / "memory").open("x") as output:
            while any(p.poll() is None for p in workers):
                usage = table()
                if any(set(card) - pids for card in usage):
                    raise RuntimeError("Device conflict")
                if any(p.poll() not in (None, 0) for p in workers):
                    raise RuntimeError("Rank failed")
                if time.monotonic() >= end:
                    raise TimeoutError("Window closed")
                print(
                    round(time.monotonic() - start, 3),
                    *[sum(c.values()) for c in usage],
                    file=output,
                    flush=True,
                )
                time.sleep(0.1)
        if any(p.returncode for p in workers):
            raise RuntimeError("Worker failed")
    finally:
        for p in workers:
            if p.poll() is None:
                os.killpg(p.pid, signal.SIGTERM)
        for p in workers:
            p.wait(timeout=15)
        (run / "ready").unlink(missing_ok=True)
        (run / "current.wav").unlink(missing_ok=True)
        print("elapsed", time.monotonic() - start, "exit codes", [p.returncode for p in workers])


def interrupt(signum, frame):
    raise SystemExit(128 + signum)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, interrupt)
    signal.signal(signal.SIGHUP, interrupt)
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("src", "reference", "liveavatar", "ckpt", "out"):
        parser.add_argument("--" + key, type=Path, required=True)
    parser.add_argument("--seconds", type=int, required=True)
    parser.add_argument("--port", type=int, default=0)
    main(parser.parse_args())
