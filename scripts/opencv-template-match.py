#!/usr/bin/env python3
import argparse
import json
from typing import List


def parse_scales(raw: str) -> List[float]:
    out = []
    for p in (raw or "").split(","):
        p = p.strip()
        if not p:
            continue
        try:
            v = float(p)
            if v > 0:
                out.append(v)
        except Exception:
            pass
    return out or [1.0]


def parse_region(raw: str):
    if not raw:
        return None
    parts = [int(float(x.strip())) for x in raw.split(",")]
    if len(parts) != 4:
        return None
    return {"x0": parts[0], "y0": parts[1], "x1": parts[2], "y1": parts[3]}


def parse_regions(raw: str):
    if not raw:
        return []
    regions = []
    for seg in raw.split(";"):
        seg = seg.strip()
        if not seg:
            continue
        r = parse_region(seg)
        if r:
            regions.append(r)
    return regions


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def match_template(cv2, hay_bgr, ned_bgr, scales, regions):
    h_h, h_w = hay_bgr.shape[:2]
    if not regions:
        regions = [{"x0": 0, "y0": 0, "x1": h_w - 1, "y1": h_h - 1}]

    best = None
    for r in regions:
        x0 = clamp(r["x0"], 0, h_w - 1)
        y0 = clamp(r["y0"], 0, h_h - 1)
        x1 = clamp(r["x1"], x0 + 1, h_w - 1)
        y1 = clamp(r["y1"], y0 + 1, h_h - 1)
        roi = hay_bgr[y0:y1 + 1, x0:x1 + 1]
        if roi.size == 0:
            continue

        for s in scales:
            nw = max(1, int(round(ned_bgr.shape[1] * s)))
            nh = max(1, int(round(ned_bgr.shape[0] * s)))
            if nw > roi.shape[1] or nh > roi.shape[0]:
                continue
            tpl = cv2.resize(ned_bgr, (nw, nh), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
            res = cv2.matchTemplate(roi, tpl, cv2.TM_CCOEFF_NORMED)
            _, max_val, _, max_loc = cv2.minMaxLoc(res)
            score = 1.0 - float(max_val)
            cand = {
                "x": int(x0 + max_loc[0]),
                "y": int(y0 + max_loc[1]),
                "width": int(nw),
                "height": int(nh),
                "score": float(score),
                "scale": float(s),
                "region": {"x0": int(x0), "y0": int(y0), "x1": int(x1), "y1": int(y1)},
            }
            if best is None or cand["score"] < best["score"]:
                best = cand
    return best


def orb_fallback(cv2, hay_bgr, ned_bgr, regions):
    import numpy as np

    hay_gray = cv2.cvtColor(hay_bgr, cv2.COLOR_BGR2GRAY)
    ned_gray = cv2.cvtColor(ned_bgr, cv2.COLOR_BGR2GRAY)
    orb = cv2.ORB_create(nfeatures=700)
    kp2, des2 = orb.detectAndCompute(ned_gray, None)
    if des2 is None or kp2 is None or len(kp2) < 6:
        return None

    h_h, h_w = hay_bgr.shape[:2]
    if not regions:
        regions = [{"x0": 0, "y0": 0, "x1": h_w - 1, "y1": h_h - 1}]

    bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=False)
    best = None

    for r in regions:
        x0 = clamp(r["x0"], 0, h_w - 1)
        y0 = clamp(r["y0"], 0, h_h - 1)
        x1 = clamp(r["x1"], x0 + 1, h_w - 1)
        y1 = clamp(r["y1"], y0 + 1, h_h - 1)
        roi = hay_gray[y0:y1 + 1, x0:x1 + 1]
        if roi.size == 0:
            continue
        kp1, des1 = orb.detectAndCompute(roi, None)
        if des1 is None or kp1 is None or len(kp1) < 6:
            continue

        pairs = bf.knnMatch(des2, des1, k=2)
        good = []
        for pair in pairs:
            if len(pair) != 2:
                continue
            m, n = pair
            if m.distance < 0.78 * n.distance:
                good.append(m)
        if len(good) < 8:
            continue

        src = []
        dst = []
        for m in good:
            src.append(kp2[m.queryIdx].pt)
            p = kp1[m.trainIdx].pt
            dst.append((p[0] + x0, p[1] + y0))
        src_pts = np.array(src, dtype="float32").reshape(-1, 1, 2)
        dst_pts = np.array(dst, dtype="float32").reshape(-1, 1, 2)
        H, mask = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
        if H is None or mask is None:
            continue
        inliers = int(mask.ravel().sum())
        if inliers < 6:
            continue
        corners = np.array(
            [[0, 0], [ned_bgr.shape[1] - 1, 0], [ned_bgr.shape[1] - 1, ned_bgr.shape[0] - 1], [0, ned_bgr.shape[0] - 1]],
            dtype="float32",
        ).reshape(-1, 1, 2)
        proj = cv2.perspectiveTransform(corners, H).reshape(-1, 2)
        min_x = int(max(0, min(p[0] for p in proj)))
        min_y = int(max(0, min(p[1] for p in proj)))
        max_x = int(min(h_w - 1, max(p[0] for p in proj)))
        max_y = int(min(h_h - 1, max(p[1] for p in proj)))
        if max_x <= min_x or max_y <= min_y:
            continue
        inlier_ratio = inliers / max(1, len(good))
        score = 1.0 - min(1.0, inlier_ratio)
        cand = {
            "x": min_x,
            "y": min_y,
            "width": max_x - min_x,
            "height": max_y - min_y,
            "score": float(score),
            "scale": 1.0,
            "region": {"x0": int(x0), "y0": int(y0), "x1": int(x1), "y1": int(y1)},
        }
        if best is None or cand["score"] < best["score"]:
            best = cand
    return best


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", default="multi", choices=["single", "multi", "robust"])
    parser.add_argument("--haystack", required=True)
    parser.add_argument("--needle", required=True)
    parser.add_argument("--scales", default="1")
    parser.add_argument("--region", default="")
    parser.add_argument("--regions", default="")
    parser.add_argument("--max-score", type=float, default=0.2)
    parser.add_argument("--relaxed-max-score", type=float, default=0.26)
    args = parser.parse_args()

    try:
        import cv2
    except Exception as e:
        print(json.dumps({"ok": False, "error": f"opencv-unavailable: {e}"}))
        return

    hay = cv2.imread(args.haystack, cv2.IMREAD_COLOR)
    ned = cv2.imread(args.needle, cv2.IMREAD_COLOR)
    if hay is None or ned is None:
        print(json.dumps({"ok": False, "error": "failed-to-read-images"}))
        return

    scales = parse_scales(args.scales)
    regions = parse_regions(args.regions)
    one_region = parse_region(args.region)
    if one_region:
        regions = [one_region]

    best = match_template(cv2, hay, ned, scales, regions)
    if args.mode == "robust" and (best is None or best["score"] > args.relaxed_max_score):
        orb = orb_fallback(cv2, hay, ned, regions)
        if orb and (best is None or orb["score"] < best["score"]):
            best = orb

    if best is None:
        print(json.dumps({"ok": True, "match": None}))
        return

    confidence = "low"
    if best["score"] <= args.max_score:
        confidence = "high"
    elif best["score"] <= min(args.relaxed_max_score, 0.23):
        confidence = "medium"

    best["confidence"] = confidence
    print(json.dumps({"ok": True, "match": best}))


if __name__ == "__main__":
    main()
