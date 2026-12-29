#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="target/Agent Memory Studio.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" target/package target/Studio.iconset
for bin in agent-memory-studio amk-dashboard; do
  lipo -create "target/x86_64-apple-darwin/release/$bin" "target/aarch64-apple-darwin/release/$bin" -output "$app/Contents/MacOS/$bin"
  lipo "$app/Contents/MacOS/$bin" -verify_arch x86_64 arm64
done
for size in 16 32 128 256 512; do
  for scale in 1 2; do
    suffix=""
    if [ "$scale" = 2 ]; then suffix="@2x"; fi
    px=$((size*scale))
    sips -z "$px" "$px" ../ios/Sources/Assets.xcassets/AppIcon.appiconset/AMK.png --out "target/Studio.iconset/icon_${size}x${size}${suffix}.png" >/dev/null
  done
done
iconutil -c icns target/Studio.iconset -o "$app/Contents/Resources/Studio.icns"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Agent Memory Studio</string>
<key>CFBundleIdentifier</key><string>io.github.ramongranda.agent-memory-studio</string>
<key>CFBundleExecutable</key><string>agent-memory-studio</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>Studio</string>
<key>CFBundleVersion</key><string>2</string>
<key>CFBundleShortVersionString</key><string>0.2.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app/Contents/MacOS/amk-dashboard"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
"$app/Contents/MacOS/agent-memory-studio" --offline --smoke-test
ditto -c -k --keepParent "$app" target/package/agent-memory-studio-macos-universal.zip
