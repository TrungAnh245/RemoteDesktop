'use strict';

// Banner + nút "Kiểm tra cập nhật" cho màn chọn vai. Main tự kiểm tra lúc mở app
// và gửi 'update-available'; nút gọi updateCheck thủ công. "Cập nhật ngay" tải
// app.asar mới rồi main tự khởi động lại.
(function () {
  const banner = document.getElementById('updateBanner');
  const text = document.getElementById('updateText');
  const btnNow = document.getElementById('btnUpdateNow');
  const btnLater = document.getElementById('btnUpdateLater');
  const btnCheck = document.getElementById('btnCheckUpdate');
  const hint = document.getElementById('updateHint');
  const verLbl = document.getElementById('appVersionLbl');
  if (!banner || !window.api || !window.api.updateCheck) return;

  let current = null; // summary của bản mới đang chờ

  const verBadge = document.getElementById('appVersionBadge');
  window.api.appVersion().then((v) => {
    if (verLbl) verLbl.textContent = 'v' + v;
    if (verBadge) verBadge.textContent = 'v' + v;
  }).catch(() => {});

  function showAvailable(r) {
    current = r;
    text.textContent = `Có bản mới v${r.latest}` + (r.notes ? ` — ${String(r.notes).split('\n')[0].slice(0, 80)}` : '');
    banner.style.display = 'flex';
    hint.textContent = '';
  }

  function applyNow() {
    if (!current) return;
    btnNow.disabled = true;
    text.textContent = `Đang tải bản v${current.latest}… 0%`;
    window.api.updateApply(current).then((res) => {
      if (res && res.ok) text.textContent = 'Đã tải xong — đang khởi động lại để cập nhật…';
      else { text.textContent = 'Cập nhật lỗi: ' + (res && res.error || 'không rõ'); btnNow.disabled = false; }
    }).catch((e) => { text.textContent = 'Cập nhật lỗi: ' + (e && e.message || e); btnNow.disabled = false; });
  }

  window.api.onUpdateProgress((p) => {
    if (!p || !p.total) return;
    const pct = Math.round((p.got / p.total) * 100);
    text.textContent = `Đang tải bản v${current ? current.latest : ''}… ${pct}%`;
  });

  window.api.onUpdateAvailable((r) => { if (r && r.available) showAvailable(r); });

  if (btnNow) btnNow.addEventListener('click', applyNow);
  if (btnLater) btnLater.addEventListener('click', () => { banner.style.display = 'none'; });

  if (btnCheck) btnCheck.addEventListener('click', () => {
    btnCheck.disabled = true;
    hint.textContent = 'Đang kiểm tra…';
    window.api.updateCheck().then((r) => {
      btnCheck.disabled = false;
      if (r && r.available) { showAvailable(r); hint.textContent = ''; }
      else if (r && r.error) hint.textContent = 'Lỗi: ' + r.error;
      else hint.textContent = 'Đang ở bản mới nhất.';
    }).catch((e) => { btnCheck.disabled = false; hint.textContent = 'Lỗi: ' + (e && e.message || e); });
  });
})();
