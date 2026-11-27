"""Máy chủ của app desktop AirLabel (chỉ thư viện chuẩn Python, chạy bằng runtime đi kèm).
Khởi động bởi AirLabel.pyw:  python app_server.py --port <cổng>
Cấu trúc cài đặt (thư mục gốc = 2 cấp trên file này):
    runtime\\                  Python đi kèm
    app\\<phiên bản>\\         file này, airlabel.html, vendor\\, mau\\, phien_ban.json, cau_hinh_capnhat.json
    app\\hien_tai.txt          phiên bản đang dùng
    DuLieu\\kho\\{blob,lab}\\   ảnh và nhãn (thay cho bộ nhớ trình duyệt) — cập nhật KHÔNG đụng tới
    ai\\<model>.onnx          model AI vẽ sẵn, dùng chung mọi phiên bản; mô tả trong app\\<ver>\\vendor\\ai\\sanbay5.json.
                              Thiếu (vd vừa cập nhật lên bản dùng model mới) thì tự tải nền từ phat_hanh/ai/ lúc mở app.
Gói xuất lưu vào Tài liệu\\AirLabel_XuatRa. Cập nhật đọc thư mục phat_hanh/ của kho GitHub riêng (mã chỉ đọc).
"""
import hashlib, io, json, os, re, shutil, subprocess, sys, threading, time, urllib.error, urllib.request, zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

APP_DIR = Path(__file__).resolve().parent
ROOT = APP_DIR.parent.parent
DATA = ROOT / "DuLieu"
KHO = DATA / "kho"
XUAT = Path(os.environ.get("USERPROFILE", str(Path.home()))) / "Documents" / "AirLabel_XuatRa"
CAI_DAT = DATA / "cai_dat_app.json"
PHIEN_BAN = json.loads((APP_DIR / "phien_ban.json").read_text(encoding="utf-8"))["phien_ban"]
KEY_RE = re.compile(r"^[A-Za-z0-9_\-]{1,120}$")
AI_DIR = ROOT / "ai"
AI_FILE_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,80}\.onnx$")
CDN_TO_VENDOR = {
    "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js": "vendor/leaflet.js",
    "https://cdn.jsdelivr.net/npm/@geoman-io/leaflet-geoman-free@2.17.0/dist/leaflet-geoman.min.js": "vendor/leaflet-geoman.min.js",
    "https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/dist/polygon-clipping.umd.min.js": "vendor/polygon-clipping.umd.min.js",
    "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js": "vendor/geotiff.js",
    "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js": "vendor/jszip.min.js",
    "https://cdn.jsdelivr.net/npm/d3-array@3.2.4/dist/d3-array.min.js": "vendor/d3-array.min.js",
    "https://cdn.jsdelivr.net/npm/d3-contour@4.0.2/dist/d3-contour.min.js": "vendor/d3-contour.min.js",
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.js": "vendor/ort.webgpu.min.js",
}


def log(*a):
    DATA.mkdir(parents=True, exist_ok=True)
    with open(DATA / "nhat_ky.txt", "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a) + "\n")


def settings():
    try:
        return json.loads(CAI_DAT.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_settings(s):
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = CAI_DAT.with_suffix(".tmp"); tmp.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf-8"); os.replace(tmp, CAI_DAT)


GIAO_DIEN = DATA / "giao_dien.json"           # cấu hình lớp, màu, tùy chọn của giao diện (thay cho localStorage)
GD_KEY_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,80}$")
GD_LOCK = threading.Lock()


def giao_dien():
    try:
        d = json.loads(GIAO_DIEN.read_text(encoding="utf-8"))
        return {k: v for k, v in d.items() if isinstance(v, str)}
    except Exception:
        return {}


def set_giao_dien(key, value):
    with GD_LOCK:
        d = giao_dien()
        if value is None:
            d.pop(key, None)
        else:
            d[key] = value
        DATA.mkdir(parents=True, exist_ok=True)
        tmp = GIAO_DIEN.with_suffix(".tmp"); tmp.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8"); os.replace(tmp, GIAO_DIEN)


def page():
    html = (APP_DIR / "airlabel.html").read_text(encoding="utf-8")
    for cdn, local in CDN_TO_VENDOR.items():
        if (APP_DIR / local).is_file():
            html = html.replace(f'src="{cdn}"', f'src="{local}"')
    boot_data = json.dumps({"phien_ban": PHIEN_BAN, "giao_dien": giao_dien()}, ensure_ascii=False).replace("<", "\\u003c")
    boot = f'<script>window.AIRLABEL_APP={boot_data};</script>'
    return ('<!doctype html><html lang="vi"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
            '<style>[hidden]{display:none!important}body{margin:0}</style>' + boot + '</head><body>' + html + '</body></html>').encode("utf-8")


# ============================== Kho dữ liệu trên ổ đĩa ==============================
def kho_path(store, key=None):
    if store not in ("blob", "lab"):
        return None
    d = KHO / store
    if key is None:
        return d
    if not KEY_RE.match(key):
        return None
    return d / (key + (".json" if store == "lab" else ".bin"))


# ============================== Cập nhật qua GitHub ==============================
def ver_tuple(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v))) or (0,)


