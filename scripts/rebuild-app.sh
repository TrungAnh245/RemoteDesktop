#!/usr/bin/env bash
# Build lại app.asar trong dist/win-unpacked từ bản asar đang chạy tốt:
# extract -> cập nhật src/ + native/system-inject -> pack (unpack *.exe cho agent SYSTEM).
# Giữ nguyên node_modules đã prune trong asar cũ (không build lại từ repo gốc).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
ASAR="$ROOT/node_modules/.bin/asar"
APP="$ROOT/dist/win-unpacked/resources/app.asar"
UNPACKED="$ROOT/dist/win-unpacked/resources/app.asar.unpacked"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

echo "== kill app đang chạy =="
powershell.exe -NoProfile -Command "taskkill /IM 'Remote Desktop.exe' /F 2>\$null; Start-Sleep -Milliseconds 800" >/dev/null 2>&1 || true

echo "== extract asar hiện tại -> stage =="
"$ASAR" extract "$APP" "$STAGE"

echo "== cập nhật mã nguồn JS =="
cp -r "$ROOT/src/." "$STAGE/src/"
cp "$ROOT/package.json" "$STAGE/package.json"

echo "== thêm native/system-inject (addon + agent exe) =="
mkdir -p "$STAGE/native/system-inject/build/Release"
cp "$ROOT/native/system-inject/index.js" "$STAGE/native/system-inject/index.js"
cp "$ROOT/native/system-inject/package.json" "$STAGE/native/system-inject/package.json"
cp "$ROOT/native/system-inject/build/Release/system_inject.node" "$STAGE/native/system-inject/build/Release/"
cp "$ROOT/native/system-inject/build/Release/inject-agent.exe" "$STAGE/native/system-inject/build/Release/"

echo "== pack lại (unpack *.exe để chạy agent từ đĩa) =="
rm -rf "$UNPACKED"
"$ASAR" pack "$STAGE" "$APP" --unpack "*.exe"

echo "== xác minh =="
"$ASAR" list "$APP" | grep -i "system-inject" || true
echo "--- unpacked:"
find "$UNPACKED" -name "*.exe" 2>/dev/null || echo "(không thấy exe unpacked!)"
ls -la --time-style=+%H:%M:%S "$APP"
echo "DONE"
