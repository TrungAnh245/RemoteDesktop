# Remote Desktop (qua Tailscale) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một app Electron cài trên mọi máy Windows của người dùng, chọn vai Host/Viewer lúc chạy, cho phép xem và điều khiển chuột/bàn phím máy kia qua mạng Tailscale, kết nối thẳng P2P bằng WebRTC.

**Architecture:** Mỗi máy chạy cùng app Electron. Host mở WebSocket signaling server chỉ bind trên IP Tailscale (`100.x`) và là một WebRTC peer; viewer kết nối tới IP đó, bắt tay SDP/ICE, nhận track video màn hình host và gửi sự kiện điều khiển qua data channel. Không có server ngoài, không mật khẩu, không xác nhận. Tailscale lo NAT + mã hóa.

**Tech Stack:** Electron (Chromium WebRTC + `desktopCapturer`), Node.js, `ws` (WebSocket), `nut-js` (bơm input ở host), thư viện global keyboard hook có suppression ở viewer (builder chọn, xem Task 8), test bằng `node:test` + `node:assert`.

**Spec:** `docs/superpowers/specs/2026-12-29-remote-desktop-design.md`

## Global Constraints

- Nền tảng: Windows 11, cả hai đầu Windows. Không hỗ trợ OS khác.
- App host khai báo manifest `requireAdministrator` (chạy nâng quyền).
- Host signaling server **chỉ** bind trên địa chỉ Tailscale trong dải `100.64.0.0/10`, **không** bind `0.0.0.0` hay `127.0.0.1`.
- WebRTC cấu hình **không** STUN/TURN (`iceServers: []`); chỉ dùng host-candidate.
- Không mật khẩu, không tài khoản, không prompt đồng ý ở host.
- Không truyền file / clipboard / âm thanh / đa viewer ở v1. Màn hình host: chỉ màn hình chính.
- Ctrl+Alt+Del không gửi được tới host (giới hạn Windows); secure desktop (UAC/khóa máy) không chụp được.

## Review Focus

- **Viewer gõ IP không nối được host** (host chưa bật / sai IP / Tailscale offline): viewer phải báo lỗi rõ ràng và cho thử lại, không treo vô hạn. → Task 5.
- **Host không tìm thấy địa chỉ Tailscale** (Tailscale chưa chạy): app báo lỗi rõ thay vì bind nhầm `0.0.0.0` hay crash. → Task 2.
- **Toạ độ chuột lệch khi màn hình host và khung video viewer khác độ phân giải / tỉ lệ:** click phải rơi đúng điểm trên host. → Task 4.
- **Phím đặc biệt (Alt+Tab, phím Windows) tác động nhầm lên máy viewer** thay vì chuyển sang host: hook phải suppress ở viewer. → Task 8.
- **Mất kết nối giữa chừng** (một máy ngủ/rớt mạng): đầu còn lại phát hiện và quay về màn hình chọn vai, không kẹt màn hình đen. → Task 6.

---

## Task 0: Spike — xác minh WebRTC nối được qua Tailscale (bỏ đi)

**Mục đích:** Quyết nhánh kiến trúc trước khi xây: track WebRTC gốc có đi được qua giao diện Tailscale với `iceServers: []` không. Nếu không, chuyển media sang data-channel/WebSocket.

**Files:** `spike/` (throwaway — xoá sau khi có kết luận). Không test tự động; xác minh thủ công trên **hai máy** trong tailnet.

