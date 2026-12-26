#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/36.0.0:$ANDROID_HOME/platform-tools:$PATH"
tmp=$(mktemp -d)
jar="$ANDROID_HOME/platforms/android-36/android.jar"
pid=""
cleanup() {
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
mkdir "$tmp/classes"
javac --release 17 -classpath "$jar" -d "$tmp/classes" DeviceKey.java Probe.java
d8 --min-api 35 --lib "$jar" --output "$tmp" "$tmp"/classes/com/xavuo/testnet/keyprobe/*.class
aapt2 link -I "$jar" --manifest AndroidManifest.xml -o "$tmp/app.apk"
(cd "$tmp" && zip -q app.apk classes.dex)
zipalign -f 4 "$tmp/app.apk" "$tmp/probe.apk"
export PROBE_PASS=$(openssl rand -hex 16)
keytool -genkeypair -keystore "$tmp/probe.p12" -alias probe -storepass:env PROBE_PASS \
  -keyalg RSA -keysize 2048 -validity 1 -dname CN=Probe
apksigner sign --ks "$tmp/probe.p12" --ks-pass env:PROBE_PASS "$tmp/probe.apk"
unset PROBE_PASS

# A new virtual device with isolated data. Never select a phone or a user's AVD.
export ANDROID_AVD_HOME="$tmp"
name="XavuoProbe$$"
mkdir "$tmp/$name.avd"
printf 'path=%s\ntarget=android-37.0\n' "$tmp/$name.avd" > "$tmp/$name.ini"
cat > "$tmp/$name.avd/config.ini" <<EOF
AvdId=$name
abi.type=arm64-v8a
hw.cpu.arch=arm64
hw.ramSize=2048
hw.lcd.width=720
hw.lcd.height=1280
hw.lcd.density=320
disk.dataPartition.size=4G
image.sysdir.1=system-images/android-37.0/google_apis_playstore/arm64-v8a/
tag.id=google_apis_playstore
EOF
serial=emulator-5594
if adb devices | grep -q "^$serial"; then exit 1; fi
"$ANDROID_HOME/emulator/emulator" -avd "$name" -port 5594 -no-window -no-snapshot -no-audio -no-boot-anim \
  -no-metrics -gpu swiftshader_indirect > "$tmp/emulator.log" 2>&1 &
pid=$!
for i in {1..150}; do
  kill -0 "$pid" 2>/dev/null || { tail -12 "$tmp/emulator.log"; exit 1; }
  [[ "$(adb -s "$serial" shell getprop sys.boot_completed 2>/dev/null || true)" == 1 ]] && break
  sleep 1
done
adb -s "$serial" emu avd name | tr -d '\r' | tee "$tmp/name"
grep -Fx "$name" "$tmp/name" || { tail -10 "$tmp/emulator.log"; exit 1; }
adb -s "$serial" shell input keyevent 82
adb -s "$serial" install "$tmp/probe.apk"
for phase in wrapped verified; do
  adb -s "$serial" shell am instrument -w com.xavuo.testnet.keyprobe/.Probe | tee "$tmp/result"
  grep -q "phase=$phase" "$tmp/result"
done
