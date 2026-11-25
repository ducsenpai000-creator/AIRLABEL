"""Tiến trình chạy model .pt (SAM, YOLO) cho AirLabel. may_chu.py khởi động bằng Python có torch + ultralytics:
    D:\\the_spike_ai\\venv\\Scripts\\python.exe -u sam_worker.py
Nhận mỗi dòng một lệnh JSON trên stdin, trả mỗi dòng một kết quả JSON có tiền tố @@ trên stdout
(ultralytics có thể in thêm chữ ra stdout; máy chủ bỏ qua dòng không có @@).
  {"cmd":"sam","model":"<đường dẫn .pt>","image":"<đường dẫn ảnh>","box":[x0,y0,x1,y1]|null,"point":[x,y]|null}
  {"cmd":"yolo","model":"...","image":"...","conf":0.25}
  {"cmd":"unet","model":"<đường dẫn .pth>","image":"...","sam":"<đường dẫn SAM .pt>"|null}   (AI vẽ sẵn, ai_prelabel.py)
Đa giác trả về theo tọa độ pixel ảnh: [[vòng ngoài], [lỗ]...], mỗi vòng là [[x,y],...].
"""
import json, os, sys
os.environ.setdefault("YOLO_VERBOSE", "False")
import cv2
import numpy as np

MODELS = {}


def load(path, kind):
    key = (path, kind)
    if key not in MODELS:
        from ultralytics import SAM, YOLO
        MODELS[key] = SAM(path) if kind == "sam" else YOLO(path)
    return MODELS[key]


def polys_from_mask(mask, min_area=12, tol=1.0):
    cnts, hier = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    if hier is None:
        return out
    hier = hier[0]
    ring = lambda c: (cv2.approxPolyDP(c, tol, True).reshape(-1, 2) + 0.5).round(2).tolist()
    for i, c in enumerate(cnts):
        if hier[i][3] != -1 or cv2.contourArea(c) < min_area:
            continue
        ext = ring(c)
        if len(ext) < 3:
            continue
        rings = [ext]
        ch = hier[i][2]
        while ch != -1:
            if cv2.contourArea(cnts[ch]) >= min_area:
                h = ring(cnts[ch])
                if len(h) >= 3:
                    rings.append(h)
            ch = hier[ch][0]
        out.append(rings)
    return out


def do_sam(req):
    m = load(req["model"], "sam")
    kw = {}
    if req.get("box"):
        kw["bboxes"] = [list(map(float, req["box"]))]
    if req.get("point"):
        kw["points"] = [list(map(float, req["point"]))]
        kw["labels"] = [1]
    r = m.predict(req["image"], conf=0.0, verbose=False, **kw)[0]
    if r.masks is None or not len(r.masks.data):
        return {"polygons": []}
    masks = r.masks.data.cpu().numpy() > 0.5
    m = masks[max(range(len(masks)), key=lambda k: masks[k].sum())].astype(np.uint8)
    h, w = m.shape
    if req.get("box"):
        # chỉ giữ phần trong khung (nới 2 px) và bỏ mảnh nhỏ hơn 5% mảnh lớn nhất
        x0, y0, x1, y1 = [int(round(v)) for v in req["box"]]
        keep = np.zeros_like(m); keep[max(0, y0 - 2):min(h, y1 + 3), max(0, x0 - 2):min(w, x1 + 3)] = 1
        m &= keep
        n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
        if n > 2:
            big = st[1:, cv2.CC_STAT_AREA].max()
            m = np.isin(lab, [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] >= 0.05 * big]).astype(np.uint8)
    elif req.get("point"):
        # chỉ giữ mảnh chứa điểm bấm (hoặc mảnh gần điểm nhất)
        px, py = [int(round(v)) for v in req["point"]]
        n, lab, _, cent = cv2.connectedComponentsWithStats(m, 8)
        if n > 2:
            k = lab[min(h - 1, max(0, py)), min(w - 1, max(0, px))]
            if k == 0:
                k = 1 + int(np.argmin(((cent[1:] - [px, py]) ** 2).sum(1)))
            m = (lab == k).astype(np.uint8)
    return {"polygons": polys_from_mask(m)}


def do_yolo(req):
    m = load(req["model"], "yolo")
    r = m.predict(req["image"], conf=float(req.get("conf", 0.25)), verbose=False)[0]
    names, objs = r.names, []
    if r.masks is not None and r.boxes is not None:
        for k, poly in enumerate(r.masks.xy):
            if len(poly) >= 3:
                objs.append({"name": names[int(r.boxes.cls[k])], "conf": float(r.boxes.conf[k]), "polygon": [np.round(poly, 2).tolist()]})
    elif getattr(r, "obb", None) is not None:
        for k, pts in enumerate(r.obb.xyxyxyxy.cpu().numpy()):
            objs.append({"name": names[int(r.obb.cls[k])], "conf": float(r.obb.conf[k]), "polygon": [np.round(pts, 2).tolist()]})
    elif r.boxes is not None:
        for k, b in enumerate(r.boxes.xyxy.cpu().numpy()):
            x0, y0, x1, y1 = [round(float(v), 2) for v in b]
            objs.append({"name": names[int(r.boxes.cls[k])], "conf": float(r.boxes.conf[k]), "polygon": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]})
    return {"objects": objs}


def do_unet(req):
    """AI vẽ sẵn: U-Net (.pth) + SAM chỉnh mép (nếu có model SAM). Xem ai_prelabel.py."""
    from PIL import Image
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from ai_prelabel import prelabel
    rgb = np.array(Image.open(req["image"]).convert("RGB"))
    objs, info = prelabel(rgb, req["model"], req.get("sam"))
    return {"objects": objs, **info}


def main():
    sys.stdout.write("@@" + json.dumps({"san_sang": True}) + "\n"); sys.stdout.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            cmd = req.get("cmd")
            resp = do_sam(req) if cmd == "sam" else do_yolo(req) if cmd == "yolo" else do_unet(req) if cmd == "unet" else {"loi": "lệnh không hợp lệ"}
        except Exception as e:
            resp = {"loi": f"{type(e).__name__}: {e}"}
        sys.stdout.write("@@" + json.dumps(resp, ensure_ascii=False) + "\n"); sys.stdout.flush()


if __name__ == "__main__":
    main()
