# Thiết kế nâng cấp Remote Desktop v2

> Tiếp nối bản v1 (`2026-12-29-remote-desktop-design.md`). Giữ nguyên kiến trúc nền: một app Electron, chọn vai Host/Viewer lúc chạy, P2P WebRTC thẳng qua Tailscale, không server ngoài, không mật khẩu, không xác nhận. Bản này chỉ mô tả phần **thêm mới và thay đổi**.

## Ý định & lý do

Người dùng dùng app giữa các máy của chính mình. Sau khi v1 chạy được, cần: **(1)** hình ảnh realtime nét và trễ thấp, chỉnh được lúc chạy; **(2)** phím chuyển sang host chính xác, kể cả Alt+Tab / phím Windows, nhưng **chỉ khi cửa sổ điều khiển đang focus**; **(3)** truyền file; **(4)** các tiện ích: đồng bộ clipboard (text + ảnh), nhiều màn hình, khoá bàn phím/chuột host, ghi màn hình, chat gõ nhanh.

## Goals

- Video H264 encode phần cứng, bitrate cao mặc định, có thanh chỉnh **chất lượng + FPS lúc đang kết nối**.
- Phím đặc biệt (Alt+Tab, phím Windows, Alt+F4, …) được bắt và chuyển thẳng tới host **chỉ khi remote view focus**; khi không focus, phím tác động bình thường lên máy viewer.
- Khoá bàn phím/chuột vật lý tại host trong lúc bị điều khiển (người ngồi host không can thiệp được), bật/tắt từ viewer.
- Truyền file 2 chiều (kéo-thả), có tiến trình, file về thư mục `Received`.
- Đồng bộ clipboard text + ảnh bitmap hai chiều.
- Chọn màn hình khi host có nhiều màn hình.
- Ghi lại phiên xem ra file `.webm` phía viewer.
- Chat gõ nhanh hai chiều, overlay nhẹ.

## Non-goals / Anti-goals

- Không gửi được Ctrl+Alt+Del (SAS) — Windows cấm; không cố lách.
- Không chụp được màn hình UAC / màn hình khoá (secure desktop) — giới hạn Windows, giữ nguyên.
- Không hỗ trợ đa viewer cùng điều khiển một host.
- Không âm thanh (để lần sau nếu cần).
- Không chạy nền/headless — vẫn là app cửa sổ.
- "Copy một *file* ảnh trong Explorer rồi dán vào Explorer máy kia" **không** làm qua clipboard (Windows không cho dán CF_HDROP xuyên máy dễ dàng). Thay vào đó file được đẩy qua kênh truyền file và báo cho người dùng — xem Quyết định.

## Ràng buộc

- Windows-only, Electron (main `contextIsolation:true`, `nodeIntegration:false`).
- Host chạy quyền Administrator (giữ từ v1) để bơm input vào app admin và để hook cấp thấp hoạt động ổn.
- **Cần addon native biên dịch** → máy build phải có Windows Build Tools (MSVC + Python). Ghi rõ ở README như điều kiện tiên quyết. Nếu addon không nạp được, app vẫn chạy nhưng tự hạ cấp (xem Suy biến).
- Giữ nguyên: Tailscale lo mạng, `iceServers: []`, cổng signaling 47800.
- Mọi module thuần (không phụ thuộc Electron/DOM/native) phải test được bằng `node --test`.

## Approaches (đã cân nhắc)

**Bắt & chặn phím/chuột đặc biệt — đây là trục chính:**

- **A. Addon native hook cấp thấp (ĐÃ CHỌN).** Tự viết addon C++ (`WH_KEYBOARD_LL` + `WH_MOUSE_LL`) qua N-API. Khi remote view focus: hook *nuốt* (suppress) Alt+Tab, phím Windows… trên viewer và báo lên renderer để gửi sang host; khi mất focus: hook tự tắt, phím hoạt động bình thường. Cùng addon này dùng ở host để *nuốt* input vật lý khi "khoá host" (phân biệt input thật vs input do nut-js bơm bằng cờ `LLKHF_INJECTED`). **Giá:** cần build tools; code native. **Được:** đúng yêu cầu, không rò phím, khoá host chuẩn.
- **B. `uiohook-napi` (prebuilt).** Không cần build tools. **Nhưng không chặn được** → Alt+Tab vẫn làm viewer nhảy cửa sổ dù đang focus; khoá host phải dựa `BlockInput()` (thô, cũng chặn luôn input bơm). Không đạt yêu cầu "phím không lỗi".
- **C. Giữ `globalShortcut` (v1).** Best-effort, chặn toàn hệ thống kể cả khi không focus, nhiều tổ hợp không đăng ký được. Loại.

