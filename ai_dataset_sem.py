"""Xuất ảnh + mask theo pixel cho U-Net. Chạy bằng Python OSGeo4W:
    python ai_dataset_sem.py <thư_mục_dự_án> <thư_mục_ra> <ID> [ID ...]
Mask lấy từ ket_qua_sua\\<ID>_mask.tif (1 đường băng, 2 đường lăn, 3 đường giao thông, 4 chưa xác định, 5 nền)
và đổi sang: 0 nền, 1–3 như cũ, 255 = bỏ qua khi học (vùng chưa xác định).
"""
import sys
from pathlib import Path
import numpy as np
from osgeo import gdal
from PIL import Image

gdal.UseExceptions()
proj, out, ids = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:]
out.mkdir(parents=True, exist_ok=True)
for iid in ids:
    ds = gdal.Open(str(proj / "anh_goc" / f"{iid}.tif"))
    rgb = np.dstack([ds.GetRasterBand(b + 1).ReadAsArray() for b in range(3)]).astype(np.uint8)
    mds = gdal.Open(str(proj / "ket_qua_sua" / f"{iid}_mask.tif"))
    m = mds.GetRasterBand(1).ReadAsArray()
    mds = None
    lab = np.zeros(m.shape, np.uint8)
    for v in (1, 2, 3):
        lab[m == v] = v
    lab[(m == 4) | (m == 0)] = 255
    Image.fromarray(rgb).save(out / f"{iid}.png")
    Image.fromarray(lab).save(out / f"{iid}_lab.png")
    print(iid, {v: int((lab == v).sum()) for v in (0, 1, 2, 3, 255)})
