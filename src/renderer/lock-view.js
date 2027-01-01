'use strict';

// Viewer: hiển thị màn khoá của host. Khi host bị khoá, WebRTC video đứng (Electron
// không chụp được secure desktop), nên agent SYSTEM chụp -> JPEG -> kênh 'lock'.
// Ta vẽ JPEG lên #lockCanvas phủ trên video và hiện nó; mở khoá thì ẩn đi.
// Chuột/phím vẫn xuyên xuống <video> (canvas pointer-events:none) nên điều khiển
// màn khoá (gõ PIN) vẫn chạy qua đường inject SYSTEM sẵn có.
(function (global) {
  const L = global.Logger || { log() {}, warn() {}, err() {} };

  function attach(lockCh, metaCh) {
    const canvas = document.getElementById('lockCanvas');
    const ctx = canvas ? canvas.getContext('2d') : null;
    let locked = false;
    let drawing = false;
    let recv = 0;

    function show(on) {
      if (!canvas) return;
      locked = on;
      canvas.style.display = on ? 'block' : 'none';
      if (!on && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      L.log('lock', on ? 'Host đã KHOÁ — hiển thị màn khoá (agent SYSTEM).' : 'Host đã MỞ KHOÁ — về video thường.');
    }

    if (metaCh && metaCh.on) {
      metaCh.on('lock-status', (m) => show(!!m.locked));
    }

    lockCh.binaryType = 'arraybuffer';
    lockCh.onmessage = async (ev) => {
      if (!ctx) { L.warn('lock', 'không có canvas/ctx — bỏ khung'); return; }
      if (!(ev.data instanceof ArrayBuffer)) { L.warn('lock', `khung không phải ArrayBuffer (${typeof ev.data})`); return; }
      recv++;
      if (recv === 1 || recv % 20 === 0) L.log('lock', `viewer nhận khung #${recv} (${ev.data.byteLength} byte)`);
      // Khung tới nghĩa là host đang khoá — bật lớp phủ kể cả khi status tới muộn.
      if (!locked) show(true);
      if (drawing) return; // bỏ khung nếu đang vẽ khung trước (tránh dồn)
      drawing = true;
      try {
        const bmp = await createImageBitmap(new Blob([ev.data], { type: 'image/jpeg' }));
        if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
          canvas.width = bmp.width;
          canvas.height = bmp.height;
        }
        ctx.drawImage(bmp, 0, 0);
        if (recv === 1) L.log('lock', `vẽ khung đầu OK: ${bmp.width}x${bmp.height}`);
        bmp.close();
      } catch (e) {
        L.warn('lock', `vẽ khung lỗi: ${e && e.message}`);
      } finally {
        drawing = false;
      }
    };

    // Dọn khi kênh đóng (ngắt kết nối) để lần sau sạch.
    lockCh.onclose = () => show(false);
  }

  global.LockView = { attach };
})(typeof window !== 'undefined' ? window : this);
