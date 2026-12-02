"""So sánh kết quả model AeroField giữa CPU và GPU của Mac (CoreML) trên cùng một đầu vào tổng hợp, để quyết định có bật GPU Mac mặc định không.
    python so_coreml.py <stage2_16g_fp16.onnx> <ra.json>
Ghi ra.json: {"hoat_dong": bool (CoreML tạo được phiên chạy), "khop_nhan": tỉ lệ điểm ảnh cùng lớp CPU và GPU, "sai_so_tb": ..., "ok": bool}.
ok = CoreML thật sự chạy và khớp CPU từ 99% điểm ảnh trở lên. Chạy bằng Python đóng gói sẵn của macOS (do quy trình .github/workflows/aerofield-macgpu.yml)."""
import json
import platform
import sys
import time

import numpy as np
import onnxruntime as ort

mo, ra = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(3)
kq = {"may": platform.machine(), "ort": ort.__version__, "co_coreml": "CoreMLExecutionProvider" in ort.get_available_providers(), "ok": False}


def mau(shape, dt):                                    # ảnh tổng hợp trơn (sóng + nhiễu nhẹ), cỡ chuẩn hóa như ảnh thật
    n, c, h, w = shape
    yy, xx = np.mgrid[0:h, 0:w]
    base = np.sin(xx / 37.0) + np.cos(yy / 23.0)
    return (np.stack([base * (k + 1) / 3 for k in range(c)])[None] + rng.normal(0, 0.3, (1, c, h, w))).astype(dt)


try:
    cpu = ort.InferenceSession(mo, providers=["CPUExecutionProvider"])
    feeds = {i.name: mau(i.shape, np.float16 if "float16" in i.type else np.float32) for i in cpu.get_inputs()}
    t = time.time(); a = cpu.run(None, feeds)[0].astype(np.float32); kq["cpu_giay"] = round(time.time() - t, 2)
    if kq["co_coreml"]:
        g = ort.InferenceSession(mo, providers=[("CoreMLExecutionProvider", {"ModelFormat": "MLProgram", "MLComputeUnits": "CPUAndGPU"}), "CPUExecutionProvider"])
        kq["thiet_bi"] = g.get_providers()[0]
        t = time.time(); b = g.run(None, feeds)[0].astype(np.float32); kq["gpu_lan1_giay"] = round(time.time() - t, 2)   # gồm thời gian biên dịch
        t = time.time(); b = g.run(None, feeds)[0].astype(np.float32); kq["gpu_lan2_giay"] = round(time.time() - t, 2)
        kq["hoat_dong"] = kq["thiet_bi"] == "CoreMLExecutionProvider"
        kq["khop_nhan"] = round(float((a.argmax(1) == b.argmax(1)).mean()), 4)
        kq["sai_so_tb"] = round(float(np.abs(a - b).mean()), 5)
        kq["ok"] = bool(kq["hoat_dong"] and kq["khop_nhan"] >= 0.99 and np.isfinite(b).all())
except Exception as e:                                  # lỗi bất kỳ: không bật GPU
    kq["loi"] = repr(e)[:400]
json.dump(kq, open(ra, "w", encoding="utf-8"), indent=1)
print(json.dumps(kq, indent=1))