def cap_nhat_vo(src):
    """Chép vỏ app mới (AirLabel.exe + thư viện WebView2) ra thư mục gốc. File đang chạy không ghi đè được nhưng
    đổi tên được: đổi file cũ sang .cu rồi chép file mới vào; AirLabel.exe xóa các file .cu ở lần mở sau."""
    if not src.is_dir():
        return
    for f in src.iterdir():
        if not f.is_file():
            continue
        t = ROOT / f.name
        try:
            if t.is_file() and t.read_bytes() == f.read_bytes():
                continue
            if t.exists():
                old = t.with_name(t.name + ".cu")
                try:
                    old.unlink(missing_ok=True)
                except OSError:
                    old = t.with_name(t.name + f".{int(time.time())}.cu")
                os.replace(t, old)
            shutil.copy2(f, t)
        except OSError as e:
            log("khong thay duoc", f.name, repr(e))


class Updater:
    def __init__(self):
        self.info = {"phien_ban": PHIEN_BAN, "moi": None, "loi": None, "dang_kiem": False, "dang_tai": False, "phan_tram": 0, "xong": None}
        try:
            self.cfg = json.loads((APP_DIR / "cau_hinh_capnhat.json").read_text(encoding="utf-8"))
        except Exception:
            self.cfg = {}

    def _open(self, path, raw=True, timeout=10):
        local = os.environ.get("AIRLABEL_NGUON_CAPNHAT")           # chỉ dùng để thử: thư mục giả lập kho
        if local:
            return open(Path(local) / path, "rb")
        repo, token = self.cfg.get("repo"), self.cfg.get("token")
        if not repo:
            raise RuntimeError("bản này không có cấu hình cập nhật")
        req = urllib.request.Request(f"https://api.github.com/repos/{repo}/contents/{path}",
                                     headers={"Accept": "application/vnd.github.raw" if raw else "application/vnd.github+json",
                                              "User-Agent": "AirLabel-capnhat", "X-GitHub-Api-Version": "2022-11-28",
                                              **({"Authorization": f"Bearer {token}"} if token else {})})
        return urllib.request.urlopen(req, timeout=timeout)

    def _get(self, path, raw=True, timeout=10):
        local = os.environ.get("AIRLABEL_NGUON_CAPNHAT")           # chỉ dùng để thử: thư mục giả lập kho
        if local:
            return (Path(local) / path).read_bytes()
        repo, token = self.cfg.get("repo"), self.cfg.get("token")
        if not repo:
            raise RuntimeError("bản này không có cấu hình cập nhật")
        req = urllib.request.Request(f"https://api.github.com/repos/{repo}/contents/{path}",
                                     headers={"Accept": "application/vnd.github.raw" if raw else "application/vnd.github+json",
                                              "User-Agent": "AirLabel-capnhat", "X-GitHub-Api-Version": "2022-11-28",
                                              **({"Authorization": f"Bearer {token}"} if token else {})})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()

    def check(self):
        self.info.update(dang_kiem=True, loi=None)
        try:
            latest = json.loads(self._get("phat_hanh/latest.json", timeout=4).decode("utf-8-sig"))   # chịu được file có BOM
            moi = latest if ver_tuple(latest.get("phien_ban")) > ver_tuple(PHIEN_BAN) else None
            self.info["moi"] = moi
            log("kiem tra cap nhat:", "co ban " + moi["phien_ban"] if moi else "dang moi nhat")
        except Exception as e:                                        # mất mạng: dùng tiếp bản hiện tại, không báo lỗi to
            self.info["loi"] = f"Không kiểm tra được cập nhật ({type(e).__name__})"
            log("kiem tra cap nhat loi:", repr(e))
        finally:
            self.info["dang_kiem"] = False
        return self.info

    def install(self):
        moi = self.info.get("moi")
        if not moi or self.info["dang_tai"]:
            return
        self.info.update(dang_tai=True, phan_tram=5, loi=None)
        try:
            data = self._get(moi["tep"], timeout=600)
            self.info["phan_tram"] = 60
            if hashlib.sha256(data).hexdigest() != moi.get("sha256"):
                raise RuntimeError("mã băm không khớp, file tải về bị hỏng")
            ver = moi["phien_ban"]
            if not re.match(r"^[0-9][0-9.]*$", ver):
                raise RuntimeError("số phiên bản không hợp lệ")
            apps = ROOT / "app"; tmp = apps / f"_{ver}_dang_cai"; dst = apps / ver
            shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True)
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                for m in z.infolist():
                    t = (tmp / m.filename).resolve()
                    if m.filename.startswith(("/", "\\")) or ".." in Path(m.filename).parts or tmp.resolve() not in t.parents:
                        raise RuntimeError(f"đường dẫn lạ trong gói: {m.filename}")
                z.extractall(tmp)
            if not (tmp / "app_server.py").is_file() or not (tmp / "airlabel.html").is_file():
                raise RuntimeError("gói cập nhật thiếu file chính")
            self.info["phan_tram"] = 90
            shutil.rmtree(dst, ignore_errors=True); tmp.rename(dst)
            (apps / "hien_tai.txt").write_text(ver, encoding="utf-8")
            if (dst / "AirLabel.pyw").is_file():                 # trình khởi động mới (dùng từ lần mở app sau)
                try:
                    shutil.copy2(dst / "AirLabel.pyw", ROOT / "AirLabel.pyw.moi"); os.replace(ROOT / "AirLabel.pyw.moi", ROOT / "AirLabel.pyw")
                except OSError as e:
                    log("khong thay duoc trinh khoi dong:", repr(e))
            cap_nhat_vo(dst / "vo")
            # giữ bản mới và bản ngay trước (để quay lại khi cần), xóa bản cũ hơn
            vers = sorted([p for p in apps.iterdir() if p.is_dir() and re.match(r"^[0-9][0-9.]*$", p.name)], key=lambda p: ver_tuple(p.name))
            for p in vers[:-2]:
                shutil.rmtree(p, ignore_errors=True)
            self.info.update(phan_tram=100, xong=ver)
            log("da cai ban", ver)
        except Exception as e:
            self.info["loi"] = f"Cập nhật không thành công: {e}"
            log("cai cap nhat loi:", repr(e))
        finally:
            self.info["dang_tai"] = False


