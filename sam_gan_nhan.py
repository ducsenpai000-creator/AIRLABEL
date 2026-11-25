"""Gán nhãn bán tự động bằng SAM 2.1 (Ultralytics) theo đường tim do người gán chỉ ra.

Chạy bằng Python có torch + ultralytics (ví dụ D:\\the_spike_ai\\venv):
    python sam_gan_nhan.py <prompts.json> <thu_muc_anh> <thu_muc_ra> [ID ...]

prompts.json: {"ID_ANH": [ {"cls":1, "pts":[[x,y],...], "w":18, "note":""}, ... ], ...}
    pts = đường tim theo toạ độ pixel ảnh gốc, w = bề rộng ước lượng (pixel).
    Kiểu "poly" (vùng vẽ sẵn, ví dụ lớp 4) đi thẳng ra kết quả, không qua SAM.

Với mỗi đối tượng: chia đường tim thành đoạn ≤ 260 px, cắt cửa sổ quanh đoạn, cho SAM một hộp bao,
điểm dương dọc đường tim và điểm âm trên đường tim của đối tượng khác gần đó. Mặt nạ được giới hạn trong
hành lang quanh đường tim. Nếu kết quả bất thường so với dải ước lượng thì dùng dải ước lượng và ghi chú lại.

Đầu ra: <thu_muc_ra>/<ID>_sam.json  (polygon pixel + lớp + ghi chú + chỉ số chất lượng)
        <thu_muc_ra>/<ID>_sam_preview.png (viền nhãn trên ảnh, để soát nhanh)
"""
import json, math, sys, time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

MODEL_PATH = Path(__file__).resolve().parent / "models" / "sam2.1_b.pt"
SEG_LEN = 260          # độ dài tối đa một đoạn đường tim cho mỗi lần gọi SAM (px)
MARGIN = 72            # lề cửa sổ cắt quanh đoạn (px)
MIN_CROP = 320         # cửa sổ tối thiểu (px)
COLORS = {1: (255, 40, 40), 2: (255, 170, 0), 3: (40, 140, 255), 4: (190, 80, 255)}


def densify(pts, step):
    out = [np.array(pts[0], float)]
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = np.array(a, float), np.array(b, float)
        n = max(1, int(math.ceil(np.linalg.norm(b - a) / step)))
        out += [a + (b - a) * k / n for k in range(1, n + 1)]
    return np.array(out)


def split_polyline(pts, max_len):
    """Chia đường gấp khúc thành các đoạn liên tiếp dài ≤ max_len."""
    dense = densify(pts, 4.0)
    segs, cur, acc = [], [dense[0]], 0.0
    for p in dense[1:]:
        acc += np.linalg.norm(p - cur[-1]); cur.append(p)
        if acc >= max_len:
            segs.append(np.array(cur)); cur, acc = [p], 0.0
    if len(cur) > 1:
        segs.append(np.array(cur))
    return segs


def strip_mask(shape, pts, width):
    m = np.zeros(shape, np.uint8)
    p = np.round(np.array(pts)).astype(np.int32).reshape(-1, 1, 2)
    cv2.polylines(m, [p], False, 1, thickness=max(1, int(round(width))), lineType=cv2.LINE_8)
    return m.astype(bool)


