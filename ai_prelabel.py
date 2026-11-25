"""AI vẽ sẵn cho AirLabel: U-Net (.pth) phân đoạn theo pixel, rồi (tùy chọn) SAM 2.1 chỉnh mép trong hành lang ~6 px.
Gọi từ sam_worker.py (lệnh "unet"); cũng chạy độc lập để thử:
    <python AI> ai_prelabel.py <ảnh.png|tif> <model.pth> [sam.pt]
Trả danh sách đối tượng: {"code": "DuongBang", "polygons": [[vòng ngoài], [lỗ]...]} theo tọa độ pixel ảnh.
Logic giống ai_predict.py (đã kiểm chứng trên đợt 2), gói thành hàm dùng lại được và giữ model trong bộ nhớ.
"""
import json, sys, time
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
TILE, STEP, MIN_AREA = 640, 512, 30
DEFAULT_CODES = ["DuongBang", "DuongLan", "DuongGiaoThong"]   # kênh 1..3 của U-Net đợt 1
_CACHE = {}


def _starts(n):
    s = list(range(0, max(1, n - TILE + 1), STEP))
    if s[-1] + TILE < n:
        s.append(n - TILE)
    return s


def _spread(cand, k):
    if len(cand) <= k:
        return cand
    c = cand - cand.mean(0)
    _, _, vt = np.linalg.svd(c[:2000].astype(np.float32), full_matrices=False)
    order = np.argsort(c @ vt[0])
    return cand[order[np.linspace(0, len(order) - 1, k).astype(int)]]


def _unet(path):
    key = ("unet", path)
    if key not in _CACHE:
        import torch
        sys.path.insert(0, str(HERE))
        from ai_unet import load_model
        dev = "cuda" if torch.cuda.is_available() else "cpu"
        ck = torch.load(path, map_location="cpu")
        codes = ck.get("codes") if isinstance(ck, dict) else None
        _CACHE[key] = (load_model(path, dev), dev, codes or DEFAULT_CODES)
    return _CACHE[key]


def _sam(path):
    key = ("sam2pred", path)
    if key not in _CACHE:
        from ultralytics.models.sam import SAM2Predictor
        _CACHE[key] = SAM2Predictor(overrides=dict(conf=0.0, task="segment", mode="predict", imgsz=1024, model=str(path), verbose=False))
    return _CACHE[key]


def _polys(comp):
    cnts, hier = cv2.findContours(comp, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    if hier is None:
        return out
    hier = hier[0]
    for i, cn in enumerate(cnts):
        if hier[i][3] != -1 or cv2.contourArea(cn) < 12:
            continue
        ext = cv2.approxPolyDP(cn, 0.8, True).reshape(-1, 2).tolist()
        rings, ch = [ext], hier[i][2]
        while ch != -1:
            if cv2.contourArea(cnts[ch]) >= 12:
                rings.append(cv2.approxPolyDP(cnts[ch], 0.8, True).reshape(-1, 2).tolist())
            ch = hier[ch][0]
        if len(ext) >= 3:
            out.append(rings)
    return out


def prelabel(rgb, unet_path, sam_path=None):
    """rgb: mảng HxWx3 uint8. Trả (objects, thống kê)."""
    from ai_unet import predict_probs
    t0 = time.time()
    unet, dev, codes = _unet(str(unet_path))
    H, W = rgb.shape[:2]
    nc = len(codes)
    cls_map = predict_probs(unet, rgb, dev).argmax(0)
    ym = np.stack([(cls_map == c + 1).astype(np.uint8) for c in range(nc)])
    final = ym.copy()
    n_sam = n_keep = 0
    if sam_path:
        sam = _sam(sam_path)
        final = np.zeros_like(ym)
        rng = np.random.default_rng(0)
        ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
        for y0 in _starts(H):
            for x0 in _starts(W):
                win = ym[:, y0:y0 + TILE, x0:x0 + TILE]
                if not win.any():
                    continue
                sam.set_image(rgb[y0:y0 + TILE, x0:x0 + TILE][:, :, ::-1].copy())
                anyc = win.max(0)
                for c in range(nc):
                    n, lab, st, _ = cv2.connectedComponentsWithStats(win[c], 8)
                    for j in range(1, n):
                        if st[j, cv2.CC_STAT_AREA] < MIN_AREA:
                            continue
                        comp = (lab == j).astype(np.uint8)
                        x, y, w, h = st[j, :4]
                        dist = cv2.distanceTransform(comp, cv2.DIST_L2, 3)
                        pos = _spread(np.argwhere(dist >= max(1.0, 0.6 * dist.max())), 6)
                        ring = cv2.dilate(comp, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41))) & (1 - cv2.dilate(anyc, ker))
                        negc = np.argwhere(ring > 0)
                        neg = negc[rng.choice(len(negc), min(4, len(negc)), replace=False)] if len(negc) else np.zeros((0, 2), int)
                        other = np.argwhere((win[[k for k in range(nc) if k != c]].max(0) > 0) & (dist == 0)) if nc > 1 else np.zeros((0, 2), int)
                        if len(other):
                            neg = np.vstack([neg, other[rng.choice(len(other), min(3, len(other)), replace=False)]])
                        pts = np.vstack([pos, neg])[:, ::-1].astype(float).tolist()
                        lbl = [1] * len(pos) + [0] * len(neg)
                        corridor = cv2.dilate(comp, ker)
                        use = comp
                        try:
                            res = sam(bboxes=[[float(x), float(y), float(x + w), float(y + h)]], points=[pts], labels=[lbl])
                            md = res[0].masks.data.cpu().numpy() if res[0].masks is not None else None
                            if md is not None and len(md):
                                m = (md[0] > 0.5).astype(np.uint8) & corridor
                                ratio, inter = m.sum() / max(1, comp.sum()), (m & comp).sum() / max(1, comp.sum())
                                if 0.6 <= ratio <= 1.7 and inter >= 0.5:      # SAM bất thường thì giữ mảnh U-Net
                                    use = m
                        except Exception as e:
                            print("SAM lỗi:", e, file=sys.stderr, flush=True)
                        if use is comp:
                            n_keep += 1
                        else:
                            n_sam += 1
                        final[c, y0:y0 + TILE, x0:x0 + TILE] |= use
                sam.reset_image()
    # ghép theo ưu tiên: kênh nhỏ (đường băng) đè kênh lớn
    cmap = np.zeros((H, W), np.uint8)
    for c in range(nc - 1, -1, -1):
        m = cv2.morphologyEx(final[c], cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
        cmap[m > 0] = c + 1
    objects = []
    for c in range(nc):
        m = (cmap == c + 1).astype(np.uint8)
        n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
        for j in range(1, n):
            if st[j, cv2.CC_STAT_AREA] < MIN_AREA:
                continue
            for rings in _polys((lab == j).astype(np.uint8)):
                objects.append({"code": codes[c], "polygons": rings})
    return objects, {"giay": round(time.time() - t0, 1), "sam_sua": n_sam, "giu_unet": n_keep, "thiet_bi": dev}


if __name__ == "__main__":
    from PIL import Image
    img = np.array(Image.open(sys.argv[1]).convert("RGB"))
    objs, info = prelabel(img, sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    print(json.dumps({"so_vung": len(objs), **info}, ensure_ascii=False))
