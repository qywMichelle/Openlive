"""C2/C3 pose filtering and pause-aware articulation for the eight-line take."""

import copy
import wave

import numpy as np
from scipy.ndimage import gaussian_filter1d as smooth
from scipy.spatial.transform import Rotation
from video import FRAMES

# End of each Kokoro sentence, in seconds of the padded master.
STOPS = (
    np.array(
        [
            4.269541666666667,
            8.560625,
            12.148541666666667,
            15.396875,
            19.445291666666666,
            22.89575,
            27.212416666666666,
            31.78804166666667,
        ]
    )
    * 25
)


def ranges(mask):
    edges = np.diff(np.r_[False, mask, False].astype(int))
    return list(zip(np.flatnonzero(edges == 1), np.flatnonzero(edges == -1), strict=True))


def tune(raw, reference, master, *, subtle):
    p = copy.deepcopy(raw)
    eye = np.asarray(p["c_eyes_lst"]).reshape(-1, 2).mean(1)
    lip = np.asarray(p["c_lip_lst"]).ravel()
    if (
        len(eye) != FRAMES
        or len(lip) != FRAMES
        or np.var(lip) < 1e-10
        or not np.all(np.isfinite(lip))
    ):
        raise ValueError("Missing or constant mouth motion")
    if not np.all(np.isfinite(eye)) or np.median(eye) <= 0:
        raise ValueError("Invalid eye tracking")
    N = len(eye)

    x = np.arange(N)
    M = p["motion"]

    def stack(k):
        return np.concatenate([m[k] for m in M], axis=0)

    def filt(arr, sigma):
        return smooth(arr, sigma, axis=0, mode="nearest")

    R = Rotation.from_matrix(stack("R"))
    rot = R.as_rotvec()
    t = stack("t")
    s = stack("scale")
    ex = stack("exp")
    open_level = np.percentile(eye, 70)
    open_mask = eye > open_level * 0.84
    neutral_cost = (
        lip * 30
        + abs(eye - open_level) * 3
        + np.linalg.norm(rot - np.median(rot, 0), axis=1) * 3
        + np.linalg.norm(t - np.median(t, 0), axis=1) * 4
    )
    ref = int(np.argmin(neutral_cost))
    print("anchor", ref, lip[ref], eye[ref])
    stops = STOPS
    candidates = []
    for a, b in ranges(eye < open_level * 0.66):
        i = int(a + eye[a:b].argmin())
        if i < 13 or i > N - 16 or b - a < 2 or eye[i] > 0.46 * open_level:
            continue
        score = (
            1
            - eye[i] / open_level
            + 0.17 * np.exp(-np.min(abs(stops - i)) / 10)
            - 0.028 * abs(b - a - 4)
        )
        candidates.append((score, i, a, b))
    keep = []
    for _, i, _a, _b in sorted(candidates, reverse=True):
        if all(abs(k - i) > 50 for k in keep):
            keep.append(i)
    keep.sort()
    print("blink centers", keep)
    # Retain the driving performance around selected blinks. Reconstruct resting eyelids from nearby open frames.
    ids = [1, 2, 4, 7, 11, 13, 15, 16, 18]
    ex0 = ex[ref].copy()
    # Use the relaxed smile in the calibration take.
    mouth_ids = [6, 12, 14, 17, 19, 20]
    target = reference["motion"][793]["exp"][0, mouth_ids]
    score = (
        np.linalg.norm(ex[:, mouth_ids] - target, axis=(1, 2))
        + lip * 0.4
        + np.maximum(0, open_level * 0.85 - eye) * 0.1
    )
    rest_ref = int(score.argmin())
    print("smile anchor", rest_ref, lip[rest_ref], eye[rest_ref])
    ex0[mouth_ids] = ex[rest_ref, mouth_ids] * 0.75 + target * 0.25
    rest = ex[:, ids].copy()
    for j in range(len(ids)):
        for k in range(3):
            rest[:, j, k] = np.interp(x, x[open_mask], rest[open_mask, j, k])
    blink = np.zeros(N)
    for i in keep:
        weight = np.clip((6 - abs(x - i)) / 3, 0, 1)
        blink = np.maximum(blink, weight)
    expr = filt(ex, 0.6)
    expr[:, ids] = filt(rest, 1.1) + filt((ex[:, ids] - rest) * blink[:, None, None], 0.50)
    expr = expr - ex0
    expr[:, [0, 1, 2, 3, 4, 5, 7, 8, 9, 10]] *= 0.78
    expr[:, [6, 12, 14, 17, 19, 20]] *= 1.10
    # Fade mouth movement only at sentence boundaries that are actually quiet.
    with wave.open(str(master)) as w:
        waveform = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float)
    rms = np.sqrt((waveform.reshape(N, -1) ** 2).mean(1))
    # Estimate the aperture component in the driving expression. Weight it with voicing and preserve the other expression dimensions.
    idx = [3, 5, 6, 10, 12, 14, 17, 19, 20]
    level = np.clip((np.log10(1 + rms) - 1.92) / 1.79, 0, 1)
    speech = filt(0.6 * level + 0.4 * np.roll(level, -1), 0.66)
    slope = np.einsum("i,ijk->jk", lip - lip.mean(), ex[:, idx] - ex[:, idx].mean(axis=0)) / np.sum(
        (lip - lip.mean()) ** 2
    )
    expected = np.minimum(0.24, 0.248 * speech)
    strength = 0.72 + 0.24 * (1.0 - np.clip(speech * 3, 0, 1))
    expr[:, idx] += slope[None, :, :] * ((expected - filt(lip, 0.6)) * strength)[:, None, None]
    env = np.clip(filt((rms > 100).astype(float), 1.6) * 2.5, 0, 1)
    for a, b in ranges(rms < 100):
        if b - a >= 6:
            expr[a:b, [6, 12, 14, 17, 19, 20]] *= 0.13 + 0.87 * env[a:b, None, None]
    edge = np.minimum(np.clip(x / 6, 0, 1), np.clip((N - 1 - x) / 10, 0, 1))
    edge = 0.5 - 0.5 * np.cos(np.pi * edge)
    expr *= edge[:, None, None]
    # A single reference across the whole sequence prevents accumulating relative shifts.
    offset = (R * R[ref].inv()).as_rotvec()
    offset = filt(offset, 1.75) * 0.70 if subtle else filt(offset, 1.05) * 0.96
    offset *= np.minimum(
        1, (0.158 if subtle else 0.235) / np.maximum(np.linalg.norm(offset, axis=1), 1e-6)
    )[:, None]
    Rs = (Rotation.from_rotvec(offset * edge[:, None]) * R[ref]).as_matrix()
    ts = (
        t[ref]
        + np.clip(
            filt(t - t[ref], 1.8 if subtle else 1.3) * (0.34 if subtle else 0.48), -0.018, 0.018
        )
        * edge[:, None]
    )
    ss = (
        s[ref]
        + np.clip(
            filt(s - s[ref], 1.9 if subtle else 1.6) * (0.27 if subtle else 0.38), -0.012, 0.012
        )
        * edge[:, None]
    )
    for i, m in enumerate(M):
        for k, v in [("exp", ex0 + expr[i]), ("R", Rs[i]), ("t", ts[i]), ("scale", ss[i])]:
            m[k] = np.asarray(v, dtype="float32").reshape(m[k].shape)
    return p


def parts(p):
    # Repeat the same neutral anchor before every 162-frame batch.
    for sub in np.array_split(np.arange(FRAMES), 5):
        yield {
            **{
                k: [p[k][0]] + [p[k][i] for i in sub] for k in ("motion", "c_eyes_lst", "c_lip_lst")
            },
            "n_frames": len(sub) + 1,
            "output_fps": 25,
        }