UPD = Updater()


class AiModel:
    """Các model AI (file .onnx lớn) để ở ROOT\\ai\\, dùng chung mọi phiên bản: cập nhật app không phải tải lại.
    Mỗi model có một file mô tả app\\<ver>\\vendor\\ai\\<tên>.json: "file" (một file) hoặc "files" {vai_tro: {file, sha256, kich_thuoc}}.
    Mở app mà thiếu file nào thì tải nền từ GitHub (phat_hanh/ai/<file>), kiểm mã băm rồi mới đặt vào."""
    def __init__(self):
        self.info = {"trang_thai": "khong_co", "phan_tram": 0, "loi": None, "file": None}
        self.lock = threading.Lock()

    def metas(self):
        out = {}
        for f in sorted((APP_DIR / "vendor" / "ai").glob("*.json")):
            try:
                m = json.loads(f.read_text(encoding="utf-8-sig"))
            except Exception:
                continue
            if all(AI_FILE_RE.match(t.get("file", "")) for t in self.files(m)) and self.files(m):
                out[f.stem] = m
        return out

    @staticmethod
    def files(m):
        if isinstance(m.get("files"), dict):
            return list(m["files"].values())
        return [{"file": m.get("file", ""), "sha256": m.get("sha256"), "kich_thuoc": m.get("kich_thuoc")}] if m.get("file") else []

    def meta(self):
        """Model vẽ sẵn mặc định (có thể kèm nhiều model sanbay5*.json để chạy thử)."""
        seg = sorted(((k, m) for k, m in self.metas().items() if k.startswith("sanbay5")), key=lambda x: (not x[1].get("mac_dinh"), x[1].get("thu_tu", 99)))
        return seg[0][1] if seg else None

    def path(self, name):
        if not name or not AI_FILE_RE.match(name):
            return None
        for d in (AI_DIR, APP_DIR / "vendor" / "ai"):               # thư mục chung, hoặc đi kèm bản app (máy dev)
            if (d / name).is_file():
                return d / name
        return None

    def missing(self):
        need = []
        for m in self.metas().values():
            for t in self.files(m):
                f = self.path(t["file"])
                if not f or (t.get("kich_thuoc") and f.stat().st_size != t["kich_thuoc"]):
                    need.append(t)
        return need

    def ensure(self):
        if not self.lock.acquire(blocking=False):
            return
        try:
            if not self.metas():
                self.info.update(trang_thai="khong_co"); return
            need = self.missing()
            if not need:
                self.info.update(trang_thai="co", phan_tram=100, loi=None); return
            self.info.update(trang_thai="dang_tai", phan_tram=0, loi=None)
            AI_DIR.mkdir(parents=True, exist_ok=True)
            total = sum(t.get("kich_thuoc") or 0 for t in need); done = 0
            for t in need:
                self.info["file"] = t["file"]
                tmp = AI_DIR / (t["file"] + ".tai"); h = hashlib.sha256()
                with UPD._open("phat_hanh/ai/" + t["file"], timeout=60) as r, open(tmp, "wb") as f:
                    while True:
                        b = r.read(1 << 20)
                        if not b:
                            break
                        f.write(b); h.update(b); done += len(b)
                        if total:
                            self.info["phan_tram"] = min(99, int(done * 100 / total))
                if t.get("sha256") and h.hexdigest() != t["sha256"]:
                    tmp.unlink(missing_ok=True)
                    raise RuntimeError("mã băm không khớp, file tải về bị hỏng")
                os.replace(tmp, AI_DIR / t["file"])
                log("da tai model AI", t["file"])
            self.info.update(trang_thai="co", phan_tram=100)
        except Exception as e:
            self.info.update(trang_thai="loi", loi=f"Chưa tải được model AI ({type(e).__name__}). Cần Internet; bấm Thử lại hoặc mở lại app.")
            log("tai model AI loi:", repr(e))
        finally:
            self.lock.release()


