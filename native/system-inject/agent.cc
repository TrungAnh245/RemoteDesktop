// inject-agent.exe — tiến trình bơm input chạy ở mức SYSTEM TRONG phiên desktop
// đang đăng nhập (được launcher.cc spawn qua CreateProcessAsUser với token của
// winlogon). Vì chạy SYSTEM-in-session, SendInput của nó chạm được cả cửa sổ bảo
// vệ cao như VMware Workstation / hộp thoại UAC — thứ mà tiến trình High (admin
// thường) không chạm tới.
//
// SPIKE (2026-12-31): kiểm chứng điều khiển MÀN HÌNH KHOÁ (secure desktop):
//   - Bơm BÁM input desktop: trước mỗi SendInput, SetThreadDesktop(OpenInputDesktop())
//     để thread theo đúng desktop đang hiển thị (kể cả Winlogon = lock/UAC).
//   - Chụp thử: luồng riêng BitBlt input desktop ra C:\Windows\Temp\rd-agent-capture.bmp
//     mỗi giây, để xác nhận SYSTEM có chụp được lock screen (Electron thì không).
// Nếu spike đạt -> xây đường truyền JPEG qua pipe + chuyển track (xem design doc).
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
#include <cstdarg>

// --- Log chẩn đoán spike: ghi C:\Windows\Temp\rd-agent-log.txt (dùng wvsprintf,
// không cần CRT printf). Mỗi dòng có giờ để lần theo lúc khoá/mở. ---
static void logLine(const char* fmt, ...) {
  char buf[600];
  SYSTEMTIME st; GetLocalTime(&st);
  int p = wsprintfA(buf, "%02d:%02d:%02d ", st.wHour, st.wMinute, st.wSecond);
  va_list ap; va_start(ap, fmt);
  wvsprintfA(buf + p, fmt, ap);
  va_end(ap);
  int len = lstrlenA(buf);
  buf[len++] = '\r'; buf[len++] = '\n';
  HANDLE f = CreateFileA("C:\\Windows\\Temp\\rd-agent-log.txt", FILE_APPEND_DATA,
                         FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_ALWAYS,
                         FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f != INVALID_HANDLE_VALUE) {
    SetFilePointer(f, 0, nullptr, FILE_END);
    DWORD wr = 0; WriteFile(f, buf, len, &wr, nullptr);
    CloseHandle(f);
  }
}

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

// --- Bám input desktop: để thread chạm được desktop đang hiển thị (kể cả secure) ---
// Mỗi thread giữ slot HDESK riêng (SetThreadDesktop tác dụng theo-thread). Chỉ đổi
// khi tên desktop thay đổi (Default <-> Winlogon) để tránh gọi tốn kém mỗi lần.
static void followDesktop(HDESK* slot) {
  HDESK in = OpenInputDesktop(0, FALSE, GENERIC_ALL);
  if (!in) return;
  if (*slot) {
    wchar_t a[256] = L"", b[256] = L""; DWORD n = 0;
    GetUserObjectInformationW(in, UOI_NAME, a, sizeof(a), &n);
    GetUserObjectInformationW(*slot, UOI_NAME, b, sizeof(b), &n);
    if (lstrcmpiW(a, b) == 0) { CloseDesktop(in); return; } // không đổi
  }
  if (SetThreadDesktop(in)) {
    if (*slot) CloseDesktop(*slot);
    *slot = in;
  } else {
    CloseDesktop(in);
  }
}

static HDESK g_injDesk = nullptr; // desktop hiện tại của thread bơm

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

// --- SPIKE: chụp màn hình chính (primary) ra file BMP để kiểm chứng ---
static void writeBMP(const wchar_t* path, HBITMAP bmp, HDC mem, int w, int h) {
  BITMAPINFOHEADER bi = {};
  bi.biSize = sizeof(BITMAPINFOHEADER);
  bi.biWidth = w; bi.biHeight = h; bi.biPlanes = 1;
  bi.biBitCount = 24; bi.biCompression = BI_RGB;
  int stride = ((w * 3 + 3) & ~3);
  int imgSize = stride * h;
  BYTE* pix = new BYTE[imgSize];
  if (!GetDIBits(mem, bmp, 0, h, pix, (BITMAPINFO*)&bi, DIB_RGB_COLORS)) { delete[] pix; return; }
  BITMAPFILEHEADER fh = {};
  fh.bfType = 0x4D42; // 'BM'
  fh.bfOffBits = sizeof(BITMAPFILEHEADER) + sizeof(BITMAPINFOHEADER);
  fh.bfSize = fh.bfOffBits + imgSize;
  // Ghi ra file tạm rồi đổi tên (tránh đọc trúng file đang ghi dở).
  wchar_t tmp[600]; wsprintfW(tmp, L"%s.tmp", path);
  HANDLE f = CreateFileW(tmp, GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f != INVALID_HANDLE_VALUE) {
    DWORD wr = 0;
    WriteFile(f, &fh, sizeof(fh), &wr, nullptr);
    WriteFile(f, &bi, sizeof(bi), &wr, nullptr);
    WriteFile(f, pix, imgSize, &wr, nullptr);
    CloseHandle(f);
    MoveFileExW(tmp, path, MOVEFILE_REPLACE_EXISTING);
  }
  delete[] pix;
}

