"""Reuse AVA-19's local rendezvous and verified MP4 writer without opening a port."""

import json
import os
import sys
from pathlib import Path
from unittest.mock import patch

import torch
import torch.distributed as dist

sys.path.insert(0, os.environ["PHOTO_FRAMES"])
import worker as frames


def generate(model, **settings):
    rank = dist.get_rank()
    dist.barrier()
    for i, (length, clips) in enumerate(json.loads(Path("plan.json").read_text())):
        audio = Path(f"drive{i}.wav" if i else "drive.wav").resolve()
        with patch.object(pipeline, "dist", frames.Blocks(rank)):
            video, _ = original(model, **dict(settings, num_repeat=clips, audio_path=str(audio)))
        if rank == frames.VAE:
            frames.silent(video, length)
            Path("driver.mp4").rename(f"{i}.mp4")
        del video
        # A new line always starts at the same still, with no previous motion context.
        model.kv_cache1 = model.crossattn_cache = None
        model._sampler_timesteps = model._sampler_sigmas = None
        model.vae.model.clear_cache()
        model.vae.model.first_decode = model.vae.model.first_encode = True
        torch.cuda.synchronize()
        dist.barrier()
    raise frames.Complete


if __name__ == "__main__":
    torch.cuda.set_device(int(os.environ["LOCAL_RANK"]))
    from liveavatar.models.wan import causal_s2v_pipeline_tpp as pipeline
    from minimal_inference import s2v_streaming_interact as entry

    original = pipeline.WanS2V.generate
    args = entry._parse_args()
    config = entry.training_config_parser(args.training_config)
    try:
        with (
            patch.object(entry, "dist", frames.LocalGroup()),
            patch.object(pipeline.WanS2V, "generate", generate),
        ):
            entry.generate(args, config)
    except frames.Complete:
        dist.destroy_process_group()
