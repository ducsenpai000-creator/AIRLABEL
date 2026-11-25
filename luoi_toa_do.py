"""Cắt ảnh thành các ô phóng to có lưới 50 px để đọc toạ độ pixel.
quad.py <ID> <out_prefix> [x0 y0 x1 y1]   (không có hộp: 4 góc phần tư chồng 48 px)"""
import sys
import numpy as np
from osgeo import gdal
from PIL import Image, ImageDraw, ImageFont
gdal.UseExceptions()
img_id, pre = sys.argv[1], sys.argv[2]
ds = gdal.Open(rf"D:\LABEL\GanThu_SAM\anh_goc\{img_id}.tif")
im = Image.fromarray(np.dstack([ds.GetRasterBand(i + 1).ReadAsArray() for i in range(3)]))
try:
    F = ImageFont.truetype("arial.ttf", 15)
except Exception:
    F = ImageFont.load_default()
boxes = [tuple(map(int, sys.argv[3:7]))] if len(sys.argv) >= 7 else \
    [(0, 0, 800, 800), (704, 0, 1504, 800), (0, 704, 800, 1504), (704, 704, 1504, 1504)]
for k, (x0, y0, x1, y1) in enumerate(boxes):
    s = 1400 / max(x1 - x0, y1 - y0)
    c = im.crop((x0, y0, x1, y1)).resize((round((x1 - x0) * s), round((y1 - y0) * s)), Image.LANCZOS)
    d = ImageDraw.Draw(c)
    step = 50 if (x1 - x0) > 300 else 25
    for g in range((x0 // step + 1) * step, x1, step):
        X = (g - x0) * s
        d.line([(X, 0), (X, c.height)], fill=(255, 255, 0) if g % 100 == 0 else (160, 160, 0), width=1)
        d.text((X + 2, 2), str(g), fill=(255, 255, 0), font=F)
    for g in range((y0 // step + 1) * step, y1, step):
        Y = (g - y0) * s
        d.line([(0, Y), (c.width, Y)], fill=(0, 255, 255) if g % 100 == 0 else (0, 150, 150), width=1)
        d.text((2, Y + 2), str(g), fill=(0, 255, 255), font=F)
    c.save(f"{pre}_{k + 1}.png")