→ Chọn **A**: người dùng nhấn mạnh phím phải chuẩn + muốn khoá host; chỉ A làm được cả hai. Hook **gated theo focus** đúng như người dùng yêu cầu.

**Codec video:** chọn **H264** (ưu tiên trong SDP + `contentHint`), vì Windows có encode phần cứng → trễ thấp, CPU thấp, hợp màn hình động. VP9/AV1 nén tốt hơn nhưng encode phần mềm → trễ cao hơn; loại cho mục tiêu realtime. Bitrate/FPS chỉnh runtime bù cho nhược điểm nén của H264.

**Kênh dữ liệu:** tách kênh theo chức năng thay vì nhồi một kênh `control`: `control` (chuột/phím, độ trễ thấp, unordered OK), `file` (ordered, reliable, có backpressure), `meta` (clipboard, chat, chọn màn hình, lệnh khoá host, lệnh chỉnh chất lượng). Dễ suy luận, tránh file chẹn mất gói điều khiển.

## Các quyết định cụ thể (how)

### 1. Hiệu năng video + chỉnh runtime
- Host: sau khi tạo answer, lấy `RTCRtpSender` của video, `setParameters` với `encodings[0].maxBitrate`, `maxFramerate`, `scaleResolutionDownBy`; đặt `degradationPreference` (mặc định `maintain-framerate`). Đặt `track.contentHint='motion'`.
- Ép H264: viết lại SDP `offer/answer` để đưa payload H264 lên đầu danh sách m=video (helper thuần, test được: input SDP → output SDP có H264 đầu).
- Mặc định bitrate cao (vd 25 Mbps) + FPS 30; cho phép nâng FPS 60 nếu màn hình hỗ trợ.
- Viewer có **thanh chỉnh chất lượng/FPS**; đổi → gửi `{type:'quality', bitrate, fps, scale}` qua `meta`; host áp bằng `setParameters` (không cần renegotiate).

### 2. Phím đặc biệt (click-to-focus kiểu AnyDesk) — thay thế `key-hook.js` + `globalShortcut`
- **Mô hình "engaged" (bám) theo click, giống AnyDesk — đã chốt với chủ dự án:**
  - **Vào (engage):** người dùng **click vào vùng video host** → bật bám. Từ lúc này mọi phím (kể cả Alt+Tab, phím Windows) gửi sang host; rê chuột ra ngoài cửa sổ nhưng **chưa click** ra ngoài thì phím **vẫn** gửi sang host.
  - **Thoát (release):** **click ra ngoài** vùng video (cửa sổ khác, desktop máy viewer, hoặc vùng chrome/toolbar của app) → tắt bám, phím trả lại máy viewer.
  - ⇒ **Không cần phím nóng thoát riêng.** Click ra ngoài chính là đường thoát; vì chuột không bị hook nuốt nên luôn click ra được kể cả khi phím đang bị nuốt. (Tuỳ chọn thêm nút "Nhả" trên toolbar cho chắc, không bắt buộc.)
- **Cơ chế:** addon native keyboard hook xuất `start(onEvent)`, `stop()`, `setSuppress(bool)`. Khi **engaged** → `setSuppress(true)` (nuốt tổ hợp OS-giành trên viewer, báo lên renderer để gửi `control`); khi **release** → `setSuppress(false)`. Trạng thái engaged do renderer quyết (click trong/ngoài video) rồi báo xuống main.
- **Chuột viewer vẫn DOM** như v1 (không cần low-level mouse hook ở viewer); hook cấp thấp ở viewer **chỉ lo bàn phím**. Low-level mouse hook chỉ dùng ở **host** cho khoá input (§3).
- Gỡ `src/renderer/key-hook.js`, bỏ IPC `enable/disable-key-capture` kiểu globalShortcut, thay bằng IPC tới addon.

