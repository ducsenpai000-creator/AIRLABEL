"""Chuyển nhãn từ Bàn Gán Nhãn (GeoJSON) thành sản phẩm theo quy trình gán nhãn sân bay 5 lớp.

Gộp bước 2, 3, 4 trong thư mục code/ thành một lệnh và chỉ dùng thư viện có sẵn trong OSGeo4W
(geopandas, shapely, pyogrio, GDAL, numpy, Pillow). Không cần rasterio.

Cách chạy (trong cmd hoặc PowerShell):
    D:\\LABEL\\OSGeo4W.bat python D:\\LABEL\\BanGanNhan\\xuat_nhan.py <nhan.geojson> <anh_goc.tif> <thu_muc_ket_qua>

Đầu ra trong thư mục kết quả (ID = tên ảnh gốc, bỏ đuôi):
    ID_label.shp   cột ID, ID_IMAGE, CLASS_NUM, CLASS_NAME, cùng hệ tọa độ với ảnh (bước 3)
    ID_label.qml   kiểu hiển thị, QGIS tự nạp khi mở shapefile
    ID_mask.tif    mask uint8 một kênh: 1–5 là lớp, 0 là ngoài vùng (bước 4)
    ID_mask.qml    bảng màu cho mask
    ID_overlay.png ảnh gốc phủ màu lớp, để tự kiểm tra (mục 7.3 của quy trình)
Nếu file đã tồn tại, script ghi bản mới có hậu tố _v2, _v3… thay vì ghi đè.
"""

import json
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
from osgeo import gdal, ogr, osr
from PIL import Image
from shapely import make_valid
from shapely.geometry import box as make_box
from shapely.ops import unary_union

gdal.UseExceptions()

# Mã lớp, tên lớp và màu theo hướng dẫn: 1 DuongBang … 5 VungNen.
CLASSES = {
    1: ("DuongBang", (229, 72, 77)),
    2: ("DuongLan", (245, 165, 36)),
    3: ("DuongGiaoThong", (59, 130, 246)),
    4: ("VungChuaXacDinh", (168, 85, 247)),
    5: ("VungNen", (156, 163, 175)),
}
# Chỗ chồng nhau: lớp đứng trước được giữ (đường băng > đường lăn > đường giao thông > chưa xác định).
PRIORITY = [1, 2, 3, 4]
MIN_AREA_M2 = 0.01  # bỏ mảnh vụn sinh ra khi cắt chồng lấn (1 pixel ≈ 0,44 m²)


def die(msg):
    print(f"LỖI: {msg}")
    sys.exit(1)


def polygon_parts(geometry):
    if geometry is None or geometry.is_empty:
        return []
    if geometry.geom_type == "Polygon":
        return [geometry]
    if geometry.geom_type in ("MultiPolygon", "GeometryCollection"):
        return [p for g in geometry.geoms for p in polygon_parts(g)]
    return []


OVERWRITE = False  # bật bằng --ghi-de (máy chủ Bàn Gán Nhãn dùng khi bấm Lưu)


def free_path(path: Path) -> Path:
    """Không ghi đè: nếu đã có thì thêm _v2, _v3… Với --ghi-de thì xóa bản cũ và dùng đúng tên."""
    sidecars = (".shp", ".shx", ".dbf", ".prj", ".cpg", ".qml")
    if OVERWRITE:
        for s in (sidecars if path.suffix == ".shp" else (path.suffix, ".qml")):
            p = path.with_suffix(s)
            if p.exists():
                p.unlink()
        return path
    def taken(p):
        return any(p.with_suffix(s).exists() for s in sidecars) if p.suffix == ".shp" else p.exists()
    if not taken(path):
        return path
    n = 2
    while True:
        cand = path.with_name(f"{path.stem}_v{n}{path.suffix}")
        if not taken(cand):
            return cand
        n += 1


def hexrgb(rgb, a=255):
    return f"{rgb[0]},{rgb[1]},{rgb[2]},{a}"


