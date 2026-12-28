# Thiết kế: Ứng dụng điều khiển máy tính từ xa (cá nhân, qua Tailscale)

Ngày: 2026-12-29
Thư mục dự án: `e:\CodeGithub\Remote`

## Ý định và lý do

Người dùng muốn một app Windows để xem màn hình và điều khiển chuột/bàn phím
giữa **các máy tính của chính mình**, kiểu AnyDesk. Các máy đã nằm chung một
mạng Tailscale. Mục tiêu là một công cụ cá nhân gọn, bật lên là dùng được, không
có thủ tục rườm rà.

Vì tất cả máy đều của một người và đã ở trong mạng riêng Tailscale, phần "qua
Internet" khó nhất (tìm nhau, xuyên NAT, mã hóa) đã được Tailscale lo. App chỉ
cần giải quyết việc trong một máy: chụp màn hình, truyền, hiển thị, bơm input.

## Mục tiêu (Goals)

- Một app duy nhất cài trên mọi máy; mở lên tự chọn vai: **"Chia sẻ màn hình"**
  (bị điều khiển / host) hoặc **"Kết nối tới..."** (điều khiển / viewer).
- Viewer gõ tên hoặc IP Tailscale (`100.x.x.x`) của host là kết nối thẳng.
- Xem được màn hình host theo thời gian thực, độ trễ chấp nhận được cho thao tác.
- Điều khiển đầy đủ chuột (di, trái/phải/giữa, cuộn, kéo thả) và bàn phím (gồm
  tổ hợp phím như Ctrl+C, Alt+Tab, phím Windows).
- Toàn quyền, không mật khẩu, không cần người ở host bấm đồng ý.
- Host chạy với quyền Administrator để điều khiển được cả các app chạy quyền
  admin trên máy đó.

## Không làm (Non-goals) — phiên bản 1

- Không có máy chủ trung gian / signaling ngoài / STUN / TURN.
- Không có mật khẩu, tài khoản, danh sách phân quyền.
- Không truyền file, không đồng bộ clipboard, không truyền âm thanh.
- Không hỗ trợ nhiều người xem cùng lúc một host.
- Không chạy nền như dịch vụ Windows / không tự khởi động cùng máy.
- Không hỗ trợ máy ngoài Windows (chỉ nhắm Windows ↔ Windows).
- Không gửi được Ctrl+Alt+Del tới host (Windows cấm mọi app tổng hợp phím này —
  giới hạn của hệ điều hành, không phải thiếu sót của app).
- Không chụp được màn hình UAC và màn hình khóa của host (secure desktop).

## Anti-goals (coi là thất bại dù chạy được)

- Yêu cầu dựng/duy trì một server đám mây để hai máy nói chuyện với nhau.
- Phơi cổng điều khiển ra Internet công khai (ngoài phạm vi Tailscale).
- Độ trễ cao tới mức không di chuột / gõ phím mượt trong mạng Tailscale tốt.

## Ràng buộc (Constraints)

- Chạy trên Windows 11. Hai đầu đều là Windows.
- Dựa vào Tailscale: app **không** tự lo xuyên NAT/mã hóa, mà tin tưởng mạng
  Tailscale đã riêng tư và mã hóa. App chỉ nghe trên giao diện Tailscale.
- Công cụ sẵn có trên máy: Node.js, FFmpeg, Docker, Go, Python, Git. **Không có**
  .NET SDK, Rust (`cargo`), hay CMake cài sẵn.

## Các hướng đã cân nhắc (Approaches)

**A. Electron + WebRTC, host tự làm điểm hẹn — ĐÃ CHỌN.**
Mỗi máy chạy cùng một app Electron. Host mở một cổng WebSocket nhỏ (chỉ nghe trên
IP Tailscale) để bắt tay WebRTC; viewer kết nối tới cổng đó bằng IP Tailscale.
Sau khi bắt tay, video và lệnh điều khiển đi thẳng peer-to-peer qua WebRTC.
WebRTC lo pipeline video (mã hóa/giải mã VP8/VP9/H264, đệm chống giật, bám băng
thông). Chụp màn hình lấy thẳng `MediaStream` từ Electron `desktopCapturer`, đẩy
vào WebRTC — không cần tự gọi FFmpeg. Lệnh chuột/phím đi qua một WebRTC data
channel từ viewer về host.
*Đánh đổi:* Electron nặng RAM hơn app native; độ trễ tốt nhưng không bằng native
tối ưu kỹ. *Vì sao chọn:* tận dụng đúng Node sẵn có, WebRTC gánh phần media khó,
ra app chạy được nhanh nhất.

