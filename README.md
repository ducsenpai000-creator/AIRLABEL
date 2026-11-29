# AirLabel

Công cụ gán nhãn ảnh vệ tinh sân bay theo Quy trình V2, chạy trên Windows. Mọi xử lý (kể cả AI vẽ sẵn) chạy trên máy bạn, ảnh không rời khỏi máy.

## Cài đặt
1. Tải **`phat_hanh/AirLabel_CaiDat_1.3.10.exe`** (khoảng 19 MB) và bấm đúp. Windows có thể hiện SmartScreen: bấm "More info" rồi "Run anyway".
2. Bấm "Cài đặt". Lối tắt AirLabel xuất hiện trên Desktop và Start Menu; gỡ trong Settings > Apps.
3. Lần mở đầu app tự tải model AI (khoảng 270 MB), cần có Internet.

Máy cần Windows 10/11 và Microsoft Edge WebView2 Runtime (có sẵn trên Windows 11 và hầu hết Windows 10).

## Dùng
- Chỉ nhận ảnh **GeoTIFF (.tif)** có tọa độ.
- Xuất ra một dạng duy nhất: gói nộp kiểm duyệt theo Quy trình V2 mục 8.3 (`1_NopBai/<người gán>/<lô>/<mã ảnh>/`), lưu trong `Documents\AirLabel_XuatRa`.
- Ảnh và nhãn lưu ở `%LOCALAPPDATA%\AirLabel\DuLieu`. Cập nhật hay cài lại không đụng tới dữ liệu.

## Cập nhật
Mỗi lần mở, app tự kiểm tra bản mới và hỏi có cập nhật không. Cũng có thể bấm Cài đặt > Cập nhật app > Kiểm tra cập nhật.

## Nội dung kho
| Đường dẫn | Dùng để |
|---|---|
| `phat_hanh/AirLabel_CaiDat_*.exe` | Bộ cài |
| `phat_hanh/AirLabel_app_*.zip`, `phat_hanh/latest.json` | App tự cập nhật (không cần tải tay) |
| `phat_hanh/ai/` | Model AI app tự tải ở lần mở đầu |
