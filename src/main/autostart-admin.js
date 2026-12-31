'use strict';

// Tự khởi động cùng Windows VỚI quyền Admin, qua Task Scheduler (không phải
// Windows Service). Task chạy khi user đăng nhập, RunLevel Highest, trong session
// tương tác — nên capture màn hình + SYSTEM-inject hoạt động và sẵn admin ngay,
// khác với registry Run key (luôn quyền thường). Tạo/gỡ task cần elevation (UAC
// một lần); phần dưới chỉ dựng chuỗi PowerShell, chạy ở main.js (encoded + RunAs).

const TASK_NAME = 'RemoteDesktopHostAdmin';

function psQuote(s) {
  return String(s).replace(/'/g, "''"); // escape nháy đơn cho chuỗi PowerShell
}

// Script đăng ký task: chạy exe với --hidden khi đăng nhập, quyền cao nhất.
function buildRegisterScript(exePath, taskName = TASK_NAME) {
  const exe = psQuote(exePath);
  const tn = psQuote(taskName);
  return [
    `$a=New-ScheduledTaskAction -Execute '${exe}' -Argument '--hidden'`,
    `$t=New-ScheduledTaskTrigger -AtLogOn`,
    `$p=New-ScheduledTaskPrincipal -UserId $env:USERNAME -RunLevel Highest -LogonType Interactive`,
    `Register-ScheduledTask -TaskName '${tn}' -Action $a -Trigger $t -Principal $p -Force`,
  ].join('; ');
}

function buildUnregisterScript(taskName = TASK_NAME) {
  return `Unregister-ScheduledTask -TaskName '${psQuote(taskName)}' -Confirm:$false`;
}

module.exports = { TASK_NAME, buildRegisterScript, buildUnregisterScript };