**B. Native Rust/C++.** Độ trễ thấp nhất, giống AnyDesk thật. *Loại vì:* khối
lượng lớn hơn nhiều lần (tự làm codec, pipeline, bắt/bơm input ở tầng thấp), và
máy chưa có toolchain. Lợi thế độ trễ không đáng để đánh đổi với nhu cầu cá nhân.

**C. Go + Pion (WebRTC thuần Go).** Nhẹ, một file chạy. *Loại vì:* khi Tailscale
đã lo NAT/mã hóa thì thế mạnh của Pion mờ đi; làm GUI desktop và chụp màn
hình/bơm input trên Windows bằng Go lắt nhắt hơn Electron.

## Quyết định bổ sung (sau khi người dùng duyệt các điểm người đánh giá nêu)

- **Phím hệ thống đặc biệt:** viewer cài một **hook bàn phím cấp thấp
  (WH_KEYBOARD_LL)** để bắt và chuyển tiếp Alt+Tab, phím Windows... sang host
  thay vì để Windows của viewer nuốt mất. Đây là tầng input khác với sự kiện DOM
  thông thường, builder cần lưu ý. Ctrl+Alt+Del nằm ngoài khả năng (xem Non-goals).
- **Quyền Admin ở host:** app host khai báo manifest `requireAdministrator` để
  chạy nâng quyền; nhờ đó bơm input vào được app admin (vượt UIPI). Secure desktop
  (UAC/khóa máy) vẫn không chụp được ở v1.
- **Kiểm chứng WebRTC-qua-Tailscale trước:** việc đầu tiên là một **spike bỏ đi**
  xác nhận `RTCPeerConnection` nối được hai máy qua giao diện Tailscale (ICE
  host-candidate, không STUN/TURN). Nếu không nối được, phương án dự phòng trong
  phạm vi v1 là **truyền video qua kênh dữ liệu/WebSocket** thay cho track WebRTC
  gốc. Spike quyết định nhánh kiến trúc này trước khi xây tiếp.
- **Host tìm IP Tailscale của mình:** quét giao diện mạng tìm địa chỉ trong dải
  `100.64.0.0/10` để bind (không bind `0.0.0.0`); chọn một cổng cố định (builder
  chốt giá trị cụ thể).

## Kiến trúc (phần "how" đã quyết)

Một app Electron, hai vai chọn lúc chạy:

- **Giao diện (renderer):** màn hình chọn vai; ô nhập IP/tên Tailscale; cửa sổ
  hiển thị video khi là viewer; thanh trạng thái kết nối.
- **Vai HOST:** chạy một WebSocket server **chỉ bind trên địa chỉ Tailscale của
  máy** (không bind `0.0.0.0`), cổng cố định. Khi có viewer kết nối: chụp màn
  hình qua `desktopCapturer` → `MediaStream` → `RTCPeerConnection`; mở data
  channel nhận sự kiện input và bơm vào hệ thống qua thư viện input Node (ví dụ
  nut-js) — di/bấm/cuộn chuột, nhấn/nhả phím và tổ hợp phím.
- **Vai VIEWER:** nối WebSocket tới host, trao đổi SDP/ICE, nhận track video đổ
  vào thẻ `<video>`. Bắt sự kiện chuột/phím trên khung video, quy đổi toạ độ về
  độ phân giải màn hình host, gửi qua data channel.
- **Signaling:** host vừa là nơi hẹn vừa là một peer. ICE cấu hình không dùng
  STUN/TURN; dựa vào ứng viên host-candidate trên giao diện Tailscale để nối
  thẳng.

## Để lại cho người làm (builder quyết)

- Chọn thư viện bơm input Node cụ thể (nut-js hay khác) và xử lý ánh xạ mã phím
  Windows.
- Codec video và tham số (độ phân giải/khung hình/bitrate) cho cân bằng độ
  trễ–nét; cho cấu hình được thì càng tốt.
- Cách viewer chỉ định host: gõ IP `100.x.x.x` là bắt buộc; tra tên máy
  Tailscale là tùy chọn nếu dễ.
- Xử lý nhiều màn hình ở host (v1 có thể chỉ màn hình chính, nêu rõ).
- Cách đóng gói/cài (Electron builder) — v1 có thể chạy dev, đóng gói sau.
- Mức log/hiện lỗi kết nối tối thiểu để gỡ rối.