def vector_qml():
    cats, syms = [], []
    for i, (num, (name, rgb)) in enumerate(CLASSES.items()):
        cats.append(f'<category symbol="{i}" value="{num}" label="{num} - {name}" render="true"/>')
        fill = hexrgb(rgb, 40 if num == 5 else 110)
        syms.append(
            f'<symbol type="fill" name="{i}" alpha="1" clip_to_extent="1" force_rhr="0">'
            f'<layer class="SimpleFill" enabled="1" locked="0" pass="0"><Option type="Map">'
            f'<Option name="color" value="{fill}" type="QString"/>'
            f'<Option name="style" value="solid" type="QString"/>'
            f'<Option name="outline_color" value="{hexrgb(rgb)}" type="QString"/>'
            f'<Option name="outline_width" value="0.4" type="QString"/>'
            f'<Option name="outline_width_unit" value="MM" type="QString"/>'
            f'</Option></layer></symbol>')
    return ("<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>\n"
            '<qgis version="3.44.15-Solothurn" styleCategories="Symbology">\n'
            '  <renderer-v2 type="categorizedSymbol" attr="CLASS_NUM" symbollevels="0" enableorderby="0" forceraster="0">\n'
            f'    <categories>{"".join(cats)}</categories>\n'
            f'    <symbols>{"".join(syms)}</symbols>\n'
            '  </renderer-v2>\n'
            '  <layerGeometryType>2</layerGeometryType>\n'
            '</qgis>\n')


def mask_qml():
    entries = "".join(
        f'<paletteEntry value="{num}" color="#{rgb[0]:02x}{rgb[1]:02x}{rgb[2]:02x}" alpha="255" label="{num} - {name}"/>'
        for num, (name, rgb) in CLASSES.items())
    return ("<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>\n"
            '<qgis version="3.44.15-Solothurn" styleCategories="Symbology">\n'
            '  <pipe>\n'
            '    <rasterrenderer type="paletted" band="1" opacity="1" alphaBand="-1" nodataColor="">\n'
            '      <rasterTransparency/>\n'
            f'      <colorPalette>{entries}</colorPalette>\n'
            '    </rasterrenderer>\n'
            '  </pipe>\n'
            '</qgis>\n')


