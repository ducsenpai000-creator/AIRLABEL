"""Gom ảnh + nhãn của Bàn Gán Nhãn (localhost) thành gói .zip để kéo thả vào AirLabel (web).

Chạy (OSGeo4W python):  D:\\LABEL\\bin\\python-qgis-ltr.bat chuyen_sang_airlabel.py <dự án GanThu_xxx> <ra.zip>

Gói gồm:
  airlabel_bundle.json   danh sách ảnh và đối tượng (tọa độ pixel: x = cột, y = hàng, gốc góc trên trái)
  anh/<ID>.tif           ảnh gốc
Nhãn lấy theo thứ tự ưu tiên như máy chủ: nhan_sua > nhan_sam > nhan_nhap.
Lớp được ghi bằng MÃ (code) để AirLabel tự khớp vào bộ lớp đang dùng:
  Đường băng→DuongBang, Đường lăn→DuongLan, Đường giao thông→DuongGiaoThong,
  Vùng chưa xác định→VungChuaXacDinh, Bãi đỗ sân bay→BaiDoMayBay, Bãi đỗ xe→BaiDoXe.
  BOX và vùng nền vẽ tay bị bỏ (AirLabel tự tính vùng nền).
"""
import json, sys, unicodedata, zipfile
from datetime import datetime, timezone
from pathlib import Path

import geopandas as gpd
from osgeo import gdal
from shapely.affinity import affine_transform
from shapely.geometry import mapping
from shapely.validation import make_valid

gdal.UseExceptions()
sys.stdout.reconfigure(encoding="utf-8")


def norm(s):
    s = unicodedata.normalize("NFD", str(s or "")).replace("đ", "d").replace("Đ", "D")
    return "".join(ch for ch in s if unicodedata.category(ch) != "Mn").lower().strip()


NAME2CODE = {
    "duong bang": "DuongBang", "duong lan": "DuongLan", "duong giao thong": "DuongGiaoThong",
    "vung chua xac dinh": "VungChuaXacDinh", "bai do san bay": "BaiDoMayBay", "bai do may bay": "BaiDoMayBay",
    "bai do xe": "BaiDoXe",
}
SKIP = {"box", "vung nen"}
ID2CODE = {1: "DuongBang", 2: "DuongLan", 3: "DuongGiaoThong", 4: "VungChuaXacDinh"}   # khi file không có tên lớp


def label_file(d, iid):
    for kind, p in (("sua", d / "nhan_sua" / f"{iid}.geojson"), ("sam", d / "nhan_sam" / f"{iid}_sam.geojson"),
                    ("nhap", d / "nhan_nhap" / f"{iid}_nhap.geojson")):
        if p.is_file():
            return kind, p
    return None, None


def rnd(c):
    return [round(c[0], 2), round(c[1], 2)] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]


def main(projs, out):
    items, seen = [], set()
    for proj in projs:                                  # nhiều dự án: gộp vào một gói, trùng mã ảnh thì lấy dự án đứng trước
        d = Path(proj)
        for tif in sorted((d / "anh_goc").glob("*.tif")):
            if tif.stem in seen:
                print(f"Bỏ {tif.stem} trong {d.name}: đã có ở dự án trước")
                continue
            seen.add(tif.stem); items.append((d, tif))
    if not items:
        sys.exit("Không có ảnh nào trong các thư mục anh_goc")
    tifs = [t for _, t in items]
    bundle = {"kind": "airlabel-bundle", "version": 1, "tao_luc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "nguon": "Bàn Gán Nhãn localhost · " + ", ".join(Path(p).name for p in projs), "images": []}
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for d, tif in items:
            iid = tif.stem
            ds = gdal.Open(str(tif)); W, H = ds.RasterXSize, ds.RasterYSize
            x0, a, b, y0, c, e = ds.GetGeoTransform(); wkt = ds.GetProjection(); ds = None
            det = a * e - b * c
            # nghịch đảo geotransform: (x, y) bản đồ -> (cột, hàng)
            inv = [e / det, -b / det, -c / det, a / det, (b * y0 - e * x0) / det, (c * x0 - a * y0) / det]
            kind, lp = label_file(d, iid)
            feats, bo, lop = [], 0, {}
            if lp:
                j = json.loads(lp.read_text(encoding="utf-8-sig"))
                id2name = {lc.get("id"): lc.get("name") for lc in j.get("label_classes") or []}
                g = gpd.read_file(lp)
                if g.crs is None:
                    g = g.set_crs("EPSG:4326")
                g = g.to_crs(wkt)
                for _, row in g.iterrows():
                    cid = row.get("class_id")
                    name = row.get("class_name") or id2name.get(cid)
                    key = norm(name)
                    if key in SKIP:
                        bo += 1
                        continue
                    code = NAME2CODE.get(key) or (ID2CODE.get(int(cid)) if cid == cid and cid is not None else None)
                    geom = row.geometry
                    if geom is None or geom.is_empty or not geom.geom_type.endswith("Polygon"):
                        bo += 1
                        continue
                    geom = make_valid(affine_transform(geom, inv))
                    parts = [p for p in getattr(geom, "geoms", [geom]) if p.geom_type == "Polygon" and p.area > 1]
                    note = row.get("note") if isinstance(row.get("note"), str) else ""
                    if code is None and name:
                        note = f"[lớp gốc: {name}] {note}".strip()
                    if kind == "nhap":
                        note = f"[nhãn nháp, chưa rà] {note}".strip()
                    src = "sam" if isinstance(row.get("nguon"), str) and row.get("nguon") else "tay"
                    for p in parts:
                        feats.append({"code": code, "geom": {"type": "Polygon", "coordinates": rnd(mapping(p)["coordinates"])},
                                      "note": note, "src": src})
                    lop[code or "chua_gan"] = lop.get(code or "chua_gan", 0) + len(parts)
            z.write(tif, f"anh/{iid}.tif")
            bundle["images"].append({"id": iid, "file": f"anh/{iid}.tif", "w": W, "h": H,
                                     "nguon_nhan": kind, "feats": feats})
            print(f"{iid}: {W}x{H}, nhãn {kind or 'không có'}, {len(feats)} đối tượng {lop}" + (f", bỏ {bo} (BOX/nền)" if bo else ""))
        z.writestr("airlabel_bundle.json", json.dumps(bundle, ensure_ascii=False))
    print(f"Đã ghi {out}  ({Path(out).stat().st_size / 1e6:.1f} MB, {len(tifs)} ảnh)")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1:-1], sys.argv[-1])                 # <dự án 1> [dự án 2 ...] <ra.zip>
