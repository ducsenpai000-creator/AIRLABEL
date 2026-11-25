"""Học lại U-Net từ kho ảnh ĐÃ CHỐT (BanGanNhan\\hoc_lai). Chạy bằng Python của gói AI (máy chủ gọi khi bấm "Học lại"):
    <python AI> ai_hoc_lai.py <thư_mục_kho> <thư_mục_models> <số_bước>
Kho do AirLabel ghi khi người gán chốt ảnh (QC đạt): <ID>.png (ảnh), <ID>_mask.png (mã lớp theo bộ lớp đang dùng),
<ID>.json (bảng mã -> code, mã nền, mã Ignore, các lớp khung). Ảnh sửa lại sau khi chốt bị rút khỏi kho.
Lớp đưa vào model: các lớp vùng (không phải khung bbox) có đủ điểm ảnh trong kho. Ignore và khung bbox = bỏ qua khi học.
Nếu model học lại gần nhất có cùng bộ lớp thì học tiếp từ nó (nhanh hơn), không thì học từ đầu.
Ghi: models\\unet_hoclai_<thời gian>.pth và <thư_mục_kho>\\_ket_qua.json.
"""
import json, shutil, sys, time
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
MIN_PX = 3000            # lớp có ít hơn số điểm ảnh này trong toàn kho thì chưa đủ để học


def read_mask(p):
    m = np.array(Image.open(p))
    return m[..., 0] if m.ndim == 3 else m          # PNG từ trình duyệt là ảnh màu: mã lớp nằm ở kênh đỏ


def build(store, work):
    metas = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted(store.glob("*.json")) if not p.name.startswith("_")}
    ids = [i for i in metas if (store / f"{i}.png").is_file() and (store / f"{i}_mask.png").is_file()]
    if not ids:
        raise SystemExit("Kho học lại chưa có ảnh nào đã chốt.")
    # đếm điểm ảnh theo code
    px, order = {}, {}
    for i in ids:
        m = metas[i]; mask = read_mask(store / f"{i}_mask.png")
        vals, cnt = np.unique(mask, return_counts=True)
        for v, n in zip(vals.tolist(), cnt.tolist()):
            code = m["codes"].get(str(v))
            if not code or v in (m.get("nen"), m.get("ignore")) or code in m.get("bbox", []):
                continue
            px[code] = px.get(code, 0) + n
            order.setdefault(code, v)
    codes = sorted([c for c, n in px.items() if n >= MIN_PX], key=lambda c: order[c])
    if not codes:
        raise SystemExit("Các ảnh đã chốt chưa có lớp vùng nào đủ lớn để học.")
    idx = {c: k + 1 for k, c in enumerate(codes)}
    work.mkdir(parents=True, exist_ok=True)
    for i in ids:
        m = metas[i]; mask = read_mask(store / f"{i}_mask.png")
        lab = np.full(mask.shape, 255, np.uint8)                       # mặc định bỏ qua
        for v in np.unique(mask).tolist():
            code = m["codes"].get(str(v))
            if v == m.get("nen"):
                lab[mask == v] = 0                                    # vùng nền đã rà = nền
            elif code in idx:
                lab[mask == v] = idx[code]
        shutil.copyfile(store / f"{i}.png", work / f"{i}.png")
        Image.fromarray(lab).save(work / f"{i}_lab.png")
    skipped = {c: n for c, n in px.items() if c not in idx}
    return ids, codes, skipped


def main():
    store, models, steps = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3])
    t0 = time.time()
    work = store / "_tam_train"
    shutil.rmtree(work, ignore_errors=True)
    ids, codes, skipped = build(store, work)
    print(f"DU_LIEU {len(ids)} ảnh · lớp: {', '.join(codes)}" + (f" · chưa đủ dữ liệu: {', '.join(skipped)}" if skipped else ""), flush=True)
    import torch
    from ai_unet import train
    prev = sorted(models.glob("unet_hoclai_*.pth"))
    init = None
    if prev:
        ck = torch.load(prev[-1], map_location="cpu")
        if ck.get("codes") == codes:
            init = str(prev[-1])
    out = models / f"unet_hoclai_{time.strftime('%Y%m%d_%H%M')}.pth"
    iou = train(str(work), str(out), steps=steps, B=8, nc=len(codes) + 1, codes=codes, init=init, log_every=50)
    res = {"model": out.name, "so_anh": len(ids), "anh": ids, "lop": codes, "chua_du": skipped, "iou_tren_anh_train": iou,
           "hoc_tiep_tu": Path(init).name if init else None, "so_buoc": steps, "giay": round(time.time() - t0), "xong_luc": time.strftime("%Y-%m-%d %H:%M:%S")}
    (store / "_ket_qua.json").write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    shutil.rmtree(work, ignore_errors=True)
    print("KET_QUA " + json.dumps(res, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
