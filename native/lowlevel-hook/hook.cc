// Low-level keyboard + mouse hook addon (Windows) với khả năng suppress.
//  - Viewer: setSuppressKeys(true) khi "engaged" -> nuốt phím cục bộ, chuyển vk lên JS.
//  - Host:   setLockInput(true) -> nuốt input VẬT LÝ (không mang cờ injected),
//            cho input do SendInput (nut-js) đi qua.
// Quyết định nuốt là ĐỒNG BỘ trong native, đọc từ atomic đã cache (không chờ JS).
#include <napi.h>
#include <windows.h>
#include <atomic>
#include <thread>

namespace {

std::atomic<bool> g_suppressKeys{false};
std::atomic<bool> g_lockInput{false};

HHOOK g_kbHook = nullptr;
HHOOK g_msHook = nullptr;
std::atomic<DWORD> g_threadId{0};
std::thread g_thread;
Napi::ThreadSafeFunction g_tsfn;
std::atomic<bool> g_tsfnValid{false};

struct KeyEvent {
  int down;       // 1 = down, 0 = up
  DWORD vk;
  int injected;   // 1/0
};

LRESULT CALLBACK KeyboardProc(int nCode, WPARAM wParam, LPARAM lParam) {
  if (nCode == HC_ACTION) {
    auto* p = reinterpret_cast<KBDLLHOOKSTRUCT*>(lParam);
    bool injected = (p->flags & LLKHF_INJECTED) != 0;

    // Host khoá input: nuốt phím vật lý, cho injected qua.
    if (g_lockInput.load() && !injected) {
      return 1;
    }

    // Viewer engaged: chuyển phím lên JS rồi nuốt cục bộ.
    if (g_suppressKeys.load()) {
      bool down = (wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN);
      bool up = (wParam == WM_KEYUP || wParam == WM_SYSKEYUP);
      if ((down || up) && g_tsfnValid.load()) {
        auto* ev = new KeyEvent{ down ? 1 : 0, p->vkCode, injected ? 1 : 0 };
        auto cb = [](Napi::Env env, Napi::Function jsCb, KeyEvent* data) {
          Napi::Object o = Napi::Object::New(env);
          o.Set("device", Napi::String::New(env, "kb"));
          o.Set("action", Napi::String::New(env, data->down ? "down" : "up"));
          o.Set("vk", Napi::Number::New(env, (double)data->vk));
          o.Set("injected", Napi::Boolean::New(env, data->injected != 0));
          delete data;
          jsCb.Call({ o });
        };
        if (g_tsfn.NonBlockingCall(ev, cb) != napi_ok) delete ev; // tránh rò nếu hàng đợi đầy/đóng
      }
      return 1;
    }
  }
  return CallNextHookEx(nullptr, nCode, wParam, lParam);
}

LRESULT CALLBACK MouseProc(int nCode, WPARAM wParam, LPARAM lParam) {
  if (nCode == HC_ACTION) {
    auto* p = reinterpret_cast<MSLLHOOKSTRUCT*>(lParam);
    bool injected = (p->flags & LLMHF_INJECTED) != 0;
    // Chỉ dùng cho host lock: nuốt chuột vật lý, cho injected qua.
    if (g_lockInput.load() && !injected) {
      return 1;
    }
  }
  return CallNextHookEx(nullptr, nCode, wParam, lParam);
}

void HookThread() {
  MSG msg;
  // Ép tạo hàng đợi message TRƯỚC khi báo sẵn sàng, để PostThreadMessage(WM_QUIT)
  // từ Stop() không bị mất khi thread vừa khởi động.
  PeekMessage(&msg, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
  g_threadId.store(GetCurrentThreadId());

  HINSTANCE hinst = GetModuleHandle(nullptr);
  g_kbHook = SetWindowsHookEx(WH_KEYBOARD_LL, KeyboardProc, hinst, 0);
  g_msHook = SetWindowsHookEx(WH_MOUSE_LL, MouseProc, hinst, 0);

  while (GetMessage(&msg, nullptr, 0, 0) > 0) {
    // Vòng lặp message giữ cho hook sống; thoát khi nhận WM_QUIT.
  }

  if (g_kbHook) { UnhookWindowsHookEx(g_kbHook); g_kbHook = nullptr; }
  if (g_msHook) { UnhookWindowsHookEx(g_msHook); g_msHook = nullptr; }
}

Napi::Value Start(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (g_thread.joinable()) return env.Undefined(); // đã chạy
  Napi::Function cb = info[0].As<Napi::Function>();
  g_tsfn = Napi::ThreadSafeFunction::New(env, cb, "lowlevel-hook", 0, 1);
  g_tsfnValid.store(true);
  g_thread = std::thread(HookThread);
  // Chờ thread tạo hàng đợi + set id (nhường CPU vài vòng).
  while (g_threadId.load() == 0) { Sleep(1); }
  return env.Undefined();
}

Napi::Value Stop(const Napi::CallbackInfo& info) {
  DWORD tid = g_threadId.load();
  // Hàng đợi có thể chưa sẵn ngay sau khi thread khởi động -> thử lại có giới hạn.
  for (int i = 0; tid != 0 && i < 1000; i++) {
    if (PostThreadMessage(tid, WM_QUIT, 0, 0)) break;
    Sleep(1);
  }
  if (g_thread.joinable()) g_thread.join();
  g_threadId.store(0);
  if (g_tsfnValid.exchange(false)) {
    g_tsfn.Release();
  }
  return info.Env().Undefined();
}

Napi::Value SetSuppressKeys(const Napi::CallbackInfo& info) {
  g_suppressKeys.store(info[0].ToBoolean().Value());
  return info.Env().Undefined();
}

Napi::Value SetLockInput(const Napi::CallbackInfo& info) {
  g_lockInput.store(info[0].ToBoolean().Value());
  return info.Env().Undefined();
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  exports.Set("start", Napi::Function::New(env, Start));
  exports.Set("stop", Napi::Function::New(env, Stop));
  exports.Set("setSuppressKeys", Napi::Function::New(env, SetSuppressKeys));
  exports.Set("setLockInput", Napi::Function::New(env, SetLockInput));
  return exports;
}

}  // namespace

NODE_API_MODULE(lowlevel_hook, Init)
