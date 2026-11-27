# AirLabel

Công cụ gán nhãn ảnh vệ tinh sân bay theo Quy trình V2 (26 lớp, bbox thường/xoay, xuất gói V2 kèm dự án QGIS, COCO, YOLO).

## Cài cho người dùng
1. Tải `phat_hanh/AirLabel_CaiDat_<phiên bản>.exe` và bấm đúp (Windows có thể hiện SmartScreen: bấm "More info" → "Run anyway").
2. Bấm "Cài đặt". Lối tắt AirLabel xuất hiện trên Desktop và Start Menu; gỡ trong Settings > Apps. Cần Microsoft Edge WebView2 Runtime (có sẵn trên Windows 10/11).
3. Mỗi lần mở, app tự kiểm tra bản mới qua Internet và hỏi có cập nhật không. Không cần mở link hay mạng LAN.

Ảnh và nhãn lưu trong `%LOCALAPPDATA%\AirLabel\DuLieu`, gói xuất lưu trong `Documents\AirLabel_XuatRa`. Cập nhật không đụng tới dữ liệu.

## Thư mục
| Thư mục | Nội dung |
|---|---|
| `airlabel_src/` | Mã nguồn giao diện; `build.py` gộp thành `airlabel.html` |
| `app/` | App desktop: `app_server.py` (máy chủ cục bộ + cập nhật), `dong_goi_app.py` (đóng gói), `AirLabel.pyw` (trình khởi động cũ của 1.0, tự chuyển sang exe) |
| `app/vo/` | Cửa sổ app `AirLabel.cs` (C#, WebView2) và bộ cài `CaiDat.cs`; `lib/` là thư viện WebView2 SDK của Microsoft |
| `vendor/`, `mau/` | Thư viện JS và ảnh mẫu dùng trong app |
| `phat_hanh/` | Bản phát hành: `latest.json` (app đọc để biết bản mới), gói cập nhật và bộ cài |
| `vendor/ai/*.json` | Mô tả model AI đi kèm app (tên file, mã băm, kích thước); file .onnx nằm ở `phat_hanh/ai/` |
| `phat_hanh/ai/` | Model ONNX: vẽ sẵn 5 lớp (`sanbay5_*.onnx`) và SAM 2.1-S (`sam2s_*.onnx`). App để ở `%LOCALAPPDATA%\AirLabel\ai\`, dùng chung mọi phiên bản; thiếu thì tự tải nền khi mở app |
| `goi_ai/`, `ai_*.py`, `sam_*.py` | Công cụ AI cũ chạy bằng Python + GPU (ngoài app) |

## Phát hành bản mới (vd 1.1)
1. Sửa `APP_VERSION` trong `airlabel_src/1_core.js`.
2. Thêm ghi chú cho bản đó vào `app/ghi_chu_phien_ban.json`.
3. Chạy `python app/dong_goi_app.py` (cần file token đọc trong `_bi_mat/`, không đưa lên repo; biên dịch exe bằng csc của .NET Framework 4.x có sẵn trong Windows).
4. Bộ cài trong `app/dist/` nhúng sẵn model (~265 MB, vượt giới hạn 100 MB/tệp của GitHub): bản đưa lên GitHub đóng gói riêng bằng `python app/dong_goi_app.py <thư_mục> --khong_model` (app tự tải model ở lần mở đầu). Thay 3 file bản cũ trong `phat_hanh/` bằng 3 file bản nhẹ đó (giữ nguyên `phat_hanh/ai/`), commit và push. Ghi chú trong `latest.json` tự gộp mọi bản chưa phát hành.
   Đổi model AI: đặt file .onnx tên mới (vd `sanbay5_v2.onnx`) vào `phat_hanh/ai/`, sửa `vendor/ai/<model>.json` (file, sha256, kich_thuoc) rồi đóng gói lại; máy đang dùng tự tải model mới ở lần mở app sau bản cập nhật. Các máy đang dùng sẽ được hỏi cập nhật ở lần mở app kế tiếp.
