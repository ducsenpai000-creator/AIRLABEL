"""Đóng gói app desktop AirLabel. Chạy bằng Python OSGeo4W (cần PIL để vẽ biểu tượng):
    D:\\LABEL\\bin\\python-qgis-ltr.bat D:\\LABEL\\BanGanNhan\\app\\dong_goi_app.py [thư_mục_ra]
Kết quả trong <thư_mục_ra> (mặc định D:\\LABEL\\BanGanNhan\\app\\dist):
    AirLabel_<ver>_CaiDat.zip   bộ cài đầy đủ (runtime Python + app) — giải nén rồi chạy CaiDat.bat
    AirLabel_app_<ver>.zip      chỉ phần app — dùng cho tự cập nhật
    latest.json                 phiên bản, ghi chú, mã băm (đặt vào phat_hanh/ của kho GitHub)
Mã GitHub chỉ đọc lấy từ BanGanNhan\\_bi_mat\\github_token.txt, chỉ chèn vào gói (không nằm trong mã nguồn).
"""
import hashlib, json, re, shutil, subprocess, sys, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent                     # BanGanNhan\app
TOOL = HERE.parent                                         # BanGanNhan
PY_SRC = Path(r"D:\LABEL\apps\Python312")
VCRT = [Path(r"D:\LABEL\bin") / n for n in ("vcruntime140.dll", "vcruntime140_1.dll")]
SSL = [Path(r"D:\LABEL\bin") / n for n in ("libssl-3-x64.dll", "libcrypto-3-x64.dll")]
REPO = "ducsenpai000-creator/AIRLABEL"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "dist"
NOTES = HERE / "ghi_chu_phien_ban.json"
LIB_SKIP = re.compile(r"(^|[\\/])(site-packages|test|tests|idlelib|tkinter|turtledemo|ensurepip|lib2to3|pydoc_data|__pycache__|venv)([\\/]|$)")
DLL_SKIP = re.compile(r"(_d\.(pyd|dll)$|^_test|^_tkinter|^tcl|^tk|^python312\.dll$|\.ico$|^pyshellext|^_msi|^winsound)", re.I)


def version():
    m = re.search(r"const APP_VERSION = '([0-9.]+)'", (TOOL / "airlabel_src" / "1_core.js").read_text(encoding="utf-8"))
    return m.group(1)


def copy_runtime(dst):
    dst.mkdir(parents=True)
    for n in ("python.exe", "pythonw.exe", "python3.dll", "python312.dll", "LICENSE.txt"):
        shutil.copy2(PY_SRC / n, dst / n)
    for f in VCRT + SSL:
        if f.is_file():
            shutil.copy2(f, dst / f.name)
    (dst / "DLLs").mkdir()
    for f in (PY_SRC / "DLLs").iterdir():
        if f.is_file() and not DLL_SKIP.search(f.name):
            shutil.copy2(f, dst / "DLLs" / f.name)
    for f in (PY_SRC / "Lib").rglob("*"):
        rel = f.relative_to(PY_SRC / "Lib")
        if f.is_file() and not LIB_SKIP.search(str(rel)) and f.suffix != ".pyc":
            (dst / "Lib" / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, dst / "Lib" / rel)


def make_icon(path):
    from PIL import Image, ImageDraw
    big = Image.new("RGBA", (256, 256), (0, 0, 0, 0)); d = ImageDraw.Draw(big)
    d.rounded_rectangle((8, 8, 248, 248), radius=48, fill=(13, 148, 136, 255))
    d.line((48, 200, 208, 56), fill=(255, 255, 255, 255), width=22)                 # đường băng chéo
    for t in (0.3, 0.5, 0.7):
        x, y = 48 + 160 * t, 200 - 144 * t
        d.line((x - 10, y - 10, x + 10, y + 10), fill=(13, 148, 136, 255), width=8)  # vạch sơn
    d.polygon([(150, 196), (212, 196), (212, 150)], fill=(255, 196, 0, 255))        # góc nhãn
    big.save(path, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


def app_files(dst, ver):
    dst.mkdir(parents=True)
    subprocess.run([sys.executable, str(TOOL / "airlabel_src" / "build.py")], check=True)
    shutil.copy2(TOOL / "airlabel.html", dst / "airlabel.html")
    shutil.copy2(HERE / "app_server.py", dst / "app_server.py")
    shutil.copy2(HERE / "AirLabel.pyw", dst / "AirLabel.pyw")          # bản cập nhật mang theo trình khởi động mới
    shutil.copytree(TOOL / "vendor", dst / "vendor")
    shutil.copytree(TOOL / "mau", dst / "mau")
    (dst / "phien_ban.json").write_text(json.dumps({"phien_ban": ver}), encoding="utf-8")
    tok = (TOOL / "_bi_mat" / "github_token.txt")
    cfg = {"repo": REPO, "token": tok.read_text(encoding="utf-8").strip() if tok.is_file() else ""}
    (dst / "cau_hinh_capnhat.json").write_text(json.dumps(cfg), encoding="utf-8")


def zipdir(src, zpath, prefix=""):
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for f in sorted(src.rglob("*")):
            if f.is_file():
                z.write(f, prefix + f.relative_to(src).as_posix())


def main():
    ver = version()
    stage = OUT / f"_stage_{ver}"
    shutil.rmtree(stage, ignore_errors=True); OUT.mkdir(parents=True, exist_ok=True)
    root = stage / "AirLabel"
    copy_runtime(root / "runtime")
    app_files(root / "app" / ver, ver)
    (root / "app" / "hien_tai.txt").write_text(ver, encoding="utf-8")
    shutil.copy2(HERE / "AirLabel.pyw", root / "AirLabel.pyw")
    shutil.copy2(HERE / "CaiDat.bat", root / "CaiDat.bat")
    shutil.copy2(HERE / "HUONG_DAN.txt", root / "HUONG_DAN.txt")
    make_icon(root / "airlabel.ico")
    full = OUT / f"AirLabel_{ver}_CaiDat.zip"; upd = OUT / f"AirLabel_app_{ver}.zip"
    zipdir(stage, full)                                      # trong zip: AirLabel\...
    zipdir(root / "app" / ver, upd)                          # gói cập nhật: nội dung thư mục app\<ver>\
    notes = json.loads(NOTES.read_text(encoding="utf-8")).get(ver, []) if NOTES.is_file() else []
    data = upd.read_bytes()
    latest = {"phien_ban": ver, "ghi_chu": notes, "tep": f"phat_hanh/{upd.name}", "sha256": hashlib.sha256(data).hexdigest(),
              "kich_thuoc": len(data), "bo_cai": f"phat_hanh/{full.name}"}
    (OUT / "latest.json").write_text(json.dumps(latest, ensure_ascii=False, indent=1), encoding="utf-8")
    shutil.rmtree(stage, ignore_errors=True)
    print(f"Phiên bản {ver}")
    print(f"  {full}  {full.stat().st_size / 1e6:.1f} MB")
    print(f"  {upd}  {upd.stat().st_size / 1e6:.1f} MB")
    print(f"  {OUT / 'latest.json'}")


if __name__ == "__main__":
    main()
