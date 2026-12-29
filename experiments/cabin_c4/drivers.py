"""Render the calibration and expressive takes with the upstream five-GPU entry point."""

import argparse
import os
import shutil
import subprocess
import sys
import wave
from pathlib import Path

from video import DRIVER, FRAMES, private_output, probe, validate

CALM = "A warm friendly female host wearing a camel plaid wool scarf and ivory sweater looks directly at the camera and speaks naturally in Mandarin, with precise subtle lip movements, relaxed eyes, a soft smile and natural blinking. Very small head movements. Static camera, stable lighting and stationary snowy window in a cozy wooden cabin."
EXPRESSIVE = "A warm, expressive adult fashion presenter in a cream knit sweater and camel plaid scarf speaks conversationally to the viewer in Mandarin. Her upper body is animated throughout the shot. As she talks she gently leans toward the viewer, shifts her weight, naturally turns her shoulders from side to side, then relaxes back. Her scarf and collar move with her torso as she breathes. She briefly gestures with an open hand near her sweater at chest height and lowers it. She stays centered, smiling with natural eye contact. One continuous medium close-up, locked tripod, steady lighting, cozy wooden cabin with snow outside."


def prepare(master, dest):
    with wave.open(str(master)) as src:
        if (src.getframerate(), src.getsampwidth(), src.getnchannels(), src.getnframes()) != (
            48000,
            2,
            1,
            1555200,
        ):
            raise ValueError("The master must be 32.4 s mono PCM16 at 48 kHz")
        samples = src.readframes(src.getnframes())
    if len(samples) != 3110400:
        raise ValueError("Truncated WAV")
    with wave.open(str(dest), "wb") as out:
        out.setparams((1, 2, 48000, 0, "NONE", ""))
        out.writeframes(samples + bytes((17 * 48 - FRAMES) * 1920 * 2))


def command(repo, ckpt, prompt):
    return [
        sys.executable,
        "-m",
        "torch.distributed.run",
        "--standalone",
        "--nnodes=1",
        "--nproc-per-node=5",
        "--max-restarts=0",
        str(repo / "minimal_inference/s2v_streaming_interact.py"),
        "--ulysses_size",
        "1",
        "--task",
        "s2v-14B",
        "--size",
        "720*400",
        "--base_seed",
        "420",
        "--training_config",
        str(repo / "liveavatar/configs/s2v_causal_sft.yaml"),
        "--offload_model",
        "False",
        "--convert_model_dtype",
        "--prompt",
        prompt,
        "--image",
        "input.png",
        "--audio",
        "drive.wav",
        "--infer_frames",
        "48",
        "--load_lora",
        "--lora_path_dmd",
        str(ckpt / "LiveAvatar/liveavatar.safetensors"),
        "--sample_steps",
        "4",
        "--sample_guide_scale",
        "0",
        "--num_clip",
        "17",
        "--num_gpus_dit",
        "4",
        "--sample_solver",
        "euler",
        "--enable_vae_parallel",
        "--ckpt_dir",
        str(ckpt / "Wan2.2-S2V-14B") + "/",
        "--fp8",
        "--save_file",
        "generated.mp4",
    ]


def check_devices(value):
    devices = value.split(",")
    if (
        len(devices) != 5
        or not all(v.isascii() and v.isdecimal() for v in devices)
        or len({int(v) for v in devices}) != 5
    ):
        raise SystemExit("Set CUDA_VISIBLE_DEVICES to five distinct approved GPU indices")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ["liveavatar", "ckpt", "image", "master", "out"]:
        parser.add_argument("--" + key, required=True, type=Path)
    args = parser.parse_args()
    check_devices(os.environ.get("CUDA_VISIBLE_DEVICES", ""))
    repo = args.liveavatar.resolve()
    out = private_output(args.out)
    env = dict(
        os.environ,
        PYTHONPATH=str(repo),
        HF_HUB_OFFLINE="1",
        TRANSFORMERS_OFFLINE="1",
        TORCH_COMPILE_DISABLE="1",
        ENABLE_COMPILE="false",
        TOKENIZERS_PARALLELISM="false",
    )
    for name, prompt in [("calibration", CALM), ("expressive", EXPRESSIVE)]:
        stage = out / name
        stage.mkdir()
        prepare(args.master, stage / "drive.wav")
        shutil.copyfile(args.image, stage / "input.png")
        subprocess.run(command(repo, args.ckpt.resolve(), prompt), env=env, cwd=stage, check=True)
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-xerror",
                "-i",
                "generated.mp4",
                "-vf",
                "trim=end_frame=810,setpts=PTS-STARTPTS",
                "-an",
                "-c:v",
                "libx264",
                "-crf",
                "13",
                "-pix_fmt",
                "yuv420p",
                "-threads",
                "8",
                "driver.mp4",
            ],
            check=True,
            cwd=stage,
        )
        validate(probe(stage / "driver.mp4"), DRIVER, audio=False)


if __name__ == "__main__":
    main()