AI = AiModel()
EXIT_CODE = {"code": 0}


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript", ".mjs": "text/javascript"}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(APP_DIR), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        # Cách ly trang (crossOriginIsolated) để onnxruntime-web chạy AI bằng nhiều luồng CPU (cần SharedArrayBuffer).
        # credentialless: ảnh nền bản đồ, font từ máy chủ khác vẫn tải được (gửi không kèm cookie).
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        super().end_headers()

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code); self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store"); self.end_headers()
        self.wfile.write(body)

    def read_body(self, limit):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if 0 < n <= limit else None

    def guard(self):
        # chỉ nhận yêu cầu từ chính trang app (chặn trang web khác gửi lệnh vào máy chủ cục bộ)
        if self.headers.get("X-Ban-Gan-Nhan") != "1":
            self.send_json(403, {"loi": "Thiếu header X-Ban-Gan-Nhan"}); return False
        return True

    def do_GET(self):
        u = urlparse(self.path); p = unquote(u.path)
        if p in ("/", "/index.html"):
            body = page()
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store"); self.end_headers()
            self.wfile.write(body); return
        if p == "/api/al/info":
            return self.send_json(200, {"airlabel": True, "app": True, "local": True, "phien_ban": PHIEN_BAN, "models": [],
                                        "sam_ok": False, "train_ok": False, "bases": [], "thu_muc_xuat": str(XUAT), "thu_muc_du_lieu": str(DATA)})
        if p == "/api/app/capnhat":
            return self.send_json(200, {**UPD.info, "bo_qua": settings().get("bo_qua", [])})
        m = re.match(r"^/api/app/kho/(blob|lab)(?:/([^/]+))?$", p)
        if m:
            store, key = m.group(1), m.group(2)
            if key is None:
                d = kho_path(store)
                keys = sorted(f.stem for f in d.glob("*.json" if store == "lab" else "*.bin")) if d.is_dir() else []
                return self.send_json(200, keys)
            f = kho_path(store, key)
            if not f or not f.is_file():
                return self.send_json(404, {"loi": "không có"})
            data = f.read_bytes()
            ctype = "application/json; charset=utf-8" if store == "lab" else ((f.with_suffix(".type").read_text() if f.with_suffix(".type").is_file() else "") or "application/octet-stream")
            self.send_response(200); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(data); return
        if p == "/api/app/ai":
            return self.send_json(200, {**AI.info, "meta": AI.meta(), "metas": AI.metas()})
        m = re.match(r"^/vendor/ai/([^/]+\.onnx)$", p)
        if m:
            f = AI.path(m.group(1))
            if not f:
                return self.send_json(404, {"loi": "chưa có model"})
            size = f.stat().st_size
            self.send_response(200); self.send_header("Content-Type", "application/octet-stream"); self.send_header("Content-Length", str(size))
            self.send_header("Cache-Control", "no-store"); self.end_headers()
            with open(f, "rb") as fh:
                shutil.copyfileobj(fh, self.wfile, 1 << 20)
            return None
        if p.startswith(("/vendor/", "/mau/")):
            return super().do_GET()
        self.send_error(404)

    def giao_dien_req(self, p, put):
        key = p[len("/api/app/giao_dien/"):]
        if not GD_KEY_RE.match(key):
            return self.send_json(400, {"loi": "khóa không hợp lệ"})
        if not self.guard():
            return None
        if put:
            data = self.read_body(8 * 1024 * 1024)
            if data is None:
                return self.send_json(413, {"loi": "rỗng hoặc quá lớn"})
            set_giao_dien(key, data.decode("utf-8"))
        else:
            set_giao_dien(key, None)
        return self.send_json(200, {"ok": True})

    def do_PUT(self):
        p = unquote(urlparse(self.path).path)
        if p.startswith("/api/app/giao_dien/"):
            return self.giao_dien_req(p, True)
        m = re.match(r"^/api/app/kho/(blob|lab)/([^/]+)$", p)
        if not m or not self.guard():
            return None if m else self.send_error(404)
        f = kho_path(m.group(1), m.group(2))
        if not f:
            return self.send_json(400, {"loi": "khóa không hợp lệ"})
        data = self.read_body(2 * 1024 * 1024 * 1024)
        if data is None:
            return self.send_json(413, {"loi": "rỗng hoặc quá lớn"})
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(f.suffix + ".tmp"); tmp.write_bytes(data); os.replace(tmp, f)
        if m.group(1) == "blob":
            f.with_suffix(".type").write_text(self.headers.get("Content-Type") or "", encoding="utf-8")
        return self.send_json(200, {"ok": True})

    def do_DELETE(self):
        p = unquote(urlparse(self.path).path)
        if p.startswith("/api/app/giao_dien/"):
            return self.giao_dien_req(p, False)
        m = re.match(r"^/api/app/kho/(blob|lab)(?:/([^/]+))?$", p)
        if not m or not self.guard():
            return None if m else self.send_error(404)
        store, key = m.group(1), m.group(2)
        if key is None:
            d = kho_path(store)
            if d.is_dir():
                for f in d.iterdir():
                    f.unlink(missing_ok=True)
        else:
            f = kho_path(store, key)
            if f:
                f.unlink(missing_ok=True); f.with_suffix(".type").unlink(missing_ok=True)
        return self.send_json(200, {"ok": True})

    def do_POST(self):
        u = urlparse(self.path); p = unquote(u.path); q = parse_qs(u.query)
        if not self.guard():
            return
        if p == "/api/al/luu":
            name = os.path.basename(q.get("ten", [""])[0])
            if not re.match(r"^[A-Za-z0-9_\-]+\.zip$", name):
                return self.send_json(400, {"loi": "Tên gói không hợp lệ"})
            data = self.read_body(1536 * 1024 * 1024)
            if not data:
                return self.send_json(413, {"loi": "Gói rỗng hoặc quá 1,5 GB"})
            dest, k = XUAT / name[:-4], 2
            while dest.exists():
                dest = XUAT / f"{name[:-4]}_{k}"; k += 1
            try:
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    base = dest.resolve()
                    for mm in z.infolist():
                        t = (dest / mm.filename).resolve()
                        if mm.filename.startswith(("/", "\\")) or ".." in Path(mm.filename).parts or (base not in t.parents and t != base):
                            return self.send_json(400, {"loi": f"Đường dẫn không hợp lệ trong gói: {mm.filename}"})
                    dest.mkdir(parents=True)
                    z.extractall(dest)
            except zipfile.BadZipFile:
                return self.send_json(400, {"loi": "File không phải zip"})
            return self.send_json(200, {"thu_muc": str(dest)})
        if p == "/api/app/mo_thu_muc":
            target = Path(q.get("duong", [str(XUAT)])[0]).resolve()
            if not (target == XUAT.resolve() or XUAT.resolve() in target.parents or target == DATA.resolve()):
                return self.send_json(400, {"loi": "Chỉ mở được thư mục xuất hoặc dữ liệu của AirLabel"})
            target.mkdir(parents=True, exist_ok=True)
            subprocess.Popen(["explorer.exe", str(target)])
            return self.send_json(200, {"ok": True})
        if p == "/api/app/ai/tai":
            threading.Thread(target=AI.ensure, daemon=True).start()
            return self.send_json(200, {"ok": True})
        if p == "/api/app/capnhat/kiem_tra":
            return self.send_json(200, {**UPD.check(), "bo_qua": settings().get("bo_qua", [])})
        if p == "/api/app/capnhat/tai":
            threading.Thread(target=UPD.install, daemon=True).start()
            return self.send_json(200, {"ok": True})
        if p == "/api/app/capnhat/bo_qua":
            v = q.get("phien_ban", [""])[0]
            s = settings(); s["bo_qua"] = sorted(set(s.get("bo_qua", [])) | ({v} if v else set())); save_settings(s)
            return self.send_json(200, {"ok": True})
        if p == "/api/app/khoi_dong_lai":
            EXIT_CODE["code"] = 75                     # AirLabel.pyw thấy mã 75 thì mở lại app bằng bản mới
            self.send_json(200, {"ok": True})
            threading.Thread(target=lambda: (time.sleep(0.3), SERVER.shutdown()), daemon=True).start()
            return
        self.send_error(404)


SERVER = None


def watch_parent(pid):
    import ctypes
    k = ctypes.windll.kernel32
    h = k.OpenProcess(0x00100000, False, pid)                       # SYNCHRONIZE
    if not h:
        return
    k.WaitForSingleObject(h, 0xFFFFFFFF)
    log("cua so app da tat, dung may chu")
    SERVER.shutdown()


def main():
    global SERVER
    port = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 8790
    SERVER = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    log(f"app {PHIEN_BAN} chay o cong {port}")
    threading.Thread(target=UPD.check, daemon=True).start()       # kiểm tra cập nhật nền khi mở app
    threading.Thread(target=AI.ensure, daemon=True).start()        # thiếu model AI của bản này thì tải nền
    if "--cha" in sys.argv:                                         # cửa sổ app tắt bất thường -> máy chủ tự tắt theo
        threading.Thread(target=watch_parent, args=(int(sys.argv[sys.argv.index("--cha") + 1]),), daemon=True).start()
    try:
        SERVER.serve_forever()
    finally:
        SERVER.server_close()
    sys.exit(EXIT_CODE["code"])


if __name__ == "__main__":
    main()
