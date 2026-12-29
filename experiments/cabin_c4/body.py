"""Retain the animated shoulders, damp large gestures, composite the neural face."""

import cv2 as cv
import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter
from video import DRIVER, FRAMES, frame, reader, writer


def track(path):
    import mediapipe as mp

    rows = []
    with (
        reader(path) as cap,
        mp.solutions.face_mesh.FaceMesh(
            static_image_mode=False,
            max_num_faces=1,
            refine_landmarks=True,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        ) as mesh,
    ):
        for i in range(FRAMES):
            im = frame(cap)
            h, w = im.shape[:2]
            im = cv.resize(
                im,
                (round(w * 480 / h), 480),
                interpolation=cv.INTER_AREA if h > 480 else cv.INTER_LINEAR,
            )
            face = mesh.process(cv.cvtColor(im, cv.COLOR_BGR2RGB)).multi_face_landmarks
            if not face:
                raise ValueError(f"Face lost at frame {i}")
            rows.append([(p.x * im.shape[1], p.y * im.shape[0]) for p in face[0].landmark])
    rows = np.array(rows)
    if not np.isfinite(rows).all():
        raise ValueError("Invalid face trajectory")
    return rows


areas = [
    (163, 334, 88, 70),
    (264, 334, 84, 70),
    (355, 322, 64, 50),
    (452, 336, 78, 68),
    (542, 341, 88, 70),
]


def measure(cap):
    res = []
    for i in range(810):
        f = frame(cap)
        g = cv.cvtColor(f, cv.COLOR_BGR2GRAY)
        if not i:
            g0 = g
        row = []
        for cx, cy, w, h in areas:
            x = cx - w // 2
            y = cy - h // 2
            m = cv.matchTemplate(
                g[y - 25 : y + h + 25, x - 28 : x + w + 28],
                g0[y : y + h, x : x + w],
                cv.TM_CCOEFF_NORMED,
            )
            _, q, _, (xx, yy) = cv.minMaxLoc(m)

            def peak(p, idx):
                if 0 < idx < len(p) - 1:
                    a, b, c = p[idx - 1 : idx + 2]
                    return idx + 0.5 * (a - c) / min(float(a - 2 * b + c), -1e-6)
                return idx

            row.append((peak(m[yy], xx) - 28, peak(m[:, xx], yy) - 25, q))
        res.append(row)
    return np.asarray(res)


def filt(x, s=1.6):
    return gaussian_filter1d(x, s, axis=0, mode="nearest")


# Stabilize high-amplitude excursions in the continuous video using tracked rigid motion.
def stabilize(driver, points, out):
    p = points * 0.8
    cc = p[:, [33, 133, 362, 263]].mean(1)
    v = p[:, 263] - p[:, 33]
    roll = np.unwrap(np.arctan2(v[:, 1], v[:, 0]))
    width = np.linalg.norm(v, axis=1)
    x0, y0 = np.median(cc, axis=0)

    def damp(x, amount):
        return (filt(x, 1.15) - np.median(x, axis=0)) * amount + (
            filt(x, 1.15) - filt(x, 2.2)
        ) * 0.50

    dx, dy = damp(cc, 0.27).T
    da = damp(roll, 0.24)
    dz = damp(np.log(width), 0.2)
    with reader(driver) as cap:
        a = measure(cap)
    for j in range(5):
        valid = a[:, j, 2] > 0.81
        for k in range(2):
            a[:, j, k] = np.interp(np.arange(810), np.flatnonzero(valid), a[valid, j, k])
    torso = damp(median_filter(a[:, :, :2], size=(3, 1, 1)), 0.25)
    torso = np.clip(torso, -3.5, 3.5)
    Y, X = np.mgrid[0:384, 0:704].astype(np.float32)

    def smoothstep(u):
        q = np.clip(u, 0, 1)
        return q * q * (3 - 2 * q)

    tx = np.array([62, 163, 264, 355, 452, 542, 644])
    mat = np.array([np.interp(X[0], tx, b) for b in np.eye(7)[1:-1]], np.float32)
    torso = torso.transpose(0, 2, 1) @ mat
    head = smoothstep((148 - abs(X - x0)) / 41) * smoothstep((312 - Y) / 97) * smoothstep(Y / 40)
    upper = smoothstep((Y - 215) / 95)
    # Replace only the largest gestures using flow-interpolated frames of the same moving sweater.
    cuts = [(39, 53), (487, 498), (620, 630), (651, 660), (681, 692), (742, 755)]
    frames = {}
    with reader(driver) as cap:
        for i in range(FRAMES):
            if not cap.grab():
                raise ValueError("Short driver")
            if any(i in pair for pair in cuts):
                frames[i] = cap.retrieve()[1]
    flow = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_MEDIUM)

    def est(a, b):
        return flow.calc(cv.cvtColor(a, cv.COLOR_BGR2GRAY), cv.cvtColor(b, cv.COLOR_BGR2GRAY), None)

    clean = {}
    for left, r in cuts:
        A = frames[left]
        B = frames[r]
        f = est(A, B)
        g = est(B, A)
        for i in range(left + 1, r):
            t = (i - left) / (r - left)
            one = cv.remap(
                A,
                X - f[:, :, 0] * t,
                Y - f[:, :, 1] * t,
                cv.INTER_LINEAR,
                borderMode=cv.BORDER_REPLICATE,
            )
            two = cv.remap(
                B,
                X - g[:, :, 0] * (1 - t),
                Y - g[:, :, 1] * (1 - t),
                cv.INTER_LINEAR,
                borderMode=cv.BORDER_REPLICATE,
            )
            clean[i] = cv.addWeighted(one, 1 - t, two, t, 0)
    # Lower-left region through the shoulder, excluding the chin and neckline.
    band = smoothstep((Y - 208) / 32) * smoothstep(
        (np.minimum(349, 232 + (Y - 220) * 0.86) - X) / 30
    )
    with reader(driver) as cap, writer(out, size=DRIVER, crf=11) as pipe:
        for i in range(810):
            f = frame(cap)
            if i in clean:
                f = (
                    (f + (clean[i].astype(np.float32) - f) * band[:, :, None])
                    .round()
                    .astype("uint8")
                )
            rx = X + head * (dx[i] + dz[i] * (X - x0) - da[i] * (Y - y0)) + upper * torso[i, 0]
            ry = Y + head * (dy[i] + dz[i] * (Y - y0) + da[i] * (X - x0)) + upper * torso[i, 1]
            rgb = cv.remap(
                f,
                rx.astype("float32"),
                ry.astype("float32"),
                cv.INTER_CUBIC,
                borderMode=cv.BORDER_REFLECT,
            )
            pipe.write(rgb.tobytes())


