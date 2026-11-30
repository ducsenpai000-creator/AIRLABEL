"""Vỏ macOS của AirLabel: cửa sổ app riêng (WKWebView qua pywebview), không dùng trình duyệt. Máy chủ app_server.py của bản app
chạy ngay trong tiến trình này, giao diện nói chuyện với nó qua 127.0.0.1 (không có website, không cần Internet trừ lần tải model AI đầu tiên).

Bố cục (giống bản Windows):
    ~/Library/Application Support/AirLabel/app/<phiên bản>/   app (cập nhật ghi bản mới vào đây, không đụng DuLieu)
    ~/Library/Application Support/AirLabel/DuLieu/            ảnh, nhãn, nhật ký
    ~/Library/Application Support/AirLabel/ai/                model AI dùng chung
Bản đi kèm trong AirLabel.app (Resources/app/<ver>) được chép sang đó ở lần chạy đầu và mỗi khi .app mới hơn.

Chạy thử từ mã nguồn:  python mac_shell.py   (cần: pip install pywebview)"""
import hashlib, importlib.util, io, json, os, re, shutil, socket, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request, zipfile   # noqa: F401  (app_server cần các module này khi đóng gói)
import http.server, ssl, webbrowser                                                                                                               # noqa: F401
from pathlib import Path

ORIG_ARGV = list(sys.argv)
GOC_GOI = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))             # nơi chứa app/ đi kèm
ROOT = Path(os.environ.get("AIRLABEL_THU_MUC_CAI") or (Path.home() / "Library" / "Application Support" / "AirLabel"))
DATA = ROOT / "DuLieu"
VER_RE = re.compile(r"^[0-9][0-9.]*$")
TRANG = {"w": None, "mod": None, "port": None}
CHO_DONG = {"xong": False}


def log(*a):
    DATA.mkdir(parents=True, exist_ok=True)
    with open(DATA / "nhat_ky.txt", "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + "[vo] " + " ".join(str(x) for x in a) + "\n")


def ver_tuple(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v))) or (0,)


def cai_dat():
    """Chép các bản app đi kèm .app sang thư mục cài nếu chưa có. Không ghi đè bản đã có (kể cả bản cập nhật đã tải)."""
    (ROOT / "app").mkdir(parents=True, exist_ok=True)
    src = GOC_GOI / "app"
    for d in sorted(src.glob("*")) if src.is_dir() else []:
        if d.is_dir() and VER_RE.match(d.name) and not (ROOT / "app" / d.name / "app_server.py").is_file():
            tmp = ROOT / "app" / f"_{d.name}_dang_cai"
            shutil.rmtree(tmp, ignore_errors=True); shutil.copytree(d, tmp)
            shutil.rmtree(ROOT / "app" / d.name, ignore_errors=True); tmp.rename(ROOT / "app" / d.name)
            log("da chep ban", d.name, "tu", src)


def app_dir():
    apps = ROOT / "app"
    vers = sorted([p for p in apps.iterdir() if p.is_dir() and VER_RE.match(p.name) and (p / "app_server.py").is_file()], key=lambda p: ver_tuple(p.name))
    if not vers:
        raise SystemExit("Không tìm thấy bản app nào trong " + str(apps))
    cur = (apps / "hien_tai.txt").read_text(encoding="utf-8").strip() if (apps / "hien_tai.txt").is_file() else ""
    if cur and (apps / cur / "app_server.py").is_file() and ver_tuple(cur) >= ver_tuple(vers[-1].name):
        return apps / cur
    return vers[-1]


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def nap_may_chu(adir):
    """Nạp app_server.py của bản đang dùng làm module (mỗi bản một tên module)."""
    spec = importlib.util.spec_from_file_location("app_server_" + adir.name.replace(".", "_"), adir / "app_server.py")
    m = importlib.util.module_from_spec(spec); sys.modules[spec.name] = m; spec.loader.exec_module(m)
    return m


def hop_thoai_thu_muc():
    """Hộp thoại chọn thư mục gốc của macOS (gọi từ máy chủ khi trang bấm Xuất / Ảnh đã xuất / Thư mục)."""
    import webview
    w = TRANG["w"]
    if w is None:
        return None
    loai = webview.FileDialog.FOLDER if hasattr(webview, "FileDialog") else webview.FOLDER_DIALOG
    r = w.create_file_dialog(loai, directory=str(Path.home() / "Documents"))
    return r[0] if r else None


