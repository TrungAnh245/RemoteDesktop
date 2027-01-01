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
#include <objidl.h>
#include <gdiplus.h>
#pragma comment(lib, "gdiplus.lib")

// --- JPEG qua GDI+: mã hoá HBITMAP -> byte JPEG trong bộ nhớ (không ghi đĩa). ---
static int jpegClsid(CLSID* pClsid) {
  UINT num = 0, size = 0;
  Gdiplus::GetImageEncodersSize(&num, &size);
  if (size == 0) return -1;
  auto* info = (Gdiplus::ImageCodecInfo*)malloc(size);
  if (!info) return -1;
  Gdiplus::GetImageEncoders(num, size, info);
  int found = -1;
  for (UINT j = 0; j < num; j++) {
    if (wcscmp(info[j].MimeType, L"image/jpeg") == 0) { *pClsid = info[j].Clsid; found = (int)j; break; }
  }
  free(info);
  return found;
}

// Mã hoá JPEG chất lượng `quality` (0..100). Trả buffer malloc qua *outBuf (gọi
// free). False nếu lỗi.
//
// LẤY PIXEL QUA GetDIBits, KHÔNG bọc DDB trực tiếp: `Gdiplus::Bitmap(hbmp,...)` với
// bitmap device-dependent (CreateCompatibleBitmap) hay cho ra ẢNH ĐEN vì GDI+ không
// đọc tin cậy được bit của DDB nếu thiếu DC gốc. GetDIBits ép ra buffer 32-bit top-
// down rồi dựng Bitmap từ raw -> xác định, không đen. `hbmp` PHẢI đã bỏ chọn khỏi
// mọi DC trước khi gọi (GetDIBits yêu cầu vậy); `dc` là DC tương thích bất kỳ.
static bool encodeJpeg(HDC dc, HBITMAP hbmp, int w, int h, LONG quality, BYTE** outBuf, DWORD* outLen) {
  CLSID clsid;
  if (jpegClsid(&clsid) < 0) return false;
  BITMAPINFO bi = {};
  bi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bi.bmiHeader.biWidth = w;
  bi.bmiHeader.biHeight = -h;            // âm = top-down (hợp hướng GDI+)
  bi.bmiHeader.biPlanes = 1;
  bi.bmiHeader.biBitCount = 32;
  bi.bmiHeader.biCompression = BI_RGB;
  int stride = w * 4;
  BYTE* pix = (BYTE*)malloc((size_t)stride * h);
  if (!pix) return false;
  if (!GetDIBits(dc, hbmp, 0, h, pix, &bi, DIB_RGB_COLORS)) { free(pix); return false; }
  Gdiplus::Bitmap bmp(w, h, stride, PixelFormat32bppRGB, pix);
  if (bmp.GetLastStatus() != Gdiplus::Ok) { free(pix); return false; }
  Gdiplus::EncoderParameters ep;
  ep.Count = 1;
  ep.Parameter[0].Guid = Gdiplus::EncoderQuality;
  ep.Parameter[0].Type = Gdiplus::EncoderParameterValueTypeLong;
  ep.Parameter[0].NumberOfValues = 1;
  ULONG q = (ULONG)quality;
  ep.Parameter[0].Value = &q;
  IStream* stream = nullptr;
  if (CreateStreamOnHGlobal(nullptr, TRUE, &stream) != S_OK) { free(pix); return false; }
  bool ok = false;
  if (bmp.Save(stream, &clsid, &ep) == Gdiplus::Ok) {
    STATSTG st;
    if (stream->Stat(&st, STATFLAG_NONAME) == S_OK) {
      DWORD len = (DWORD)st.cbSize.QuadPart;
      BYTE* buf = (BYTE*)malloc(len ? len : 1);
      if (buf) {
        LARGE_INTEGER li; li.QuadPart = 0;
        stream->Seek(li, STREAM_SEEK_SET, nullptr);
        ULONG rd = 0;
        if (stream->Read(buf, len, &rd) == S_OK && rd == len) { *outBuf = buf; *outLen = len; ok = true; }
        else free(buf);
      }
    }
  }
  stream->Release();
  free(pix); // giữ pix sống qua bmp.Save ở trên; giải phóng sau cùng
  return ok;
}

