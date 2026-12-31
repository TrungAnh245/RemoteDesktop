'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { TASK_NAME, buildRegisterScript, buildUnregisterScript } = require('../src/main/autostart-admin');

test('buildRegisterScript: tạo task ONLOGON, quyền cao nhất, chạy exe --hidden', () => {
  const s = buildRegisterScript('C:\\Apps\\Remote Desktop.exe');
  assert.match(s, /New-ScheduledTaskAction -Execute 'C:\\Apps\\Remote Desktop\.exe' -Argument '--hidden'/);
  assert.match(s, /New-ScheduledTaskTrigger -AtLogOn/);
  assert.match(s, /-RunLevel Highest/);
  assert.match(s, new RegExp(`Register-ScheduledTask -TaskName '${TASK_NAME}'`));
  assert.match(s, /-Force/);
});

test('buildRegisterScript: escape nháy đơn trong đường dẫn', () => {
  const s = buildRegisterScript("C:\\x's\\app.exe");
  assert.match(s, /-Execute 'C:\\x''s\\app\.exe'/);
});

test('buildUnregisterScript: gỡ task không hỏi xác nhận', () => {
  const s = buildUnregisterScript();
  assert.match(s, new RegExp(`Unregister-ScheduledTask -TaskName '${TASK_NAME}'`));
  assert.match(s, /-Confirm:\$false/);
});