- [ ] **Step 1:** Viết `spike/host.js` (Node + `ws`): WS server bind IP Tailscale, tạo `RTCPeerConnection` (`iceServers: []`) bằng `wrtc` hoặc chạy trong một cửa sổ Electron ẩn để có WebRTC của Chromium; mở một data channel, gửi "ping" mỗi giây.
- [ ] **Step 2:** Viết `spike/viewer.js`: kết nối WS tới IP Tailscale của host, trao đổi offer/answer/ICE, mở data channel, in ra "ping" nhận được và trạng thái `iceConnectionState`.
- [ ] **Step 3:** Chạy host ở máy A, viewer ở máy B (qua Tailscale). Xác minh: `iceConnectionState` đạt `connected`/`completed` và viewer in "ping" đều.
- [ ] **Step 4:** Thử thêm một video track (màn hình giả hoặc canvas) để xác nhận track media cũng chảy, không chỉ data channel.
- [ ] **Step 5: Kết luận (ghi vào đầu file plan hoặc commit message):**
  - Nếu track video chảy được → kiến trúc gốc (Task 6 nhánh A).
  - Nếu chỉ data channel chảy, track không → Task 6 nhánh B (media qua data channel).
- [ ] **Step 6: Commit** kết luận; xoá `spike/` ở commit sau khi đã ghi nhận.

```bash
git add spike/ && git commit -m "spike: verify WebRTC over Tailscale (conclusion in message)"
```

---

## Task 1: Scaffold app Electron + màn hình chọn vai

**Files:**
- Create: `package.json`, `src/main/main.js`, `src/renderer/index.html`, `src/renderer/role-picker.js`, `.gitignore`
- Test: xác minh thủ công (mở cửa sổ).

**Interfaces:**
- Produces: app Electron chạy bằng `npm start`; cửa sổ hiện hai nút **"Chia sẻ màn hình (Host)"** và **"Kết nối tới... (Viewer)"**, ô nhập IP cho viewer. Chọn vai phát event nội bộ renderer (`role-picker.js` export `onRoleChosen(cb)` dạng `{role: 'host'|'viewer', hostIp?: string}`).

- [ ] **Step 1:** `npm init`; thêm `electron`, `ws`, `nut-js` vào dependencies; script `"start": "electron ."`.
- [ ] **Step 2:** `src/main/main.js`: tạo `BrowserWindow`, load `src/renderer/index.html`. `.gitignore` bỏ `node_modules`.
- [ ] **Step 3:** `src/renderer/index.html` + `role-picker.js`: hai nút + ô nhập IP + vùng trạng thái.
- [ ] **Step 4:** Chạy `npm start`. Expected: cửa sổ mở, thấy hai nút và ô nhập IP.
- [ ] **Step 5: Commit** `feat: scaffold electron app with role picker`.

---

## Task 2: Module tìm IP Tailscale của host

**Files:**
- Create: `src/main/tailscale.js`
- Test: `test/tailscale.test.js`

**Interfaces:**
- Produces: `findTailscaleIp(interfaces?): string | null` — nhận map giao diện mạng (mặc định `os.networkInterfaces()`), trả địa chỉ IPv4 đầu tiên nằm trong `100.64.0.0/10`, hoặc `null` nếu không có. Tham số `interfaces` cho phép test tiêm dữ liệu giả.

- [ ] **Step 1: Viết test thất bại** `test/tailscale.test.js`:

```js
// trả về IP trong dải CGNAT khi có
assert.equal(findTailscaleIp({ ts: [{family:'IPv4', address:'100.101.102.103', internal:false}] }), '100.101.102.103');
// bỏ qua IP ngoài dải (LAN thường, loopback)
assert.equal(findTailscaleIp({ eth: [{family:'IPv4', address:'192.168.1.5', internal:false}] }), null);
// null khi rỗng
assert.equal(findTailscaleIp({}), null);
// không nhầm 100.x ngoài dải CGNAT (ví dụ 100.200.x là public, ngoài /10)
assert.equal(findTailscaleIp({ x:[{family:'IPv4', address:'100.200.0.1', internal:false}] }), null);
```

- [ ] **Step 2: Chạy** `node --test test/tailscale.test.js` → FAIL (chưa có hàm).
- [ ] **Step 3: Cài đặt** `findTailscaleIp` trong `src/main/tailscale.js`: kiểm tra IPv4, không `internal`, octet đầu = 100 và octet hai trong `[64,127]`.
- [ ] **Step 4: Chạy test** → PASS.
- [ ] **Step 5: Commit** `feat: add tailscale ip discovery`.