static DWORD WINAPI captureThread(LPVOID) {
  logLine("capture thread START");
  HDESK capDesk = nullptr;
  int tick = 0;
  for (;;) {
    tick++;
    // Bám input desktop (desktop đang nhận input — kể cả Winlogon khi khoá/UAC),
    // ghi lại mọi lỗi để chẩn đoán.
    HDESK in = OpenInputDesktop(0, FALSE, GENERIC_ALL);
    DWORD oiErr = in ? 0 : GetLastError();
    char nameA[128] = "NULL";
    BOOL setOk = FALSE; DWORD setErr = 0;
    if (in) {
      wchar_t name[128] = L""; DWORD n = 0;
      GetUserObjectInformationW(in, UOI_NAME, name, sizeof(name), &n);
      WideCharToMultiByte(CP_ACP, 0, name, -1, nameA, sizeof(nameA), nullptr, nullptr);
      setOk = SetThreadDesktop(in);
      setErr = setOk ? 0 : GetLastError();
      if (setOk) { if (capDesk) CloseDesktop(capDesk); capDesk = in; }
      else CloseDesktop(in);
    }
    // Tên desktop THỰC của thread sau khi (cố) đổi.
    char curA[128] = "?";
    HDESK cur = GetThreadDesktop(GetCurrentThreadId());
    if (cur) {
      wchar_t cname[128] = L""; DWORD cn = 0;
      GetUserObjectInformationW(cur, UOI_NAME, cname, sizeof(cname), &cn);
      WideCharToMultiByte(CP_ACP, 0, cname, -1, curA, sizeof(curA), nullptr, nullptr);
    }
    bool secure = (lstrcmpiA(curA, "Winlogon") == 0);
    const wchar_t* out = secure ? L"C:\\Windows\\Temp\\rd-agent-LOCKSCREEN.bmp"
                                : L"C:\\Windows\\Temp\\rd-agent-capture.bmp";
    int w = GetSystemMetrics(SM_CXSCREEN);
    int h = GetSystemMetrics(SM_CYSCREEN);
    bool wrote = false;
    if (w > 1 && h > 1) {
      HDC screen = GetDC(nullptr);
      if (screen) {
        HDC mem = CreateCompatibleDC(screen);
        HBITMAP bmp = CreateCompatibleBitmap(screen, w, h);
        HGDIOBJ old = SelectObject(mem, bmp);
        if (BitBlt(mem, 0, 0, w, h, screen, 0, 0, SRCCOPY | CAPTUREBLT)) { writeBMP(out, bmp, mem, w, h); wrote = true; }
        SelectObject(mem, old);
        DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(nullptr, screen);
      }
    }
    // Log mỗi ~3s cho gọn, và LUÔN log khi thấy Winlogon (lúc khoá).
    if (secure || tick % 3 == 1) {
      logLine("tick=%d inputDesk=%s(oiErr=%d) setDesk=%s(err=%d) threadDesk=%s wrote=%s->%s",
              tick, nameA, oiErr, (setOk ? "ok" : "FAIL"), setErr, curA,
              (wrote ? "yes" : "no"), (secure ? "LOCKSCREEN" : "capture"));
    }
    Sleep(1000);
  }
}

int main(int argc, char** argv) {
  // Ẩn cửa sổ console ngay: agent là console subsystem (CreateProcessWithTokenW
  // không nhận CREATE_NO_WINDOW), nên tự giấu để không nháy cửa sổ đen cho user.
  HWND con = GetConsoleWindow();
  if (con) ShowWindow(con, SW_HIDE);
  FreeConsole();

  // SPIKE: luồng chụp chạy độc lập với pipe (xác nhận chụp được dù pipe thế nào).
  CreateThread(nullptr, 0, captureThread, nullptr, 0, nullptr);

  // argv[1] = tên named pipe đầy đủ, vd \\.\pipe\remotedesktop-inject-xxx
  if (argc < 2 || !argv[1] || !*argv[1]) {
    // Không có pipe: vẫn giữ tiến trình sống để luồng chụp hoạt động (test spike).
    for (;;) Sleep(60000);
  }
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
  BYTE buf[sizeof(Packet)];
  size_t have = 0;
  for (;;) {
    DWORD n = 0;
    if (!ReadFile(pipe, buf + have, (DWORD)(sizeof(Packet) - have), &n, nullptr) || n == 0) break;
    have += n;
    if (have < sizeof(Packet)) continue;
    have = 0;
    memcpy(&pkt, buf, sizeof(Packet));
    followDesktop(&g_injDesk); // bám input desktop trước khi bơm (tới được màn khoá)
    switch (pkt.type) {
      case 1: doMove(pkt.x, pkt.y); break;
      case 2: doButton(pkt.flag, pkt.down); break;
      case 3: doScroll(pkt.dx, pkt.dy); break;
      case 4: doKey(pkt.code, pkt.flag & 1, pkt.down); break;
      default: break;
    }
  }
  CloseHandle(pipe);
  return 0;
}
