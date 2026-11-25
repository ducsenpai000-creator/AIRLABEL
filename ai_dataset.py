"""Tạo bộ dữ liệu YOLO-seg dạng ô (tile) từ nhãn đã sửa của một dự án GanThu.
Chạy bằng Python OSGeo4W:
    python ai_dataset.py <thư_mục_dự_án> <thư_mục_ra> <ID> [ID ...]
Đọc ket_qua_sua\\<ID>_label.shp (lớp 1–3: đường băng, đường lăn, đường giao thông), cắt ảnh thành ô 640 px
chồng nhau (bước 512) ở độ phân giải gốc để giữ được đường hẹp, ghi images/train + labels/train và data.yaml.
"""
import sys
from pathlib import Path
import numpy as np
from osgeo import gdal, ogr
from PIL import Image
from shapely import wkb
from shapely.geometry import box
from shapely.affinity import affine_transform

gdal.UseExceptions()
TILE, STEP = 640, 512
NAMES = ["DuongBang", "DuongLan", "DuongGiaoThong"]


def starts(n):
    s = list(range(0, max(1, n - TILE + 1), STEP))
    if s[-1] + TILE < n:
        s.append(n - TILE)
    return s


proj, out, ids = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:]
for sub in ("images/train", "labels/train"):
    (out / sub).mkdir(parents=True, exist_ok=True)
n_tiles = n_obj = 0
for iid in ids:
    ds = gdal.Open(str(proj / "anh_goc" / f"{iid}.tif"))
    gt, W, H = ds.GetGeoTransform(), ds.RasterXSize, ds.RasterYSize
    rgb = np.dstack([ds.GetRasterBand(b + 1).ReadAsArray() for b in range(3)]).astype(np.uint8)
    # tọa độ bản đồ -> pixel: x = (X - x0)/rx, y = (Y - y0)/ry
    to_px = [1 / gt[1], 0, 0, 1 / gt[5], -gt[0] / gt[1], -gt[3] / gt[5]]
    polys = []
    src = ogr.Open(str(proj / "ket_qua_sua" / f"{iid}_label.shp"))
    for ft in src.GetLayer():
        c = ft.GetField("CLASS_NUM")
        if c not in (1, 2, 3):
            continue
        g = affine_transform(wkb.loads(bytes(ft.GetGeometryRef().ExportToWkb())), to_px).buffer(0)
        if not g.is_empty:
            polys.append((c - 1, g))
    for y0 in starts(H):
        for x0 in starts(W):
            tb = box(x0, y0, x0 + TILE, y0 + TILE)
            lines = []
            for k, g in polys:
                if not g.intersects(tb):
                    continue
                part = g.intersection(tb)
                for p in getattr(part, "geoms", [part]):
                    if p.geom_type != "Polygon" or p.area < 20:
                        continue
                    xy = np.asarray(p.exterior.coords)[:-1]
                    xy = np.clip((xy - [x0, y0]) / TILE, 0, 1)
                    lines.append(" ".join([str(k)] + [f"{v:.6f}" for v in xy.ravel()]))
            name = f"{iid}_{y0:04d}_{x0:04d}"
            Image.fromarray(rgb[y0:y0 + TILE, x0:x0 + TILE]).save(out / "images/train" / f"{name}.png")
            (out / "labels/train" / f"{name}.txt").write_text("\n".join(lines), encoding="utf-8")
            n_tiles += 1; n_obj += len(lines)
(out / "data.yaml").write_text(f"path: {out.as_posix()}\ntrain: images/train\nval: images/train\nnames:\n"
                               + "".join(f"  {k}: {n}\n" for k, n in enumerate(NAMES)), encoding="utf-8")
print(f"{len(ids)} ảnh -> {n_tiles} ô, {n_obj} mảnh nhãn -> {out}")