---

## Task 3: Giao thức điều khiển (encode/decode message)

**Files:**
- Create: `src/shared/protocol.js`
- Test: `test/protocol.test.js`

**Interfaces:**
- Produces:
  - `encodeControl(evt): string` và `decodeControl(str): object` cho các loại:
    - `{t:'mm', x, y}` di chuột (toạ độ chuẩn hoá 0..1 theo khung video)
    - `{t:'mb', button:'left'|'right'|'middle', down:boolean}` nút chuột
    - `{t:'scroll', dx, dy}` cuộn
    - `{t:'key', code:string, down:boolean}` phím (code theo chuẩn `KeyboardEvent.code`)
  - Dùng JSON; `decodeControl` ném lỗi nếu thiếu trường `t` hợp lệ.

- [ ] **Step 1: Viết test thất bại** `test/protocol.test.js`: round-trip mỗi loại (`decodeControl(encodeControl(e))` sâu bằng `e`); `decodeControl('{"t":"nope"}')` ném lỗi; `decodeControl('{}')` ném lỗi.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài đặt** hai hàm; danh sách `t` hợp lệ `['mm','mb','scroll','key']`.
- [ ] **Step 4: Chạy test** → PASS.
- [ ] **Step 5: Commit** `feat: add control message protocol`.

---

## Task 4: Ánh xạ toạ độ viewer → màn hình host

**Files:**
- Create: `src/shared/coords.js`
- Test: `test/coords.test.js`

**Interfaces:**
- Produces: `toHostPixel(normX, normY, hostW, hostH): {x, y}` — đổi toạ độ chuẩn hoá `0..1` (từ `mm`) sang pixel nguyên trên màn hình host, kẹp trong `[0, hostW-1]`/`[0, hostH-1]`, làm tròn.

- [ ] **Step 1: Viết test thất bại** `test/coords.test.js`:

```js
assert.deepEqual(toHostPixel(0, 0, 1920, 1080), {x:0, y:0});
assert.deepEqual(toHostPixel(1, 1, 1920, 1080), {x:1919, y:1079}); // kẹp
assert.deepEqual(toHostPixel(0.5, 0.5, 1920, 1080), {x:960, y:540});
assert.deepEqual(toHostPixel(-0.2, 1.5, 100, 100), {x:0, y:99}); // kẹp ngoài biên
```

- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài đặt** `toHostPixel` với làm tròn + kẹp biên.
- [ ] **Step 4: Chạy test** → PASS.
- [ ] **Step 5: Commit** `feat: add viewer-to-host coordinate mapping`.

---

## Task 5: Signaling — host server + viewer client (SDP/ICE qua WebSocket)

**Files:**
- Create: `src/main/signaling-server.js` (host), `src/renderer/signaling-client.js` (viewer)
- Test: `test/signaling.test.js` (loopback trên một máy, bind `100.x` hoặc localhost cho test)

**Interfaces:**
- Consumes: `findTailscaleIp` (Task 2).
- Produces:
  - Host: `startSignaling(ip, port, {onOffer, onCandidate}): {sendAnswer(sdp), sendCandidate(c), close()}` — mở `ws` server bind đúng `ip`; khi viewer gửi message, gọi callback tương ứng.
  - Viewer: `connectSignaling(ip, port): Promise<{sendOffer(sdp), sendCandidate(c), onAnswer(cb), onCandidate(cb), onError(cb), close()}>` — reject nếu không nối được trong **5 giây** (Review Focus: báo lỗi rõ, không treo).
  - Message envelope: `{kind:'offer'|'answer'|'candidate', data}` qua JSON.