static void logLine(const char* fmt, ...); // định nghĩa bên dưới; khai báo trước để dùng sớm

// Pipe RIÊNG để luồng chụp GỬI khung về host. PHẢI tách khỏi pipe đọc input:
// handle mở đồng bộ (không OVERLAPPED) serialize I/O theo handle, nên main thread
// kẹt trong ReadFile(input) sẽ CHẶN WriteFile(khung) nếu dùng chung handle. Hai
// pipe, mỗi hướng một handle -> đọc và ghi chạy song song, không chặn nhau.
static HANDLE g_pipe = INVALID_HANDLE_VALUE;
static char g_framesPipeName[600] = "";   // tên pipe khung (main đặt trước khi chạy luồng chụp)
static void pipeWrite(const BYTE* p, DWORD n) {
  if (g_pipe == INVALID_HANDLE_VALUE) return;
  DWORD wr = 0;
  if (!WriteFile(g_pipe, p, n, &wr, nullptr)) {
    // Host đóng pipe khung -> ngưng gửi để không kẹt/đổ lỗi liên tục.
    g_pipe = INVALID_HANDLE_VALUE;
  }
}
// Luồng chụp tự kết nối pipe khung (app là server). Thử lại tới khi server sẵn sàng.
static void connectFramesPipe() {
  if (!g_framesPipeName[0]) return;
  for (int i = 0; i < 200; i++) {
    HANDLE h = CreateFileA(g_framesPipeName, GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, 0, nullptr);
    if (h != INVALID_HANDLE_VALUE) { g_pipe = h; logLine("frames pipe đã nối: %s", g_framesPipeName); return; }
    if (GetLastError() == ERROR_PIPE_BUSY) WaitNamedPipeA(g_framesPipeName, 1000);
    else Sleep(100);
  }
  logLine("KHÔNG nối được frames pipe: %s (err=%lu)", g_framesPipeName, GetLastError());
}
static void sendFrame(const BYTE* jpeg, DWORD len) {
  BYTE hdr[5]; hdr[0] = 0xF1; *(DWORD*)(hdr + 1) = len;
  pipeWrite(hdr, 5);
  pipeWrite(jpeg, len);
}
static void sendStatus(bool locked) {
  BYTE b[2] = { 0xF2, (BYTE)(locked ? 1 : 0) };
  pipeWrite(b, 2);
}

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

