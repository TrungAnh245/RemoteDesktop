# Spike Task 0 — kết quả (throwaway, sẽ xoá ở Task 10)

Chạy: `./node_modules/electron/dist/electron.exe spike/main.js` → ghi `spike/result.json`.

## Kết luận
- **H264 khả dụng** trong Chromium của Electron 33 (có ở cả `RTCRtpSender`/`RTCRtpReceiver.getCapabilities('video')`).
- Loopback thương lượng **thực sự chọn H264** (`usedCodec: video/H264`, `profile-level-id=42001f` baseline, packetization-mode=1), `connectionState: connected`, `framesEncoded: 88` trong ~3s.
- Kết nối P2P loopback thành công với cấu hình ICE mặc định (không STUN/TURN) → nhất quán với thiết kế `iceServers:[]` + Tailscale.
- `encoderImplementation` trả `undefined` ở Electron này → **chưa xác nhận HW vs SW encode**. Không chặn: H264 vẫn chọn được và chạy.

## Ảnh hưởng tới kế hoạch
- **Task 3: CODEC = 'H264'.** Không cần nhánh fallback VP8/VP9.
- Chưa kiểm 2 máy thật qua Tailscale trong phiên này (cần 2 máy + quyền). Giả định rủi ro còn lại: NAT traversal do Tailscale lo; loopback đã chứng minh phần WebRTC/codec.
