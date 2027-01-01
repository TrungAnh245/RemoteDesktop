# Điều khiển màn hình khoá / UAC (secure desktop) — Thiết kế

## Ý định & vì sao
Người dùng cần điều khiển máy host **kể cả khi màn hình đã khoá** (Windows lock screen) và khi có **hộp thoại UAC** — giống AnyDesk (nhập PIN/password ngay trên màn khoá qua remote). Hiện tại khi host khoá, video **đứng hình** và không bấm/gõ được.

## Nguyên nhân gốc
Lock screen và UAC chạy trên **secure desktop** riêng (`winsta0\Winlogon`), tách khỏi desktop thường (`winsta0\Default`):
- **Chụp:** Electron (tiến trình mức người dùng) chỉ thấy `Default` → khi chuyển sang secure desktop thì bộ chụp kẹt ở khung cuối.
- **Bơm:** agent SYSTEM hiện chạy trên `Default`, `SendInput` không tới secure desktop.

## Mục tiêu / Không phải mục tiêu
- **Mục tiêu:** thấy + điều khiển được lock screen và UAC qua remote; chuyển mượt vào/ra "lock-screen mode"; không làm chậm luồng chụp thường.
- **Không phải mục tiêu:** chụp màn hình **đăng nhập trước khi có phiên** (pre-logon, chưa ai đăng nhập) — cần Windows service thật, để sau. Chỉ lo màn khoá **sau khi đã đăng nhập** (cùng phiên).
- **Anti-goal:** không được làm kẹt luồng bơm hiện tại hay rớt hiệu năng video lúc bình thường.

## Cách tiếp cận (đã chọn)
Tận dụng **agent SYSTEM-in-session + named pipe** sẵn có (đã điều khiển được VMware/UAC). Pipe Node `net` là song công nên agent gửi khung hình ngược về được.

1. **Agent bám input desktop:** trước mỗi `SendInput`, và trong vòng chụp, gọi `OpenInputDesktop()` + `SetThreadDesktop()` để thread bám đúng desktop đang hiển thị (kể cả `Winlogon`). SYSTEM có quyền mở secure desktop.
2. **Agent chụp bằng GDI:** `BitBlt(CAPTUREBLT)` từ DC của input desktop → encode JPEG (GDI+) → gửi qua pipe (khung có độ dài prefix). SYSTEM + GDI chụp được lock screen (Electron thì không).
3. **Chỉ bật khi cần:** bình thường vẫn chụp bằng Electron (mượt). Khi phát hiện **đứng hình / đang ở secure desktop**, host renderer chuyển sang vẽ khung JPEG của agent lên `<canvas>` và `replaceTrack` canvas.captureStream() vào đúng luồng WebRTC đang chạy (FPS thấp, đủ nhập PIN). Mở khoá xong tự chuyển về chụp Electron.
4. **Phát hiện khoá/mở:** agent so tên input desktop (`Default` vs `Winlogon`) báo trạng thái qua pipe; host renderer theo đó bật/tắt lock-screen mode.

### Các cách đã cân nhắc & vì sao chọn cách trên
- **(a) Đổi track WebRTC qua canvas (CHỌN):** dùng lại toàn bộ hạ tầng WebRTC/Tailscale đang chạy tốt; chỉ thay nguồn video khi khoá. Viewer không cần code đặc biệt.
- (b) Gửi JPEG qua data-channel rồi viewer tự vẽ đè: thêm việc hai phía, vẫn phải qua host renderer (nơi giữ peer) → không lợi hơn (a).
- (c) Luôn chụp bằng SYSTEM thay Electron: thống nhất nhưng tốn hiệu năng (encode mọi lúc) và rủi ro — bỏ.

## Rủi ro lớn nhất (phải spike trước)
Agent SYSTEM-in-session **có thực sự BitBlt được secure desktop** sau `SetThreadDesktop(OpenInputDesktop())` không? Nếu không, cả cách (a) sụp. → **Spike:** agent chụp input desktop ra file mỗi giây + bơm bám input desktop; người dùng khoá ka24, kiểm tra file có hiện lock screen và chuột/phím có tác dụng trên màn khoá. Xong spike mới xây đường truyền JPEG + chuyển track.

## Các phần còn lại cho người xây
- Khung pipe hai chiều: thêm hướng agent→app (độ dài prefix + payload JPEG + gói trạng thái desktop). App hiện chỉ ghi gói 24 byte xuống; thêm đọc khung ngược.
- Chuyển track + canvas ở host renderer (`backgroundThrottling:false` để không bị Chromium bóp khi cửa sổ bị che lúc khoá).
- Điều chỉnh FPS/chất lượng lock-screen mode.
