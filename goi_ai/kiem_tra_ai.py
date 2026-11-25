"""Kiểm tra gói AI: torch, GPU, ultralytics và các model trong BanGanNhan\\models.
Chạy: goi_ai\\venv\\Scripts\\python.exe goi_ai\\kiem_tra_ai.py  (cai_dat_ai.bat tự chạy sau khi cài)."""
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
MODELS = Path(__file__).resolve().parent.parent / "models"
ok = True
print(f"Python {sys.version.split()[0]} tại {sys.executable}")
try:
    import torch
    cuda = torch.cuda.is_available()
    print(f"torch {torch.__version__} · CUDA: {'có' if cuda else 'KHÔNG (sẽ chạy bằng CPU, chậm)'}")
    if cuda:
        p = torch.cuda.get_device_properties(0)
        print(f"GPU: {p.name}, {p.total_memory / 2**30:.1f} GB VRAM, compute {p.major}.{p.minor}")
        torch.zeros(8, device="cuda").sum().item()      # thử chạy thật một phép tính trên GPU
        print("Chạy thử trên GPU: được")
except Exception as e:
    ok = False; print("LỖI torch:", e)
try:
    import ultralytics, cv2, numpy, PIL
    print(f"ultralytics {ultralytics.__version__} · opencv {cv2.__version__} · numpy {numpy.__version__}")
except Exception as e:
    ok = False; print("LỖI thư viện:", e)
pts = sorted(MODELS.glob("*.pt")) + sorted(MODELS.glob("*.pth")) if MODELS.is_dir() else []
print("Model trong", MODELS, ":", ", ".join(p.name for p in pts) or "CHƯA CÓ")
if not any("sam" in p.name.lower() for p in pts):
    print("  Thiếu model SAM (ví dụ sam2.1_b.pt): công cụ SAM và SAM chỉnh mép sẽ không chạy.")
if not any(p.suffix == ".pth" for p in pts):
    print("  Thiếu model U-Net .pth: nút AI vẽ sẵn chưa dùng được.")
print("KẾT QUẢ:", "gói AI dùng được" if ok else "còn lỗi, xem các dòng LỖI ở trên")
