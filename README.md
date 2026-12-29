# Remote Desktop (qua Tailscale)

Công cụ cá nhân để xem và điều khiển một máy Windows của chính bạn từ máy Windows
khác, kiểu AnyDesk — nhưng chạy thẳng P2P qua mạng **Tailscale**, không máy chủ
trung gian, không mật khẩu, không cần bấm đồng ý.

> ⚠️ Không có xác thực. Chỉ cài trên các máy của chính bạn, trong tailnet riêng.
> Bất kỳ máy nào trong tailnet gõ đúng địa chỉ sẽ điều khiển được máy host.

## Tính năng

- Xem + điều khiển chuột/bàn phím realtime (WebRTC, ưu tiên **H264**).
- **Chỉnh chất lượng/FPS/thu nhỏ khi đang chạy** (thanh công cụ trên cùng).
- **Phím đặc biệt** (Alt+Tab, phím Windows…) chuyển đúng sang host khi "bám" (xem
  dưới), nhờ hook bàn phím cấp thấp (addon native).
- **Khoá bàn phím/chuột máy host** trong lúc điều khiển.
- **Truyền file hai chiều** bằng kéo-thả.
- **Đồng bộ clipboard** (chữ + ảnh); copy một *file ảnh* trong Explorer sẽ tự được
  đẩy qua kênh truyền file vào thư mục `RemoteDesktop-Received`.
- **Chọn nhiều màn hình** khi host có nhiều màn hình.
- **Ghi lại phiên** xem thành `.webm` (phía viewer).
- **Chat gõ nhanh** hai chiều.

## Yêu cầu

- Hai máy đều Windows, đã cài và đăng nhập **Tailscale** (cùng tailnet).
- Node.js (đã test với Node 26).
- **Để build addon native** (phím đặc biệt + khoá host): Visual Studio Build Tools
  với workload **Desktop development with C++** và Python. Cài nhanh:
  ```powershell
  winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  ```
  Thiếu addon, app **vẫn chạy** ở chế độ suy biến: phím đặc biệt chạy best-effort
  (DOM, chỉ khi đang bám) và nút khoá host bị tắt.
- Python 3.12+ đã bỏ `distutils` — nếu build addon báo `No module named 'distutils'`,
  cài: `python -m pip install "setuptools<81"`.

## Cài đặt

```bash
npm install          # cũng tự build addon native nếu có build tools
npm run build:native # build lại addon riêng khi cần
```

## Chạy (chế độ dev)

Trên **cả hai** máy: `npm start`

- **Máy bị điều khiển** → bấm **"Bắt đầu chia sẻ"** (Host). Thẻ Host hiện địa chỉ
  Tailscale (`100.x.x.x`) — ghi lại.
- **Máy điều khiển** → gõ địa chỉ Tailscale của host, bấm **"Kết nối"**.

### "Bám" bàn phím kiểu AnyDesk

- **Bấm vào vùng màn hình host** để *bám*: từ đó mọi phím (kể cả Alt+Tab) gửi sang
  host; rê chuột ra ngoài cửa sổ nhưng chưa bấm ra thì phím vẫn gửi host.
- **Bấm ra ngoài** (cửa sổ khác / desktop máy bạn) để *nhả*, lấy lại bàn phím máy
  mình. Không cần phím nóng thoát.

## Chạy nâng quyền (Administrator) — bắt buộc để điều khiển đầy đủ

App **host** phải chạy **Administrator** để điều khiển app chạy quyền admin và để
hook cấp thấp hoạt động ổn:

- Dev: mở terminal/VS Code bằng **Run as administrator**, rồi `npm start`.
- Bản đóng gói: chuột phải shortcut → Properties → Advanced → tick **Run as
  administrator**, hoặc nhúng [`build/app.manifest`](build/app.manifest) vào exe.

Máy điều khiển (Viewer) không cần quyền admin.

## Đóng gói

```bash
npm run dist   # installer NSIS; addon .node được asarUnpack tự động
```

## Giới hạn đã biết

- **Ctrl+Alt+Del** không gửi được tới host (Secure Attention Sequence). Đây cũng là
  cách **nhả khoá host** bảo đảm cho người ngồi tại máy host: nhấn Ctrl+Alt+Del.
- **Màn hình UAC và màn hình khóa** của host không chụp được (secure desktop).
- Chỉ một máy điều khiển tại một thời điểm. Không có âm thanh.
- Đồng bộ clipboard luôn bật khi đang kết nối (chưa có nút tắt riêng).

## Kiểm thử

```bash
npm test
```

## Tài liệu

- Thiết kế v1: [docs/superpowers/specs/2026-12-29-remote-desktop-design.md](docs/superpowers/specs/2026-12-29-remote-desktop-design.md)
- Thiết kế v2: [docs/superpowers/specs/2026-12-29-remote-desktop-v2-design.md](docs/superpowers/specs/2026-12-29-remote-desktop-v2-design.md)
- Kế hoạch v2: [docs/superpowers/plans/2026-12-29-remote-desktop-v2.md](docs/superpowers/plans/2026-12-29-remote-desktop-v2.md)
