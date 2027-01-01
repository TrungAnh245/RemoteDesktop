'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { normalizePointer, scrollSteps } = require('../src/renderer/control-capture');

// Khi tỉ lệ khung video khớp thẻ: không letterbox.
test('không letterbox — tâm ra 0.5,0.5', () => {
  const rect = { left: 0, top: 0, width: 1600, height: 900 };
  const p = normalizePointer(rect, 1920, 1080, 800, 450);
  assert.ok(Math.abs(p.x - 0.5) < 1e-9);
  assert.ok(Math.abs(p.y - 0.5) < 1e-9);
});

// Video 16:9 trong thẻ vuông -> letterbox trên/dưới. Giữa thẻ vẫn là giữa video.
test('letterbox dọc — tâm thẻ = tâm video', () => {
  const rect = { left: 0, top: 0, width: 900, height: 900 };
  const p = normalizePointer(rect, 1920, 1080, 450, 450);
  assert.ok(Math.abs(p.x - 0.5) < 1e-9);
  assert.ok(Math.abs(p.y - 0.5) < 1e-9);
});

// Con trỏ trên viền đen (ngoài nội dung) bị kẹp về 0.
test('điểm trên viền letterbox bị kẹp', () => {
  const rect = { left: 0, top: 0, width: 900, height: 900 };
  // scale = 900/1920; contentH = 1080*scale = 506.25; offsetY = (900-506.25)/2 ≈ 196.9
  const p = normalizePointer(rect, 1920, 1080, 450, 10); // y=10 nằm trong viền đen trên
  assert.equal(p.y, 0);
});

test('scrollSteps đối xứng, mạnh (~100px/nấc -> 5), tối thiểu 1 khi khác 0', () => {
  assert.equal(scrollSteps(100), 5);   // 1 nấc chuột (rawY=100) -> 5 nấc host
  assert.equal(scrollSteps(-100), -5); // đối xứng hai chiều
  assert.equal(scrollSteps(120), 6);
  assert.equal(scrollSteps(-40), -2);
  assert.equal(scrollSteps(10), 1);    // nấc nhỏ vẫn cuộn 1
  assert.equal(scrollSteps(-5), -1);
  assert.equal(scrollSteps(0), 0);
});

test('scrollSteps chuẩn hoá chế độ dòng (mode=1) và trang (mode=2)', () => {
  assert.equal(scrollSteps(3, 1), 2);    // 3 dòng * 16px = 48px -> round(48/20)=2
  assert.equal(scrollSteps(-3, 1), -2);
  assert.equal(scrollSteps(1, 2), 20);   // 1 trang * 400px -> 20 nấc
});

test('rect/kích thước 0 trả về 0,0 an toàn', () => {
  assert.deepEqual(normalizePointer({ left: 0, top: 0, width: 0, height: 0 }, 0, 0, 5, 5), { x: 0, y: 0 });
});

test('offset của thẻ (left/top) được trừ đúng', () => {
  const rect = { left: 100, top: 50, width: 1920, height: 1080 };
  const p = normalizePointer(rect, 1920, 1080, 100 + 960, 50 + 540);
  assert.ok(Math.abs(p.x - 0.5) < 1e-9);
  assert.ok(Math.abs(p.y - 0.5) < 1e-9);
});