### 3. Khoá bàn phím/chuột host
- Host dùng cùng addon: khi nhận `{type:'lock-input', on:true}` qua `meta` → hook nuốt mọi input **không mang cờ injected** (để input do nut-js bơm vẫn qua). `on:false` hoặc mất kết nối → nhả.
- An toàn: luôn nhả khi `pc` đóng/`beforeunload`; không nuốt Ctrl+Alt+Del (không thể). Nút tắt khẩn trên host.

### 4. Truyền file
- Kênh `file` riêng, `ordered:true`. Giao thức khung: `{t:'file-begin', id, name, size}` → nhiều `{t:'file-chunk', id, seq}`+binary → `{t:'file-end', id}`. Chia khối ~16KB, tôn trọng `bufferedAmountLowThreshold` (dừng khi `bufferedAmount` cao, tiếp khi `onbufferedamountlow`).
- Nhận: main ghi vào `app.getPath('downloads')/RemoteDesktop-Received/`. Hàm cắt/ghép khung là module thuần, test được.
- UI: kéo-thả file vào cửa sổ (cả host lẫn viewer) → gửi sang đầu kia; thanh tiến trình; thông báo khi xong + nút mở thư mục.

### 5. Đồng bộ clipboard (text + ảnh)
- Theo dõi clipboard phía mình (poll nhẹ bằng `clipboard.readText/readImage`, so hash tránh lặp). Khi đổi → gửi `{type:'clip-text'|'clip-image', ...}` qua `meta`; ảnh nén PNG base64 (giới hạn kích thước, ảnh lớn đi qua kênh `file`).
- Nhận → `clipboard.writeText/writeImage` phía kia.
- **Copy file ảnh trong Explorer:** phát hiện clipboard có đường dẫn file (format `FileNameW`/`CF_HDROP`) → tự gửi file đó qua kênh `file`, báo "đã nhận ảnh X vào Received", thay vì nhồi clipboard.

### 6. Nhiều màn hình
- Host: `desktopCapturer.getSources({types:['screen']})` → gửi danh sách (id, tên, thumbnail) qua `meta`.
- Viewer: dropdown chọn; chọn → `{type:'select-screen', id}`; host `getUserMedia` nguồn mới, `replaceTrack` trên sender (không renegotiate). Toạ độ cập nhật theo `width/height` màn hình mới.

### 7. Ghi màn hình (viewer)
- Viewer: `MediaRecorder` trên `video.srcObject` (vp8/vp9 webm) → nút Ghi/Dừng → lưu `.webm` qua main (`dialog.showSaveDialog` hoặc thẳng vào Downloads). Không đụng host.

### 8. Chat gõ nhanh
- Overlay input hai đầu; gửi `{type:'chat', text, ts}` qua `meta`; hiện bong bóng tin + đếm chưa đọc. Lịch sử trong RAM, không lưu đĩa.

## Để lại cho builder quyết

- Thư viện/khung build addon native (node-gyp thuần vs `node-addon-api`/`cmake-js`); cách prebuild & đóng gói addon vào electron-builder.
- Chi tiết viết lại SDP ép H264 (regex/parse).
- Kích thước khối file & ngưỡng backpressure cụ thể.
- Chu kỳ poll clipboard; ngưỡng kích thước ảnh "clipboard vs file".
- Bố cục UI các panel mới (thanh công cụ khi kết nối: chất lượng, chọn màn hình, khoá host, ghi, chat, gửi file).
- Chiến lược test cho phần native (mô phỏng/giả lập addon ở test; module thuần test thật).

## Phản hồi builder-check — các quyết định đã chốt (call của builder)