def chay_may_chu(mod, port):
    mod.CHON_THU_MUC["cb"] = hop_thoai_thu_muc
    sys.argv = [ORIG_ARGV[0], "--port", str(port)]
    try:
        mod.main()
    except SystemExit:
        pass
    ma = mod.EXIT_CODE.get("code", 0)
    if ma == 75 and not CHO_DONG["xong"]:                       # vừa cập nhật: mở lại app bằng bản mới
        log("khoi dong lai sau cap nhat")
        args = [sys.executable] + (ORIG_ARGV[1:] if getattr(sys, "frozen", False) else ORIG_ARGV)
        try:
            subprocess.Popen(args, env={k: v for k, v in os.environ.items() if k != "PYTHONHOME"})
        finally:
            os._exit(0)


def doi_kq(w, giay=8.0):
    """Đọc window.__alKq (kết quả của lời gọi bắt đầu __alDongBd / __alLuuBd) vì pywebview không đợi được Promise."""
    t0 = time.time()
    while time.time() - t0 < giay:
        try:
            kq = w.evaluate_js("window.__alKq")
        except Exception:
            return None
        if kq is not None:
            return kq
        time.sleep(0.15)
    return None


def thoat_han():
    """Thoát hẳn tiến trình. Máy chủ và các luồng nền của app không được giữ tiến trình lại (nếu không, Dock quay mãi và phải buộc thoát)."""
    log("thoat")
    try:
        sys.stdout.flush(); sys.stderr.flush()
    except Exception:
        pass
    os._exit(0)


def dong_an_toan():
    """Chạy ở luồng riêng: lưu ảnh đang gán rồi mới đóng cửa sổ. Không được làm việc này ngay trong sự kiện closing: sự kiện chạy khi luồng giao diện
    của macOS đang bị giữ lại, còn evaluate_js lại cần chính luồng đó nên hai bên chờ nhau mãi (cửa sổ treo, phải buộc thoát)."""
    w = TRANG["w"]
    threading.Timer(60.0, thoat_han).start()                      # chốt chặn: dù lỗi gì, tối đa 60 giây là thoát
    try:
        w.evaluate_js("window.__alDongBd && window.__alDongBd()")
        kq = doi_kq(w)
        if kq == "hoi":
            if w.create_confirmation_dialog("AirLabel", "Còn thay đổi chưa lưu. Lưu trước khi thoát?"):
                w.evaluate_js("window.__alLuuBd && window.__alLuuBd()"); doi_kq(w, 20)
    except Exception as e:
        log("loi khi dong:", repr(e))
    CHO_DONG["xong"] = True
    try:
        w.destroy()
    except Exception as e:
        log("loi destroy:", repr(e))
    threading.Timer(3.0, thoat_han).start()                       # nếu webview.start chưa trả về thì vẫn thoát


def khi_dong():
    """Sự kiện closing: hủy lần đóng này (trả về False), lưu ở luồng riêng rồi tự đóng lại bằng destroy()."""
    w = TRANG["w"]
    if CHO_DONG["xong"] or w is None:
        return True
    if not CHO_DONG.get("dang"):
        CHO_DONG["dang"] = True
        threading.Thread(target=dong_an_toan, daemon=True).start()
    return False


def main():
    import webview
    cai_dat()
    DATA.mkdir(parents=True, exist_ok=True)
    adir = app_dir(); port = free_port()
    mod = nap_may_chu(adir)
    TRANG["mod"] = mod; TRANG["port"] = port
    threading.Thread(target=chay_may_chu, args=(mod, port), daemon=True).start()
    url = f"http://127.0.0.1:{port}/"
    for _ in range(200):                                          # đợi máy chủ sẵn sàng (tối đa 20 giây)
        try:
            with urllib.request.urlopen(url + "api/al/info", timeout=1) as r:
                if json.load(r).get("airlabel"):
                    break
        except Exception:
            time.sleep(0.1)
    else:
        log("khong bat duoc may chu", adir)
        raise SystemExit("Không khởi động được máy chủ của AirLabel. Xem " + str(DATA / "nhat_ky.txt"))
    log("mo cua so", adir.name, url)
    w = webview.create_window("AirLabel", url, width=1440, height=900, min_size=(1000, 650), text_select=True)
    TRANG["w"] = w
    w.events.closing += khi_dong
    webview.start(debug=bool(os.environ.get("AIRLABEL_DEBUG")), private_mode=False, storage_path=str(DATA / "webview"))
    thoat_han()                                                   # cửa sổ đã đóng: thoát hẳn, không đợi các luồng nền của máy chủ


if __name__ == "__main__":
    main()
