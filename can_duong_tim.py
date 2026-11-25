"""Căn đường tim thô vào giữa mặt đường và ước lượng bề rộng, rồi ghi vào prompts.json.
snap.py <thô.json> <ID> <prompts.json> <preview.png>
thô.json: {"ID": [ {"cls":1,"pts":[[x,y],...],"w":22,"note":"","fix":false}, ... ]}
 - fix=true: giữ nguyên (không căn), dùng cho đoạn ngắn/giao lộ.
Cách căn: lấy màu trung vị dọc đường thô, mỗi 6 px dò theo pháp tuyến ±R tìm dải pixel cùng màu
gần tâm nhất, dời tâm về giữa dải; làm trơn và giảm điểm. Bề rộng = trung vị độ dài dải (kẹp 0,6–1,6 lần w)."""
import json, sys
import numpy as np
from osgeo import gdal
from PIL import Image, ImageDraw
gdal.UseExceptions()

raw_path, img_id, prompts_path, prev_path = sys.argv[1:5]
ds = gdal.Open(rf"D:\LABEL\GanThu_SAM\anh_goc\{img_id}.tif")
A = np.dstack([ds.GetRasterBand(i + 1).ReadAsArray() for i in range(3)]).astype(np.float32)
H, W = A.shape[:2]


def dense(pts, step):
    out = [np.array(pts[0], float)]
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = np.array(a, float), np.array(b, float)
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
        out += [a + (b - a) * k / n for k in range(1, n + 1)]
    return np.array(out)


def sample(p):
    x, y = int(round(p[0])), int(round(p[1]))
    if 0 <= x < W and 0 <= y < H:
        return A[y, x]
    return None


def dp(pts, tol):
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    ab = b - a; L = np.linalg.norm(ab) or 1e-9
    d = np.abs(ab[0] * (pts[:, 1] - a[1]) - ab[1] * (pts[:, 0] - a[0])) / L
    i = int(np.argmax(d))
    if d[i] > tol:
        return np.vstack([dp(pts[:i + 1], tol)[:-1], dp(pts[i:], tol)])
    return np.array([a, b])


def snap(obj):
    w = float(obj["w"])
    P = dense(obj["pts"], 6.0)
    if len(P) < 2:
        return obj["pts"], w, 0.0
    T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    N = np.stack([-T[:, 1], T[:, 0]], 1)
    R = max(w * 0.9, 10)
    offs = np.arange(-R, R + 0.5, 1.0)
    cols = [sample(p) for p in P]
    ref = np.median(np.array([c for c in cols if c is not None]), 0)
    new, widths, shifts = [], [], []
    for p, n in zip(P, N):
        prof = [sample(p + n * o) for o in offs]
        if any(c is None for c in prof):
            new.append(p); continue
        prof = np.array(prof)
        dist = np.linalg.norm(prof - ref, axis=1)
        ok = dist < max(28.0, np.percentile(dist, 30) * 1.6)
        # dải liên tục gần tâm nhất
        idx = np.where(ok)[0]
        if not len(idx):
            new.append(p); continue
        c0 = int(np.argmin(np.abs(offs[idx])))
        i = j = idx[c0]
        while i - 1 >= 0 and ok[i - 1]:
            i -= 1
        while j + 1 < len(ok) and ok[j + 1]:
            j += 1
        width = offs[j] - offs[i] + 1
        if width < 0.4 * w or width > 1.9 * w:      # không rõ dải: giữ nguyên
            new.append(p); continue
        mid = (offs[i] + offs[j]) / 2
        new.append(p + n * mid); widths.append(width); shifts.append(abs(mid))
    new = np.array(new)
    wm = float(np.clip(np.median(widths), 0.8 * w, 1.3 * w)) if widths else w
    sh = float(np.mean(shifts)) if shifts else 0.0
    if len(obj["pts"]) == 2:
        # đoạn thẳng: khớp một đường thẳng (bình phương tối thiểu toàn phần), chiếu hai đầu thô lên
        c = new.mean(0); _, _, vt = np.linalg.svd(new - c); u = vt[0]
        ends = [c + u * np.dot(np.array(p, float) - c, u) for p in obj["pts"]]
        return [[round(float(x), 1), round(float(y), 1)] for x, y in ends], round(wm, 1), sh
    # làm trơn trung bình trượt 5 điểm, giữ hai đầu
    if len(new) >= 5:
        k = np.ones(5) / 5
        sm = np.stack([np.convolve(new[:, d], k, mode="same") for d in (0, 1)], 1)
        sm[:2], sm[-2:] = new[:2], new[-2:]
        new = sm
    new[0], new[-1] = np.array(obj["pts"][0], float) + (new[0] - P[0]), np.array(obj["pts"][-1], float) + (new[-1] - P[-1])
    out = dp(new, 1.2)
    wm = float(np.clip(np.median(widths), 0.8 * w, 1.3 * w)) if widths else w
    return [[round(float(x), 1), round(float(y), 1)] for x, y in out], round(wm, 1), (float(np.mean(shifts)) if shifts else 0.0)


raw = json.load(open(raw_path, encoding="utf-8-sig"))[img_id]
res = []
for k, o in enumerate(raw):
    if o.get("type") == "poly" or o.get("fix"):
        q = {kk: vv for kk, vv in o.items() if kk != "fix"}
        res.append(q); print(f"#{k + 1:<2} lớp {o['cls']} giữ nguyên"); continue
    pts, w, sh = snap(o)
    q = {"cls": o["cls"], "pts": pts, "w": w}
    if o.get("note"):
        q["note"] = o["note"]
    res.append(q)
    print(f"#{k + 1:<2} lớp {o['cls']} w {o['w']} -> {w}, dời tâm TB {sh:.1f} px, {len(o['pts'])} -> {len(pts)} điểm")

pr = json.load(open(prompts_path, encoding="utf-8-sig"))
pr[img_id] = res
open(prompts_path, "w", encoding="utf-8").write(json.dumps(pr, ensure_ascii=False, indent=1))

im = Image.fromarray(A.clip(0, 255).astype(np.uint8)); d = ImageDraw.Draw(im)
C = {1: (255, 40, 40), 2: (255, 170, 0), 3: (40, 140, 255), 4: (190, 80, 255)}
for k, (o, q) in enumerate(zip(raw, res)):
    d.line([tuple(p) for p in o["pts"]], fill=(255, 255, 255), width=1)
    d.line([tuple(p) for p in q["pts"]], fill=C[q["cls"]], width=max(1, int(q.get("w", 3) / 3)))
    d.text(tuple(q["pts"][0]), str(k + 1), fill=(255, 255, 0))
im.save(prev_path)



