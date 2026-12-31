// system_inject addon — nạp ở main process (đang chạy Admin/High). Hàm launchAgent
// spawn inject-agent.exe ở mức SYSTEM TRONG phiên desktop đang đăng nhập, bằng cách
// mượn token của winlogon.exe (SYSTEM, thuộc phiên tương tác) — kỹ thuật kiểu PsExec
// -s -i, nhưng tự chứa, không cần cài service.
//
// Yêu cầu: tiến trình gọi phải elevated (Admin) để có SeDebugPrivilege mở được
// winlogon. launchAgent(agentExePath, pipeName) -> { ok, pid, error }.

#include <napi.h>
#include <windows.h>
#include <wtsapi32.h>
#include <tlhelp32.h>
#include <userenv.h>
#include <string>

namespace {

bool EnableDebugPrivilege() {
  HANDLE tok;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &tok)) return false;
  LUID luid;
  bool ok = false;
  if (LookupPrivilegeValue(nullptr, SE_DEBUG_NAME, &luid)) {
    TOKEN_PRIVILEGES tp = {};
    tp.PrivilegeCount = 1;
    tp.Privileges[0].Luid = luid;
    tp.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
    ok = AdjustTokenPrivileges(tok, FALSE, &tp, sizeof(tp), nullptr, nullptr) && GetLastError() == ERROR_SUCCESS;
  }
  CloseHandle(tok);
  return ok;
}

DWORD FindWinlogonPidInSession(DWORD session) {
  DWORD pid = 0;
  HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snap == INVALID_HANDLE_VALUE) return 0;
  PROCESSENTRY32W pe = {};
  pe.dwSize = sizeof(pe);
  if (Process32FirstW(snap, &pe)) {
    do {
      if (lstrcmpiW(pe.szExeFile, L"winlogon.exe") == 0) {
        DWORD s = 0;
        if (ProcessIdToSessionId(pe.th32ProcessID, &s) && s == session) {
          pid = pe.th32ProcessID;
          break;
        }
      }
    } while (Process32NextW(snap, &pe));
  }
  CloseHandle(snap);
  return pid;
}

