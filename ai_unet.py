"""U-Net phân đoạn theo pixel (nền, đường băng, đường lăn, đường giao thông) bằng PyTorch + GPU.
Train:   D:\\the_spike_ai\\venv\\Scripts\\python.exe ai_unet.py train <thư_mục_dữ_liệu> <ra.pth> [số_bước]
Thư mục dữ liệu do ai_dataset_sem.py tạo: <ID>.png + <ID>_lab.png (0 nền, 1–3 lớp, 255 bỏ qua).
Hàm predict_probs() dùng cho ai_predict.py (cửa sổ trượt chồng nhau, cộng xác suất).
"""
import sys, time
from pathlib import Path
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image

NC = 4
CROP = 512


def block(i, o):
    return nn.Sequential(nn.Conv2d(i, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True),
                         nn.Conv2d(o, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))


class UNet(nn.Module):
    def __init__(self, nc=NC, w=(32, 64, 128, 256, 384)):
        super().__init__()
        self.enc = nn.ModuleList([block(3, w[0])] + [block(w[k], w[k + 1]) for k in range(len(w) - 1)])
        self.up = nn.ModuleList([nn.ConvTranspose2d(w[k + 1], w[k], 2, stride=2) for k in reversed(range(len(w) - 1))])
        self.dec = nn.ModuleList([block(w[k] * 2, w[k]) for k in reversed(range(len(w) - 1))])
        self.head = nn.Conv2d(w[0], nc, 1)

    def forward(self, x):
        skips = []
        for k, e in enumerate(self.enc):
            x = e(x if k == 0 else F.max_pool2d(x, 2))
            skips.append(x)
        x = skips.pop()
        for up, dec in zip(self.up, self.dec):
            x = dec(torch.cat([up(x), skips.pop()], 1))
        return self.head(x)


MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)
norm = lambda a: (a.astype(np.float32) / 255 - MEAN) / STD


