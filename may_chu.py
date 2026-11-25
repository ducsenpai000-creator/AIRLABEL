"""Máy chủ cục bộ cho Bàn Gán Nhãn: mở sẵn ảnh + nhãn của một dự án và lưu thẳng xuống ổ đĩa.

Chạy (Mo-Du-An.bat làm sẵn việc này):
    D:\\LABEL\\OSGeo4W.bat python D:\\LABEL\\BanGanNhan\\may_chu.py [cổng]
Rồi mở http://127.0.0.1:8765/BanGanNhan/ban-gan-nhan.html?du_an=GanThu_SAM

Chỉ nghe trên 127.0.0.1. Chỉ phục vụ thư mục BanGanNhan và các thư mục dự án GanThu_*.
Dự án:  <D:\\LABEL\\GanThu_xxx>\\anh_goc\\<ID>.tif
        nhãn đọc theo thứ tự ưu tiên: nhan_sua\\<ID>.geojson > nhan_sam\\<ID>_sam.geojson > nhan_nhap\\<ID>_nhap.geojson
        lưu vào nhan_sua\\<ID>.geojson (không đụng bản SAM/nháp gốc), xuất SHP/mask/overlay vào ket_qua_sua\\
"""
import hashlib, io, json, os, re, socket, subprocess, sys, threading, time, zipfile
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent          # D:\LABEL
TOOL_DIR = Path(__file__).resolve().parent              # D:\LABEL\BanGanNhan
XUAT = TOOL_DIR / "xuat_nhan.py"
PROJECT_RE = re.compile(r"^GanThu_[A-Za-z0-9_]+$")
ID_RE = re.compile(r"^[A-Za-z0-9_\-]+$")
MAX_BODY = 30 * 1024 * 1024

# ---- AirLabel (trang airlabel.html): chạy model .pt qua tiến trình riêng, lưu gói xuất vào ổ D ----
AIRLABEL = TOOL_DIR / "airlabel.html"
def find_ai_python():
    """Python có torch/ultralytics cho AI: biến môi trường AIRLABEL_AI_PY > gói AI (goi_ai\\venv) > venv cũ của máy này."""
    for p in (os.environ.get("AIRLABEL_AI_PY"), TOOL_DIR / "goi_ai" / "venv" / "Scripts" / "python.exe",
              Path(r"D:\the_spike_ai\venv\Scripts\python.exe")):
        if p and Path(p).is_file():
            return Path(p)
    return TOOL_DIR / "goi_ai" / "venv" / "Scripts" / "python.exe"


VENV_PY = find_ai_python()
WORKER = TOOL_DIR / "sam_worker.py"
MODELS_DIR = TOOL_DIR / "models"
TMP_DIR = TOOL_DIR / "_tam_anh"
OUT_ROOT = ROOT / "AirLabel_XuatRa"
PT_RE = re.compile(r"^[A-Za-z0-9_.\-]+\.pth?$")          # .pt (SAM, YOLO) hoặc .pth (U-Net cho AI vẽ sẵn)
CDN_TO_VENDOR = {
    "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js": "vendor/leaflet.js",
    "https://cdn.jsdelivr.net/npm/@geoman-io/leaflet-geoman-free@2.17.0/dist/leaflet-geoman.min.js": "vendor/leaflet-geoman.min.js",
    "https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/dist/polygon-clipping.umd.min.js": "vendor/polygon-clipping.umd.min.js",
    "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js": "vendor/geotiff.js",
    "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js": "vendor/jszip.min.js",
    "https://cdn.jsdelivr.net/npm/d3-array@3.2.4/dist/d3-array.min.js": "vendor/d3-array.min.js",
    "https://cdn.jsdelivr.net/npm/d3-contour@4.0.2/dist/d3-contour.min.js": "vendor/d3-contour.min.js",
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/ort.wasm.min.js": "vendor/ort.wasm.min.js",
}
LAN = False
PORT = 8765


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))            # UDP không gửi gói nào; chỉ để biết địa chỉ card mạng đang dùng
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


def list_models():
    return sorted(p.name for p in [*MODELS_DIR.glob("*.pt"), *MODELS_DIR.glob("*.pth")]) if MODELS_DIR.is_dir() else []


