"""Chuyển kết quả sam_gan_nhan.py (polygon pixel) thành GeoJSON WGS 84 đúng định dạng Bàn Gán Nhãn.

Chạy bằng Python của OSGeo4W:
    D:\\LABEL\\OSGeo4W.bat python sam_sang_geojson.py <ID_sam.json> <anh_goc.tif> <ra.geojson>
"""
import json, sys
from osgeo import gdal, osr
from pyproj import CRS, Transformer
from shapely.geometry import Polygon, mapping
from shapely.ops import transform, unary_union
from shapely import make_valid

gdal.UseExceptions()
NAMES = {1: "Đường băng", 2: "Đường lăn", 3: "Đường giao thông", 4: "Vùng chưa xác định"}
COLORS = {1: "#e5484d", 2: "#f5a524", 3: "#3b82f6", 4: "#a855f7"}

src, img, out = sys.argv[1:4]
import datetime
NOW = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
data = json.load(open(src, encoding="utf-8-sig"))
ds = gdal.Open(img)
gt = ds.GetGeoTransform()
crs = CRS.from_wkt(ds.GetProjection())
tr = Transformer.from_crs(crs, "EPSG:4326", always_xy=True)
# Đường viền OpenCV đi qua tâm pixel biên; nới 0,5 px để polygon phủ trọn pixel.
to_geo = lambda x, y, z=None: (gt[0] + (x + 0.5) * gt[1], gt[3] + (y + 0.5) * gt[5])
to_wgs = lambda x, y, z=None: tr.transform(x, y)

def rnd(c):
    return [rnd(v) for v in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 8), round(c[1], 8)]

feats, fid = [], 0
for obj in data["objects"]:
    parts = []
    for p in obj["polygons"]:
        poly = make_valid(Polygon(p["exterior"], p["holes"])).buffer(0.5, join_style="mitre")
        parts.append(poly)
    geom = unary_union(parts)
    geoms = [geom] if geom.geom_type == "Polygon" else [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon"]
    for g in geoms:
        if g.area < 15:            # bỏ mảnh vụn < 15 px
            continue
        # Giảm nút theo bề rộng vùng (giống giam_nut.py): 15% bề rộng, trong [0,9; 3] px ≈ [0,6; 2] m
        tol = min(3.0, max(0.9, 0.15 * 2 * g.area / max(g.length, 1e-9)))
        g = make_valid(g.simplify(tol, preserve_topology=True))
        if g.geom_type != "Polygon" or g.is_empty:
            continue
        fid += 1
        w = transform(to_wgs, transform(to_geo, g))
        gj = mapping(w)
        note = obj["note"] or ""
        tag = {"SAM": "SAM", "SAM + ước lượng": "SAM + ước lượng", "ước lượng": "ước lượng", "vẽ tay": "vẽ tay"}.get(obj["method"], obj["method"])
        feats.append({"type": "Feature", "properties": {
            "fid": fid, "ID_IMAGE": data["ID_IMAGE"], "class_id": obj["cls"], "class_name": NAMES[obj["cls"]],
            "note": f"[{tag}] {note}".strip(), "labeled_at": NOW, "nguon": f"SAM 2.1 base ({tag})"},
            "geometry": {"type": gj["type"], "coordinates": rnd(gj["coordinates"])}})

fc = {"type": "FeatureCollection", "name": data["ID_IMAGE"] + "_sam",
      "label_classes": [{"id": k, "name": v, "color": COLORS[k]} for k, v in NAMES.items()], "features": feats}
open(out, "w", encoding="utf-8").write(json.dumps(fc, ensure_ascii=False))
print(f"{data['ID_IMAGE']}: {len(feats)} vùng -> {out}")
