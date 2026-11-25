"""Giảm số nút của mọi vùng nhãn trong một dự án (Douglas–Peucker, dung sai theo bề rộng vùng).

    D:\\LABEL\\OSGeo4W.bat python D:\\LABEL\\BanGanNhan\\giam_nut.py D:\\LABEL\\GanThu_SAM

- Dung sai = 15% bề rộng trung bình của vùng, trong khoảng [0,6 m; 2 m]  (nhan_sam, nhan_nhap)
  Bản người đã sửa (nhan_sua) giới hạn tối đa 1 m để không xô lệch nút đã chỉnh tay.
- Sao lưu bản cũ vào _sao_luu_truoc_giam_nut\\<thời gian>\\ trước khi ghi đè.
- Xuất lại SHP/mask/overlay: nhan_sam -> ket_qua, nhan_sua -> ket_qua_sua.
"""
import json, shutil, subprocess, sys
from datetime import datetime
from pathlib import Path

from pyproj import CRS, Transformer
from osgeo import gdal
from shapely import make_valid
from shapely.geometry import mapping, shape
from shapely.ops import transform

gdal.UseExceptions()
XUAT = Path(__file__).resolve().parent / "xuat_nhan.py"
SETS = [("nhan_sam", "ket_qua", 2.0, "_sam"), ("nhan_nhap", "ket_qua_nhap", 2.0, "_nhap"), ("nhan_sua", "ket_qua_sua", 1.0, "")]


def nodes(g):
    return sum(len(r.coords) for p in (g.geoms if hasattr(g, "geoms") else [g]) for r in [p.exterior, *p.interiors])


def rnd(c):
    return [rnd(v) for v in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 8), round(c[1], 8)]


def main():
    proj = Path(sys.argv[1]).resolve()
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = proj / "_sao_luu_truoc_giam_nut" / stamp
    total_b = total_a = 0
    for sub, outsub, max_tol, suffix in SETS:
        src = proj / sub
        files = sorted(src.glob("*.geojson")) if src.is_dir() else []
        if not files:
            continue
        shutil.copytree(src, backup / sub)
        for f in files:
            img_id = f.stem[: -len(suffix)] if suffix and f.stem.endswith(suffix) else f.stem
            tif = proj / "anh_goc" / f"{img_id}.tif"
            crs = CRS.from_wkt(gdal.Open(str(tif)).GetProjection())
            fwd = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
            back = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform
            fc = json.loads(f.read_text(encoding="utf-8"))
            b = a = 0
            for ft in fc["features"]:
                g = shape(ft["geometry"])
                if g.geom_type not in ("Polygon", "MultiPolygon"):
                    continue
                m = transform(fwd, g)
                width = 2 * m.area / max(m.length, 1e-9)
                tol = min(max_tol, max(0.6, 0.15 * width))
                s = make_valid(m.simplify(tol, preserve_topology=True))
                if s.geom_type not in ("Polygon", "MultiPolygon") or s.is_empty:
                    continue
                b += nodes(m); a += nodes(s)
                gj = mapping(transform(back, s))
                ft["geometry"] = {"type": gj["type"], "coordinates": rnd(gj["coordinates"])}
            f.write_text(json.dumps(fc, ensure_ascii=False), encoding="utf-8")
            total_b += b; total_a += a
            r = subprocess.run([sys.executable, str(XUAT), str(f), str(tif), str(proj / outsub), "--ghi-de"],
                               capture_output=True, text=True, encoding="utf-8", errors="replace")
            invalid = next((l.strip() for l in r.stdout.splitlines() if "không hợp lệ" in l), "?")
            print(f"{sub:9} {img_id:8} nút {b:5} -> {a:4} ({a / max(b, 1):.0%})  xuất {'OK' if r.returncode == 0 else 'LỖI'}  {invalid}")
            if r.returncode != 0:
                print("   ", r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr[-300:])
    print(f"Tổng: {total_b} -> {total_a} nút. Bản cũ sao lưu tại {backup}")


if __name__ == "__main__":
    main()
