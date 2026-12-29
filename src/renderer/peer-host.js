'use strict';

// Renderer classic script. Phụ thuộc global: Protocol, MetaChannel, IceQueue, VideoParams.
(function (global) {
  const RTC_CONFIG = { iceServers: [] };
  const CODEC = 'H264'; // chốt từ spike Task 0
  const DEFAULT_QUALITY = { bitrateMbps: 25, fps: 30, scale: 1 };

  async function startHostPeer({ setStatus, showPicker, ip }) {
    const res = await window.api.hostStartSignaling(ip);
    if (res && res.ok === false) {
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

    function setLock(event) {
      lockOn = LockPolicy.nextLock(lockOn, event);
      window.api.setLockInput(lockOn);
      const hint = document.getElementById('lockHint');
      if (hint) hint.style.display = lockOn ? 'block' : 'none';
    }

    async function applyQuality(q) {
      // Nâng FPS trên mức capture cần re-capture + replaceTrack (không renegotiate).
      if (q.fps > captureFps) {
        try {
          const ns = await captureScreen(q.fps);
          const nt = ns.getVideoTracks()[0];
          nt.contentHint = 'motion';
          if (videoSender) await videoSender.replaceTrack(nt);
          stream.getTracks().forEach((t) => t.stop());
          stream = ns;
          track = nt;
          captureFps = q.fps;
        } catch (e) { /* giữ track cũ nếu re-capture lỗi */ }
      }
      if (videoSender) {
        const p = videoSender.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        Object.assign(p.encodings[0], VideoParams.buildEncoding(q));
        try { await videoSender.setParameters(p); } catch (e) { /* bỏ qua */ }
      }
    }

    window.api.onSignalingError((m) => setStatus(`Lỗi signaling: ${m}`));

    window.api.onSignalingIn(async (msg) => {
      if (msg.kind === 'offer') {
        if (pc) { try { pc.close(); } catch {} global.__meta = null; }
        pc = new RTCPeerConnection(RTC_CONFIG);
        iceBuf = IceQueue.createCandidateBuffer();
        stream.getTracks().forEach((t) => pc.addTrack(t, stream));
        videoSender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');

        pc.onicecandidate = (ev) => {
          if (ev.candidate) window.api.hostSignalingOut({ kind: 'candidate', data: ev.candidate });
        };
        pc.onconnectionstatechange = () => {
          if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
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
            ClipboardSync.wireMeta(global.__meta);
            ClipboardSync.start();
            Chat.wireMeta(global.__meta);
            const cb = document.getElementById('btnChat'); if (cb) cb.style.display = 'block';
            // Gửi danh sách màn hình để viewer chọn.
            global.__meta.send({ type: 'screen-list', screens });
            return;
          }
          if (ch.label === 'file') {
            FileTransfer.attach(ch);
            return;
          }
          // kênh 'control'
          ch.onmessage = (m) => {
            let evt;
            try { evt = Protocol.decodeControl(m.data); } catch { return; }
            window.api.injectControl(evt, hostW, hostH, curBounds);
          };
        };

        await pc.setRemoteDescription(msg.data);
        const answer = await pc.createAnswer();
        if (global.SdpCodec) answer.sdp = SdpCodec.preferCodec(answer.sdp, CODEC);
        await pc.setLocalDescription(answer);
        window.api.hostSignalingOut({ kind: 'answer', data: pc.localDescription });
        iceBuf.markReady((c) => pc.addIceCandidate(c).catch(() => {}));
        await applyQuality(DEFAULT_QUALITY);
        setStatus('Đã có máy điều khiển kết nối.');
      } else if (msg.kind === 'candidate') {
        if (iceBuf) iceBuf.offer(msg.data, (c) => pc.addIceCandidate(c).catch(() => {}));
      }
    });

    setStatus(`Đang chia sẻ màn hình (${hostW}×${hostH}). Chờ máy điều khiển kết nối tới ${ip}…`);
  }

  global.startHostPeer = startHostPeer;
})(window);