- [ ] **Step 1: Viết test thất bại** `test/signaling.test.js`:
  - start server trên `127.0.0.1:<port>` (test override), client gửi offer `{kind:'offer',data:'SDP_A'}` → server `onOffer` nhận đúng `'SDP_A'`; server `sendAnswer('SDP_B')` → client `onAnswer` nhận `'SDP_B'`; candidate hai chiều round-trip.
  - `connectSignaling('127.0.0.1', <cổng-không-ai-nghe>)` reject trong ≤5s.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài đặt** server + client với envelope JSON và timeout 5s.
- [ ] **Step 4: Chạy test** → PASS.
- [ ] **Step 5: Commit** `feat: add websocket signaling (host server + viewer client)`.

---

## Task 6: Kết nối WebRTC — host chụp màn hình → viewer hiển thị

> Nhánh theo kết luận Task 0. **Nhánh A (mặc định):** video qua track WebRTC. **Nhánh B (dự phòng):** nếu track không đi qua Tailscale, gửi khung hình đã mã hoá qua data channel. Chọn nhánh dựa trên kết luận Task 0 và ghi rõ trong commit.

**Files:**
- Create: `src/renderer/peer-host.js`, `src/renderer/peer-viewer.js`
- Modify: `src/renderer/role-picker.js` (gọi peer theo vai)
- Test: xác minh thủ công (2 máy qua Tailscale, hoặc loopback 1 máy).

**Interfaces:**
- Consumes: signaling (Task 5), protocol (Task 3).
- Produces:
  - Host: `startHostPeer(signaling)` — lấy `MediaStream` màn hình chính qua `desktopCapturer`/`getUserMedia(chromeMediaSource:'desktop')`, `addTrack` vào `RTCPeerConnection({iceServers:[]})`, tạo data channel `control`, trả stream điều khiển cho Task 7.
  - Viewer: `startViewerPeer(signaling)` — nhận track, gắn vào `<video autoplay>`; mở data channel `control` để gửi sự kiện (Task 7/8).
  - Cả hai: lắng nghe `connectionState`; khi `disconnected`/`failed` → quay về màn hình chọn vai (Review Focus: không kẹt màn hình đen).

- [ ] **Step 1:** Host: lấy `MediaStream` màn hình chính + tạo peer + data channel; nối SDP/ICE với signaling.
- [ ] **Step 2:** Viewer: nhận offer→answer, gắn track vào `<video>`.
- [ ] **Step 3: Xác minh thủ công:** máy A host, máy B viewer (qua Tailscale) → B thấy màn hình A thời gian thực. (Hoặc loopback 1 máy để kiểm nhanh.)
- [ ] **Step 4:** Mô phỏng rớt (tắt host) → viewer quay về màn hình chọn vai trong vài giây; và ngược lại.
- [ ] **Step 5: Commit** `feat: stream host screen to viewer over webrtc` (ghi nhánh A/B trong message).

---

## Task 7: Bơm input vào host từ data channel

**Files:**
- Create: `src/main/input-injector.js`
- Modify: `src/renderer/peer-host.js` (nhận message `control` → forward xuống main qua IPC → injector)
- Modify: `src/renderer/peer-viewer.js` (bắt chuột trên `<video>` → gửi `mm/mb/scroll`)
- Test: `test/input-injector.test.js` cho phần thuần tuý (map button/scroll); bơm thật xác minh thủ công.

**Interfaces:**
- Consumes: protocol (Task 3), coords (Task 4), `nut-js`.
- Produces: `injectControl(evt, hostW, hostH)` dispatch theo `evt.t`: `mm`→`toHostPixel`+`mouse.setPosition`; `mb`→`mouse.pressButton/releaseButton`; `scroll`→`mouse.scrollDown/Up/Left/Right`; `key`→`keyboard.pressKey/releaseKey` qua bảng map `code`→phím nut-js (Task 8 mở rộng).
- `mapButton(name): nutButton` và `mapCode(code): nutKey|null` là hàm thuần, test được.

