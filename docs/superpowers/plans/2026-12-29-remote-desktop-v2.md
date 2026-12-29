# Remote Desktop v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (inline chosen by owner). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp app remote desktop: video realtime nét/trễ thấp chỉnh được lúc chạy, phím đặc biệt chuyển sang host chuẩn (click-to-focus kiểu AnyDesk), khoá input host, truyền file, đồng bộ clipboard, chọn nhiều màn hình, ghi màn hình, chat.

**Architecture:** Giữ nền v1 (Electron, P2P WebRTC qua Tailscale, host = signaling + peer). Thêm: addon native low-level hook (keyboard ở viewer để nuốt tổ hợp OS khi "engaged"; keyboard+mouse ở host để khoá input), ép H264 qua SDP munging + `setParameters` runtime, và 2 kênh dữ liệu mới `file`/`meta` bên cạnh `control`.

**Tech Stack:** Electron 33, WebRTC, `ws`, `@nut-tree-fork/nut-js`, N-API addon (`node-addon-api` + node-gyp), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-29-remote-desktop-v2-design.md` (v2), nối tiếp `2026-12-29-remote-desktop-design.md` (v1).

## Global Constraints

- Windows-only. Electron `contextIsolation:true`, `nodeIntegration:false`. Host chạy Administrator.
- Mạng: Tailscale lo, `iceServers: []`, cổng signaling `47800`. Không server ngoài, không mật khẩu, không xác nhận.
- Module **thuần** (không Electron/DOM/native) phải test bằng `node --test`; file test `test/*.test.js`; lệnh test: `npm test`.
- `control` giữ nguyên `src/shared/protocol.js` (`t ∈ {mm,mb,scroll,key}`) — không sửa phá vỡ 7 test protocol hiện có. `meta`/`file` có codec **riêng**, dùng khoá `type`/`t` riêng, không đưa qua `decodeControl`.
- Addon native nạp ở **main process**; quyết định nuốt phải đồng bộ trong C++ từ cờ `suppress` đã cache; marshal sự kiện lên JS bằng `napi_threadsafe_function`. Nếu addon không nạp được → app vẫn chạy (suy biến: phím đặc biệt best-effort DOM, tắt khoá host + thông báo).
- Native addon không test bằng `node --test`; chỉ test phần JS thuần quanh nó (giả lập addon qua injection).
- Mọi commit kết thúc bằng: `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.

## Review Focus

Năm lớp input/thất bại spec ngụ ý nhưng test khó phủ, dễ cắn người dùng — mỗi dòng có test ở task sở hữu:
1. **Màn hình phụ toạ độ âm:** click trên màn hình thứ 2 (origin offset âm) phải bơm đúng chỗ, không dồn về màn chính. → Task 9 test `toVirtualDesktop` với display offset âm.
2. **File transfer backpressure:** gửi file lớn không được nuốt RAM/nghẽn kênh `control`. → Task 7 test bộ đệm dừng/tiếp theo `bufferedAmount` (giả lập).
3. **Clipboard echo-loop:** nhận clip rồi ghi clipboard không được kích hoạt gửi lại vô tận. → Task 8 test hash-compare chặn vòng lặp.
4. **SDP munging hỏng:** reorder H264 phải cho SDP vẫn hợp lệ ở cả offer/answer, không làm `setLocalDescription` ném. → Task 3 test helper giữ nguyên dòng khác, chỉ đổi thứ tự payload m=video.
5. **Phím "engaged" rò khi gõ chat:** đang gõ ô chat mà bấm Alt+Tab không được nuốt gửi sang host. → Task 5 test `shouldSuppress(state)` = false khi đang nhập text.

---

## Task 0: Spike — WebRTC + H264 qua Tailscale (throwaway)

**Mục đích:** Xác nhận giả định rủi ro nhất trước khi xây: (a) WebRTC nối P2P được qua Tailscale với `iceServers:[]`; (b) có H264 encode không, phần cứng hay phần mềm. Spike **không** TDD, không giữ lại code.

**Files:**
- Create (throwaway): `spike/codec-probe.html`, `spike/README.md` (ghi kết quả).

- [ ] **Step 1:** Trong một trang Electron tạm, chạy `RTCRtpSender.getCapabilities('video')` và `RTCRtpReceiver.getCapabilities('video')`, in danh sách codec (mimeType). Ghi H264 có mặt không.
- [ ] **Step 2:** Mở `desktopCapturer` → tạo offer/answer loopback trong 1 process, sau khi connected đọc `RTCRtpSender.getStats()` lấy `encoderImplementation` (vd "ExternalEncoder"/HW vs "OpenH264"/SW). Ghi lại.
- [ ] **Step 3 (nếu có 2 máy sẵn):** chạy host trên máy A, viewer máy B qua IP Tailscale, xác nhận `connectionState=connected` và thấy hình. Nếu chỉ 1 máy, ghi "chưa kiểm 2 máy" và dựa kết quả loopback.
- [ ] **Step 4:** Ghi kết luận vào `spike/README.md`: codec chọn (H264 nếu encode được, else VP8/VP9), ảnh hưởng tới Task 3. Commit spike riêng (sẽ xoá ở Task 10).

**Completion:** `spike/README.md` có kết luận codec. Không có test.

---

## Task 1: Kênh meta + codec riêng (nền cho mọi tính năng mới)

**Files:**
- Create: `src/shared/meta-protocol.js` (UMD), `test/meta-protocol.test.js`
- Modify: `src/renderer/peer-host.js`, `src/renderer/peer-viewer.js` (mở kênh `meta`)

**Interfaces:**
- Produces: `MetaProtocol.encodeMeta(obj) -> string`, `MetaProtocol.decodeMeta(string) -> obj`. Chấp nhận `type ∈ {quality, clip-text, clip-image, chat, select-screen, screen-list, lock-input}` (danh sách mở rộng dần, validate `type` là string không rỗng). `decodeMeta` ném trên JSON hỏng hoặc thiếu `type`.

- [ ] **Step 1: Viết test** `test/meta-protocol.test.js`:
```js
// encode rồi decode trả lại object tương đương
// decodeMeta ném khi thiếu type
// decodeMeta ném khi JSON hỏng
// type lạ vẫn pass (danh sách mở)
```
- [ ] **Step 2:** Chạy `npm test` → FAIL (module chưa có).
- [ ] **Step 3:** Viết `src/shared/meta-protocol.js` UMD: `encodeMeta`=JSON.stringify, `decodeMeta`=parse + kiểm `typeof obj.type==='string' && obj.type`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Mở kênh `meta` ở host (`pc.ondatachannel` nhận thêm label `meta`) và viewer (`pc.createDataChannel('meta', {ordered:true})`); thêm hàm `sendMeta(obj)` và router `onMeta(type, handler)` dùng ở các task sau. Load script trong `index.html`.
- [ ] **Step 6: Commit.**

---

## Task 2: Video chất lượng — setParameters + content hint + thanh chỉnh runtime

**Files:**
- Create: `src/shared/video-params.js` (UMD thuần), `test/video-params.test.js`
- Modify: `src/renderer/peer-host.js` (áp params lên sender), `src/renderer/index.html` + `src/renderer/role-picker.js` (thanh chất lượng khi viewer kết nối)

**Interfaces:**
- Consumes: kênh `meta` (Task 1).
- Produces: `VideoParams.buildEncoding({bitrateMbps, fps, scale}) -> RTCRtpEncodingParameters` (maxBitrate=bitrateMbps*1e6, maxFramerate=fps, scaleResolutionDownBy=scale), kẹp giá trị hợp lệ (bitrate 1..100, fps 1..60, scale 1..4).

- [ ] **Step 1: Viết test** `test/video-params.test.js`: map Mbps→bps; kẹp biên (bitrate 0→1, 999→100; fps 0→1, 240→60; scale 0.1→1); giữ giá trị hợp lệ.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Viết `src/shared/video-params.js`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Host: sau `setLocalDescription(answer)`, lấy `pc.getSenders()` video, `setParameters({...p, encodings:[buildEncoding(current)]})`; đặt `track.contentHint='motion'`. Mặc định bitrate 25, fps 30, scale 1.
- [ ] **Step 6:** Viewer UI: thanh (bitrate, FPS 30/60, scale) hiện khi `showStage()`; đổi → `sendMeta({type:'quality', ...})`. Host `onMeta('quality')` → `setParameters`. Nếu đổi **FPS vượt capture** → host `getUserMedia` mới + `replaceTrack` (re-capture, không renegotiate).
- [ ] **Step 7:** Chạy `npm test` (toàn bộ) → PASS. Kiểm UI thủ công ghi chú.
- [ ] **Step 8: Commit.**

---

## Task 3: Ép H264 (hoặc codec chốt từ spike) qua SDP munging

**Files:**
- Create: `src/shared/sdp-codec.js` (UMD thuần), `test/sdp-codec.test.js`
- Modify: `peer-host.js`, `peer-viewer.js` (áp lên localDescription trước khi gửi)

**Interfaces:**
- Produces: `SdpCodec.preferCodec(sdp, codecName) -> sdp` — đưa payload type của `codecName` (vd 'H264') lên đầu danh sách trong dòng `m=video`, giữ nguyên mọi dòng khác; nếu không tìm thấy codec, trả sdp gốc không đổi.

- [ ] **Step 1: Viết test** `test/sdp-codec.test.js` với một SDP mẫu nhiều codec:
```js
// preferCodec(sdp,'H264') → m=video có payload H264 đứng đầu
// các dòng a=/c=/o= khác giữ nguyên, số dòng không đổi
// codec không có trong sdp → trả nguyên trạng
// idempotent: gọi 2 lần kết quả như 1 lần
```
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Viết `src/shared/sdp-codec.js`: tìm `a=rtpmap:<pt> H264/90000` lấy các pt, viết lại số thứ tự payload ở dòng `m=video` để pt đó lên đầu. Parse theo dòng, không regex toàn cục.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Áp ở **cả hai đầu**: trước `signaling.sendOffer`/`hostSignalingOut(answer)`, `desc.sdp = preferCodec(desc.sdp, CODEC)` với CODEC từ spike (mặc định 'H264', đổi hằng nếu spike chốt VP8/VP9). Dùng `new RTCSessionDescription` khi set lại nếu cần.
- [ ] **Step 6:** `npm test` → PASS. Ghi chú kiểm thủ công: xem `getStats` codec thực.
- [ ] **Step 7: Commit.**

---

## Task 4: Addon native low-level hook (keyboard + mouse, có suppress + cờ injected)

**Files:**
- Create: `native/lowlevel-hook/binding.gyp`, `native/lowlevel-hook/hook.cc`, `native/lowlevel-hook/index.js` (wrapper nạp `.node`, suy biến nếu lỗi)
- Create: `src/main/native-hook.js` (facade dùng trong main, có chế độ giả lập khi addon vắng), `test/native-hook-facade.test.js`
- Modify: `package.json` (dep `node-addon-api`, script `rebuild`), `src/main/main.js` (nạp facade)

**Interfaces:**
- Produces (addon): `start(cb)` bắt đầu hook thread (keyboard+mouse LL, có message pump); `cb(evt)` với `evt={device:'kb'|'mouse', action, code/button, x,y, injected:bool}`; `stop()`; `setSuppressKeys(bool)` (viewer: nuốt phím khi engaged); `setLockInput(bool)` (host: nuốt input **không** injected).
- Produces (facade `native-hook.js`): `loadHook() -> {available:bool, start, stop, setSuppressKeys, setLockInput}`; khi addon vắng trả `available:false` + no-op, không ném.

- [ ] **Step 1: Viết test** `test/native-hook-facade.test.js` (thuần JS, **không** nạp addon thật): inject một "loader" giả vào facade → khi loader ném, `loadHook()` trả `available:false` và các hàm là no-op gọi không ném; khi loader trả object hợp lệ, facade chuyển tiếp lời gọi.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Viết `src/main/native-hook.js` facade (nhận `requireFn` tiêm được để test). Viết addon C++: `WH_KEYBOARD_LL`+`WH_MOUSE_LL` trên thread riêng có `GetMessage` pump; callback đọc cờ `suppressKeys`/`lockInput` (atomic, set từ JS) quyết định `return 1` (nuốt) đồng bộ; sự kiện đẩy qua `napi_threadsafe_function`. `binding.gyp` link `user32`.
- [ ] **Step 4:** `npm test` → PASS (phần facade). Native: `npm run rebuild` (electron-rebuild) build thử; nếu thiếu build tools → **dừng, xin phép chủ dự án cài** (winget/VS Build Tools) rồi tiếp. Ghi ruling nếu build không được.
- [ ] **Step 5:** Nạp facade trong `main.js`; log `available`. `asarUnpack` `.node` trong build config.
- [ ] **Step 6: Commit.**

---

## Task 5: Phím click-to-focus (engage/release) dùng addon — thay globalShortcut

**Files:**
- Create: `src/renderer/engage.js` (UMD thuần cho logic trạng thái) + `test/engage.test.js`
- Modify: `peer-viewer.js`, `main.js`/`preload.js` (IPC tới native-hook), `index.html`; **gỡ** `src/renderer/key-hook.js` + test cũ + IPC `enable/disable-key-capture`.

**Interfaces:**
- Consumes: `native-hook` facade (Task 4), kênh `control`.
- Produces: `Engage.createEngageState()` với `onVideoClick()`, `onOutsideClick()`, `onChatFocus(bool)`, `shouldSuppress()` (true chỉ khi engaged **và** không đang gõ chat), `isEngaged()`.

- [ ] **Step 1: Viết test** `test/engage.test.js`: mới tạo → không engaged; `onVideoClick`→engaged, `shouldSuppress()` true; `onChatFocus(true)` khi engaged → `shouldSuppress()` false (Review Focus #5); `onOutsideClick`→ release, suppress false.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Viết `engage.js`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Viewer: click vào video → engage, click ra ngoài/blur → release; `shouldSuppress()` đổi → IPC `native-hook.setSuppressKeys()`. Sự kiện phím từ addon (qua main→renderer) → `Protocol.encodeControl` gửi `control`. Khi addon `available:false` → fallback DOM keydown/keyup như v1 (chỉ khi engaged).
- [ ] **Step 6:** Gỡ `key-hook.js`, `test/key-hook.test.js`, IPC/preload liên quan globalShortcut. `npm test` → PASS (đã trừ test cũ).
- [ ] **Step 7: Commit.**

---

## Task 6: Khoá bàn phím/chuột host

**Files:**
- Modify: `peer-host.js` (nhận `meta` lock), `main.js` (gọi `setLockInput`), viewer UI nút khoá, `index.html`.
- Create: `test/lock-input.test.js` cho helper trạng thái nếu có logic thuần (vd auto-release).

**Interfaces:**
- Consumes: `native-hook.setLockInput` (Task 4), kênh `meta` (Task 1).
- Produces: host xử lý `{type:'lock-input', on:bool}`; auto-release khi `pc` đóng.

- [ ] **Step 1: Viết test** cho `src/shared/lock-policy.js` thuần: `nextLock(state, event)` — `connect-close`→off; `meta-on`→on; `meta-off`→off. (Nếu không tách được logic thuần, ghi ruling bỏ test đơn vị, kiểm thủ công.)
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** viết helper. **Step 4:** PASS.
- [ ] **Step 5:** Viewer: nút "Khoá máy host" → `sendMeta({type:'lock-input', on})`. Host `onMeta('lock-input')` → `setLockInput(on)`; hiện dòng hướng dẫn "Ctrl+Alt+Del để nhả" khi đang khoá; auto-release khi mất kết nối. Nếu addon `available:false` → nút khoá disable + tooltip.
- [ ] **Step 6: Commit.**

---

## Task 7: Truyền file 2 chiều (kéo-thả, backpressure)

**Files:**
- Create: `src/shared/file-chunker.js` (UMD thuần) + `test/file-chunker.test.js`; `src/main/file-receiver.js` (ghi đĩa) — hàm đường dẫn thuần test được.
- Modify: `peer-host.js`/`peer-viewer.js` (kênh `file`), `index.html` (kéo-thả + tiến trình), `main.js` (IPC lưu file + mở thư mục).

**Interfaces:**
- Produces: `FileChunker.frameChunk(id, seq, isLast, bytes) -> ArrayBuffer` (header nhị phân nhúng) và `parseFrame(ArrayBuffer) -> {id, seq, isLast, bytes}`; `FileChunker.receivedPath(downloadsDir, name) -> path` (chống đè tên trùng → thêm hậu tố).
- Consumes: kênh `file` `{ordered:true}`.

- [ ] **Step 1: Viết test** `test/file-chunker.test.js`: `frameChunk`→`parseFrame` round-trip giữ id/seq/isLast/bytes; `receivedPath` thêm ` (1)` khi trùng; nhiều file interleave phân biệt bằng id.
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** viết chunker. **Step 4:** PASS.
- [ ] **Step 5:** Gửi: kéo-thả file → đọc theo khối ~16KB, `frameChunk`, tôn trọng `bufferedAmountLowThreshold` (dừng **đọc** file khi `bufferedAmount` cao, tiếp ở `onbufferedamountlow`) — Review Focus #2. Nhận: ghép theo id vào `downloads/RemoteDesktop-Received/`, tiến trình, xong → nút mở thư mục.
- [ ] **Step 6:** `npm test` → PASS. **Step 7: Commit.**

---

## Task 8: Đồng bộ clipboard (text + ảnh, chống echo)

**Files:**
- Create: `src/shared/clip-sync.js` (UMD thuần: hash + quyết định gửi) + `test/clip-sync.test.js`; `src/main/clipboard-watch.js` (poll + IPC).
- Modify: `peer-host.js`/`peer-viewer.js` (`meta` clip), `main.js` (clipboard read/write), `index.html` (bật/tắt đồng bộ clipboard).

**Interfaces:**
- Produces: `ClipSync.shouldSend(lastHash, newHash) -> bool`; `ClipSync.hash(kind, data) -> string`. Sau khi **ghi** clipboard do nhận từ xa, cập nhật `lastHash` để không gửi lại (Review Focus #3).
- Consumes: kênh `meta`.

- [ ] **Step 1: Viết test** `test/clip-sync.test.js`: `shouldSend` false khi hash trùng; true khi khác; mô phỏng vòng nhận→ghi→poll: set `lastHash` sau ghi ⇒ poll kế tiếp `shouldSend` false (không echo).
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** viết clip-sync. **Step 4:** PASS.
- [ ] **Step 5:** Main poll `clipboard.readText/readImage` mỗi ~700ms, `hash`, `shouldSend` → gửi `meta` `clip-text`/`clip-image` (ảnh PNG base64; ảnh lớn > ngưỡng → đẩy qua kênh `file`). Nhận → `clipboard.writeText/writeImage`, set `lastHash`. **Copy file ảnh trong Explorer:** đọc `clipboard.readBuffer('FileNameW')`/availableFormats → nếu có đường dẫn ảnh, đẩy file qua kênh `file`, báo "đã nhận ảnh vào Received".
- [ ] **Step 6:** `npm test` → PASS. **Step 7: Commit.**

---

## Task 9: Chọn nhiều màn hình (toạ độ đúng màn phụ)

**Files:**
- Create: `src/shared/display-map.js` (UMD thuần) + `test/display-map.test.js`
- Modify: `src/main/input-injector.js` (bơm theo toạ độ virtual-desktop), `main.js` (liệt kê màn hình + map source→display), `peer-host.js` (`replaceTrack` khi đổi), viewer UI dropdown.

**Interfaces:**
- Produces: `DisplayMap.toVirtualDesktop(normX, normY, display) -> {x,y}` với `display={bounds:{x,y,width,height}}` → `x = bounds.x + round(normX*(w-1))`, kẹp trong `[bounds.x, bounds.x+w-1]`. (Review Focus #1)
- Consumes: kênh `meta` (`select-screen`, `screen-list`).

- [ ] **Step 1: Viết test** `test/display-map.test.js`: màn chính `{x:0,y:0,...}` khớp `toHostPixel` cũ; màn phụ `{x:-1920,y:0,...}` → toạ độ âm đúng; kẹp biên.
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** viết `display-map.js`. **Step 4:** PASS.
- [ ] **Step 5:** Host liệt kê `desktopCapturer.getSources({types:['screen']})` + `screen.getAllDisplays()`, map source→display (theo kích thước; `display_id` nếu có), gửi `screen-list` (id, tên, thumbnail). Viewer dropdown → `select-screen` → host `getUserMedia` nguồn mới + `replaceTrack`, gửi lại `bounds` màn đang chia. Inject dùng `toVirtualDesktop` với bounds hiện hành.
- [ ] **Step 6:** `npm test` → PASS. **Step 7: Commit.**

---

## Task 10: Ghi màn hình + chat + dọn dẹp + README

**Files:**
- Modify: `peer-viewer.js`/`index.html`/`role-picker.js` (nút ghi + overlay chat), `main.js` (lưu .webm), `README.md`. Xoá `spike/`.
- Create: `src/shared/chat-msg.js` (UMD thuần) + `test/chat-msg.test.js` nếu có chuẩn hoá (vd cắt độ dài, timestamp).

**Interfaces:**
- Consumes: kênh `meta` (`chat`), stream video (MediaRecorder).

- [ ] **Step 1: Viết test** `test/chat-msg.test.js`: `ChatMsg.normalize(text) -> {text, ts}` cắt khoảng trắng thừa, bỏ tin rỗng (trả null), giới hạn độ dài.
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** viết. **Step 4:** PASS.
- [ ] **Step 5:** Ghi: viewer `MediaRecorder(video.srcObject, {mimeType:'video/webm'})` → nút Ghi/Dừng → lưu `.webm` (dialog hoặc Downloads). Chat: overlay input hai đầu, `sendMeta({type:'chat',...})`, hiện bong bóng + đếm chưa đọc.
- [ ] **Step 6:** Xoá `spike/`. Cập nhật `README.md`: tính năng mới, điều kiện build tools native, phím Ctrl+Alt+Del nhả khoá, cách thoát (click ra ngoài), giới hạn giữ nguyên.
- [ ] **Step 7:** `npm test` (toàn bộ) → PASS. **Step 8: Commit.**

---

## Self-review notes

- **Spec coverage:** perf+slider (T2,T3), phím click-to-focus (T4,T5), khoá host (T4,T6), file (T7), clipboard incl ảnh+file (T8), đa màn hình (T9), ghi+chat (T10). Addon nền (T4), kênh meta nền (T1), spike (T0). Đủ.
- **Type consistency:** `meta` dùng `type`; `control` giữ `t`; `native-hook` facade tên hàm `setSuppressKeys`/`setLockInput` dùng nhất quán T4–T6; `toVirtualDesktop` thay `toHostPixel` ở injector (T9 cập nhật call-site).
- **Review Focus:** 5 mục đều có test ở task sở hữu (T9#1, T7#2, T8#3, T3#4, T5#5).
- **Native rủi ro:** T4 là tâm điểm; nếu build tools không cài được, suy biến đã định nghĩa (facade `available:false`) giữ app chạy — ghi ruling và tiếp các task còn lại (perf, file, clipboard, đa màn hình, ghi, chat vẫn chạy không cần native).
