"""Huấn luyện YOLO phân đoạn bằng GPU của máy cho AirLabel. may_chu.py chạy:
    D:\\the_spike_ai\\venv\\Scripts\\python.exe -u train_worker.py <thư_mục_job>
Thư mục job có params.json và data.yaml (do máy chủ tạo). Tiến độ ghi liên tục vào status.json.
Xong: chép best.pt sang BanGanNhan\\models\\<tên>.pt để dùng ngay với "YOLO: chạy cả ảnh".
"""
import json, os, shutil, sys, time, traceback
from pathlib import Path
os.environ.setdefault("YOLO_VERBOSE", "False")

JOB = Path(sys.argv[1]).resolve()
P = json.loads((JOB / "params.json").read_text(encoding="utf-8"))
MODELS_DIR = Path(__file__).resolve().parent / "models"
ST = {"state": "khoi_dong", "epoch": 0, "epochs": int(P["epochs"]), "bat_dau": time.time(), "ten": P["ten"], "anh": P.get("so_anh")}


def put(**kw):
    ST.update(kw, cap_nhat=time.time())
    tmp = JOB / "status.tmp"
    tmp.write_text(json.dumps(ST, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, JOB / "status.json")


def num(v):
    try:
        return round(float(v), 4)
    except Exception:
        return None


def on_epoch(trainer):
    m = {k: num(v) for k, v in (trainer.metrics or {}).items()}
    loss = trainer.tloss.tolist() if hasattr(trainer.tloss, "tolist") else []
    names = list(getattr(trainer, "loss_names", []) or [])
    put(state="dang_train", epoch=trainer.epoch + 1, epochs=trainer.epochs,
        loss={n: num(v) for n, v in zip(names, loss if isinstance(loss, list) else [loss])},
        map50_mask=m.get("metrics/mAP50(M)"), map50_box=m.get("metrics/mAP50(B)"),
        map5095_mask=m.get("metrics/mAP50-95(M)"))


def on_batch(trainer):
    if trainer.epoch == 0 and not ST.get("da_vao_batch"):
        put(state="dang_train", da_vao_batch=True, epoch=0)


def main():
    put(state="nap_model")
    from ultralytics import YOLO
    import torch
    put(gpu=torch.cuda.get_device_name(0) if torch.cuda.is_available() else None)
    if P.get("pt"):
        model = YOLO(P["pt"])                                   # tiếp tục từ model đã train
    else:
        model = YOLO(P["yaml"])
        if P.get("weights") and Path(P["weights"]).is_file():
            model.load(P["weights"])                            # nạp phần thân từ trọng số phát hiện có sẵn
    model.add_callback("on_fit_epoch_end", on_epoch)
    model.add_callback("on_train_batch_end", on_batch)
    put(state="dang_train")
    model.train(data=str(JOB / "data.yaml"), epochs=int(P["epochs"]), imgsz=int(P["imgsz"]), batch=int(P["batch"]),
                device=0 if torch.cuda.is_available() else "cpu", workers=0, project=str(JOB), name="run", exist_ok=True,
                plots=False, verbose=False, patience=int(P.get("patience", 30)), amp=True, seed=0, deterministic=False)
    best = JOB / "run" / "weights" / "best.pt"
    if not best.is_file():
        raise RuntimeError("không thấy best.pt sau khi train")
    MODELS_DIR.mkdir(exist_ok=True)
    dst = MODELS_DIR / f"{P['ten']}.pt"
    shutil.copy2(best, dst)
    put(state="xong", model=dst.name, ket_thuc=time.time())


if __name__ == "__main__":
    os.chdir(JOB)
    try:
        main()
    except Exception as e:
        put(state="loi", loi=f"{type(e).__name__}: {e}", chi_tiet=traceback.format_exc()[-2000:], ket_thuc=time.time())
        sys.exit(1)