def load_data(d):
    items = []
    for p in sorted(Path(d).glob("*_lab.png")):
        iid = p.name[:-8]
        img = np.array(Image.open(Path(d) / f"{iid}.png").convert("RGB"))
        lab = np.array(Image.open(p))
        fg = np.argwhere((lab > 0) & (lab < 255))
        items.append((iid, img, lab, fg[:: max(1, len(fg) // 20000)]))
    return items


def sample(items, rng, B):
    X, Y = [], []
    for _ in range(B):
        iid, img, lab, fg = items[rng.integers(len(items))]
        H, W = lab.shape
        if len(fg) and rng.random() < 0.7:
            cy, cx = fg[rng.integers(len(fg))]
            y0, x0 = cy - rng.integers(CROP), cx - rng.integers(CROP)
        else:
            y0, x0 = rng.integers(max(1, H - CROP + 1)), rng.integers(max(1, W - CROP + 1))
        y0, x0 = int(np.clip(y0, 0, max(0, H - CROP))), int(np.clip(x0, 0, max(0, W - CROP)))
        a, b = img[y0:y0 + CROP, x0:x0 + CROP], lab[y0:y0 + CROP, x0:x0 + CROP]
        k = rng.integers(4)
        a, b = np.rot90(a, k), np.rot90(b, k)
        if rng.random() < 0.5:
            a, b = a[:, ::-1], b[:, ::-1]
        a = a.astype(np.float32) * rng.uniform(0.85, 1.15) + rng.uniform(-15, 15)   # độ sáng, tương phản
        X.append(norm(np.clip(a, 0, 255)).transpose(2, 0, 1)); Y.append(b.astype(np.int64))
    return torch.from_numpy(np.ascontiguousarray(np.stack(X))), torch.from_numpy(np.ascontiguousarray(np.stack(Y)))


def train(d, out, steps=3000, B=8, nc=NC, codes=None, init=None, log_every=250):
    """nc: số kênh (nền + các lớp); codes: mã lớp của kênh 1..nc-1 (lưu vào model); init: model .pth cùng bộ lớp để học tiếp."""
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    items = load_data(d)
    cnt = np.zeros(nc)
    for _, _, lab, _ in items:
        for c in range(nc):
            cnt[c] += (lab == c).sum()
    w = 1 / np.sqrt(cnt / cnt.sum() + 1e-6); w = np.clip(w / w.mean(), 0.1, 10)
    print("trọng số lớp:", np.round(w, 2), flush=True)
    model = UNet(nc).to(dev)
    if init:
        ck = torch.load(init, map_location=dev)
        if ck.get("nc") == nc and (codes is None or ck.get("codes") in (None, codes)):
            model.load_state_dict(ck["state"]); print("học tiếp từ", init, flush=True)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=steps, pct_start=0.1)
    scaler = torch.amp.GradScaler(enabled=dev == "cuda")
    ce = nn.CrossEntropyLoss(weight=torch.tensor(w, dtype=torch.float32, device=dev), ignore_index=255)
    rng = np.random.default_rng(0)
    t0, run = time.time(), None
    for s in range(1, steps + 1):
        x, y = sample(items, rng, B)
        x, y = x.to(dev, non_blocking=True), y.to(dev, non_blocking=True)
        with torch.autocast(dev, enabled=dev == "cuda"):
            logit = model(x)
            loss = ce(logit, y)
            # Dice cho 3 lớp đường (giữ đường mảnh)
            p = logit.float().softmax(1)[:, 1:]
            valid = (y != 255).unsqueeze(1)
            oh = F.one_hot(y.clamp(max=nc - 1), nc).permute(0, 3, 1, 2)[:, 1:].float() * valid
            p = p * valid
            dice = 1 - ((2 * (p * oh).sum((0, 2, 3)) + 1) / (p.sum((0, 2, 3)) + oh.sum((0, 2, 3)) + 1)).mean()
            loss = loss + dice
        opt.zero_grad(set_to_none=True)
        scaler.scale(loss).backward(); scaler.step(opt); scaler.update(); sched.step()
        run = loss.item() if run is None else run * 0.98 + loss.item() * 0.02
        if s % log_every == 0 or s == steps:
            print(f"bước {s}/{steps}  loss {run:.3f}  {time.time() - t0:.0f}s", flush=True)
    torch.save({"state": model.state_dict(), "nc": nc, **({"codes": codes} if codes else {})}, out)
    # IoU trên chính ảnh train (chỉ để kiểm tra model đã học)
    model.eval()
    inter, uni = np.zeros(nc), np.zeros(nc)
    for iid, img, lab, _ in items:
        pred = predict_probs(model, img, dev).argmax(0)
        v = lab != 255
        for c in range(1, nc):
            a, b = (pred == c) & v, (lab == c) & v
            inter[c] += (a & b).sum(); uni[c] += (a | b).sum()
    iou = {(codes[c - 1] if codes else c): round(inter[c] / max(1, uni[c]), 3) for c in range(1, nc)}
    print("IoU trên ảnh train:", iou, flush=True)
    print(f"XONG: {out}  ({time.time() - t0:.0f}s)", flush=True)
    return iou


@torch.no_grad()
def predict_probs(model, img, dev, win=CROP, step=384):
    H, W = img.shape[:2]
    acc = np.zeros((model.head.out_channels, H, W), np.float32); cnt = np.zeros((H, W), np.float32)
    ys = list(range(0, max(1, H - win + 1), step)); xs = list(range(0, max(1, W - win + 1), step))
    if ys[-1] + win < H: ys.append(H - win)
    if xs[-1] + win < W: xs.append(W - win)
    x_all = norm(img).transpose(2, 0, 1)
    for y0 in ys:
        for x0 in xs:
            t = torch.from_numpy(np.ascontiguousarray(x_all[:, y0:y0 + win, x0:x0 + win]))[None].to(dev)
            with torch.autocast(dev, enabled=dev == "cuda"):
                p = model(t).float().softmax(1)[0]
            # cộng thêm bản lật ngang (TTA nhẹ)
            with torch.autocast(dev, enabled=dev == "cuda"):
                p = p + model(t.flip(-1)).float().softmax(1)[0].flip(-1)
            acc[:, y0:y0 + win, x0:x0 + win] += p.cpu().numpy()
            cnt[y0:y0 + win, x0:x0 + win] += 2
    return acc / np.maximum(cnt, 1)


def load_model(path, dev):
    ck = torch.load(path, map_location=dev)
    m = UNet(ck.get("nc", NC)).to(dev); m.load_state_dict(ck["state"]); m.eval()
    return m


if __name__ == "__main__" and sys.argv[1] == "train":
    train(sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 3000)
