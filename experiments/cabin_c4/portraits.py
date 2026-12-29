"""Transfer LiveAvatar motion to the approved portrait, then composite C2 and C3."""

import argparse
import os
import pickle
import subprocess
import sys
from pathlib import Path

import body
import cv2 as cv
import motion
from drivers import prepare
from video import DRIVER, FRAMES, private_output, probe, validate, verify


def extract(pipe, path):
    from src.utils.io import load_video

    frames = load_video(str(path))
    crop = pipe.cropper.crop_driving_video(frames)
    if len(crop["frame_crop_lst"]) != FRAMES:
        raise ValueError("Lost part of the motion track")
    small = [cv.resize(f, (256, 256)) for f in crop["frame_crop_lst"]]
    wrapper = pipe.live_portrait_wrapper
    eyes, lips = wrapper.calc_ratio(crop["lmk_crop_lst"])
    return pipe.make_motion_template(wrapper.prepare_videos(small), eyes, lips, output_fps=25)


def render_parts(pipe, args, template, stage, master):
    stage.mkdir()
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-xerror"]
    filters = []
    for i, part in enumerate(motion.parts(template)):
        # LivePortrait's local interchange format. Only read our own fresh files.
        path = stage / f"part{i}.pkl"
        with path.open("xb") as stream:
            pickle.dump(part, stream)
        args.driving = str(path)
        args.output_dir = str(stage)
        video, _ = pipe.execute(args)
        if int(probe(video)[0]["nb_frames"]) != part["n_frames"]:
            raise ValueError("Incomplete render batch")
        cmd += ["-i", video]
        filters.append(f"[{i}:v]trim=start_frame=1:end_frame=163,setpts=PTS-STARTPTS[v{i}]")
    filters.append("[v0][v1][v2][v3][v4]concat=n=5:v=1:a=0[out]")
    result = stage / "face.mp4"
    subprocess.run(
        cmd
        + [
            "-i",
            str(master),
            "-filter_complex",
            ";".join(filters),
            "-map",
            "[out]",
            "-map",
            "5:a",
            "-map_metadata",
            "-1",
            "-c:v",
            "libx264",
            "-crf",
            "15",
            "-threads",
            "10",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-ar",
            "48000",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            str(result),
        ],
        check=True,
    )
    validate(probe(result))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ["liveportrait", "drivers", "image", "master", "out"]:
        parser.add_argument("--" + key, type=Path, required=True)
    args = parser.parse_args()
    if not os.environ.get("CUDA_VISIBLE_DEVICES", "").isdecimal():
        raise SystemExit("Select one permitted GPU for sequential LivePortrait inference")
    cv.setNumThreads(2)
    out = private_output(args.out)
    master = args.master.resolve()
    prepare(master, out / "drive.wav")
    base = args.drivers.resolve() / "calibration/driver.mp4"
    driver = args.drivers.resolve() / "expressive/driver.mp4"
    for path in (base, driver):
        validate(probe(path), DRIVER, audio=False)
        if path.with_name("drive.wav").read_bytes() != (out / "drive.wav").read_bytes():
            raise ValueError("Master does not match the drive audio")
        if path.with_name("input.png").read_bytes() != args.image.read_bytes():
            raise ValueError("Portrait differs from the driving input")
    sys.path.insert(0, str(args.liveportrait.resolve()))
    from inference import (
        ArgumentConfig,
        CropConfig,
        InferenceConfig,
        LivePortraitPipeline,
        partial_fields,
    )

    cfg = ArgumentConfig(
        source=str(args.image.resolve()), driving=str(driver), flag_crop_driving_video=True
    )
    pipe = LivePortraitPipeline(
        partial_fields(InferenceConfig, vars(cfg)), partial_fields(CropConfig, vars(cfg))
    )
    reference = extract(pipe, base)
    raw = extract(pipe, driver)
    points = body.track(driver)
    for name in ("C2", "C3"):
        subtle = name == "C3"
        template = motion.tune(raw, reference, master, subtle=subtle)
        face = render_parts(pipe, cfg, template, out / name, master)
        if subtle:
            stable = out / "stable.mp4"
            body.stabilize(driver, points, stable)
            driver = stable
            points = body.track(driver)
        result = out / f"{name}.mp4"
        body.mix(driver, face, points, body.track(face), result)
        verify(result, face)


if __name__ == "__main__":
    main()