// Luồng chụp: bám input desktop; KHI KHOÁ (Winlogon) thì BitBlt -> JPEG -> gửi
// khung về host ~10fps để viewer hiển thị; khi mở khoá thì ngưng (WebRTC lo hình
// thường). Gửi trạng thái khoá/mở mỗi lần đổi để viewer bật/tắt lớp phủ.
static DWORD WINAPI captureThread(LPVOID) {
  logLine("capture thread START");
  connectFramesPipe(); // nối pipe khung riêng (không đụng pipe đọc input)
  int frameNo = 0;
  HDESK capDesk = nullptr;
  int prevSecure = -1; // -1 = chưa biết, 0 = mở, 1 = khoá (để gửi status khi đổi)
  for (;;) {
    HDESK in = OpenInputDesktop(0, FALSE, GENERIC_ALL);
    if (in) {
      if (SetThreadDesktop(in)) { if (capDesk) CloseDesktop(capDesk); capDesk = in; }
      else CloseDesktop(in);
    }
    char curA[128] = "?";
    HDESK cur = GetThreadDesktop(GetCurrentThreadId());
    if (cur) {
      wchar_t cname[128] = L""; DWORD cn = 0;
      GetUserObjectInformationW(cur, UOI_NAME, cname, sizeof(cname), &cn);
      WideCharToMultiByte(CP_ACP, 0, cname, -1, curA, sizeof(curA), nullptr, nullptr);
    }
    bool secure = (lstrcmpiA(curA, "Winlogon") == 0);

    if ((int)secure != prevSecure) {
      sendStatus(secure);
      logLine("capture: trạng thái khoá=%d (desktop=%s)", (int)secure, curA);
      prevSecure = (int)secure;
    }

    if (secure) {
      if (g_pipe == INVALID_HANDLE_VALUE) connectFramesPipe(); // host nối lại -> nối lại pipe khung
      int w = GetSystemMetrics(SM_CXSCREEN);
      int h = GetSystemMetrics(SM_CYSCREEN);
      if (w > 1 && h > 1) {
        HDC screen = GetDC(nullptr);
        if (screen) {
          HDC mem = CreateCompatibleDC(screen);
          HBITMAP bmp = CreateCompatibleBitmap(screen, w, h);
          HGDIOBJ old = SelectObject(mem, bmp);
          BOOL blit = BitBlt(mem, 0, 0, w, h, screen, 0, 0, SRCCOPY | CAPTUREBLT);
          SelectObject(mem, old); // PHẢI bỏ chọn trước GetDIBits trong encodeJpeg
          if (blit) {
            BYTE* jpeg = nullptr; DWORD jlen = 0;
            if (encodeJpeg(screen, bmp, w, h, 55, &jpeg, &jlen)) {
              sendFrame(jpeg, jlen);
              if ((frameNo++ % 20) == 0) logLine("frame #%d gửi: %dx%d jpeg=%lu byte (pipe=%s)", frameNo, w, h, jlen, g_pipe != INVALID_HANDLE_VALUE ? "ok" : "ĐÓNG");
              free(jpeg);
            } else {
              logLine("encodeJpeg LỖI (w=%d h=%d) — không gửi khung", w, h);
            }
          } else {
            logLine("BitBlt LỖI (err=%lu)", GetLastError());
          }
          DeleteObject(bmp);
          DeleteDC(mem);
          ReleaseDC(nullptr, screen);
        }
      }
      Sleep(100); // ~10fps khi khoá
    } else {
      Sleep(400); // mở khoá: chỉ theo dõi desktop, không chụp
    }
  }
}

int main(int argc, char** argv) {
  // Ẩn cửa sổ console ngay: agent là console subsystem (CreateProcessWithTokenW
  // không nhận CREATE_NO_WINDOW), nên tự giấu để không nháy cửa sổ đen cho user.
  HWND con = GetConsoleWindow();
  if (con) ShowWindow(con, SW_HIDE);
  FreeConsole();

  // GDI+ cho mã hoá JPEG khung màn khoá.
  ULONG_PTR gdipToken = 0;
  Gdiplus::GdiplusStartupInput gsi;
  Gdiplus::GdiplusStartup(&gdipToken, &gsi, nullptr);

  // argv[1] = tên named pipe input, vd \\.\pipe\remotedesktop-inject-xxx
  // Pipe khung = tên đó + "-frames" (host tạo cả hai server trước khi spawn agent).
  char pipeName[512] = "";
  if (argc >= 2 && argv[1] && *argv[1]) {
    lstrcpynA(pipeName, argv[1], sizeof(pipeName));
    wsprintfA(g_framesPipeName, "%s-frames", pipeName); // luồng chụp sẽ tự nối
  }

  // Luồng chụp: bám desktop, khi khoá thì gửi JPEG về host qua PIPE KHUNG RIÊNG.
  // Phải khởi động SAU khi đặt g_framesPipeName để nó nối đúng pipe.
  CreateThread(nullptr, 0, captureThread, nullptr, 0, nullptr);

  if (!pipeName[0]) {
    // Không có pipe: vẫn giữ tiến trình sống để luồng chụp hoạt động (test spike).
    for (;;) Sleep(60000);
  }

  // Kết nối pipe input (app là server). CHỈ ĐỌC gói input; khung đi pipe riêng.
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
