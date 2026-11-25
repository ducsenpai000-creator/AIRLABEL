"""Đóng gói nộp theo Quy trình gán nhãn V2 (mục 8.1, 8.3) từ nhãn đã sửa của một dự án GanThu (bộ 5 lớp cũ).
Chạy bằng Python OSGeo4W (cần PyQGIS cho file .qgz):
    python dong_goi_v2.py <thư_mục_dự_án> <thư_mục_ra> <mã_người_gán> <lô> <ID> [ID ...]
Tạo <ra>/1_NopBai/<người gán>/<lô>/<ID>/ gồm manifest.json, image/, layers/, label/, mask/, meta/, preview/, qgis/.
Ánh xạ lớp cũ → V2: 1 DuongBang, 2 DuongLan, 3 DuongGiaoThong, 4 VungChuaXacDinh → 27, 5 VungNen → 28.
Vùng sân bay chưa khai báo thì không có zone.tif, cột ZONE để trống và qc.json ghi lỗi.
"""
import hashlib, json, os, shutil, sys
from datetime import datetime, timezone
from pathlib import Path
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
import numpy as np
import pandas as pd
import geopandas as gpd
from shapely.geometry import box
from osgeo import gdal
from PIL import Image, ImageDraw, ImageFont

gdal.UseExceptions()
V2 = [(1, "DuongBang", "#e41a1c", 60), (2, "DuongLan", "#4daf4a", 30), (3, "DuongGiaoThong", "#377eb8", 20), (4, "BaiDoMayBay", "#ff7f00", 60),
      (5, "NhaChuaMayBay", "#984ea3", 30), (6, "NhaKhoXuong", "#a65628", 20), (7, "NhaKhac", "#f781bf", 12), (8, "KhuCayRam", "#006d2c", 80),
      (9, "KhuThamCo", "#a1d99b", 80), (10, "DatTrong", "#d9b38c", 80), (11, "BaiDoXe", "#999999", 30), (12, "NhaOCaoTang", "#6a3d9a", 20),
      (13, "KhoVuKhi", "#b15928", 20), (14, "KhoNhienLieu", "#fb9a99", 20), (15, "MatNuoc", "#1f78b4", 40), (16, "KhuDangXayDung", "#fdbf6f", 60),
      (17, "MayBayVanTai", "#00ffff", 9), (18, "MayBayNemBom", "#ff00ff", 9), (19, "MayBayChienDau", "#ffff00", 9), (20, "MayBayTrucThang", "#00ff7f", 9),
      (21, "UAV", "#ff6347", 4), (22, "XeCon", "#ffffff", 4), (23, "XeTai", "#c0c0c0", 4), (24, "XeKhac", "#8dd3c7", 4),
      (25, "XeTenLua", "#d62728", 4), (26, "XeTang", "#7f7f00", 4), (27, "VungChuaXacDinh", "#000000", 0)]
CODE = {n: c for n, c, _, _ in V2}; CODE[28] = "VungNen"
COLOR = {n: col for n, _, col, _ in V2}
MINA = {n: m for n, _, _, m in V2}
OLD2V2 = {1: 1, 2: 2, 3: 3, 4: 27, 5: 28}
CHECKED = {1, 2, 3, 27}                                    # các lớp mà bộ 5 lớp cũ đã thực sự rà


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def write_layer(gdf_rows, crs, path, cols):
    """Ghi shapefile (kể cả rỗng) với đúng các cột; mỗi lớp một bộ .shp .shx .dbf .prj .cpg."""
    if gdf_rows:
        df = pd.DataFrame([r[0] for r in gdf_rows])[list(cols)]
        g = gpd.GeoDataFrame(df, geometry=[r[1] for r in gdf_rows], crs=crs)
    else:
        g = gpd.GeoDataFrame({c: pd.Series(dtype=t) for c, t in cols.items()}, geometry=gpd.GeoSeries([], crs=crs), crs=crs)
    path.parent.mkdir(parents=True, exist_ok=True)
    g.to_file(path, encoding="utf-8", geometry_type="Polygon", engine="pyogrio")