def main():
    global OVERWRITE
    args = [a for a in sys.argv[1:] if a != "--ghi-de"]
    OVERWRITE = "--ghi-de" in sys.argv[1:]
    if len(args) != 3:
        die("cần 3 tham số: <nhan.geojson> <anh_goc.tif> <thu_muc_ket_qua> [--ghi-de]")
    geojson_path, image_path, out_dir = (Path(a).expanduser().resolve() for a in args)
    for p in (geojson_path, image_path):
        if not p.is_file():
            die(f"không tìm thấy {p}")
    out_dir.mkdir(parents=True, exist_ok=True)
    image_id = image_path.stem

    # ---------- Ảnh gốc ----------
    ds = gdal.Open(str(image_path))
    wkt = ds.GetProjection()
    if not wkt:
        die("ảnh gốc không có hệ tọa độ; chạy bước 1 (PNG → GeoTIFF) trước.")
    gt = ds.GetGeoTransform()
    width, height = ds.RasterXSize, ds.RasterYSize
    xmin, ymax = gt[0], gt[3]
    xmax, ymin = xmin + gt[1] * width, ymax + gt[5] * height
    image_box = make_box(xmin, ymin, xmax, ymax)
    srs = osr.SpatialReference(wkt=wkt)
    crs = srs.ExportToWkt()

    # ---------- Nhãn ----------
    raw = json.loads(geojson_path.read_text(encoding="utf-8"))
    ids_in_file = {(f.get("properties") or {}).get("ID_IMAGE") for f in raw.get("features", [])} - {None}
    if ids_in_file and ids_in_file != {image_id}:
        die(f"file nhãn thuộc ảnh {sorted(ids_in_file)}, nhưng ảnh gốc là {image_id}. Kiểm tra lại đã chọn đúng cặp chưa.")
    frame = gpd.read_file(geojson_path)
    if frame.empty:
        die("file nhãn không có đối tượng nào.")
    if frame.crs is None:
        frame = frame.set_crs("EPSG:4326")
    frame = frame.to_crs(crs)

    if "class_id" not in frame.columns:
        die("file nhãn thiếu cột class_id; hãy xuất từ Bàn Gán Nhãn.")
    unlabeled = frame[frame["class_id"].isna()]
    if len(unlabeled):
        die(f"còn {len(unlabeled)} vùng chưa gán lớp (fid {unlabeled['fid'].tolist()[:10]}). "
            "Gán xong rồi xuất lại; vùng chưa làm không được tính là nền.")
    frame["class_id"] = frame["class_id"].astype(int)
    # Lớp phụ do người gán tự thêm trong Bàn Gán Nhãn (6 BOX, 7 Bãi đỗ xe) đều thuộc Vùng nền theo
    # tài liệu ("Vùng nền bao gồm sân đỗ máy bay, bãi đỗ phương tiện, sân bê tông...") -> coi như lớp 5.
    alias = frame["class_id"].isin([6, 7])
    if alias.any():
        print(f"  Ghi chú: {int(alias.sum())} vùng lớp phụ (6 BOX / 7 Bãi đỗ xe) tính vào Vùng nền (5).")
        frame.loc[alias, "class_id"] = 5
    bad = sorted(set(frame["class_id"]) - set(CLASSES))
    if bad:
        die(f"mã lớp không hợp lệ {bad}; chỉ dùng 1–4 (lớp 5 tự tính).")
    not_poly = frame[~frame.geom_type.isin(["Polygon", "MultiPolygon"])]
    skipped_note = ""
    if len(not_poly):
        skipped_note = (f"  CẢNH BÁO: bỏ qua {len(not_poly)} đối tượng không phải vùng (điểm/đường, "
                        f"fid {not_poly['fid'].tolist()[:10]}). Hãy xóa chúng trong Bàn Gán Nhãn.")
        frame = frame[frame.geom_type.isin(["Polygon", "MultiPolygon"])].copy()
        if frame.empty:
            die("không còn vùng đa giác nào sau khi bỏ điểm/đường.")
    manual_bg = int((frame["class_id"] == 5).sum())

    # ---------- Cắt chồng lấn theo ưu tiên, giới hạn trong khung ảnh ----------
    records, taken = [], None
    stats = {}
    for num in PRIORITY:
        parts = []
        for geom in frame.loc[frame["class_id"] == num].geometry:
            parts.extend(polygon_parts(make_valid(geom).intersection(image_box)))
        kept = []
        for poly in parts:
            if taken is not None:
                poly = poly.difference(taken)
            kept.extend(p for p in polygon_parts(make_valid(poly)) if p.area >= MIN_AREA_M2)
        if kept:
            u = unary_union(kept)
            taken = u if taken is None else unary_union([taken, u])
        stats[num] = (len(kept), sum(p.area for p in kept))
        records.extend((num, p) for p in kept)

    # ---------- Vùng nền = khung ảnh − 4 lớp (bước 2) ----------
    background = image_box.difference(taken) if taken is not None else image_box
    bg_parts = [p for p in polygon_parts(make_valid(background)) if p.area >= MIN_AREA_M2]
    stats[5] = (len(bg_parts), sum(p.area for p in bg_parts))
    records.extend((5, p) for p in bg_parts)

    # ---------- Shapefile 5 lớp (bước 3) ----------
    result = gpd.GeoDataFrame(
        {
            "ID": list(range(1, len(records) + 1)),
            "ID_IMAGE": [image_id] * len(records),
            "CLASS_NUM": [n for n, _ in records],
            "CLASS_NAME": [CLASSES[n][0] for n, _ in records],
        },
        geometry=[g for _, g in records], crs=crs,
    ).astype({"ID": "int64", "CLASS_NUM": "int64"})
    invalid = int((~result.geometry.is_valid).sum())
    shp_path = free_path(out_dir / f"{image_id}_label.shp")
    result.to_file(shp_path, driver="ESRI Shapefile", engine="pyogrio",
                   geometry_type="Polygon", encoding="UTF-8", index=False)
    shp_path.with_suffix(".qml").write_text(vector_qml(), encoding="utf-8")

    # ---------- Mask (bước 4): ghi lần lượt 5,4,3,2,1 để lớp ưu tiên cao nằm trên ----------
    mask_path = free_path(out_dir / f"{image_id}_mask.tif")
    drv = gdal.GetDriverByName("GTiff")
    mds = drv.Create(str(mask_path), width, height, 1, gdal.GDT_Byte,
                     options=["COMPRESS=DEFLATE", "TILED=YES"])
    mds.SetGeoTransform(gt)
    mds.SetProjection(wkt)
    band = mds.GetRasterBand(1)
    band.SetNoDataValue(0)
    band.Fill(0)
    band.SetDescription("CLASS_NUM")
    mds.SetMetadata({f"CLASS_{n}": name for n, (name, _) in CLASSES.items()} | {"CLASS_0": "NoData/outside polygons"})
    mem = ogr.GetDriverByName("MEM").CreateDataSource("m")
    for num in [5, 4, 3, 2, 1]:
        lyr = mem.CreateLayer(f"c{num}", srs=srs, geom_type=ogr.wkbPolygon)
        for n, g in records:
            if n == num:
                f = ogr.Feature(lyr.GetLayerDefn())
                f.SetGeometry(ogr.CreateGeometryFromWkb(g.wkb))
                lyr.CreateFeature(f)
        gdal.RasterizeLayer(mds, [1], lyr, burn_values=[num])
    mds.FlushCache()
    mask = band.ReadAsArray()
    mds = None
    mask_path.with_suffix(".qml").write_text(mask_qml(), encoding="utf-8")
    counts = np.bincount(mask.ravel(), minlength=6)

    # ---------- Overlay để tự kiểm tra ----------
    rgb = np.dstack([ds.GetRasterBand(i + 1).ReadAsArray() for i in range(min(3, ds.RasterCount))]).astype(np.float32)
    if rgb.shape[2] == 1:
        rgb = np.repeat(rgb, 3, axis=2)
    over = rgb.copy()
    for num, (_, color) in CLASSES.items():
        if num == 5:
            continue
        sel = mask == num
        over[sel] = over[sel] * 0.45 + np.array(color, np.float32) * 0.55
    overlay_path = free_path(out_dir / f"{image_id}_overlay.png")
    Image.fromarray(over.clip(0, 255).astype(np.uint8)).save(overlay_path)

    # ---------- Báo cáo ----------
    total_px = width * height
    print(f"Ảnh {image_id}: {width}×{height} px, {srs.GetAttrValue('PROJCS') or srs.GetName()}")
    if skipped_note:
        print(skipped_note)
    if manual_bg:
        print(f"  Ghi chú: {manual_bg} vùng lớp 5 vẽ tay đã bỏ qua; vùng nền luôn được tính lại từ khung ảnh.")
    print(f"  {'Lớp':<22}{'Polygon':>8}{'Diện tích m²':>15}{'Pixel mask':>13}{'% ảnh':>8}")
    for num, (name, _) in CLASSES.items():
        n, area = stats.get(num, (0, 0.0))
        print(f"  {str(num) + ' ' + name:<22}{n:>8}{area:>15,.1f}{counts[num]:>13,}{counts[num] / total_px:>8.1%}")
    print(f"  Pixel không có lớp (0): {counts[0]:,}")
    print(f"  Hình học không hợp lệ: {invalid}")
    print(f"Đã lưu:\n  {shp_path}\n  {mask_path}\n  {overlay_path}")
    if invalid:
        print("CẢNH BÁO: có hình học không hợp lệ, cần sửa trước khi nộp duyệt.")


if __name__ == "__main__":
    main()
