"""Rebuild C4 from the C2 and C3 renders using the original locked-camera recipe."""

import argparse
import hashlib
from pathlib import Path

import cv2 as cv
import numpy as np
from scipy.ndimage import distance_transform_edt
from video import FRAMES, SIZE, frame, private_output, probe, reader, validate, verify, writer

RVM_SHA256 = "072adec3c75a1af773ec35d8b595612f8e3472b7a4b8a210684432b493376852"
SHAPE = (FRAMES, SIZE[1], SIZE[0])


def model_at(path, device):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != RVM_SHA256:
            raise ValueError("Unexpected RVM weights")
    import torch

    torch.set_num_threads(3)
    return torch.jit.load(str(path), map_location=device).eval()


def matte(model, path, dest, device):
    import torch

    alpha = np.memmap(dest, dtype=np.uint8, mode="w+", shape=SHAPE)
    rec = [None] * 4
    with reader(path) as cap, torch.inference_mode():
        for i in range(FRAMES):
            rgb = cv.cvtColor(frame(cap), cv.COLOR_BGR2RGB)
            x = torch.from_numpy(rgb).to(device).permute(2, 0, 1)[None].float() / 255
            for _ in range(6 if i == 0 else 1):
                _, a, *rec = model(x, *rec, 0.5)
            alpha[i] = a[0, 0].mul(255).round().clamp(0, 255).byte().cpu().numpy()
    alpha.flush()
    return alpha


def plate(path, alpha):
    # Keep the same camera frame wherever clear. Only borrow pixels from other
    # times when hair or clothing occludes the background in the reference.
    m = np.min(alpha, axis=0)
    num = np.zeros((*m.shape, 3), np.float32)
    den = np.zeros_like(m, dtype=np.float32)
    with reader(path) as cap:
        for i in range(len(alpha)):
            if not cap.grab():
                raise ValueError("Short background source")
            if i % 4:
                continue
            ok, f = cap.retrieve()
            if not ok:
                raise ValueError("Background decode failed")
            if i == 0:
                hero = f.copy()
            weight = np.square(np.clip(1.0 - (alpha[i].astype(np.float32) - m) / 21, 0, 1))
            weight *= np.clip((40 - alpha[i].astype(np.float32)) / 36, 0, 1)
            num += f * weight[:, :, None]
            den += weight
    mean = num / np.maximum(den[:, :, None], 1e-4)
    known = (den > 0.05) & (m < 27)
    if not known.any():
        raise ValueError("No visible background")
    _, indices = distance_transform_edt(~known, return_indices=True)
    avg = mean[tuple(indices)]
    ref = cv.dilate(alpha[0], cv.getStructuringElement(cv.MORPH_ELLIPSE, (23, 23)))
    frac = cv.GaussianBlur((ref > 1).astype("float32"), (25, 25), 4)[:, :, None]
    return np.clip(hero * (1 - frac) + avg * frac + 0.5, 0, 255).astype("uint8")


# Calibrated for the cream sweater and right sofa in this shot only.
Y, X = np.mgrid[544:720, 860:1082]
LIMIT = np.interp(
    Y,
    [544, 554, 564, 575, 592, 605, 628, 662, 699, 719],
    [915, 942, 959, 981, 1008, 1028, 1040, 1052, 1068, 1071],
)
LUT = np.uint8(np.clip((np.arange(256) - 12) / 155, 0, 1) * 255 + 0.5)


def foreground(f, raw):
    alpha = cv.GaussianBlur(cv.LUT(raw, LUT), (5, 5), 0.88)
    patch = f[544:, 860:1082]
    val = cv.GaussianBlur(cv.cvtColor(patch, cv.COLOR_BGR2GRAY), (7, 7), 1.5)
    knit = np.uint8((val > 164) & (X < LIMIT)) * 255
    kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, (13, 13))
    knit = cv.morphologyEx(knit, cv.MORPH_CLOSE, kernel)
    knit = cv.GaussianBlur(cv.dilate(knit, kernel), (11, 11), 2)
    alpha[544:, 860:1082] = np.maximum(alpha[544:, 860:1082], knit)
    return alpha


def composite(f, ref, alpha):
    out = ref.copy()
    cv.copyTo(f, alpha, out)
    y, x = np.where((alpha > 0) & (alpha < 255))
    w = alpha[y, x, None].astype(np.float32) / 255
    out[y, x] = (ref[y, x] * (1 - w) + f[y, x] * w + 0.5).astype(np.uint8)
    return out


def render(c2, c3, base, person, out):
    bg = plate(c2, base)
    with reader(c3) as cap, writer(out, audio=c3, crf=13, threads=10, locked=True) as pipe:
        for i in range(FRAMES):
            f = frame(cap)
            pipe.write(composite(f, bg, foreground(f, person[i])).tobytes())
    verify(out, c3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("c2", "c3", "rvm", "out"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--device", choices=("cpu", "cuda"), default="cpu")
    args = parser.parse_args()
    cv.setNumThreads(2)
    for path in (args.c2, args.c3):
        validate(probe(path))
    from video import audio_hash

    if audio_hash(args.c2) != audio_hash(args.c3):
        raise ValueError("Expected aligned takes with the same audio")
    out = private_output(args.out)
    model = model_at(args.rvm, args.device)
    base = matte(model, args.c2, out / "base.dat", args.device)
    person = matte(model, args.c3, out / "person.dat", args.device)
    render(args.c2, args.c3, base, person, out / "cabin.mp4")


if __name__ == "__main__":
    main()
