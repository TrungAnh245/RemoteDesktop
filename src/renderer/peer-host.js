'use strict';

// Renderer classic script. Phụ thuộc global: Protocol, MetaChannel, IceQueue, VideoParams.
(function (global) {
  const RTC_CONFIG = { iceServers: [] };
  const CODEC = 'H264'; // chốt từ spike Task 0
  const DEFAULT_QUALITY = { bitrateMbps: 25, fps: 30, scale: 1 };

  const L = global.Logger || { log() {}, warn() {}, err() {} }; // logger cấp module (wireLockForwarding dùng)
  let lockChannel = null;     // kênh 'lock' (viewer tạo) để gửi khung màn khoá
  let lockCbsWired = false;   // chỉ đăng ký callback preload một lần
  let hostRecapture = null;   // hàm chụp lại màn hình (đặt trong startHost) — gọi khi mở khoá
  let lastHostLocked = false; // theo dõi chuyển khoá->mở để chụp lại
  // Đăng ký nhận khung/trạng thái màn khoá từ agent SYSTEM (qua inject-process).
  function wireLockForwarding(meta) {
    if (lockCbsWired || !window.api || !window.api.onLockFrame) return;
    lockCbsWired = true;
    let fwd = 0, dropped = 0;
    window.api.onLockFrame((ab) => {
      if (lockChannel && lockChannel.readyState === 'open') {
        // Backpressure: bỏ khung nếu kênh còn dồn >2MB (màn khoá tĩnh, rớt khung vô hại).
        if (lockChannel.bufferedAmount > 2 * 1024 * 1024) { dropped++; return; }
        try { lockChannel.send(ab); fwd++; if (fwd === 1 || fwd % 20 === 0) L.log('lock', `host chuyển khung #${fwd} qua kênh lock (rớt ${dropped})`); } catch (_) {}
      } else if (fwd === 0) {
        L.warn('lock', `có khung nhưng kênh lock chưa mở (state=${lockChannel ? lockChannel.readyState : 'chưa tạo'}) — khung bị bỏ`);
      }
    });
    window.api.onLockStatus((locked) => {
      const m = global.__meta;
      L.log('lock', `host gửi trạng thái khoá=${locked ? 1 : 0} qua meta (${m ? 'ok' : 'CHƯA có meta!'})`);
      if (m) { try { m.send({ type: 'lock-status', locked }); } catch (_) {} }
      // MỞ KHOÁ (true->false): capture WebRTC của host đóng băng ở secure desktop,
      // KHÔNG tự hồi -> viewer thấy video đứng im. Chụp lại để video chạy tiếp (delay
      // nhỏ chờ desktop thường dựng xong).
      if (lastHostLocked && !locked && hostRecapture) {
        setTimeout(() => { if (hostRecapture) hostRecapture('sau mở khoá'); }, 300);
      }
      lastHostLocked = locked;
    });
  }

  async function startHostPeer({ setStatus, showPicker, ip }) {
    const L = global.Logger || { log() {}, warn() {}, err() {} };
    const typOf = (c) => { const m = / typ (\w+)/.exec(c || ''); return m ? m[1] : '?'; };
    const ipOf = (c) => { const p = (c || '').split(' '); return p.length > 4 ? p[4] : '?'; };
    L.log('host', `Bắt đầu chia sẻ, mở signaling trên ${ip}.`);
    const res = await window.api.hostStartSignaling(ip);
    if (res && res.ok === false) {
      L.err('host', res.error || 'Không mở được cổng chia sẻ.');
      setStatus(res.error || 'Không mở được cổng chia sẻ.');
      showPicker();
      return;
    }

    async function captureScreen(fps, sourceId) {
      const id = sourceId || (await window.api.captureScreenSource());
      if (!id) throw new Error('Không lấy được nguồn màn hình.');
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: id,
            maxWidth: 3840,
            maxHeight: 2160,
            maxFrameRate: fps,
          },
        },
      });
    }

    // Chụp KHÔNG kèm con trỏ host (best-effort). Electron getUserMedia legacy luôn
    // nướng cursor vào video; getDisplayMedia + cursor:'never' có thể bỏ được (tuỳ
    // phiên bản). Nguồn do setDisplayMediaRequestHandler ở main chọn theo id đã set.
    async function captureScreenNoCursor(fps, sourceId) {
      const id = sourceId || curId || (await window.api.captureScreenSource());
      await window.api.setCaptureSource(id);
      return navigator.mediaDevices.getDisplayMedia({
        audio: false,
        video: { frameRate: fps, cursor: 'never' },
      });
    }

    // Đa màn hình: liệt kê nguồn + bounds; mặc định màn đầu.
    let screens = [];
    try { screens = await window.api.listScreens(); } catch (e) { screens = []; }
    let curId = screens[0] ? screens[0].id : null;
    let curBounds = screens[0] ? screens[0].bounds : null;

    let captureFps = DEFAULT_QUALITY.fps;
    let stream;
    try {
      stream = await captureScreen(captureFps, curId);
    } catch (e) {
      setStatus(String(e.message || e));
      return;
    }
    let track = stream.getVideoTracks()[0];
    track.contentHint = 'motion';
    let settings = track.getSettings();
    let hostW = settings.width || window.screen.width;
    let hostH = settings.height || window.screen.height;

    let pc = null;
    let iceBuf = null;
    let videoSender = null;
    let lockOn = false;
    let hideHostCursor = false;
    // Serialize xử lý offer: khi viewer bấm Kết nối/Đóng dồn dập, nhiều offer tới sát
    // nhau. Nếu chạy chồng (async), chúng ghi đè `pc`/`iceBuf`/`videoSender` dùng chung
    // -> viewer cuối không nhận answer (remote=0). Chạy tuần tự qua offerChain; offer
    // nào bị offer mới hơn vượt (seq cũ) thì bỏ qua -> chỉ offer MỚI NHẤT dựng pc.
    let offerSeq = 0;
    let offerChain = Promise.resolve();

    // Khoá input host cần hook native chạy TRÊN MÁY HOST — phải start ở đây
    // (không chỉ ở viewer). Thiếu addon -> không khoá được, báo rõ thay vì giả vờ.
    let hookAvailable = false;
    try { hookAvailable = await window.api.nativeHookAvailable(); } catch (e) { hookAvailable = false; }
    if (hookAvailable) window.api.nativeHookStart();

    async function selectScreen(id) {
      const sc = screens.find((s) => s.id === id);
      if (!sc) return;
      try {
        const ns = await captureScreen(captureFps, id);
        const nt = ns.getVideoTracks()[0];
        nt.contentHint = 'motion';
        if (videoSender) await videoSender.replaceTrack(nt);
        stream.getTracks().forEach((t) => t.stop());
        stream = ns; track = nt;
        settings = nt.getSettings();
        hostW = settings.width || hostW;
        hostH = settings.height || hostH;
        curId = id;
        curBounds = sc.bounds;
      } catch (e) { /* giữ màn cũ nếu lỗi */ }
    }

    // Chụp lại màn hình hiện tại + thay track (không renegotiate). Dùng khi mở khoá
    // để hồi video đóng băng. Lỗi -> giữ track cũ (an toàn).
    async function reacquireCapture(reason) {
      try {
        const ns = await captureScreen(captureFps, curId);
        const nt = ns.getVideoTracks()[0];
        nt.contentHint = 'motion';
        if (videoSender) await videoSender.replaceTrack(nt);
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
        stream = ns; track = nt;
        settings = nt.getSettings();
        hostW = settings.width || hostW;
        hostH = settings.height || hostH;
        L.log('host', `đã chụp lại màn hình (${reason}) — video chạy tiếp.`);
      } catch (e) {
        L.warn('host', `chụp lại màn hình lỗi (${reason}): ${e && e.message}`);
      }
    }
    hostRecapture = reacquireCapture; // cho wireLockForwarding gọi khi mở khoá

    function setLock(event) {
      const want = LockPolicy.nextLock(lockOn, event);
      if (want && !hookAvailable) {
        setStatus('Máy host chưa có addon hook — không khoá được bàn phím/chuột máy host.');
        return;
      }
      lockOn = want;
      window.api.setLockInput(lockOn);
      const hint = document.getElementById('lockHint');
      if (hint) hint.style.display = lockOn ? 'block' : 'none';
    }

    async function applyQuality(q) {
      // Nâng FPS trên mức capture cần re-capture + replaceTrack (không renegotiate).
      if (q.fps > captureFps) {
        try {
          const ns = await captureScreen(q.fps, curId); // giữ đúng màn đang chọn
          const nt = ns.getVideoTracks()[0];
          nt.contentHint = 'motion';
          if (videoSender) await videoSender.replaceTrack(nt);
          stream.getTracks().forEach((t) => t.stop());
          stream = ns;
          track = nt;
          captureFps = q.fps;
          settings = nt.getSettings();
          hostW = settings.width || hostW;
          hostH = settings.height || hostH;
        } catch (e) { /* giữ track cũ nếu re-capture lỗi */ }
      }
      if (videoSender) {
        const p = videoSender.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        Object.assign(p.encodings[0], VideoParams.buildEncoding(q));
        try { await videoSender.setParameters(p); } catch (e) { /* bỏ qua */ }
      }
    }

    // Bật/tắt ẩn con trỏ host: re-capture bằng getDisplayMedia(cursor:never) hoặc
    // getUserMedia thường, rồi replaceTrack. Lỗi -> giữ track đang chạy (an toàn).
    async function setHostCursorHidden(hide) {
      hideHostCursor = hide;
      try {
        const ns = hide
          ? await captureScreenNoCursor(captureFps, curId)
          : await captureScreen(captureFps, curId);
        const nt = ns.getVideoTracks()[0];
        nt.contentHint = 'motion';
        if (videoSender) await videoSender.replaceTrack(nt);
        stream.getTracks().forEach((t) => t.stop());
        stream = ns; track = nt;
        settings = nt.getSettings();
        hostW = settings.width || hostW;
        hostH = settings.height || hostH;
        L.log('cursor', `host cursor ${hide ? 'ẩn (getDisplayMedia cursor:never)' : 'hiện'}; ${hostW}x${hostH}`);
      } catch (e) {
        L.err('cursor', `đổi chế độ chuột host lỗi (giữ nguyên): ${e && e.message}`);
      }
    }

    window.api.onSignalingError((m) => setStatus(`Lỗi signaling: ${m}`));

    async function handleOffer(msg, seq) {
      if (seq !== offerSeq) {
        L.log('host', `bỏ qua offer #${seq} (đã có offer #${offerSeq} mới hơn).`);
        return;
      }
      {
        if (pc) { try { pc.close(); } catch {} global.__meta = null; }
        pc = new RTCPeerConnection(RTC_CONFIG);
        iceBuf = IceQueue.createCandidateBuffer();
        stream.getTracks().forEach((t) => pc.addTrack(t, stream));
        videoSender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            // PHẢI chuyển sang plain object: Electron IPC (structured clone) làm rỗng
            // RTCIceCandidate (các trường là getter trên prototype) -> viewer nhận candidate
            // trống -> không ghép ICE được. toJSON() cho plain {candidate,sdpMid,...}.
            const c = ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate;
            L.log('ice', `host local ${typOf(c.candidate)} ${ipOf(c.candidate)}`);
            window.api.hostSignalingOut({ kind: 'candidate', data: c });
          }
        };
        pc.oniceconnectionstatechange = () => {
          L.log('ice', `host iceConnection=${pc.iceConnectionState}`,
            pc.iceConnectionState === 'failed' ? 'err' : 'info');
        };
        pc.onconnectionstatechange = () => {
          L.log('host', `connectionState=${pc.connectionState}`);
          // Khoá di chuyển/đổi cỡ cửa sổ CHỈ khi có viewer đang điều khiển (tránh
          // modal-loop đóng băng); mở lại khi ngắt để dùng máy bình thường/làm viewer.
          if (pc.connectionState === 'connected') {
            try { window.api.setWindowLock(true); } catch (_) {}
          }
          if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
            try { window.api.setWindowLock(false); } catch (_) {}
            setStatus('Máy điều khiển đã ngắt. Vẫn đang chia sẻ, chờ kết nối mới…');
            setLock({ type: 'connect-close' }); // auto-nhả khoá khi mất kết nối
            ClipboardSync.stop();
            Chat.reset();
            const cb = document.getElementById('btnChat'); if (cb) cb.style.display = 'none';
          }
        };
        pc.ondatachannel = (ev) => {
          const ch = ev.channel;
          if (ch.label === 'meta') {
            global.__meta = MetaChannel.attachMeta(ch);
            global.__meta.on('quality', applyQuality);
            global.__meta.on('lock-input', (m) => setLock({ type: 'meta', on: m.on }));
            global.__meta.on('select-screen', (m) => selectScreen(m.id));
            global.__meta.on('cursor', (m) => setHostCursorHidden(!!m.hideHost));
            ClipboardSync.wireMeta(global.__meta);
            ClipboardSync.start();
            Chat.wireMeta(global.__meta);
            wireLockForwarding();
            const cb = document.getElementById('btnChat'); if (cb) cb.style.display = 'block';
            // Gửi danh sách màn hình để viewer chọn — chờ kênh 'open' kẻo bị rớt.
            const sendScreens = () => { if (global.__meta) global.__meta.send({ type: 'screen-list', screens }); };
            if (ch.readyState === 'open') sendScreens();
            else ch.addEventListener('open', sendScreens, { once: true });
            return;
          }
          if (ch.label === 'file') {
            FileTransfer.attach(ch);
            return;
          }
          if (ch.label === 'lock') {
            lockChannel = ch;
            ch.binaryType = 'arraybuffer';
            wireLockForwarding();
            return;
          }
          // kênh 'control'
          L.log('ctrl', `kênh control nhận (readyState=${ch.readyState}).`);
          ch.onopen = () => L.log('ctrl', 'kênh control OPEN tại host.');
          let ctrlRecvSeq = 0;
          ch.onmessage = (m) => {
            ctrlRecvSeq++;
            let evt;
            try { evt = Protocol.decodeControl(m.data); }
            catch (e) { L.err('ctrl', `decode lỗi: ${e && e.message}`); return; }
            // buffered>0 = data channel đang nghẽn (gói dồn chưa xử lý kịp).
            if (evt.t === 'scroll') L.log('ctrl', `host nhận #${ctrlRecvSeq} scroll dy=${evt.dy} dx=${evt.dx}`);
            else if (evt.t !== 'mm') L.log('ctrl', `host nhận #${ctrlRecvSeq} ${evt.t} ${evt.button || evt.code || ''} down=${evt.down} (buf=${ch.bufferedAmount})`);
            else if (ctrlRecvSeq % 120 === 0) L.log('ctrl', `host nhận #${ctrlRecvSeq} mm (${evt.x | 0},${evt.y | 0}) buf=${ch.bufferedAmount}`);
            window.api.injectControl(evt, hostW, hostH, curBounds);
          };
        };

        await pc.setRemoteDescription(msg.data);
        const answer = await pc.createAnswer();
        if (global.SdpCodec) answer.sdp = SdpCodec.preferCodec(answer.sdp, CODEC);
        await pc.setLocalDescription(answer);
        L.log('host', 'Gửi answer tới viewer.');
        // Plain object cho answer (cùng lý do IPC structured clone như candidate).
        const localDesc = pc.localDescription.toJSON
          ? pc.localDescription.toJSON()
          : { type: pc.localDescription.type, sdp: pc.localDescription.sdp };
        window.api.hostSignalingOut({ kind: 'answer', data: localDesc });
        iceBuf.markReady((c) => pc.addIceCandidate(c).catch(() => {}));
        await applyQuality(DEFAULT_QUALITY);
        setStatus('Đã có máy điều khiển kết nối.');
      }
    }

    window.api.onSignalingIn((msg) => {
      if (msg.kind === 'offer') {
        const seq = ++offerSeq;
        L.log('host', `Nhận offer từ viewer (#${seq}).`);
        offerChain = offerChain
          .then(() => handleOffer(msg, seq))
          .catch((e) => L.err('host', `xử lý offer #${seq} lỗi: ${e && e.message}`));
      } else if (msg.kind === 'candidate') {
        L.log('ice', `host nhận remote ${typOf(msg.data && msg.data.candidate)} ${ipOf(msg.data && msg.data.candidate)}`);
        if (iceBuf) iceBuf.offer(msg.data, (c) => pc.addIceCandidate(c).catch(() => {}));
      }
    });

    setStatus(`Đang chia sẻ màn hình (${hostW}×${hostH}). Chờ máy điều khiển kết nối tới ${ip}…`);
  }

  global.startHostPeer = startHostPeer;
})(window);