// Trả về chuỗi lỗi rỗng nếu thành công; nếu lỗi trả mô tả + GetLastError.
std::string LaunchAgent(const std::wstring& agentPath, const std::wstring& pipeName, DWORD* outPid) {
  *outPid = 0;
  if (!EnableDebugPrivilege()) return "không bật được SeDebugPrivilege (chưa chạy Admin?)";

  DWORD session = WTSGetActiveConsoleSessionId();
  if (session == 0xFFFFFFFF) return "không lấy được active console session";

  DWORD pid = FindWinlogonPidInSession(session);
  if (pid == 0) return "không tìm thấy winlogon.exe trong phiên tương tác";

  HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!hProc) hProc = OpenProcess(PROCESS_QUERY_INFORMATION, FALSE, pid);
  if (!hProc) return "OpenProcess(winlogon) lỗi " + std::to_string(GetLastError());

  // Chỉ xin TOKEN_DUPLICATE: DACL token của winlogon KHÔNG cấp đủ nếu xin cả chùm
  // (TOKEN_ASSIGN_PRIMARY/ADJUST…) -> OpenProcessToken trả ACCESS_DENIED (lỗi 5) do
  // all-or-nothing. TOKEN_DUPLICATE là quyền tối thiểu admin+SeDebug thường có.
  HANDLE hTok = nullptr;
  BOOL ok = OpenProcessToken(hProc, TOKEN_DUPLICATE, &hTok);
  CloseHandle(hProc);
  if (!ok) return "OpenProcessToken(winlogon) lỗi " + std::to_string(GetLastError());

  // Token mới xin MAXIMUM_ALLOWED: hệ thống cấp những quyền mà bên gọi đủ điều kiện,
  // thay vì fail khi một quyền cụ thể không cấp được.
  HANDLE hDup = nullptr;
  ok = DuplicateTokenEx(hTok, MAXIMUM_ALLOWED, nullptr, SecurityImpersonation, TokenPrimary, &hDup);
  CloseHandle(hTok);
  if (!ok) return "DuplicateTokenEx lỗi " + std::to_string(GetLastError());

  // Gán đúng session tương tác (đề phòng).
  SetTokenInformation(hDup, TokenSessionId, &session, sizeof(session));

  LPVOID env = nullptr;
  CreateEnvironmentBlock(&env, hDup, FALSE);

  STARTUPINFOW si = {};
  si.cb = sizeof(si);
  wchar_t desktop[] = L"winsta0\\default";
  si.lpDesktop = desktop;

  // Command line: "agent" "pipe"  (phải là buffer ghi được).
  std::wstring cmd = L"\"" + agentPath + L"\" \"" + pipeName + L"\"";

  // Ưu tiên CreateProcessWithTokenW: chỉ đòi SeImpersonatePrivilege (admin CÓ sẵn).
  // CreateProcessAsUserW đòi SeAssignPrimaryTokenPrivilege — admin KHÔNG có (chỉ
  // SYSTEM), nên nó trả ERROR_PRIVILEGE_NOT_HELD (lỗi 1314). Dùng WithToken trước,
  // rớt xuống AsUser nếu lỗi (ví dụ môi trường đã cấp SeAssignPrimaryToken).
  //
  // QUAN TRỌNG: CreateProcessWithTokenW CHỈ chấp nhận một tập cờ hẹp — KHÔNG có
  // CREATE_NO_WINDOW / DETACHED_PROCESS, nếu truyền sẽ trả ERROR_INVALID_PARAMETER
  // (lỗi 87). Agent đã là GUI subsystem nên không nháy console dù thiếu NO_WINDOW.
  std::wstring cmdBuf = cmd;
  PROCESS_INFORMATION pi = {};
  ok = CreateProcessWithTokenW(
    hDup, 0, agentPath.c_str(), &cmdBuf[0], CREATE_UNICODE_ENVIRONMENT,
    env, nullptr, &si, &pi);
  DWORD errWith = ok ? 0 : GetLastError();

  if (!ok) {
    cmdBuf = cmd; // phục hồi buffer (API trước có thể đã sửa)
    ok = CreateProcessAsUserW(
      hDup, agentPath.c_str(), &cmdBuf[0], nullptr, nullptr, FALSE,
      CREATE_UNICODE_ENVIRONMENT | CREATE_NO_WINDOW | DETACHED_PROCESS,
      env, nullptr, &si, &pi);
  }

  std::string err;
  if (ok) {
    *outPid = pi.dwProcessId;
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
  } else {
    err = "CreateProcessWithToken lỗi " + std::to_string(errWith) +
          " / CreateProcessAsUser lỗi " + std::to_string(GetLastError());
  }
  if (env) DestroyEnvironmentBlock(env);
  CloseHandle(hDup);
  return err;
}

Napi::Value LaunchAgentJs(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsString() || !info[1].IsString()) {
    Napi::TypeError::New(env, "launchAgent(agentExePath, pipeName)").ThrowAsJavaScriptException();
    return env.Null();
  }
  std::u16string a = info[0].As<Napi::String>().Utf16Value();
  std::u16string p = info[1].As<Napi::String>().Utf16Value();
  std::wstring agentPath(a.begin(), a.end());
  std::wstring pipeName(p.begin(), p.end());

  DWORD pid = 0;
  std::string err = LaunchAgent(agentPath, pipeName, &pid);

  Napi::Object res = Napi::Object::New(env);
  res.Set("ok", Napi::Boolean::New(env, err.empty()));
  res.Set("pid", Napi::Number::New(env, (double)pid));
  res.Set("error", Napi::String::New(env, err));
  return res;
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  exports.Set("launchAgent", Napi::Function::New(env, LaunchAgentJs));
  return exports;
}

} // namespace

NODE_API_MODULE(system_inject, Init)