- **"Focus" nghĩa là gì:** cửa sổ Electron đang focus **và** phần tử đang nhập không phải ô text (chat/thanh chất lượng). Khi đang gõ chat → không nuốt phím đặc biệt.
- **H264 có thật không:** đưa vào **spike đầu tiên** — kiểm `getCapabilities('video')` + encoder thực. Nếu Chromium của Electron chỉ có H264 encode phần mềm thì chuyển sang **VP8/VP9** (tương đương khi đều là phần mềm); thanh chỉnh bitrate/FPS giữ nguyên bất kể codec.
- **Native hook — mô hình thread:** addon nạp ở **main process**. Hook chạy thread riêng có `GetMessage` pump; quyết định nuốt phải **đồng bộ trong C++ từ cờ `suppress` đã cache** (không round-trip sang JS); sự kiện marshal lên V8 bằng `napi_threadsafe_function`. Viewer: main → renderer → kênh `control`. Host lock: main nuốt input không mang `LLKHF_INJECTED`.
- **FPS 60:** nâng FPS **trên mức capture** cần `getUserMedia` mới + `replaceTrack` (re-capture, không renegotiate SDP). Bitrate/scale đổi tức thì bằng `setParameters`. Sửa lại mô tả §1/§6.
- **Protocol đa kênh:** `control` giữ `protocol.js` hiện có (`t ∈ {mm,mb,scroll,key}`) **không đổi**; `meta` và `file` có **codec JSON riêng** (dùng `type`), không nhét vào `decodeControl`. Khung file nhúng header nhị phân (id+seq) trong mỗi gói, không tách meta+binary rời; khi backpressure thì **dừng đọc file**, không chỉ ngừng gửi.
- **SDP ép H264:** phải đẩy H264 lên đầu ở **cả offer lẫn answer**, khớp `profile-level-id` hai đầu, và không tạo SDP làm `setLocalDescription` ném. Có test cho helper.
- **Toạ độ đa màn hình:** map qua `screen.getAllDisplays()` để lấy **offset gốc** (màn phụ có origin âm); nut-js bơm theo toạ độ virtual-desktop = offset + toạ độ trong màn. Ghép `desktopCapturer` source → `Display` theo kích thước/nhãn (hoặc `display_id` nếu Electron hỗ trợ).
- **Addon nạp lỗi → suy biến:** giữ một fallback DOM best-effort cho phím đặc biệt (như v1, nhưng chỉ khi focus) và **tắt tính năng khoá host kèm thông báo**. App vẫn chạy.
- **Khoá host — cách nhả an toàn (call):** `Ctrl+Alt+Del` luôn phá được hook (Windows nhả LL hook ở secure desktop) → đây là đường thoát bảo đảm cho người ngồi host. Ngoài ra lock **tự nhả** khi: viewer gửi tắt, `pc` đóng, hoặc app host thoát. Bỏ lời hứa "nút tắt khẩn trên host" (bấm không được khi đang khoá) — thay bằng câu hướng dẫn Ctrl+Alt+Del hiển thị trên host khi đang khoá.
- **Đóng gói addon:** rebuild theo ABI Electron (electron-rebuild), `asarUnpack` file `.node`, chỉ nạp ở main (không test bằng `node --test`; test phần thuần + giả lập addon).
- **Test v1 bị ảnh hưởng:** gỡ `key-hook.js` + IPC `enable/disable-key-capture`/`onGlobalShortcut` (`main.js:69-85`, `preload.js:20-23`, `peer-viewer.js:55-60`) → cập nhật/loại test `comboToKeys`/key-hook kèm theo.

- **Cách thoát remote view (đã chốt):** theo mô hình click-to-focus ở §2 — **không làm phím nóng thoát**; click ra ngoài là thoát.
- **Build tools (call):** đi hướng A (native). Ở **bước spike / cài addon đầu tiên**, builder kiểm máy có MSVC + Python chưa; nếu thiếu thì **xin phép chủ dự án rồi cài** (winget hoặc `npm i -g windows-build-tools`/VS Build Tools). Không cài ngầm.

## Phần giữ nguyên từ v1

`tailscale.js`, `signaling-server.js`, `protocol.js` (sẽ mở rộng type), `coords.js`, `input-injector.js`, `ice-queue.js`, cơ chế offer/answer, role-picker. Mọi thay đổi protocol phải tương thích hàm encode/decode hiện có hoặc cập nhật test kèm theo.
