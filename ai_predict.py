"""Gán nhãn lại bằng YOLO đã train + SAM 2.1 vẽ mép. Chạy bằng venv có GPU:
    D:\\the_spike_ai\\venv\\Scripts\\python.exe ai_predict.py <thư_mục_dự_án> <model_yolo.pt> <thư_mục_ra> <ID> [ID ...]
1) YOLO dự đoán theo ô 640 px (chồng nhau) ở độ phân giải gốc, ghép thành mặt nạ từng lớp.
2) Mỗi mảnh YOLO trong từng ô: SAM nhận khung + điểm dương trong mảnh + điểm âm ở nền gần và lớp khác;
   giữ phần SAM nằm trong hành lang 6 px quanh mảnh YOLO. SAM bất thường (diện tích lệch xa) thì giữ YOLO.
3) Ghép theo ưu tiên đường băng > đường lăn > đường giao thông, làm sạch, xuất polygon pixel đúng định dạng
   sam_gan_nhan.py (để sam_sang_geojson.py đổi sang GeoJSON) và ảnh xem trước.
"""
import json, os, sys, time
from pathlib import Path
os.environ.setdefault("YOLO_VERBOSE", "False")
import cv2
import numpy as np
from PIL import Image

TILE, STEP = 640, 512
SAM_PT = Path(__file__).resolve().parent / "models" / "sam2.1_b.pt"
COLORS = {1: (255, 40, 40), 2: (48, 164, 108), 3: (40, 140, 255)}
MIN_AREA = 30


def starts(n):
    s = list(range(0, max(1, n - TILE + 1), STEP))
    if s[-1] + TILE < n:
        s.append(n - TILE)
    return s


def spread(cand, k):
    """Chọn k điểm trải đều dọc trục chính của tập điểm (y, x)."""
    if len(cand) <= k:
        return cand
    c = cand - cand.mean(0)
    _, _, vt = np.linalg.svd(c[:2000].astype(np.float32), full_matrices=False)
    order = np.argsort(c @ vt[0])
    return cand[order[np.linspace(0, len(order) - 1, k).astype(int)]]


