"""Track static set landmarks over time, separately from presenter movement."""

import argparse
from pathlib import Path

import cv2 as cv
import numpy as np
from video import FRAMES, frame, probe, reader, validate

rects = {
    "window": (60, 110, 280, 285),
    "post": (322, 70, 88, 346),
    "rail": (176, 438, 143, 113),
    "lamp": (888, 232, 196, 196),
    "lampbase": (936, 420, 100, 113),
    "shelf": (1106, 95, 146, 345),
    "wood": (853, 48, 117, 136),
    "lights": (1064, 16, 179, 87),
}


def subpixel(a, k):
    if k == 0 or k == len(a) - 1:
        return k - 12
    b, c, d = map(float, a[k - 1 : k + 2])
    return k - 12 + 0.5 * (b - d) / min(b - 2 * c + d, -1e-9)


def displacement(first, y, rect):
    x, v, w, h = rect
    patch = first[v : v + h, x : x + w]
    window = y[v - 12 : v + h + 12, x - 12 : x + w + 12]
    scores = cv.matchTemplate(window, patch, cv.TM_CCOEFF_NORMED)
    _, _, _, (u, t) = cv.minMaxLoc(scores)
    return subpixel(scores[t], u), subpixel(scores[:, u], t)


def assess(path):
    validate(probe(path))
    shifts = []
    with reader(path) as cap:
        for i in range(FRAMES):
            y = cv.cvtColor(frame(cap), cv.COLOR_BGR2GRAY)
            if i == 0:
                first = y
            shifts.append([displacement(first, y, r) for r in rects.values()])
    spread = np.ptp(np.percentile(shifts, [5, 95], axis=0), axis=0)
    peaks = np.max(np.abs(shifts), axis=0)
    print(path.name, "x/y p95-p05 and max abs (px)")
    for label, s, p in zip(rects, spread, peaks, strict=True):
        print(label, *np.round([*s, *p], 3))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("videos", nargs="+", type=Path)
    cv.setNumThreads(2)
    for name in cli.parse_args().videos:
        assess(name)