def run_image(model, img_id, objects, img_dir, out_dir):
    rgb = np.array(Image.open(img_dir / f"{img_id}.tif").convert("RGB"))
    H, W = rgb.shape[:2]
    bgr = rgb[:, :, ::-1].copy()
    results = []
    # Đường tim của mọi đối tượng (để lấy điểm âm)
    all_lines = [(k, densify(o["pts"], 12.0)) for k, o in enumerate(objects) if o.get("type", "strip") == "strip"]

    for k, obj in enumerate(objects):
        cls, note = obj["cls"], obj.get("note", "")
        if obj.get("type") == "poly":
            m = np.zeros((H, W), np.uint8)
            cv2.fillPoly(m, [np.round(np.array(obj["pts"])).astype(np.int32)], 1)
            results.append(dict(cls=cls, mask=m.astype(bool), note=note or "Vẽ tay", method="vẽ tay", ratio=None))
            continue
        w = float(obj["w"])
        est = strip_mask((H, W), obj["pts"], w)                     # dải ước lượng
        corr_w = max(w * 1.8, w + 8)                                # hành lang cho phép mặt nạ SAM
        corridor = strip_mask((H, W), obj["pts"], corr_w)
        acc = np.zeros((H, W), bool)
        n_seg = n_fail = 0
        for seg in split_polyline(obj["pts"], SEG_LEN):
            n_seg += 1
            x0, y0 = seg.min(0) - MARGIN; x1, y1 = seg.max(0) + MARGIN
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            half = max((x1 - x0), (y1 - y0), MIN_CROP) / 2
            X0, Y0 = int(max(0, cx - half)), int(max(0, cy - half))
            X1, Y1 = int(min(W, cx + half)), int(min(H, cy + half))
            crop = bgr[Y0:Y1, X0:X1]
            pos = densify(seg.tolist(), 30.0)
            pos = [(px - X0, py - Y0) for px, py in pos if X0 <= px < X1 and Y0 <= py < Y1]
            if len(pos) > 12:
                pos = [pos[i] for i in np.linspace(0, len(pos) - 1, 12).astype(int)]
            neg = []
            for j, line in all_lines:
                if j == k:
                    continue
                for px, py in line:
                    if not (X0 <= px < X1 and Y0 <= py < Y1):
                        continue
                    if np.min(np.linalg.norm(seg - [px, py], axis=1)) < w / 2 + 6:
                        continue          # sát đối tượng đang xét (giao lộ) thì bỏ
                    neg.append((px - X0, py - Y0))
            if len(neg) > 8:
                neg = [neg[i] for i in np.linspace(0, len(neg) - 1, 8).astype(int)]
            hw = w / 2 + 3
            bx0, by0 = seg.min(0) - hw - [X0, Y0]; bx1, by1 = seg.max(0) + hw - [X0, Y0]
            pts = [list(map(float, p)) for p in pos + neg]
            lbl = [1] * len(pos) + [0] * len(neg)
            seg_corr = strip_mask((Y1 - Y0, X1 - X0), (seg - [X0, Y0]).tolist(), corr_w)
            seg_est = strip_mask((Y1 - Y0, X1 - X0), (seg - [X0, Y0]).tolist(), w)
            try:
                # conf=0: không để Ultralytics lọc mặt nạ theo điểm tự đánh giá (đường hẹp thường bị chấm thấp);
                # chất lượng được kiểm bằng tiêu chí hình học bên dưới.
                r = model.predict(crop, bboxes=[[float(bx0), float(by0), float(bx1), float(by1)]],
                                  points=[pts], labels=[lbl], conf=0.0, verbose=False)
                md = r[0].masks.data if r[0].masks is not None else None
                m = md[0].cpu().numpy().astype(bool) if md is not None and len(md) else None
            except Exception as e:
                print(f"    lỗi SAM ở {img_id} đối tượng {k + 1}: {e}")
                m = None
            if m is None or m.shape != crop.shape[:2]:
                acc[Y0:Y1, X0:X1] |= seg_est          # SAM không trả mặt nạ: giữ dải ước lượng
                n_fail += 1
                continue
            mm = m & seg_corr
            ratio = mm.sum() / max(1, seg_est.sum())
            inter = (mm & seg_est).sum() / max(1, seg_est.sum())
            if 0.5 <= ratio <= 1.7 and inter >= 0.5:
                acc[Y0:Y1, X0:X1] |= mm
            else:
                acc[Y0:Y1, X0:X1] |= seg_est          # đoạn bất thường: giữ dải ước lượng
                n_fail += 1
        acc &= corridor
        if cls in (1, 2):
            # Lõi dọc đường tim (rộng nửa bề rộng): tránh mặt nạ bị đứt ở chỗ giao cắt,
            # mép ngoài vẫn do SAM quyết định.
            acc |= strip_mask((H, W), obj["pts"], max(3, w * 0.5))
        # làm sạch: đóng khe nhỏ, bỏ mảnh vụn
        acc = cv2.morphologyEx(acc.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)).astype(bool)
        n, lab, stats, _ = cv2.connectedComponentsWithStats(acc.astype(np.uint8), 8)
        keep = np.zeros_like(acc)
        for i in range(1, n):
            if stats[i, cv2.CC_STAT_AREA] >= 25:
                keep |= lab == i
        ratio = keep.sum() / max(1, est.sum())
        if n_fail == 0:
            method, auto = "SAM", ""
        elif n_fail < n_seg:
            method, auto = "SAM + ước lượng", f"SAM chưa ổn ở {n_fail}/{n_seg} đoạn, đoạn đó giữ hình ước lượng"
        else:
            method, auto = "ước lượng", "SAM không tách được, đang dùng hình ước lượng"
        full_note = "; ".join(x for x in [note, auto] if x)
        results.append(dict(cls=cls, mask=keep, note=full_note, method=method, ratio=round(float(ratio), 2)))
        print(f"  [{img_id}] #{k + 1:<2} lớp {cls}  {method:<16} diện tích/ước lượng = {ratio:.2f}")

    # --- polygon pixel (ranh giới theo mép pixel) ---
    objs = []
    for r in results:
        cnts, hier = cv2.findContours(r["mask"].astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
        if hier is None:
            continue
        hier = hier[0]
        polys = []
        for i, c in enumerate(cnts):
            if hier[i][3] != -1 or cv2.contourArea(c) < 12:
                continue
            ext = cv2.approxPolyDP(c, 0.8, True).reshape(-1, 2).tolist()
            holes = []
            ch = hier[i][2]
            while ch != -1:
                if cv2.contourArea(cnts[ch]) >= 12:
                    holes.append(cv2.approxPolyDP(cnts[ch], 0.8, True).reshape(-1, 2).tolist())
                ch = hier[ch][0]
            if len(ext) >= 3:
                polys.append({"exterior": ext, "holes": holes})
        if polys:
            objs.append({"cls": r["cls"], "polygons": polys, "note": r["note"], "method": r["method"], "ratio": r["ratio"]})
    (out_dir / f"{img_id}_sam.json").write_text(json.dumps({"ID_IMAGE": img_id, "width": W, "height": H, "objects": objs},
                                                           ensure_ascii=False), encoding="utf-8")
    # --- ảnh xem trước ---
    over = rgb.astype(np.float32)
    for r in sorted(results, key=lambda r: -r["cls"]):
        over[r["mask"]] = over[r["mask"]] * 0.45 + np.array(COLORS[r["cls"]]) * 0.55
    prev = over.clip(0, 255).astype(np.uint8)
    for r in results:
        cnts, _ = cv2.findContours(r["mask"].astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(prev, cnts, -1, COLORS[r["cls"]], 1)
    Image.fromarray(prev).save(out_dir / f"{img_id}_sam_preview.png")
    return objs


def main():
    prompts_path, img_dir, out_dir = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    only = set(sys.argv[4:])
    out_dir.mkdir(parents=True, exist_ok=True)
    prompts = json.loads(prompts_path.read_text(encoding="utf-8"))
    from ultralytics import SAM
    model = SAM(str(MODEL_PATH))
    for img_id, objects in prompts.items():
        if only and img_id not in only:
            continue
        t = time.time()
        objs = run_image(model, img_id, objects, img_dir, out_dir)
        print(f"{img_id}: {len(objs)} đối tượng, {time.time() - t:.1f} s")


if __name__ == "__main__":
    main()
