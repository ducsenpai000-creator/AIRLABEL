#!/bin/bash
# Dựng AirLabel.app và AirLabel_Mac_<chip>.dmg trên macOS (chạy trong GitHub Actions hoặc trên máy Mac).
# Lấy gói app mới nhất từ kho (phat_hanh/mac/latest.json), đóng cùng vỏ mac_shell.py và Python vào .app.
# Cần: python3 (3.10+), mạng. Kết quả: dist/AirLabel.app và ./AirLabel_Mac_<AppleSilicon|Intel>.dmg
set -euo pipefail
cd "$(dirname "$0")"
REPO="${AIRLABEL_REPO:-ducsenpai000-creator/AIRLABEL}"
ARCH="$(uname -m)"; if [ "$ARCH" = "arm64" ]; then TEN="AppleSilicon"; else TEN="Intel"; fi
TARGET=""
if [ "${AIRLABEL_UNIVERSAL:-0}" = "1" ]; then TEN="Universal"; TARGET="--target-arch universal2"; fi    # một bản chạy cả Apple Silicon lẫn Intel (cần Python universal2 của python.org)

python3 -m pip install --quiet -r requirements.txt

# 1. gói app (HTML + máy chủ + thư viện) của bản mới nhất
rm -rf build_goi app_goi && mkdir -p build_goi
if [ -f ../phat_hanh/mac/latest.json ]; then                  # chạy trong kho đã checkout: dùng thẳng file trong kho (không chờ CDN)
  cp ../phat_hanh/mac/latest.json build_goi/latest.json
else
  curl -fsSL "https://raw.githubusercontent.com/$REPO/main/phat_hanh/mac/latest.json" -o build_goi/latest.json
fi
VER="$(python3 -c "import json;print(json.load(open('build_goi/latest.json'))['phien_ban'])")"
TEP="$(python3 -c "import json;print(json.load(open('build_goi/latest.json'))['tep'])")"
SHA="$(python3 -c "import json;print(json.load(open('build_goi/latest.json'))['sha256'])")"
if [ -f "../$TEP" ]; then cp "../$TEP" build_goi/app.zip; else curl -fsSL "https://raw.githubusercontent.com/$REPO/main/$TEP" -o build_goi/app.zip; fi
echo "$SHA  build_goi/app.zip" | shasum -a 256 -c -
mkdir -p "app_goi/app/$VER" && unzip -q build_goi/app.zip -d "app_goi/app/$VER"
echo "$VER" > app_goi/app/hien_tai.txt
echo "Bản app: $VER ($TEN)"

# 2. biểu tượng .icns từ airlabel_icon.png
rm -rf AirLabel.iconset && mkdir AirLabel.iconset
for s in 16 32 64 128 256 512; do
  sips -z $s $s airlabel_icon.png --out "AirLabel.iconset/icon_${s}x${s}.png" >/dev/null
  d=$((s*2)); sips -z $d $d airlabel_icon.png --out "AirLabel.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns AirLabel.iconset -o AirLabel.icns

# 3. .app
rm -rf dist build
python3 -m PyInstaller --noconfirm --windowed --name AirLabel --icon AirLabel.icns \
  --osx-bundle-identifier vn.airlabel.app \
  --add-data "app_goi/app:app" \
  --hidden-import webview.platforms.cocoa $TARGET \
  mac_shell.py
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VER" dist/AirLabel.app/Contents/Info.plist || true
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $VER" dist/AirLabel.app/Contents/Info.plist || true
echo "Kiến trúc của app: $(lipo -archs dist/AirLabel.app/Contents/MacOS/AirLabel)"
codesign --force --deep --sign - dist/AirLabel.app            # chữ ký "ad hoc": không cần tài khoản Apple Developer

# 4. .dmg (kèm lối tắt Applications để kéo thả)
rm -rf dmg_goi && mkdir dmg_goi && cp -R dist/AirLabel.app dmg_goi/ && ln -s /Applications dmg_goi/Applications
rm -f "AirLabel_Mac_$TEN.dmg"
hdiutil create -volname "AirLabel $VER" -srcfolder dmg_goi -ov -format UDZO "AirLabel_Mac_$TEN.dmg"
ls -la "AirLabel_Mac_$TEN.dmg"
