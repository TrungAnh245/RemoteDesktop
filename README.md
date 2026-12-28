# Remote Desktop (qua Tailscale)

Công cụ cá nhân để xem và điều khiển một máy Windows của chính bạn từ máy Windows
khác, kiểu AnyDesk — nhưng chạy thẳng P2P qua mạng **Tailscale**, không máy chủ
trung gian, không mật khẩu, không cần bấm đồng ý.

> ⚠️ Không có xác thực. Chỉ cài trên các máy của chính bạn, trong tailnet riêng.
> Bất kỳ máy nào trong tailnet gõ đúng địa chỉ sẽ điều khiển được máy host.

## Yêu cầu

- Hai máy đều Windows, đã cài và đăng nhập **Tailscale** (cùng tailnet).
- Node.js (để chạy dev) — đã test với Node 26.

## Cài đặt

```bash
npm install
```

## Chạy (chế độ dev)

Trên **cả hai** máy:

```bash
npm start
```

- **Máy muốn bị điều khiển** → bấm **"Bắt đầu chia sẻ"** (Host). Thẻ Host hiện địa
  chỉ Tailscale (`100.x.x.x`) của máy — ghi lại.
- **Máy điều khiển** → gõ địa chỉ Tailscale của máy host vào ô, bấm **"Kết nối"**.

Màn hình host sẽ hiện trên máy điều khiển; chuột, bàn phím, cuộn hoạt động ngay.

## Chạy nâng quyền (Administrator) — bắt buộc để điều khiển đầy đủ

Để điều khiển được cả ứng dụng đang chạy quyền admin trên host, **app host phải
chạy với quyền Administrator**:

- Dev: mở terminal/VS Code bằng **Run as administrator**, rồi `npm start`.
- Bản đóng gói: chuột phải shortcut → Properties → Advanced → tick **Run as
  administrator**. (Hoặc nhúng [`build/app.manifest`](build/app.manifest) vào exe
  bằng `rcedit`/`mt.exe` để luôn tự xin nâng quyền.)

Máy điều khiển (Viewer) không cần quyền admin.

## Đóng gói

```bash
npm run dist   # tạo installer NSIS cho Windows (cần electron-builder)
```

## Giới hạn đã biết (phiên bản 1)

- **Ctrl+Alt+Del** không gửi được tới host — Windows cấm mọi ứng dụng tổng hợp
  phím này (Secure Attention Sequence).
- **Màn hình UAC và màn hình khóa** của host không chụp được (secure desktop).
- Phím hệ thống đặc biệt (Alt+Tab, phím Windows…) được chuyển tiếp **best-effort**
  qua Electron `globalShortcut`: báo theo tổ hợp (không có auto-repeat), và vài tổ
  hợp bị Windows giữ cứng có thể không bắt được. `globalShortcut` có phạm vi toàn
  hệ thống: khi đang kết nối, các tổ hợp bị chặn (vd Alt+Tab) cũng không dùng được
  trên chính máy điều khiển cho tới khi bấm "Dừng" / đóng kết nối.
- Chỉ **màn hình chính** của host được chia sẻ.
- Chỉ một máy điều khiển tại một thời điểm. Không truyền file/clipboard/âm thanh.

## Kiểm thử

```bash
npm test
```

## Tài liệu

- Thiết kế: [docs/superpowers/specs/2026-12-29-remote-desktop-design.md](docs/superpowers/specs/2026-12-29-remote-desktop-design.md)
- Kế hoạch: [docs/superpowers/plans/2026-12-29-remote-desktop.md](docs/superpowers/plans/2026-12-29-remote-desktop.md)
