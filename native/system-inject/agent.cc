// inject-agent.exe — tiến trình bơm input chạy ở mức SYSTEM TRONG phiên desktop
// đang đăng nhập (được launcher.cc spawn qua CreateProcessAsUser với token của
// winlogon). Vì chạy SYSTEM-in-session, SendInput của nó chạm được cả cửa sổ bảo
// vệ cao như VMware Workstation / hộp thoại UAC — thứ mà tiến trình High (admin
// thường) không chạm tới.
//
// Giao tiếp: kết nối named pipe (client) do app (host) tạo; đọc các gói 24 byte và
// gọi SendInput. Không phụ thuộc Node/Electron — exe Win32 thuần.
//
// Gói (little-endian, 24 byte, khớp app):
//   u8  type    1=move 2=button 3=scroll 4=key
//   u8  flag    button: 0=left 1=right 2=middle; key: bit0=extended
//   u8  down    1=down 0=up
//   u8  _pad
//   i32 x, y    move: toạ độ pixel tuyệt đối trên virtual desktop
//   i32 dx, dy  scroll: số "nấc" (dy>0 = cuộn xuống, dx>0 = cuộn phải)
//   u16 code    key: mã VK Windows
//   u16 _pad2

#include <windows.h>
#include <cstdint>

#pragma pack(push, 1)
struct Packet {
  uint8_t  type;
  uint8_t  flag;
  uint8_t  down;
  uint8_t  _pad;
  int32_t  x, y;
  int32_t  dx, dy;
  uint16_t code;
  uint16_t _pad2;
};
#pragma pack(pop)

static void doMove(int32_t x, int32_t y) {
  int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
  int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
  int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
  int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
  if (vw < 2) vw = 2;
  if (vh < 2) vh = 2;
  // Chuẩn hoá về 0..65535 trên toàn virtual desktop (MOUSEEVENTF_VIRTUALDESK).
  LONG nx = (LONG)(((double)(x - vx) * 65535.0) / (double)(vw - 1) + 0.5);
  LONG ny = (LONG)(((double)(y - vy) * 65535.0) / (double)(vh - 1) + 0.5);
  if (nx < 0) nx = 0; if (nx > 65535) nx = 65535;
  if (ny < 0) ny = 0; if (ny > 65535) ny = 65535;
  INPUT in = {};
  in.type = INPUT_MOUSE;
  in.mi.dx = nx;
  in.mi.dy = ny;
  in.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
  SendInput(1, &in, sizeof(INPUT));
}

static void doButton(uint8_t flag, uint8_t down) {
  INPUT in = {};
  in.type = INPUT_MOUSE;
  switch (flag) {
    case 0: in.mi.dwFlags = down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP; break;
    case 1: in.mi.dwFlags = down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP; break;
    case 2: in.mi.dwFlags = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP; break;
    default: return;
  }
  SendInput(1, &in, sizeof(INPUT));
}

static void doScroll(int32_t dx, int32_t dy) {
  if (dy != 0) {
    INPUT in = {};
    in.type = INPUT_MOUSE;
    in.mi.dwFlags = MOUSEEVENTF_WHEEL;
    in.mi.mouseData = (DWORD)(-dy * WHEEL_DELTA); // dy>0 = cuộn xuống = delta âm
    SendInput(1, &in, sizeof(INPUT));
  }
  if (dx != 0) {
    INPUT in = {};
    in.type = INPUT_MOUSE;
    in.mi.dwFlags = MOUSEEVENTF_HWHEEL;
    in.mi.mouseData = (DWORD)(dx * WHEEL_DELTA);
    SendInput(1, &in, sizeof(INPUT));
  }
}

static void doKey(uint16_t vk, uint8_t extended, uint8_t down) {
  if (vk == 0) return;
  // Dùng scan code (KEYEVENTF_SCANCODE) để qua được "Enhanced Virtual Keyboard" của
  // VMware (vốn bỏ qua phím ảo không scancode).
  UINT scan = MapVirtualKey(vk, MAPVK_VK_TO_VSC);
  INPUT in = {};
  in.type = INPUT_KEYBOARD;
  in.ki.wVk = 0;
  in.ki.wScan = (WORD)scan;
  in.ki.dwFlags = KEYEVENTF_SCANCODE;
  if (extended) in.ki.dwFlags |= KEYEVENTF_EXTENDEDKEY;
  if (!down) in.ki.dwFlags |= KEYEVENTF_KEYUP;
  if (scan == 0) { // không có scancode -> fallback dùng VK
    in.ki.wVk = vk;
    in.ki.wScan = 0;
    in.ki.dwFlags = down ? 0 : KEYEVENTF_KEYUP;
  }
  SendInput(1, &in, sizeof(INPUT));
}

int main(int argc, char** argv) {
  // Ẩn cửa sổ console ngay: agent là console subsystem (CreateProcessWithTokenW
  // không nhận CREATE_NO_WINDOW), nên tự giấu để không nháy cửa sổ đen cho user.
  HWND con = GetConsoleWindow();
  if (con) ShowWindow(con, SW_HIDE);
  FreeConsole();

  // argv[1] = tên named pipe đầy đủ, vd \\.\pipe\remotedesktop-inject-xxx
  if (argc < 2 || !argv[1] || !*argv[1]) return 1;
  char pipeName[512];
  lstrcpynA(pipeName, argv[1], sizeof(pipeName));

  // Kết nối pipe (app là server). Thử lại tối đa ~10s.
  HANDLE pipe = INVALID_HANDLE_VALUE;
  for (int i = 0; i < 100; i++) {
    pipe = CreateFileA(pipeName, GENERIC_READ, 0, nullptr, OPEN_EXISTING, 0, nullptr);
    if (pipe != INVALID_HANDLE_VALUE) break;
    if (GetLastError() == ERROR_PIPE_BUSY) WaitNamedPipeA(pipeName, 1000);
    else Sleep(100);
  }
  if (pipe == INVALID_HANDLE_VALUE) return 2;

  // Đọc từng gói 24 byte và bơm. Thoát khi pipe đóng.
  Packet pkt;
  DWORD got = 0;
  BYTE buf[sizeof(Packet)];
  size_t have = 0;
  for (;;) {
    DWORD n = 0;
    if (!ReadFile(pipe, buf + have, (DWORD)(sizeof(Packet) - have), &n, nullptr) || n == 0) break;
    have += n;
    if (have < sizeof(Packet)) continue;
    have = 0;
    memcpy(&pkt, buf, sizeof(Packet));
    switch (pkt.type) {
      case 1: doMove(pkt.x, pkt.y); break;
      case 2: doButton(pkt.flag, pkt.down); break;
      case 3: doScroll(pkt.dx, pkt.dy); break;
      case 4: doKey(pkt.code, pkt.flag & 1, pkt.down); break;
      default: break;
    }
  }
  CloseHandle(pipe);
  (void)got;
  return 0;
}
