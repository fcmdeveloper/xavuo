#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
id=com.xavuo.testnet.keyprobe
device=""
cleanup() {
  if [[ -n "$device" ]]; then
    xcrun simctl shutdown "$device" || true
    xcrun simctl delete "$device"
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
app="$tmp/Probe.app"
mkdir "$app"
cat > "$app/Info.plist" <<EOF
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$id</string>
<key>CFBundleExecutable</key><string>Probe</string>
<key>CFBundleName</key><string>Probe</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>MinimumOSVersion</key><string>17.0</string>
</dict></plist>
EOF
xcrun --sdk iphonesimulator swiftc -target arm64-apple-ios17.0-simulator \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" DeviceKey.swift Probe.swift -o "$app/Probe"
codesign --sign - --force "$app"
device=$(xcrun simctl create XavuoKeyProbe com.apple.CoreSimulator.SimDeviceType.iPhone-15 \
  "${IOS_RUNTIME:-com.apple.CoreSimulator.SimRuntime.iOS-17-5}")
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b > "$tmp/boot.log"
xcrun simctl install "$device" "$app"
result="$(xcrun simctl get_app_container "$device" "$id" data)/Documents/result"
for phase in wrapped verified; do
  xcrun simctl launch --terminate-running-process "$device" "$id"
  for i in {1..60}; do
    [[ -e "$result" ]] && break
    sleep 0.5
  done
  [[ "$(cat "$result")" == "$phase" ]]
  echo "iOS Keychain $phase"
  rm "$result"
done
