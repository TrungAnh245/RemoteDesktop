#!/usr/bin/env bash
# Phát hành một bản cập nhật lên GitHub Releases để client tự cập nhật.
#   scripts/publish-release.sh <version> ["ghi chú"]
# Ví dụ: scripts/publish-release.sh 0.1.1 "Sửa tốc độ cuộn chuột"
#
# Các bước: bump version -> repack app.asar -> sha256 -> manifest.json
#           -> commit+push -> tạo GitHub release + upload app.asar & manifest.json.
# Token GitHub: lấy từ $GITHUB_TOKEN, nếu trống thì dùng credential đã lưu của git.
# KHÔNG in token ra màn hình, KHÔNG ghi vào file.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
REPO="TrungAnh245/RemoteDesktop"

VER="${1:-}"
NOTES="${2:-Cập nhật}"
if [ -z "$VER" ]; then echo "Thiếu version. Dùng: scripts/publish-release.sh 0.1.1 \"ghi chú\""; exit 1; fi
if ! echo "$VER" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then echo "Version phải dạng X.Y.Z"; exit 1; fi

# Đường dẫn tương đối (cwd = gốc repo) để node -e đọc đúng trên Git Bash/Windows.
ASAR_REL="dist/win-unpacked/resources/app.asar"
AGENT_REL="dist/win-unpacked/resources/app.asar.unpacked/native/system-inject/build/Release/inject-agent.exe"
MAN_REL="dist/manifest.json"
ASAR="$ROOT/$ASAR_REL"
AGENT="$ROOT/$AGENT_REL"

echo "== 1) bump package.json -> $VER =="
node -e "const f='package.json';const p=require('./'+f);p.version='$VER';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"

echo "== 2) repack app.asar (đã gồm version mới) =="
bash scripts/rebuild-app.sh >/dev/null
test -f "$ASAR" || { echo "Không thấy app.asar sau repack"; exit 1; }

echo "== 3) sha256 app.asar + inject-agent.exe =="
SHA="$(node -e "const c=require('crypto'),fs=require('fs');console.log(c.createHash('sha256').update(fs.readFileSync('$ASAR_REL')).digest('hex'))")"
echo "   asar sha256=$SHA"
test -f "$AGENT" || { echo "Không thấy inject-agent.exe sau repack"; exit 1; }
ASHA="$(node -e "const c=require('crypto'),fs=require('fs');console.log(c.createHash('sha256').update(fs.readFileSync('$AGENT_REL')).digest('hex'))")"
echo "   agent sha256=$ASHA"

echo "== 4) manifest.json (gồm agentSha256) =="
MAN="$ROOT/$MAN_REL"
node -e "require('fs').writeFileSync('$MAN_REL', JSON.stringify({version:'$VER',asarSha256:'$SHA',agentSha256:'$ASHA',notes:process.argv[1]},null,2))" "$NOTES"
cat "$MAN"

echo "== 5) commit + push (tác giả TrungAnh245) =="
git add package.json
GIT_AUTHOR_NAME="TrungAnh245" GIT_AUTHOR_EMAIL="trunganhcr245@gmail.com" \
GIT_COMMITTER_NAME="TrungAnh245" GIT_COMMITTER_EMAIL="trunganhcr245@gmail.com" \
  git commit -m "release: v$VER — $NOTES" >/dev/null 2>&1 || echo "   (không có thay đổi để commit)"
git push origin HEAD >/dev/null 2>&1 || git push origin HEAD

# ---- token ----
TOKEN="${GITHUB_TOKEN:-}"
if [ -z "$TOKEN" ]; then
  TOKEN="$(printf 'protocol=https\nhost=github.com\n\n' | git credential fill 2>/dev/null | sed -n 's/^password=//p' | head -1)"
fi
if [ -z "$TOKEN" ]; then
  echo "!! Không tìm thấy token GitHub. Đặt biến GITHUB_TOKEN rồi chạy lại."; exit 1
fi
AUTH="Authorization: token $TOKEN"
API="https://api.github.com/repos/$REPO"

echo "== 6) tạo GitHub release v$VER =="
BODYF="dist/release-body.json"
node -e "require('fs').writeFileSync('$BODYF', JSON.stringify({tag_name:'v'+process.argv[1],name:'v'+process.argv[1],body:process.argv[2],target_commitish:process.argv[3]}))" "$VER" "$NOTES" "$(git rev-parse --abbrev-ref HEAD)"
RESP="$(curl -sS -H "$AUTH" -H "Accept: application/vnd.github+json" -X POST "$API/releases" --data-binary @"$ROOT/$BODYF")"
RID="$(echo "$RESP" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).id||'')}catch(e){console.log('')}})")"
if [ -z "$RID" ]; then echo "Tạo release lỗi: $RESP"; exit 1; fi
echo "   release id=$RID"

UP="https://uploads.github.com/repos/$REPO/releases/$RID/assets"
echo "== 7) upload app.asar =="
curl -sS -H "$AUTH" -H "Content-Type: application/octet-stream" --data-binary @"$ASAR" "$UP?name=app.asar" >/dev/null
echo "== 7) upload inject-agent.exe =="
curl -sS -H "$AUTH" -H "Content-Type: application/octet-stream" --data-binary @"$AGENT" "$UP?name=inject-agent.exe" >/dev/null
echo "== 7) upload manifest.json =="
curl -sS -H "$AUTH" -H "Content-Type: application/json" --data-binary @"$MAN" "$UP?name=manifest.json" >/dev/null

echo "DONE — đã phát hành v$VER. Client sẽ thấy bản mới khi kiểm tra cập nhật."