def overlay(rgb, mask, out):
    over = rgb.astype(np.float32)
    present = []
    for n, code, col, _ in V2:
        sel = mask == n
        if not sel.any():
            continue
        present.append((n, code, col))
        c = np.array([int(col[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
        a = 0.65 if n == 27 else 0.55
        over[sel] = over[sel] * (1 - a) + c * a
    im = Image.fromarray(over.clip(0, 255).astype(np.uint8))
    if present:
        g = ImageDraw.Draw(im)
        fs = max(12, im.width // 95)
        try:
            font = ImageFont.truetype("arial.ttf", fs)
        except Exception:
            font = ImageFont.load_default()
        lh, pad = int(fs * 1.45), int(fs * 0.6)
        tw = max(g.textlength(f"{n} {code}", font=font) for n, code, _ in present)
        g.rectangle([pad, pad, pad + tw + fs * 2.6, pad + len(present) * lh + pad], fill=(12, 20, 18))
        for k, (n, code, col) in enumerate(present):
            y = pad + pad // 2 + k * lh
            g.rectangle([pad * 2, y + lh * 0.18, pad * 2 + fs, y + lh * 0.18 + fs], fill=col, outline=(60, 60, 60))
            g.text((pad * 2 + fs * 1.5, y), f"{n} {code}", fill=(255, 255, 255), font=font)
    im.save(out)


def qgis_project(root, iid, crs_wkt):
    from qgis.core import (QgsApplication, QgsProject, QgsRasterLayer, QgsVectorLayer, QgsCoordinateReferenceSystem,
                           QgsFillSymbol, QgsSingleSymbolRenderer, QgsCategorizedSymbolRenderer, QgsRendererCategory)
    pr = QgsProject.instance(); pr.clear()
    pr.setCrs(QgsCoordinateReferenceSystem.fromWkt(crs_wkt))
    tree = pr.layerTreeRoot()

    def add(layer, checked=True):
        if not layer.isValid():
            return
        pr.addMapLayer(layer, False)
        tree.insertLayer(0, layer).setItemVisibilityChecked(checked)
    add(QgsRasterLayer(str(root / "image" / f"{iid}.tif"), iid))
    for name, col in [("VungNen", "#7fa36b")] + [(c, colr) for _, c, colr, _ in reversed(V2)] + [("BOX", "#000000"), ("SanBay", "#f97316")]:
        lyr = QgsVectorLayer(str(root / "layers" / f"{name}.shp"), name, "ogr")
        lyr.setRenderer(QgsSingleSymbolRenderer(QgsFillSymbol.createSimple({"color": "0,0,0,0", "outline_color": col, "outline_width": "0.5"})))
        add(lyr, name != "VungNen")
    lab = QgsVectorLayer(str(root / "label" / f"{iid}_label.shp"), f"{iid}_label", "ogr")
    cats = [QgsRendererCategory(n, QgsFillSymbol.createSimple({"color": COLOR.get(n, "#7fa36b"), "outline_color": "#222222", "outline_width": "0.2"}), f"{n} {CODE[n]}")
            for n in [1, 2, 3, 27, 28]]
    lab.setRenderer(QgsCategorizedSymbolRenderer("CLASS_NUM", cats))
    add(lab, False)
    add(QgsRasterLayer(str(root / "mask" / f"{iid}_mask.tif"), f"{iid}_mask"), False)
    pr.writeEntryBool("Paths", "/Absolute", False)
    (root / "qgis").mkdir(exist_ok=True)
    pr.write(str(root / "qgis" / f"{iid}.qgz"))


def main():
    proj, outroot, nv, lo, ids = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5:]
    from qgis.core import QgsApplication
    qa = QgsApplication([], False); qa.initQgis()
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for iid in ids:
        root = outroot / "1_NopBai" / nv / lo / iid
        if root.exists():
            shutil.rmtree(root)
        (root / "image").mkdir(parents=True)
        tif = proj / "anh_goc" / f"{iid}.tif"
        shutil.copy2(tif, root / "image" / f"{iid}.tif")
        ds = gdal.Open(str(tif)); W, H, gt, wkt = ds.RasterXSize, ds.RasterYSize, ds.GetGeoTransform(), ds.GetProjection()
        rgb = np.dstack([ds.GetRasterBand(b + 1).ReadAsArray() for b in range(3)]).astype(np.uint8); ds = None
        lab_src = gpd.read_file(proj / "ket_qua_sua" / f"{iid}_label.shp")
        crs = lab_src.crs
        lab_src["V2"] = lab_src["CLASS_NUM"].astype(int).map(OLD2V2)
        frame = box(gt[0], gt[3] + H * gt[5], gt[0] + W * gt[1], gt[3])
        # layers/: 27 lớp vẽ + VungNen + SanBay + BOX
        Fl = {"id": "int64", "id_image": "object", "class_num": "int64", "class_name": "object", "xacminh": "object"}
        for n, code, _, _ in V2:
            sub = lab_src[lab_src["V2"] == n].reset_index(drop=True)
            write_layer([({"id": k + 1, "id_image": iid, "class_num": n, "class_name": code, "xacminh": ""}, geom) for k, geom in enumerate(sub.geometry)],
                        crs, root / "layers" / f"{code}.shp", Fl)
        nen = lab_src[lab_src["V2"] == 28].reset_index(drop=True)
        write_layer([({"id": k + 1}, g) for k, g in enumerate(nen.geometry)], crs, root / "layers" / "VungNen.shp", {"id": "int64"})
        write_layer([], crs, root / "layers" / "SanBay.shp", {"id": "int64", "id_image": "object"})
        write_layer([({"id": 1, "id_image": iid, "class_num": 0, "class_name": "BOX"}, frame)], crs, root / "layers" / "BOX.shp",
                    {"id": "int64", "id_image": "object", "class_num": "int64", "class_name": "object"})
        # label/: nhãn gộp có ZONE, XACMINH
        rows = lab_src.sort_values(["V2"]).reset_index(drop=True)
        write_layer([({"ID": k + 1, "ID_IMAGE": iid, "CLASS_NUM": int(r.V2), "CLASS_NAME": CODE[int(r.V2)], "ZONE": "", "XACMINH": ""}, r.geometry)
                     for k, r in enumerate(rows.itertuples())], crs, root / "label" / f"{iid}_label.shp",
                    {"ID": "int64", "ID_IMAGE": "object", "CLASS_NUM": "int64", "CLASS_NAME": "object", "ZONE": "object", "XACMINH": "object"})
        # mask/: giá trị 0–28 (đổi mã từ mask bộ 5 lớp)
        mds = gdal.Open(str(proj / "ket_qua_sua" / f"{iid}_mask.tif")); old = mds.GetRasterBand(1).ReadAsArray(); mds = None
        lut = np.zeros(256, np.uint8)
        for o, v in OLD2V2.items():
            lut[o] = v
        mask = lut[old]
        (root / "mask").mkdir()
        drv = gdal.GetDriverByName("GTiff")
        m = drv.Create(str(root / "mask" / f"{iid}_mask.tif"), W, H, 1, gdal.GDT_Byte, ["COMPRESS=DEFLATE", "TILED=YES", "BLOCKXSIZE=512", "BLOCKYSIZE=512"])
        m.SetGeoTransform(gt); m.SetProjection(wkt)
        m.SetMetadata({**{f"CLASS_{n}": c for n, c in CODE.items()}, "CLASS_0": "NoData"})
        b = m.GetRasterBand(1); b.SetDescription("CLASS_NUM"); b.SetNoDataValue(0); b.WriteArray(mask); m = None
        # preview/
        (root / "preview").mkdir()
        overlay(rgb, mask, root / "preview" / f"{iid}_overlay.png")
        # meta/: QC theo Bảng 16 với những gì kiểm được từ dữ liệu
        errors, warns = [], []
        errors.append("Chưa khai báo vùng sân bay: vẽ polygon SanBay hoặc ghi toàn trong, toàn ngoài (nên chưa có ZONE và zone.tif).")
        not_checked = [CODE[n] for n, _, _, _ in V2 if n not in CHECKED]
        errors.append(f"Chưa rà {len(not_checked)} lớp V2 (ảnh mới gán theo bộ 5 lớp cũ): {', '.join(not_checked)}.")
        for r in rows.itertuples():
            n = int(r.V2)
            if n in MINA and MINA[n] and r.geometry.area / abs(gt[1] * gt[5]) < MINA[n]:
                warns.append(f"{CODE[n]}: mảnh nhỏ {r.geometry.area / abs(gt[1] * gt[5]):.0f} px² < {MINA[n]} px².")
            if not frame.buffer(abs(gt[1])).contains(r.geometry):
                warns.append(f"{CODE[n]}: có phần nằm ngoài khung ảnh.")
        counts = {CODE[n]: int(c) for n, c in rows["V2"].value_counts().sort_index().items() if n != 28}
        src_geo = proj / "nhan_sua" / f"{iid}.geojson"
        meta = {"id_image": iid, "file_goc": f"{iid}.tif", "trang_thai": "Dang_gan" if errors else "Cho_KD1", "nguoi_gan": nv, "lo": lo,
                "vung": None, "bo_lop": "v2 (đổi từ bộ 5 lớp cũ)", "kich_thuoc": [W, H], "he_toa_do": f"EPSG:{crs.to_epsg()}",
                "toa_do": "gia_theo_ma_anh", "so_doi_tuong": counts, "lop_da_ra": sorted(CHECKED),
                "ai_ve_san": {"model": "unet_dot1.pth + SAM 2.1", "ghi_chu": "Nhãn được AI vẽ sẵn rồi người gán sửa lại"},
                "content_sha256": sha256(root / "label" / f"{iid}_label.shp"),
                "lich_su": [{"t": datetime.fromtimestamp(src_geo.stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "su_kien": "sua_nhan_cuoi"},
                            {"t": now, "su_kien": "dong_goi_nop", "lo": lo}],
                "cong_cu": "Bàn Gán Nhãn + dong_goi_v2.py"}
        (root / "meta").mkdir()
        (root / "meta" / f"{iid}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        (root / "meta" / f"{iid}_qc.json").write_text(json.dumps({"id_image": iid, "kiem_luc": now, "loi": errors, "canh_bao": warns}, ensure_ascii=False, indent=2), encoding="utf-8")
        # qgis/ (tùy chọn)
        qgis_project(root, iid, wkt)
        # manifest.json: mọi file trong gói kèm mã băm SHA-256
        files = sorted(p for p in root.rglob("*") if p.is_file() and p.name != "manifest.json" and not p.name.endswith(".aux.xml"))
        man = {"tao_luc": now, "nguoi_gan": nv, "lo": lo, "id_image": iid, "so_file": len(files),
               "files": [{"path": p.relative_to(root).as_posix(), "size": p.stat().st_size, "sha256": sha256(p)} for p in files]}
        (root / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"{iid}: {len(files)} file, {sum(counts.values())} đối tượng {counts}, {len(errors)} lỗi QC, {len(warns)} cảnh báo")
    qa.exitQgis()


if __name__ == "__main__":
    main()
