#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"

APP="build/ASCII Wallpaper.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

swiftc -O -swift-version 5 -target arm64-apple-macos14.0 \
  Sources/*.swift -o "$APP/Contents/MacOS/AsciiWallpaper"

# A link (not a copy) so editing web/ never changes the app's signature,
# which would make macOS forget the audio permission.
ln -s "$PWD/web" "$APP/Contents/Resources/web"

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>ASCII Wallpaper</string>
  <key>CFBundleIdentifier</key><string>local.ascii-wallpaper</string>
  <key>CFBundleExecutable</key><string>AsciiWallpaper</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
  <key>NSScreenCaptureUsageDescription</key><string>Used only to listen to system audio so the wallpaper can react to sound.</string>
</dict>
</plist>
PLIST

codesign --force --sign - "$APP"
echo "Built $APP"