def mix(driver, face, bpoints, apoints, out):
    # Both sources are rendered videos. Track the driver pose, leaving hair, neck and clothing outside the face matte.
    a = apoints * np.array([1280 / 853, 1.5])
    b = bpoints * 1.5 - np.array([20, 0])
    if len(a) != FRAMES or len(b) != FRAMES:
        raise ValueError("Incomplete tracking")
    eyeids = [33, 133, 362, 263]

    def features(p):
        c = p[:, eyeids].mean(1)
        x = p[:, 263] - p[:, 33]
        return c, np.linalg.norm(x, axis=1), np.arctan2(x[:, 1], x[:, 0])

    ca, wa, ta = features(a)
    cb, wb, tb = features(b)

    def sm(x, s):
        return gaussian_filter1d(x, s, axis=0, mode="nearest")

    scale = sm(
        0.45 * wb / wa
        + 0.55 * np.linalg.norm(b[:, 152] - cb, axis=1) / np.linalg.norm(a[:, 152] - ca, axis=1),
        1.9,
    )
    angle = sm(tb - ta, 1.2)
    s = np.sin(angle) * scale
    c = np.cos(angle) * scale
    R = np.stack((c, -s, s, c), axis=1).reshape(-1, 2, 2)
    tr = sm(cb - np.einsum("ijk,ik->ij", R, ca), 1.0)
    land = sm(b, 0.85)
    ids = [
        10,
        338,
        297,
        332,
        284,
        251,
        389,
        356,
        454,
        323,
        361,
        288,
        397,
        365,
        379,
        378,
        400,
        377,
        152,
        148,
        176,
        149,
        150,
        136,
        172,
        58,
        132,
        93,
        234,
        127,
        162,
        21,
        54,
        103,
        67,
        109,
    ]
    with reader(driver) as video, reader(face) as skin, writer(out, audio=face) as pipe:
        for i in range(810):
            base = frame(video)
            src = frame(skin)
            base = cv.resize(
                base[:, (704 - 684) // 2 : 694], (1280, 720), interpolation=cv.INTER_CUBIC
            )
            cx, cy = map(int, land[i, 1])
            x = max(0, cx - 260)
            y = max(0, cy - 300)
            reg = base[y : y + 600, x : x + 520]
            h, w = reg.shape[:2]
            pic = cv.warpAffine(
                src, np.column_stack([R[i], tr[i] - [x, y]]), (w, h), flags=cv.INTER_CUBIC
            )
            polygon = land[i, ids] - [x, y]
            center = land[i, 1] - [x, y]
            polygon = (polygon - center) * [0.946, 0.95] + center
            matte = np.zeros((h, w), np.uint8)
            cv.fillConvexPoly(matte, cv.convexHull(polygon.round().astype(np.int32)), 255)
            mask = (
                cv.resize(
                    cv.GaussianBlur(cv.resize(matte, (w // 4, h // 4)), (25, 25), 4.1), (w, h)
                ).astype(np.float32)[:, :, None]
                / 255
            )
            reg[:] = np.clip(reg * (1 - mask) + pic * mask + 0.5, 0, 255).astype("uint8")
            pipe.write(base.tobytes())
