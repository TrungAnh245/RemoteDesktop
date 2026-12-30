# Bơm input mức SYSTEM (điều khiển VMware / UAC / cửa sổ bảo vệ cao)

## Ý định & vì sao
Host chạy quyền Admin (High integrity) vẫn KHÔNG điều khiển được VMware Workstation:
click/phím bơm bằng `SendInput` từ app elevated không tới được cả menu File/Edit của
VMware, dù Task Manager và app thường thì điều khiển tốt. Đã xác nhận: click vật lý tại
máy mở được menu VMware, click qua remote thì không ⇒ input tổng hợp từ tiến trình High
không chạm được cửa sổ VMware (VMware chạy ở mức bảo vệ trên High). Cùng lý do, màn UAC
và một số cửa sổ hệ thống cũng không điều khiển được. AnyDesk/UltraViewer làm được vì bơm
ở mức **SYSTEM trong phiên desktop đang đăng nhập**.

## Mục tiêu
- Điều khiển được VMware Workstation (cả chrome lẫn — nếu có VMware Tools — bên trong guest),
  hộp thoại UAC, và các cửa sổ quyền cao khác, qua remote.
- Không cần cài Windows service (host đã elevated → mượn token SYSTEM sẵn có trong phiên).
- An toàn khi thiếu: nếu không dựng được agent SYSTEM → tự quay về đường bơm hiện tại
  (utilityProcess + nut-js), app vẫn chạy, chỉ là không điều khiển được VMware.

## Non-goals / anti-goals
- KHÔNG cài service nền thường trú (tránh thành phần SYSTEM thường trực nguy hiểm).
- KHÔNG bơm được màn hình Secure Desktop thực sự tách biệt nếu Windows chặn (vd một số UAC
  cấu hình "secure desktop" có thể vẫn hạn chế) — cố gắng tối đa, không hứa 100%.
- KHÔNG đổi mô hình bảo mật "không mật khẩu" của app (vẫn chỉ dùng giữa máy của chính user
  qua Tailscale).

## Ràng buộc
- Chỉ Windows. Host phải chạy Admin (đã có phát hiện + nút relaunch admin).
- Cần Visual Studio Build Tools (đã cài) để biên dịch addon + agent C++.
- Phải đóng gói kèm `inject-agent.exe` + `.node` vào bản build (asar unpack cho binary).

## Cách tiếp cận (đã chọn)
Kỹ thuật kiểu PsExec `-s -i`, nhưng tự chứa trong app elevated (không service):

1. **Addon native `system-inject`** (`native/system-inject/`), nạp ở main process (elevated):
   - `launchAgent(agentExePath, pipeName) -> { ok, pid, error }`:
     - Bật `SeDebugPrivilege`.
     - Lấy `WTSGetActiveConsoleSessionId()`; tìm `winlogon.exe` thuộc session đó
       (chạy SYSTEM, trong phiên desktop tương tác).
     - `OpenProcess` → `OpenProcessToken` → `DuplicateTokenEx` (primary) → set session id.
     - `CreateProcessAsUser(dupToken, agentExePath, "pipeName", desktop="winsta0\\default")`
       → agent chạy **SYSTEM trong phiên tương tác** → SendInput chạm được VMware.
   - `isAvailable()` / cleanup nếu cần.

2. **Agent `inject-agent.exe`** (`native/system-inject/agent/agent.cc`, exe độc lập, không phụ
   thuộc Node/Electron):
   - Tham số dòng lệnh: tên named pipe.
   - **Kết nối** named pipe (client) tới server do app tạo.
   - Vòng lặp: đọc gói sự kiện (struct nhị phân cố định) → `SendInput`:
     - mouse move tuyệt đối (`MOUSEEVENTF_ABSOLUTE | MOVE | VIRTUALDESK`, toạ độ chuẩn hoá
       0..65535 theo virtual desktop), nút trái/phải/giữa down/up, scroll (wheel/hwheel).
     - key down/up bằng **scan code** (`KEYEVENTF_SCANCODE`) để qua được Enhanced Keyboard
       của VMware; kèm `KEYEVENTF_EXTENDEDKEY` cho phím mở rộng.
   - Thoát sạch khi pipe đóng.

3. **App (host main, elevated)**:
   - Khi bắt đầu chia sẻ & elevated: tạo **named pipe server** tên ngẫu nhiên; gọi
     `launchAgent(agentExe, pipeName)`; chờ agent kết nối.
   - Định tuyến sự kiện điều khiển: nếu agent sẵn sàng → ghi gói nhị phân vào pipe cho agent
     (bơm SYSTEM). Nếu không → giữ đường cũ (utilityProcess nut-js). Renderer vẫn gửi qua
     MessagePort tới tiến trình bơm; tiến trình bơm (hoặc main) chuyển tiếp sang pipe agent.
   - Toạ độ: tái dùng `shared/coords` + `shared/display-map` để ra pixel virtual-desktop, rồi
     agent chuẩn hoá sang 0..65535.

### Vì sao không PsExec/bundled tool
Tránh phụ thuộc/đăng ký nhị phân bên thứ ba (EULA, AV cờ). Tự làm addon gọn, kiểm soát được.

### Vì sao không Windows service
Host đã elevated nên có thể mượn token SYSTEM của `winlogon.exe` ngay — không cần service
thường trú (vừa đỡ phức tạp cài/gỡ, vừa không để lại thành phần SYSTEM nguy hiểm chạy nền).

## Rủi ro / mở
- `CreateProcessAsUser` + token dup là code nhạy cảm; phải chạy đúng desktop `winsta0\default`
  nếu không agent không thấy desktop để SendInput.
- Scan code mapping cần bảng VK→scancode (`MapVirtualKey`) trong agent.
- Không test được SYSTEM-injection ở đây (không có VMware trên máy build) → cần user test trên
  ka24; phải log rõ ở mỗi bước (agent launched pid, pipe connected, mỗi loại input).
- Đóng gói: `inject-agent.exe` và `system-inject.node` phải nằm ngoài asar (unpacked) để chạy.

## Để builder quyết
- Định dạng gói pipe (đề xuất: struct cố định 24 byte: u8 type, u8 button/flags, i32 x, i32 y,
  i32 dx, i32 dy, u16 keycode/scancode).
- Có cho agent tự thoát khi mất pipe N giây không.
