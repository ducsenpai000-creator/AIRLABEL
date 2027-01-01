# AirLabel

Công cụ gán nhãn ảnh vệ tinh sân bay theo Quy trình V2. Mọi xử lý (kể cả AI vẽ sẵn) chạy trên máy bạn, ảnh không rời khỏi máy, dùng được khi không có Internet (trừ lần đầu tải model AI). Có hai lựa chọn theo hệ điều hành, cùng một giao diện và cùng cách dùng:

| | Windows | macOS |
|---|---|---|
| Tải về | [AirLabel_Windows.exe](https://github.com/ducsenpai000-creator/AIRLABEL/raw/main/phat_hanh/AirLabel_Windows.exe) | Mac chip Apple (M1 trở lên): [AirLabel_Mac_AppleSilicon.dmg](https://github.com/ducsenpai000-creator/AIRLABEL/releases/latest/download/AirLabel_Mac_AppleSilicon.dmg)<br>Mac Intel: [AirLabel_Mac_Intel.dmg](https://github.com/ducsenpai000-creator/AIRLABEL/releases/latest/download/AirLabel_Mac_Intel.dmg)<br>Bản gộp thử nghiệm cho cả hai loại Mac: [AirLabel_Mac_Universal.dmg](https://github.com/ducsenpai000-creator/AIRLABEL/releases/latest/download/AirLabel_Mac_Universal.dmg) |
| Dạng app | Bộ cài, cửa sổ AirLabel riêng | `AirLabel.app` trong file .dmg, cửa sổ riêng |
| Dữ liệu ảnh, nhãn | `%LOCALAPPDATA%\AirLabel\DuLieu` | `~/Library/Application Support/AirLabel/DuLieu` |
| Kênh cập nhật | `phat_hanh/latest.json` | `phat_hanh/mac/latest.json` |

## Windows
1. Tải bộ cài (khoảng 19 MB) và bấm đúp. Windows có thể hiện SmartScreen: bấm "More info" rồi "Run anyway".
2. Bấm "Cài đặt". Lối tắt AirLabel xuất hiện trên Desktop và Start Menu; gỡ trong Settings > Apps.
3. Lần mở đầu app tự tải model AI (khoảng 270 MB); cần có Internet.

## macOS
1. Biết chip của máy: menu Apple > Giới thiệu về máy Mac. Thấy "Chip Apple M..." thì tải bản **AppleSilicon**; thấy "Intel" thì tải bản **Intel**.
2. Mở file .dmg, kéo **AirLabel** vào thư mục **Applications**.
3. Mở AirLabel lần đầu: app chưa được Apple công chứng, nên macOS có thể chặn. Chuột phải vào AirLabel trong Applications, chọn **Mở**, rồi bấm **Mở**. Nếu vẫn bị chặn (macOS 15 trở lên): mở **Cài đặt hệ thống > Quyền riêng tư và Bảo mật**, kéo xuống và bấm **Vẫn mở**. Hoặc mở Terminal gõ: `xattr -dr com.apple.quarantine /Applications/AirLabel.app`.
4. Lần mở đầu app tải model AI (khoảng 270 MB), cần Internet. Khi xuất, macOS có thể hỏi quyền truy cập thư mục: bấm Cho phép.
5. Bản macOS còn mới, đang được thử trên nhiều đời Mac. Gặp lỗi gửi file `~/Library/Application Support/AirLabel/DuLieu/nhat_ky.txt`.

## Dùng (cả hai hệ)
- Chỉ nhận ảnh **GeoTIFF (.tif)** có tọa độ.
- Xuất ra một dạng duy nhất: gói nộp kiểm duyệt theo Quy trình V2 mục 8.3 (`1_NopBai/<người gán>/<lô>/<mã ảnh>/`), ghi thẳng thành thư mục (không nén zip) vào nơi bạn chọn qua hộp thoại chọn thư mục.
- Mở lại ảnh đã xuất: nút **Thư mục** ở danh sách ảnh, chọn thư mục `1_NopBai` (hoặc thư mục ảnh thường, nút tự nhận ra).
- **Ranh giới sân bay** (tuỳ chọn, cả hai hệ): vào tab **Lớp**, bấm **Tải model ROI** (một lần, khoảng 545 MB, cần Internet; sau đó dùng offline), rồi **ROI vẽ sẵn** để model vẽ sẵn ranh giới sân bay, đường băng, đường lăn, bãi đỗ, đường giao thông và khung máy bay, xe. Chạy GPU nếu có, không thì CPU (lâu hơn nhiều). Kết quả cần rà và sửa trước khi chốt.
- Cập nhật hay cài lại không đụng tới dữ liệu.

## Cập nhật
Mỗi lần mở, app tự kiểm tra bản mới (khi có mạng) và hỏi có cập nhật không, cả Windows lẫn macOS. Cũng có thể bấm Cài đặt > Cập nhật > Kiểm tra cập nhật. Bản .dmg chỉ cần tải lại khi vỏ app đổi; thông thường app tự cập nhật.

## Nội dung kho
| Đường dẫn | Dùng để |
|---|---|
| `phat_hanh/AirLabel_Windows.exe` | Bộ cài Windows |
| `phat_hanh/AirLabel_app_*.zip`, `phat_hanh/latest.json` | Windows tự cập nhật |
| `phat_hanh/mac/AirLabel_app_mac_*.zip`, `phat_hanh/mac/latest.json` | macOS tự cập nhật |
| Releases (mỗi phiên bản một Release, link `releases/latest/download/...` luôn trỏ vào bản mới nhất) | Bản cài macOS (.dmg), dựng tự động bằng GitHub Actions |
| `mac/`, `.github/workflows/dung-mac.yml` | Vỏ macOS và kịch bản dựng .dmg |
| `phat_hanh/ai/` | Model AI app tự tải ở lần mở đầu (dùng chung hai hệ) |
| Release `roi-v3` | Ba model ONNX của ROI (ranh giới, các lớp, khung máy bay và xe), app tải khi bấm Tải model ROI |
| Release `aerofield-v3`, `aerofield/`, `.github/workflows/aerofield.yml` | Gói Python dùng chung cho model ROI (nút AeroField đã bỏ khỏi giao diện từ 2.0.4); cũng chứa model và mã suy luận AeroField, cho Windows, macOS (dựng và kiểm tra tự động trên cả ba nền tảng) |