class Worker:
    """Một tiến trình Python (venv có GPU) chạy sam_worker.py, giữ model trong bộ nhớ giữa các lần gọi."""
    def __init__(self):
        self.p = None
        self.lock = threading.Lock()

    def _read(self):
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError("tiến trình model đã dừng, xem BanGanNhan\\_tam_anh\\worker.log")
            if line.startswith("@@"):
                return json.loads(line[2:])

    def call(self, req):
        with self.lock:
            if self.p is None or self.p.poll() is not None:
                TMP_DIR.mkdir(exist_ok=True)
                log = open(TMP_DIR / "worker.log", "a", encoding="utf-8")
                # Bỏ biến môi trường Python của OSGeo4W, nếu không venv sẽ nạp nhầm thư viện chuẩn của OSGeo4W
                env = {k: v for k, v in os.environ.items() if k.upper() not in ("PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "PYTHONUTF8")}
                env["PYTHONIOENCODING"] = "utf-8"
                self.p = subprocess.Popen([str(VENV_PY), "-u", str(WORKER)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log,
                                          text=True, encoding="utf-8", bufsize=1, cwd=str(TOOL_DIR), env=env)
                self._read()
            self.p.stdin.write(json.dumps(req, ensure_ascii=False) + "\n")
            self.p.stdin.flush()
            return self._read()


WORKER_PROC = Worker()

# ---- Huấn luyện YOLO phân đoạn bằng GPU của máy này (train_worker.py chạy trong venv) ----
TRAIN_WORKER = TOOL_DIR / "train_worker.py"
TRAIN_DIR = TOOL_DIR / "_train"
NAME_RE = re.compile(r"^[A-Za-z0-9_\-]{1,60}$")
SPIKE = Path(r"D:\the_spike_ai")
BASES = [  # khung model phân đoạn + trọng số phát hiện có sẵn trên máy để nạp phần thân (không cần Internet)
    {"key": "y11s", "ten": "YOLO11s-seg · cân bằng (nạp từ yolo11s.pt)", "yaml": "yolo11s-seg.yaml", "weights": str(SPIKE / "yolo11s.pt")},
    {"key": "v8n", "ten": "YOLOv8n-seg · nhẹ, nhanh (nạp từ yolov8n.pt)", "yaml": "yolov8n-seg.yaml", "weights": str(SPIKE / "yolov8n.pt")},
    {"key": "y26n", "ten": "YOLO26n-seg · nhẹ (nạp từ yolo26n.pt)", "yaml": "yolo26n-seg.yaml", "weights": str(SPIKE / "yolo26n.pt")},
    {"key": "y11m", "ten": "YOLO11m-seg · chính xác hơn, cần nhiều VRAM (nạp từ yolo11m.pt)", "yaml": "yolo11m-seg.yaml", "weights": str(SPIKE / "yolo11m.pt")},
]
TRAIN = {"proc": None, "job": None}
_GPU = {}


def gpu_name():
    if "ten" not in _GPU:
        try:
            r = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"], capture_output=True, text=True, timeout=8)
            _GPU["ten"] = r.stdout.strip().splitlines()[0] if r.returncode == 0 and r.stdout.strip() else None
        except Exception:
            _GPU["ten"] = None
    return _GPU["ten"]


def train_bases():
    out = [{"key": b["key"], "ten": b["ten"]} for b in BASES if Path(b["weights"]).is_file()]
    out += [{"key": "m:" + m, "ten": f"Train tiếp từ {m}"} for m in list_models() if not m.lower().startswith(("sam", "mobile_sam", "fastsam"))]
    return out


def train_status():
    job = TRAIN["job"]
    if job is None:
        jobs = sorted(TRAIN_DIR.glob("*/status.json"), key=lambda p: p.stat().st_mtime) if TRAIN_DIR.is_dir() else []
        if not jobs:
            return {"state": "trong"}
        job = jobs[-1].parent
    try:
        st = json.loads((job / "status.json").read_text(encoding="utf-8"))
    except Exception:
        st = {"state": "khoi_dong"}
    running = TRAIN["proc"] is not None and TRAIN["proc"].poll() is None
    if not running and st.get("state") in ("khoi_dong", "nap_model", "dang_train"):
        st["state"] = "loi" if TRAIN["proc"] is not None else "dung"
        st.setdefault("loi", "tiến trình train đã dừng, xem _train\\" + job.name + "\\train.log")
    st["job"] = job.name
    st["dang_chay"] = running
    return st


def venv_env():
    env = {k: v for k, v in os.environ.items() if k.upper() not in ("PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "PYTHONUTF8")}
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def start_training(data, q):
    if TRAIN["proc"] is not None and TRAIN["proc"].poll() is None:
        return 409, {"loi": "Đang có một lượt train chạy. Dừng lượt đó trước."}
    if not VENV_PY.is_file() or not TRAIN_WORKER.is_file():
        return 500, {"loi": f"Không thấy Python có GPU tại {VENV_PY}"}
    name = q.get("ten", [""])[0]
    if not NAME_RE.match(name):
        return 400, {"loi": "Tên model chỉ gồm chữ không dấu, số, _ và -"}
    try:
        epochs = max(1, min(500, int(q.get("epochs", ["60"])[0])))
        imgsz = max(320, min(2048, int(q.get("imgsz", ["1024"])[0]) // 32 * 32))
        batch = max(1, min(64, int(q.get("batch", ["4"])[0])))
        names = json.loads(q.get("names", ["[]"])[0])
        assert isinstance(names, list) and names and all(isinstance(s, str) and re.match(r"^[A-Za-z0-9_]{1,40}$", s) for s in names)
    except Exception:
        return 400, {"loi": "Tham số train không hợp lệ"}
    base_key = q.get("base", ["y11s"])[0]
    params = {"ten": name, "epochs": epochs, "imgsz": imgsz, "batch": batch, "patience": max(10, epochs // 3)}
    if base_key.startswith("m:"):
        pt = MODELS_DIR / base_key[2:]
        if not PT_RE.match(pt.name) or not pt.is_file():
            return 400, {"loi": "Không có model gốc này"}
        params["pt"] = str(pt)
    else:
        b = next((b for b in BASES if b["key"] == base_key and Path(b["weights"]).is_file()), None)
        if not b:
            return 400, {"loi": "Không có model gốc này trên máy"}
        params.update(yaml=b["yaml"], weights=b["weights"])
    # Giải nén bộ dữ liệu (images/*.png + labels/*.txt) và chia train/val theo mã ảnh (val ~20%, ổn định giữa các lần)
    job = TRAIN_DIR / f"{datetime.now().strftime('%Y%m%d_%H%M%S')}_{name}"
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            members = {m.filename: m for m in z.infolist()}
            ids = sorted({Path(f).stem for f in members if re.match(r"^images/[A-Za-z0-9_\-]+\.png$", f) and f"labels/{Path(f).stem}.txt" in members})
            if not ids:
                return 400, {"loi": "Bộ dữ liệu không có cặp ảnh và nhãn nào"}
            val = [i for i in ids if int(hashlib.sha256(i.encode()).hexdigest(), 16) % 5 == 0] if len(ids) >= 5 else []
            if len(ids) >= 5 and not val:
                val = [ids[-1]]
            for i in ids:
                split = "val" if i in val else "train"
                for kind, ext in (("images", "png"), ("labels", "txt")):
                    dst = job / kind / split / f"{i}.{ext}"
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    dst.write_bytes(z.read(f"{kind}/{i}.{ext}"))
    except zipfile.BadZipFile:
        return 400, {"loi": "File gửi lên không phải zip"}
    val_dir = "images/val" if val else "images/train"          # ít ảnh: đánh giá luôn trên tập train (chỉ để theo dõi)
    yaml = f"path: {job.as_posix()}\ntrain: images/train\nval: {val_dir}\nnames:\n" + "".join(f"  {k}: {n}\n" for k, n in enumerate(names))
    (job / "data.yaml").write_text(yaml, encoding="utf-8")
    params["so_anh"] = {"train": len(ids) - len(val), "val": len(val)}
    (job / "params.json").write_text(json.dumps(params, ensure_ascii=False), encoding="utf-8")
    (job / "status.json").write_text(json.dumps({"state": "khoi_dong", "epoch": 0, "epochs": epochs, "ten": name, "anh": params["so_anh"]}), encoding="utf-8")
    log = open(job / "train.log", "w", encoding="utf-8")
    TRAIN["proc"] = subprocess.Popen([str(VENV_PY), "-u", str(TRAIN_WORKER), str(job)], stdout=log, stderr=subprocess.STDOUT,
                                     cwd=str(job), env=venv_env(), creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    TRAIN["job"] = job
    return 200, {"job": job.name, "anh": params["so_anh"]}


# ---- Học lại U-Net từ các ảnh đã chốt (kho BanGanNhan\hoc_lai, ai_hoc_lai.py chạy trong Python của gói AI) ----
HOC_DIR = TOOL_DIR / "hoc_lai"
HOC_SCRIPT = TOOL_DIR / "ai_hoc_lai.py"
HOC = {"proc": None, "log": None, "buoc": 0, "steps": 0}


def hoc_save(img_id, data):
    """Nhận zip {anh.png, mask.png, meta.json} của một ảnh vừa chốt, ghi vào kho."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            png, mask, meta = z.read("anh.png"), z.read("mask.png"), json.loads(z.read("meta.json").decode("utf-8"))
    except Exception:
        return 400, {"loi": "Gói học lại không hợp lệ"}
    if not png.startswith(b"\x89PNG") or not mask.startswith(b"\x89PNG") or not isinstance(meta.get("codes"), dict):
        return 400, {"loi": "Gói học lại thiếu ảnh, mask hoặc bảng lớp"}
    HOC_DIR.mkdir(exist_ok=True)
    (HOC_DIR / f"{img_id}.png").write_bytes(png)
    (HOC_DIR / f"{img_id}_mask.png").write_bytes(mask)
    meta["nhan_luc"] = datetime.now().isoformat(timespec="seconds")
    (HOC_DIR / f"{img_id}.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return 200, hoc_status()


def hoc_remove(img_id):
    for suf in (".png", "_mask.png", ".json"):
        (HOC_DIR / f"{img_id}{suf}").unlink(missing_ok=True)
    return 200, hoc_status()


def hoc_status():
    ids = sorted(p.stem for p in HOC_DIR.glob("*.json") if not p.name.startswith("_")) if HOC_DIR.is_dir() else []
    running = HOC["proc"] is not None and HOC["proc"].poll() is None
    st = {"so_anh": len(ids), "anh": ids, "dang_chay": running, "buoc": HOC["buoc"], "tong_buoc": HOC["steps"]}
    logp = TMP_DIR / "hoc_lai.log"
    if logp.is_file():
        lines = logp.read_text(encoding="utf-8", errors="replace").splitlines()
        for ln in lines:
            m = re.match(r"bước (\d+)/(\d+)", ln)
            if m:
                HOC["buoc"], HOC["steps"] = int(m.group(1)), int(m.group(2))
            if ln.startswith("DU_LIEU "):
                st["du_lieu"] = ln[8:]
        st["buoc"], st["tong_buoc"] = HOC["buoc"], HOC["steps"]
        st["nhat_ky"] = [ln for ln in lines if "Warning" not in ln][-6:]
        if not running and HOC["proc"] is not None:
            done = [ln for ln in lines if ln.startswith("KET_QUA ")]
            if done:
                st["ket_qua"] = json.loads(done[-1][8:])
            else:
                st["loi"] = next((ln for ln in reversed(lines) if ln.strip()), "tiến trình dừng không rõ lý do")
    res = HOC_DIR / "_ket_qua.json"
    if "ket_qua" not in st and res.is_file():
        try:
            st["lan_truoc"] = json.loads(res.read_text(encoding="utf-8"))
        except Exception:
            pass
    return st


def hoc_start(steps):
    if HOC["proc"] is not None and HOC["proc"].poll() is None:
        return 409, {"loi": "Đang học lại, đợi xong hoặc dừng trước."}
    if TRAIN["proc"] is not None and TRAIN["proc"].poll() is None:
        return 409, {"loi": "Đang có lượt train YOLO chạy, GPU đang bận."}
    if not VENV_PY.is_file():
        return 500, {"loi": f"Chưa có Python của gói AI ({VENV_PY}). Chạy goi_ai\\cai_dat_ai.bat."}
    if not hoc_status()["so_anh"]:
        return 400, {"loi": "Kho học lại chưa có ảnh nào. Chốt ảnh (QC đạt) trên máy chủ này trước."}
    TMP_DIR.mkdir(exist_ok=True)
    log = open(TMP_DIR / "hoc_lai.log", "w", encoding="utf-8")
    HOC.update(buoc=0, steps=steps, log=log)
    HOC["proc"] = subprocess.Popen([str(VENV_PY), "-u", str(HOC_SCRIPT), str(HOC_DIR), str(MODELS_DIR), str(steps)],
                                   stdout=log, stderr=subprocess.STDOUT, cwd=str(TOOL_DIR), env=venv_env())
    return 200, hoc_status()


def hoc_stop():
    p = HOC["proc"]
    if p is None or p.poll() is not None:
        return 200, hoc_status()
    subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    return 200, hoc_status()


def stop_training():
    p = TRAIN["proc"]
    if p is None or p.poll() is not None:
        return {"loi": "Không có lượt train nào đang chạy"}
    subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    job = TRAIN["job"]
    saved = None
    best = job / "run" / "weights" / "best.pt"
    if best.is_file():                                        # giữ model tốt nhất tới lúc dừng
        st = json.loads((job / "status.json").read_text(encoding="utf-8"))
        dst = MODELS_DIR / f"{st.get('ten', 'model')}_dung_giua.pt"
        import shutil
        shutil.copy2(best, dst)
        saved = dst.name
    try:
        st = json.loads((job / "status.json").read_text(encoding="utf-8"))
        st.update(state="dung", model=saved)
        (job / "status.json").write_text(json.dumps(st, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass
    return {"dung": True, "model": saved}


def airlabel_page():
    html = AIRLABEL.read_text(encoding="utf-8")
    for cdn, local in CDN_TO_VENDOR.items():
        if (TOOL_DIR / local).is_file():
            html = html.replace(f'src="{cdn}"', f'src="{local}"')
    return ('<!doctype html><html lang="vi"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
            '<style>[hidden]{display:none!important}body{margin:0}</style></head><body>' + html + '</body></html>').encode("utf-8")


def project_dir(name):
    if not name or not PROJECT_RE.match(name):
        return None
    d = ROOT / name
    return d if (d / "anh_goc").is_dir() else None


def label_source(d, img_id):
    for kind, p in (("sua", d / "nhan_sua" / f"{img_id}.geojson"),
                    ("sam", d / "nhan_sam" / f"{img_id}_sam.geojson"),
                    ("nhap", d / "nhan_nhap" / f"{img_id}_nhap.geojson")):
        if p.is_file():
            return kind, p
    return "trong", None


def summarize(p):
    try:
        fc = json.loads(p.read_text(encoding="utf-8"))
        feats = fc.get("features", [])
        review = sum(1 for f in feats if re.search(r"kiểm tra|xác nhận|ước lượng|chưa chắc",
                                                     str((f.get("properties") or {}).get("note") or ""), re.I))
        unl = sum(1 for f in feats if (f.get("properties") or {}).get("class_id") is None)
        return len(feats), review, unl
    except Exception:
        return 0, 0, 0


def manifest(name):
    d = project_dir(name)
    if d is None:
        return None
    images = []
    for tif in sorted((d / "anh_goc").glob("*.tif")):
        img_id = tif.stem
        if not ID_RE.match(img_id):
            continue
        kind, p = label_source(d, img_id)
        n, review, unl = summarize(p) if p else (0, 0, 0)
        out_shp = d / "ket_qua_sua" / f"{img_id}_label.shp"
        images.append({
            "id": img_id,
            "tif": f"/{name}/anh_goc/{img_id}.tif",
            "labels": f"/{name}/{p.relative_to(d).as_posix()}" if p else None,
            "nguon": kind,
            "saved_at": datetime.fromtimestamp(p.stat().st_mtime).strftime("%d/%m %H:%M") if kind == "sua" else None,
            "n": n, "review": review, "unlabeled": unl,
            "overlay": f"/{name}/ket_qua_sua/{img_id}_overlay.png" if out_shp.exists() else None,
        })
    return {"du_an": name, "thu_muc": str(d), "ket_qua": str(d / "ket_qua_sua"), "images": images}


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def is_local(self):
        return self.client_address[0] in ("127.0.0.1", "::1")

    def remote_allowed(self, path):
        # Máy khác trong LAN chỉ được mở trang AirLabel, thư viện của nó và API /api/al/*
        return path in ("/", "/BanGanNhan/airlabel.html") or path.startswith(("/BanGanNhan/vendor/", "/BanGanNhan/mau/", "/api/al/"))

    def read_body(self, limit):
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0 or size > limit:
            return None
        return self.rfile.read(size)

    def handle_airlabel_post(self, u):
        if self.headers.get("X-Ban-Gan-Nhan") != "1":
            return self.send_json(403, {"loi": "Thiếu header X-Ban-Gan-Nhan"})
        q = parse_qs(u.query)
        if u.path == "/api/al/anh":
            img_id = q.get("id", [""])[0]
            data = self.read_body(120 * 1024 * 1024)
            if not ID_RE.match(img_id) or not data or not data.startswith(b"\x89PNG"):
                return self.send_json(400, {"loi": "Cần ảnh PNG và mã ảnh hợp lệ"})
            TMP_DIR.mkdir(exist_ok=True)
            key = f"{img_id}_{hashlib.sha1(data).hexdigest()[:10]}"
            (TMP_DIR / f"{key}.png").write_bytes(data)
            for old in sorted(TMP_DIR.glob("*.png"), key=lambda p: p.stat().st_mtime)[:-40]:
                old.unlink(missing_ok=True)
            return self.send_json(200, {"key": key})
        if u.path in ("/api/al/sam", "/api/al/yolo", "/api/al/unet"):
            try:
                req = json.loads((self.read_body(1024 * 1024) or b"{}").decode("utf-8"))
            except Exception:
                return self.send_json(400, {"loi": "JSON không hợp lệ"})
            key, model = str(req.get("key", "")), str(req.get("model", ""))
            img = TMP_DIR / f"{key}.png"
            if not ID_RE.match(key) or not img.is_file():
                return self.send_json(400, {"loi": "Máy chủ chưa có ảnh này, mở lại ảnh rồi thử lại"})
            if not PT_RE.match(model) or not (MODELS_DIR / model).is_file():
                return self.send_json(400, {"loi": f"Không có model {model} trên máy chủ"})
            if not VENV_PY.is_file():
                return self.send_json(500, {"loi": f"Không thấy Python có GPU tại {VENV_PY}"})
            cmd = u.path.rsplit("/", 1)[1]
            if (cmd == "unet") != model.endswith(".pth"):
                return self.send_json(400, {"loi": "AI vẽ sẵn cần model U-Net .pth; SAM và YOLO cần model .pt"})
            job = {"cmd": cmd, "model": str(MODELS_DIR / model), "image": str(img)}
            if cmd == "unet":
                sam = str(req.get("sam") or "")
                if sam and (not PT_RE.match(sam) or not sam.endswith(".pt") or not (MODELS_DIR / sam).is_file()):
                    return self.send_json(400, {"loi": f"Không có model SAM {sam} trên máy chủ"})
                job["sam"] = str(MODELS_DIR / sam) if sam else None
            elif cmd == "sam":
                box, point = req.get("box"), req.get("point")
                if box is not None and (not isinstance(box, list) or len(box) != 4):
                    return self.send_json(400, {"loi": "Khung SAM không hợp lệ"})
                if point is not None and (not isinstance(point, list) or len(point) != 2):
                    return self.send_json(400, {"loi": "Điểm SAM không hợp lệ"})
                job.update(box=[float(v) for v in box] if box else None, point=[float(v) for v in point] if point else None)
            else:
                job["conf"] = max(0.01, min(0.99, float(req.get("conf", 0.25))))
            try:
                res = WORKER_PROC.call(job)
            except Exception as e:
                return self.send_json(500, {"loi": str(e)})
            return self.send_json(500 if "loi" in res else 200, res)
        if u.path in ("/api/al/hoc/anh", "/api/al/hoc/xoa"):
            img_id = q.get("id", [""])[0]
            if not ID_RE.match(img_id):
                return self.send_json(400, {"loi": "Mã ảnh không hợp lệ"})
            if u.path.endswith("xoa"):
                return self.send_json(*hoc_remove(img_id))
            data = self.read_body(200 * 1024 * 1024)
            if not data:
                return self.send_json(413, {"loi": "Gói rỗng hoặc quá 200 MB"})
            return self.send_json(*hoc_save(img_id, data))
        if u.path == "/api/al/hoc/train":
            try:
                steps = max(100, min(20000, int(q.get("buoc", ["1500"])[0])))
            except ValueError:
                return self.send_json(400, {"loi": "Số bước không hợp lệ"})
            return self.send_json(*hoc_start(steps))
        if u.path == "/api/al/hoc/dung":
            return self.send_json(*hoc_stop())
        if u.path == "/api/al/train":
            data = self.read_body(3 * 1024 * 1024 * 1024)
            if not data:
                return self.send_json(413, {"loi": "Bộ dữ liệu rỗng hoặc quá 3 GB"})
            code, res = start_training(data, q)
            return self.send_json(code, res)
        if u.path == "/api/al/train/stop":
            return self.send_json(200, stop_training())
        if u.path == "/api/al/model":
            if not self.is_local():
                return self.send_json(403, {"loi": "Chỉ tải model .pt lên từ chính máy chạy máy chủ (file .pt có thể chứa mã chạy được)"})
            name = os.path.basename(q.get("ten", [""])[0])
            if not PT_RE.match(name):
                return self.send_json(400, {"loi": "Tên file phải là chữ không dấu, số, _ . - và đuôi .pt hoặc .pth"})
            data = self.read_body(2 * 1024 * 1024 * 1024)
            if not data:
                return self.send_json(413, {"loi": "File rỗng hoặc quá 2 GB"})
            MODELS_DIR.mkdir(exist_ok=True)
            dst, k = MODELS_DIR / name, 2
            while dst.exists():
                dst = MODELS_DIR / f"{Path(name).stem}_{k}{Path(name).suffix}"; k += 1
            dst.write_bytes(data)
            return self.send_json(200, {"ten": dst.name, "models": list_models()})
        if u.path == "/api/al/luu":
            name = os.path.basename(q.get("ten", [""])[0])
            if not re.match(r"^[A-Za-z0-9_\-]+\.zip$", name):
                return self.send_json(400, {"loi": "Tên gói không hợp lệ"})
            data = self.read_body(1536 * 1024 * 1024)
            if not data:
                return self.send_json(413, {"loi": "Gói rỗng hoặc quá 1,5 GB"})
            dest, k = OUT_ROOT / name[:-4], 2
            while dest.exists():
                dest = OUT_ROOT / f"{name[:-4]}_{k}"; k += 1
            try:
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    base = dest.resolve()
                    for m in z.infolist():
                        target = (dest / m.filename).resolve()
                        if m.filename.startswith(("/", "\\")) or ".." in Path(m.filename).parts or base not in target.parents and target != base:
                            return self.send_json(400, {"loi": f"Đường dẫn không hợp lệ trong gói: {m.filename}"})
                    dest.mkdir(parents=True)
                    z.extractall(dest)
            except zipfile.BadZipFile:
                return self.send_json(400, {"loi": "File không phải zip"})
            return self.send_json(200, {"thu_muc": str(dest)})
        return self.send_json(404, {"loi": "Không có API này"})

    def log_message(self, fmt, *args):
        sys.stdout.write("%s  %s\n" % (datetime.now().strftime("%H:%M:%S"), fmt % args))

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self, url_path):
        parts = [p for p in unquote(url_path).split("/") if p]
        if not parts or ".." in parts or any(":" in p or "\\" in p for p in parts):
            return False
        return parts[0] == "BanGanNhan" or bool(PROJECT_RE.match(parts[0]))

    def do_GET(self):
        u = urlparse(self.path)
        if not self.is_local() and not self.remote_allowed(u.path):
            return self.send_json(403, {"loi": "Máy khác trong mạng chỉ dùng được trang AirLabel"})
        if u.path == "/":
            self.send_response(302)
            self.send_header("Location", "/BanGanNhan/airlabel.html")
            self.end_headers()
            return
        if u.path == "/BanGanNhan/airlabel.html":
            body = airlabel_page()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if u.path == "/api/al/info":
            return self.send_json(200, {"airlabel": True, "local": self.is_local(), "lan": LAN, "port": PORT,
                                        "lan_ip": lan_ip() if LAN else None, "models": list_models(),
                                        "sam_ok": VENV_PY.is_file() and WORKER.is_file(), "ai_py": str(VENV_PY),
                                        "gpu": gpu_name(), "train_ok": VENV_PY.is_file() and TRAIN_WORKER.is_file(), "bases": train_bases()})
        if u.path == "/api/al/train":
            return self.send_json(200, train_status())
        if u.path == "/api/al/hoc":
            st = hoc_status(); st["models"] = list_models()
            return self.send_json(200, st)
        if u.path == "/api/du_an":
            name = parse_qs(u.query).get("ten", [""])[0]
            m = manifest(name)
            return self.send_json(200, m) if m else self.send_json(404, {"loi": f"Không có dự án {name}"})
        if not self.allowed(u.path):
            return self.send_json(403, {"loi": "Không được phép truy cập đường dẫn này"})
        return super().do_GET()

    def do_HEAD(self):
        u = urlparse(self.path)
        if not self.allowed(u.path) or (not self.is_local() and not self.remote_allowed(u.path)):
            self.send_response(403); self.end_headers(); return
        return super().do_HEAD()

    def do_POST(self):
        u = urlparse(self.path)
        if u.path.startswith("/api/al/"):
            return self.handle_airlabel_post(u)
        if not self.is_local():
            return self.send_json(403, {"loi": "Máy khác trong mạng không được ghi dự án GanThu"})
        if u.path != "/api/luu":
            return self.send_json(404, {"loi": "Không có API này"})
        # Header riêng: trang web khác không gửi được mà không qua preflight (máy chủ không trả lời OPTIONS).
        if self.headers.get("X-Ban-Gan-Nhan") != "1":
            return self.send_json(403, {"loi": "Thiếu header X-Ban-Gan-Nhan"})
        q = parse_qs(u.query)
        name, img_id = q.get("du_an", [""])[0], q.get("id", [""])[0]
        d = project_dir(name)
        if d is None or not ID_RE.match(img_id) or not (d / "anh_goc" / f"{img_id}.tif").is_file():
            return self.send_json(400, {"loi": "Dự án hoặc ID ảnh không hợp lệ"})
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0 or size > MAX_BODY:
            return self.send_json(413, {"loi": "Dữ liệu rỗng hoặc quá lớn"})
        try:
            fc = json.loads(self.rfile.read(size).decode("utf-8"))
            assert fc.get("type") == "FeatureCollection" and isinstance(fc.get("features"), list)
        except Exception:
            return self.send_json(400, {"loi": "Nội dung không phải GeoJSON FeatureCollection"})
        for f in fc["features"]:
            (f.setdefault("properties", {}))["ID_IMAGE"] = img_id

        out = d / "nhan_sua" / f"{img_id}.geojson"
        out.parent.mkdir(exist_ok=True)
        # Chặn ghi file rỗng đè lên bản đang có vùng (lỗi lưu nhầm lúc đang chuyển ảnh).
        if not fc["features"]:
            kind, cur = label_source(d, img_id)
            if cur is not None and summarize(cur)[0] > 0:
                return self.send_json(409, {"loi": f"Từ chối lưu {img_id} rỗng: bản đang có ({kind}) còn {summarize(cur)[0]} vùng."})
        # Giữ lịch sử: chép bản đang có sang nhan_sua\_lich_su\ trước khi ghi đè (giữ 20 bản gần nhất mỗi ảnh).
        if out.exists():
            hist = out.parent / "_lich_su"
            hist.mkdir(exist_ok=True)
            (hist / f"{img_id}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.geojson").write_bytes(out.read_bytes())
            for old in sorted(hist.glob(f"{img_id}_*.geojson"))[:-20]:
                old.unlink()
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(fc, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, out)

        t0 = time.time()
        try:
            r = subprocess.run([sys.executable, str(XUAT), str(out), str(d / "anh_goc" / f"{img_id}.tif"),
                                str(d / "ket_qua_sua"), "--ghi-de"],
                               capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
            report = "\n".join(l for l in (r.stdout + r.stderr).splitlines() if "Warning" not in l and "warn(" not in l)
            ok = r.returncode == 0
        except subprocess.TimeoutExpired:
            ok, report = False, "Xuất SHP quá 180 giây, đã dừng."
        n, review, unl = summarize(out)
        return self.send_json(200, {
            "luu": True, "file": str(out), "xuat_ok": ok, "bao_cao": report.strip(),
            "giay": round(time.time() - t0, 1),
            "anh": {"id": img_id, "nguon": "sua", "saved_at": datetime.now().strftime("%d/%m %H:%M"),
                    "n": n, "review": review, "unlabeled": unl,
                    "overlay": f"/{name}/ket_qua_sua/{img_id}_overlay.png" if ok else None},
        })


def main():
    global LAN, PORT
    args = [a for a in sys.argv[1:] if a != "--lan"]
    LAN = "--lan" in sys.argv[1:]
    port = PORT = int(args[0]) if args else 8765
    try:
        srv = ThreadingHTTPServer(("0.0.0.0" if LAN else "127.0.0.1", port), Handler)
    except OSError:
        print(f"Cổng {port} đang bận, có thể máy chủ đã chạy sẵn. Cứ dùng trình duyệt bình thường.")
        print("Muốn đổi sang chế độ LAN thì đóng cửa sổ máy chủ cũ rồi chạy lại.")
        time.sleep(6)
        return
    projects = sorted(p.name for p in ROOT.iterdir() if p.is_dir() and PROJECT_RE.match(p.name))
    print(f"AirLabel:        http://127.0.0.1:{port}/BanGanNhan/airlabel.html")
    if LAN:
        ip = lan_ip()
        print(f"Máy khác trong mạng LAN mở: http://{ip}:{port}/" if ip else "Không xác định được địa chỉ LAN của máy này.")
        print("  (Lần đầu Windows có thể hỏi cho phép Python qua tường lửa: chọn Private networks.)")
    print(f"Bàn Gán Nhãn cũ đang chạy tại http://127.0.0.1:{port}/")
    for p in projects:
        print(f"  dự án {p}: http://127.0.0.1:{port}/BanGanNhan/ban-gan-nhan.html?du_an={p}")
    print("Đóng cửa sổ này (hoặc Ctrl+C) để tắt máy chủ.\n")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