def main():
    from ultralytics import YOLO
    from ultralytics.models.sam import SAM2Predictor
    proj, model_path, out = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
    ids = sys.argv[4:]
    out.mkdir(parents=True, exist_ok=True)
    use_unet = model_path.lower().endswith(".pth")           # .pth = U-Net phân đoạn theo pixel (ai_unet.py)
    if use_unet:
        import torch
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from ai_unet import load_model, predict_probs
        dev = "cuda" if torch.cuda.is_available() else "cpu"
        unet = load_model(model_path, dev)
    else:
        yolo = YOLO(model_path)
    sam = SAM2Predictor(overrides=dict(conf=0.0, task="segment", mode="predict", imgsz=1024, model=str(SAM_PT), verbose=False))
    rng = np.random.default_rng(0)
    for iid in ids:
        t0 = time.time()
        rgb = np.array(Image.open(proj / "anh_goc" / f"{iid}.tif").convert("RGB"))
        H, W = rgb.shape[:2]
        ym = np.zeros((3, H, W), np.uint8)                      # mặt nạ model từng lớp
        if use_unet:
            cls_map = predict_probs(unet, rgb, dev).argmax(0)
            for c in range(3):
                ym[c] = (cls_map == c + 1).astype(np.uint8)
        for y0 in ([] if use_unet else starts(H)):
            for x0 in starts(W):
                r = yolo.predict(rgb[y0:y0 + TILE, x0:x0 + TILE], imgsz=TILE, conf=0.25, retina_masks=True, verbose=False)[0]
                if r.masks is None:
                    continue
                for k, poly in enumerate(r.masks.xy):
                    if len(poly) >= 3:
                        cv2.fillPoly(ym[int(r.boxes.cls[k])], [(poly + [x0, y0]).round().astype(np.int32)], 1)
        raw = rgb.astype(np.float32)                             # ảnh xem trước bản thô của model (trước SAM)
        for c in (2, 1, 0):
            raw[ym[c] > 0] = raw[ym[c] > 0] * 0.45 + np.array(COLORS[c + 1]) * 0.55
        Image.fromarray(raw.clip(0, 255).astype(np.uint8)).save(out / f"{iid}_model_preview.png")
        final = np.zeros_like(ym)
        n_sam = n_yolo = 0
        ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))  # hành lang ~6 px quanh mảnh YOLO
        for y0 in starts(H):
            for x0 in starts(W):
                win = ym[:, y0:y0 + TILE, x0:x0 + TILE]
                if not win.any():
                    continue
                crop = rgb[y0:y0 + TILE, x0:x0 + TILE]
                sam.set_image(crop[:, :, ::-1].copy())          # SAM2Predictor nhận ảnh BGR như cv2
                anyc = win.max(0)
                for c in range(3):
                    n, lab, st, _ = cv2.connectedComponentsWithStats(win[c], 8)
                    for j in range(1, n):
                        if st[j, cv2.CC_STAT_AREA] < MIN_AREA:
                            continue
                        comp = (lab == j).astype(np.uint8)
                        x, y, w, h = st[j, :4]
                        dist = cv2.distanceTransform(comp, cv2.DIST_L2, 3)
                        pos = spread(np.argwhere(dist >= max(1.0, 0.6 * dist.max())), 6)
                        ring = cv2.dilate(comp, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41))) & (1 - cv2.dilate(anyc, ker))
                        negc = np.argwhere(ring > 0)
                        neg = negc[rng.choice(len(negc), min(4, len(negc)), replace=False)] if len(negc) else np.zeros((0, 2), int)
                        other = np.argwhere((win[[k for k in range(3) if k != c]].max(0) > 0) & (dist == 0))
                        if len(other):
                            neg = np.vstack([neg, other[rng.choice(len(other), min(3, len(other)), replace=False)]])
                        pts = np.vstack([pos, neg])[:, ::-1].astype(float).tolist()          # (x, y)
                        lbl = [1] * len(pos) + [0] * len(neg)
                        corridor = cv2.dilate(comp, ker)
                        use = comp
                        try:
                            res = sam(bboxes=[[float(x), float(y), float(x + w), float(y + h)]], points=[pts], labels=[lbl])
                            md = res[0].masks.data.cpu().numpy() if res[0].masks is not None else None
                            if md is not None and len(md):
                                m = (md[0] > 0.5).astype(np.uint8) & corridor
                                ratio = m.sum() / max(1, comp.sum())
                                inter = (m & comp).sum() / max(1, comp.sum())
                                if 0.6 <= ratio <= 1.7 and inter >= 0.5:
                                    use = m
                        except Exception as e:
                            print("  SAM lỗi:", e, flush=True)
                        if use is comp:
                            n_yolo += 1
                        else:
                            n_sam += 1
                        final[c, y0:y0 + TILE, x0:x0 + TILE] |= use
                sam.reset_image()
        # làm sạch và ghép theo ưu tiên (đường băng đè đường lăn đè đường giao thông)
        cmap = np.zeros((H, W), np.uint8)
        for c in (2, 1, 0):
            m = cv2.morphologyEx(final[c], cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
            cmap[m > 0] = c + 1
        objs = []
        for cls in (1, 2, 3):
            m = (cmap == cls).astype(np.uint8)
            n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
            for j in range(1, n):
                if st[j, cv2.CC_STAT_AREA] < MIN_AREA:
                    continue
                comp = (lab == j).astype(np.uint8)
                cnts, hier = cv2.findContours(comp, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
                if hier is None:
                    continue
                hier = hier[0]
                polys = []
                for i, cn in enumerate(cnts):
                    if hier[i][3] != -1 or cv2.contourArea(cn) < 12:
                        continue
                    ext = cv2.approxPolyDP(cn, 0.8, True).reshape(-1, 2).tolist()
                    holes, ch = [], hier[i][2]
                    while ch != -1:
                        if cv2.contourArea(cnts[ch]) >= 12:
                            holes.append(cv2.approxPolyDP(cnts[ch], 0.8, True).reshape(-1, 2).tolist())
                        ch = hier[ch][0]
                    if len(ext) >= 3:
                        polys.append({"exterior": ext, "holes": holes})
                if polys:
                    objs.append({"cls": cls, "polygons": polys, "note": ("U-Net + SAM" if use_unet else "YOLO + SAM") + " vẽ lại, cần rà", "method": "UNet+SAM" if use_unet else "YOLO+SAM", "ratio": None})
        (out / f"{iid}_ai.json").write_text(json.dumps({"ID_IMAGE": iid, "width": W, "height": H, "objects": objs}, ensure_ascii=False), encoding="utf-8")
        over = rgb.astype(np.float32)
        for cls, col in COLORS.items():
            over[cmap == cls] = over[cmap == cls] * 0.45 + np.array(col) * 0.55
        Image.fromarray(over.clip(0, 255).astype(np.uint8)).save(out / f"{iid}_ai_preview.png")
        per = ", ".join("lớp %d: %d" % (c, sum(o["cls"] == c for o in objs)) for c in (1, 2, 3))
        print(f"{iid}: {len(objs)} vùng ({per}); "
              f"SAM sửa mép {n_sam} mảnh, giữ YOLO {n_yolo} mảnh; {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