- [ ] **Step 1: Viết test thất bại** `test/input-injector.test.js`: `mapButton('left')`/`'right'`/`'middle'` ra đúng enum nut-js; `mapButton('x')` ném lỗi; `mapCode('KeyA')` ra phím A, `mapCode('Unknown999')` trả `null`.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài đặt** `mapButton`/`mapCode` + `injectControl` (phần gọi nut-js không cần test tự động).
- [ ] **Step 4: Chạy test** → PASS. Rồi **xác minh thủ công**: từ viewer di chuột/click/cuộn/gõ chữ, thấy đúng trên host (chạy host bằng terminal **Administrator**).
- [ ] **Step 5: Commit** `feat: inject mouse/keyboard on host from control channel`.

---

## Task 8: Hook bàn phím toàn cục + suppress phím đặc biệt ở viewer

**Files:**
- Create: `src/renderer/key-hook.js` (hoặc `src/main/` nếu lib native cần main process)
- Modify: `src/renderer/peer-viewer.js` (dùng hook thay cho DOM keydown với phím đặc biệt)
- Modify: `src/main/input-injector.js` (`mapCode` phủ các phím đặc biệt: Alt, Meta/Win, Tab, F-keys...)
- Test: xác minh thủ công.

**Interfaces:**
- Produces: `startKeyHook({onKey, suppressList}): {stop()}` — bắt phím toàn cục khi cửa sổ viewer đang focus; với phím trong `suppressList` (Alt+Tab, phím Windows đơn, Alt+Esc...) thì **chặn** không cho Windows của viewer xử lý và chuyển tiếp dưới dạng `{t:'key', code, down}` tới host. Builder chọn lib native hỗ trợ **suppression** (ví dụ addon WH_KEYBOARD_LL tự viết, hoặc lib có cờ chặn); nếu lib chọn không suppress được, ghi rõ hạn chế và chỉ forward khi cửa sổ full-screen/focus.
- Non-goal nhắc lại: Ctrl+Alt+Del không bắt được (SAS) — không nằm trong `suppressList`.

- [ ] **Step 1:** Tích hợp lib hook; `startKeyHook` forward phím thường như hiện tại và chặn + forward phím trong `suppressList`.
- [ ] **Step 2:** Mở rộng `mapCode` ở host cho Alt/Meta/Tab/các phím đặc biệt tương ứng.
- [ ] **Step 3: Xác minh thủ công:** ở viewer bấm Alt+Tab và phím Windows → chuyển mục/menu trên **host**, không tác động cửa sổ viewer. Gõ Ctrl+C/Ctrl+V trên host hoạt động.
- [ ] **Step 4: Commit** `feat: forward special key combos to host via global hook`.

---

## Task 9: Chạy quyền Admin + đóng gói + hướng dẫn chạy

**Files:**
- Create: `build/app.manifest` (requireAdministrator), `README.md` (cách chạy)
- Modify: `package.json` (cấu hình `electron-builder`, thêm devDependency)
- Test: xác minh thủ công.

**Interfaces:**
- Produces: bản đóng gói Windows mà khi chạy sẽ xin nâng quyền Administrator; README nêu: phải bật Tailscale, host chạy trước, viewer gõ IP `100.x`.

- [ ] **Step 1:** Thêm `electron-builder`; cấu hình `win` + nhúng manifest `requireAdministrator` (hoặc `requestedExecutionLevel`).
- [ ] **Step 2:** `README.md`: yêu cầu Tailscale, các bước dùng, và các hạn chế đã biết (Ctrl+Alt+Del, secure desktop, chỉ màn hình chính).
- [ ] **Step 3: Xác minh thủ công:** build, chạy gói → hiện prompt UAC; sau khi đồng ý, host điều khiển được app admin trên máy kia.
- [ ] **Step 4: Commit** `feat: elevated manifest, packaging, and run docs`.
