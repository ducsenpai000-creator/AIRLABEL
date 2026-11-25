# AirLabel

Công cụ gán nhãn ảnh vệ tinh sân bay theo Quy trình V2 (26 lớp, bbox thường/xoay, xuất gói V2 kèm dự án QGIS, COCO, YOLO).

## Cài cho người dùng
1. Tải `phat_hanh/AirLabel_<phiên bản>_CaiDat.zip`, giải nén.
2. Chạy `AirLabel\CaiDat.bat`. Lối tắt AirLabel xuất hiện trên Desktop và Start Menu.
3. Mỗi lần mở, app tự kiểm tra bản mới qua Internet và hỏi có cập nhật không. Không cần mở link hay mạng LAN.

Ảnh và nhãn lưu trong `%LOCALAPPDATA%\AirLabel\DuLieu`, gói xuất lưu trong `Documents\AirLabel_XuatRa`. Cập nhật không đụng tới dữ liệu.

## Thư mục
| Thư mục | Nội dung |
|---|---|
| `airlabel_src/` | Mã nguồn giao diện; `build.py` gộp thành `airlabel.html` |
| `app/` | App desktop: `app_server.py` (máy chủ cục bộ + cập nhật), `AirLabel.pyw` (trình khởi động), `dong_goi_app.py` (đóng gói), `CaiDat.bat` |
| `vendor/`, `mau/` | Thư viện JS và ảnh mẫu dùng trong app |
| `phat_hanh/` | Bản phát hành: `latest.json` (app đọc để biết bản mới), gói cập nhật và bộ cài |
| `goi_ai/`, `ai_*.py`, `sam_*.py` | AI gán trước / học lại (chạy trên máy có GPU, chưa có trong app) |

## Phát hành bản mới (vd 1.1)
1. Sửa `APP_VERSION` trong `airlabel_src/1_core.js`.
2. Thêm ghi chú cho bản đó vào `app/ghi_chu_phien_ban.json`.
3. Chạy `python app/dong_goi_app.py` (cần file token đọc trong `_bi_mat/`, không đưa lên repo).
4. Thay nội dung `phat_hanh/` bằng 3 file trong `app/dist/`, commit và push. Các máy đang dùng sẽ được hỏi cập nhật ở lần mở app kế tiếp.
