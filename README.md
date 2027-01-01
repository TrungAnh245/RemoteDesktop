# Remote Desktop (qua Tailscale)

Công cụ cá nhân để xem và điều khiển một máy Windows của chính bạn từ máy Windows
khác, kiểu AnyDesk — nhưng chạy thẳng P2P qua mạng **Tailscale**, không máy chủ
trung gian, không mật khẩu, không cần bấm đồng ý.

> ⚠️ Không có xác thực. Chỉ cài trên các máy của chính bạn, trong tailnet riêng.
> Bất kỳ máy nào trong tailnet gõ đúng địa chỉ sẽ điều khiển được máy host.

## Cài đặt nhanh — bản phát hành v1.0.0

Dành cho người dùng cuối (không cần Node.js / build gì cả). Làm **trên cả hai máy**:

1. Cài và đăng nhập **Tailscale** (cùng một tailnet) trên cả hai máy.
2. Tải bản mới nhất:
   **[RemoteDesktop-1.0.0-portable.zip](https://github.com/TrungAnh245/RemoteDesktop/releases/download/v1.0.0/RemoteDesktop-1.0.0-portable.zip)**
   (hoặc vào [trang Releases](https://github.com/TrungAnh245/RemoteDesktop/releases/latest)).
3. **Giải nén** ra một thư mục cố định (ví dụ `C:\RemoteDesktop`). Không chạy thẳng
   trong thư mục ZIP tạm.
4. Chạy **`Remote Desktop.exe`**. Nên **chuột phải → Run as administrator** (xem mục
   quyền Admin bên dưới) để điều khiển được đầy đủ (VMware, UAC, màn khoá).

> SmartScreen có thể cảnh báo do app chưa mua chứng chỉ ký số trả phí: bấm
> **More info → Run anyway**. App đã được ký bằng chứng chỉ tự tạo để nhận diện.

**Khi mở, app TỰ chia sẻ ngay** (không cần bấm nút nào):

- **Máy bị điều khiển (Host):** thẻ Host hiện địa chỉ Tailscale `100.x.x.x` — đưa
  địa chỉ này cho máy kia.
- **Máy điều khiển (Viewer):** gõ địa chỉ `100.x.x.x` của host vào ô *Kết nối tới…*
  rồi bấm **Kết nối**. Địa chỉ đã gõ được lưu vào sổ địa chỉ cho lần sau.

**Tự cập nhật:** ở màn hình chọn vai có nút **"Kiểm tra cập nhật"**. Khi có bản mới
trên GitHub Releases, bấm **"Cập nhật ngay"** là app tự tải và khởi động lại — không
cần chép file thủ công nữa.

**Khởi động cùng Windows:** dùng nút **"Khởi động cùng Windows (quyền Admin)"** để
app tự chạy (thu gọn xuống khay) mỗi lần bật máy, luôn sẵn sàng cho máy kia kết nối.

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
- **Chat gõ nhanh** hai chiều (nút 💬 trên thanh công cụ).
- **Điều khiển app quyền cao** (VMware, Task Manager, hộp thoại UAC) và **xem được
  màn hình khoá** của host nhờ agent bơm ở mức **SYSTEM** (khi host chạy Admin).
- **Sổ địa chỉ** lưu lịch sử địa chỉ host đã kết nối.
- **Tự cập nhật** qua GitHub Releases ("Kiểm tra cập nhật" → "Cập nhật ngay").
- **Thu gọn xuống khay + khởi động cùng Windows** (tuỳ chọn, quyền Admin).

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

- App **tự chia sẻ ngay khi mở** (Host). Thẻ Host hiện địa chỉ Tailscale
  (`100.x.x.x`) — đưa cho máy kia.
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
- **Màn hình khoá (lock screen)** của host: khi host chạy **Administrator**, agent
  SYSTEM chụp và truyền được màn khoá (JPEG qua kênh `lock`) và vẫn gõ được
  PIN/mật khẩu để mở khoá. Màn **UAC** cũng điều khiển được ở chế độ này. Nếu host
  **không** chạy admin thì các màn này bị Windows chặn (hình đứng, chuột/phím không
  vào được).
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
