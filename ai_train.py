"""Train YOLO11s-seg trên bộ ô do ai_dataset.py tạo. Chạy bằng venv có GPU:
    D:\\the_spike_ai\\venv\\Scripts\\python.exe ai_train.py <thư_mục_dữ_liệu> <tên_model> [epochs]
Model lấy phần thân từ D:\\the_spike_ai\\yolo11s.pt (không cần Internet). best.pt chép sang BanGanNhan\\models\\<tên>.pt
"""
import os, shutil, sys, time
from pathlib import Path
os.environ.setdefault("YOLO_VERBOSE", "False")
from ultralytics import YOLO

data, name = Path(sys.argv[1]).resolve(), sys.argv[2]
epochs = int(sys.argv[3]) if len(sys.argv) > 3 else 150
os.chdir(data)
model = YOLO("yolo11s-seg.yaml").load(r"D:\the_spike_ai\yolo11s.pt")
t0 = time.time()


def log(trainer):
    m = trainer.metrics or {}
    print(f"epoch {trainer.epoch + 1}/{trainer.epochs}  mAP50(M) {m.get('metrics/mAP50(M)', 0):.3f}  "
          f"mAP50(B) {m.get('metrics/mAP50(B)', 0):.3f}  {time.time() - t0:.0f}s", flush=True)


model.add_callback("on_fit_epoch_end", log)
model.train(data=str(data / "data.yaml"), imgsz=640, epochs=epochs, batch=8, patience=60, workers=0, device=0,
            project=str(data), name="run", exist_ok=True, plots=False, verbose=False, seed=0,
            flipud=0.5, fliplr=0.5, mosaic=1.0, scale=0.3, degrees=0, hsv_h=0.01, hsv_s=0.4, hsv_v=0.3)
best = data / "run" / "weights" / "best.pt"
dst = Path(__file__).resolve().parent / "models" / f"{name}.pt"
shutil.copy2(best, dst)
print(f"XONG: {dst}  ({time.time() - t0:.0f}s)", flush=True)
