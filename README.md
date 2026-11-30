# AirLabel

Công cụ gán nhãn ảnh vệ tinh sân bay theo Quy trình V2. Mọi xử lý (kể cả AI vẽ sẵn) chạy trên máy bạn, ảnh không rời khỏi máy. Có hai lựa chọn theo hệ điều hành:

| | Windows | macOS (thử nghiệm) |
|---|---|---|
| Tải về | [`phat_hanh/AirLabel_CaiDat_1.4.exe`](https://github.com/ducsenpai000-creator/AIRLABEL/raw/main/phat_hanh/AirLabel_CaiDat_1.4.exe) | [`phat_hanh/mac/AirLabel_Mac_1.5.zip`](https://github.com/ducsenpai000-creator/AIRLABEL/raw/main/phat_hanh/mac/AirLabel_Mac_1.5.zip) |
| Cách mở | Bộ cài, cửa sổ AirLabel riêng | `AirLabel.command`, cửa sổ app của Chrome/Edge |
| Cần có sẵn | Windows 10/11 (WebView2 Runtime) | Python 3.8+, Google Chrome hoặc Microsoft Edge |
| Dữ liệu ảnh, nhãn | `%LOCALAPPDATA%\AirLabel\DuLieu` | `~/Library/Application Support/AirLabel/DuLieu` |
| Kênh cập nhật | `phat_hanh/latest.json` | `phat_hanh/mac/latest.json` |

## Windows
1. Tải bộ cài (khoảng 19 MB) và bấm đúp. Windows có thể hiện SmartScreen: bấm "More info" rồi "Run anyway".
2. Bấm "Cài đặt". Lối tắt AirLabel xuất hiện trên Desktop và Start Menu; gỡ trong Settings > Apps.
3. Lần mở đầu app tự tải model AI (khoảng 270 MB) và tự cập nhật lên bản mới nhất; cần có Internet.

## macOS (thử nghiệm, chip Apple Silicon hoặc Intel)
1. Cài Python 3 (python.org, hoặc `xcode-select --install`) và Google Chrome hoặc Microsoft Edge nếu máy chưa có.
2. Tải và giải nén `AirLabel_Mac_<bản>.zip`, chuột phải `AirLabel.command` rồi chọn **Mở** (macOS hỏi một lần). Nếu vẫn bị chặn: `xattr -dr com.apple.quarantine <thư mục vừa giải nén>`.
3. Lần đầu app chép mình vào `~/Library/Application Support/AirLabel`; thư mục vừa giải nén có thể xóa. Lần mở đầu cũng tải model AI, cần Internet.
4. Chi tiết trong `HUONG_DAN_MAC.txt` đi kèm gói. Bản Mac chưa được thử trên máy Mac thật: gặp lỗi gửi `DuLieu/nhat_ky.txt` và `DuLieu/may_chu_loi.txt`.

## Dùng (cả hai hệ)
- Chỉ nhận ảnh **GeoTIFF (.tif)** có tọa độ.
- Xuất ra một dạng duy nhất: gói nộp kiểm duyệt theo Quy trình V2 mục 8.3 (`1_NopBai/<người gán>/<lô>/<mã ảnh>/`), ghi thẳng thành thư mục (không nén zip) vào nơi bạn chọn qua hộp thoại chọn thư mục.
- Mở lại ảnh đã xuất: nút **Ảnh đã xuất** ở danh sách ảnh, chọn thư mục `1_NopBai`.
- Cập nhật hay cài lại không đụng tới dữ liệu.

## Cập nhật
Mỗi lần mở, app tự kiểm tra bản mới (khi có mạng) và hỏi có cập nhật không. Cũng có thể bấm Cài đặt > Cập nhật app > Kiểm tra cập nhật.

## Nội dung kho
| Đường dẫn | Dùng để |
|---|---|
| `phat_hanh/AirLabel_CaiDat_*.exe` | Bộ cài Windows |
| `phat_hanh/AirLabel_app_*.zip`, `phat_hanh/latest.json` | Windows tự cập nhật (không cần tải tay) |
| `phat_hanh/mac/AirLabel_Mac_*.zip` | Gói cài macOS |
| `phat_hanh/mac/AirLabel_app_mac_*.zip`, `phat_hanh/mac/latest.json` | macOS tự cập nhật |
| `phat_hanh/ai/` | Model AI app tự tải ở lần mở đầu (dùng chung hai hệ) |
