'use strict';

// Renderer classic script. Phụ thuộc global: SignalingClient, Protocol, ControlCapture,
// Engage, VkMap, MetaChannel.
(function (global) {
  const RTC_CONFIG = { iceServers: [] }; // Tailscale lo mạng; không STUN/TURN.

  // Một listener native-key duy nhất cho cả phiên; mỗi kết nối chỉ thay handler
  // hiện hành (tránh chồng listener qua các lần nối lại).
  let nativeKeyHandler = null;
  let nativeKeyWired = false;
  function ensureNativeKeyListener() {
    if (nativeKeyWired) return;
    nativeKeyWired = true;
    window.api.onNativeKey((evt) => { if (nativeKeyHandler) nativeKeyHandler(evt); });
  }

  // Forward phím khi "engaged" (click vào video). Native hook nuốt + chuyển phím
  // đặc biệt; nếu addon vắng -> fallback DOM best-effort (chỉ khi engaged).
  function attachKeyForwarding(video, dc, engageState) {
    const sendKey = (code, down) => {
      if (code && dc.readyState === 'open') dc.send(Protocol.encodeControl({ t: 'key', code, down }));
    };
    let nativeOn = false;
    const updateSuppress = () => { if (nativeOn) window.api.setSuppressKeys(engageState.shouldSuppress()); };
    global.__updateSuppress = updateSuppress; // chat gọi khi focus input

    const onDocMouseDown = (e) => {
      if (video.contains(e.target)) engageState.onVideoClick();
      else engageState.onOutsideClick();
      updateSuppress();
    };
    const onBlur = () => { engageState.onOutsideClick(); updateSuppress(); };
    document.addEventListener('mousedown', onDocMouseDown, true);
    window.addEventListener('blur', onBlur);

    // Nguồn phím 1: native hook (vk -> code).
    const onNativeKey = (evt) => {
      if (!engageState.shouldSuppress()) return;
      sendKey(VkMap.vkToCode(evt.vk), evt.action === 'down');
    };
    // Nguồn phím 2: DOM fallback.
    const onKeyDown = (e) => { if (!engageState.shouldSuppress() || e.repeat) return; e.preventDefault(); sendKey(e.code, true); };
    const onKeyUp = (e) => { if (!engageState.shouldSuppress()) return; e.preventDefault(); sendKey(e.code, false); };
    let detachKeys = () => {};

    window.api.nativeHookAvailable().then((available) => {
      if (available) {
        nativeOn = true;
        nativeKeyHandler = onNativeKey;
        ensureNativeKeyListener();
        window.api.nativeHookStart();
        updateSuppress();
      } else {
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        detachKeys = () => {
          window.removeEventListener('keydown', onKeyDown);
          window.removeEventListener('keyup', onKeyUp);
        };
      }
    });

    return function detach() {
      document.removeEventListener('mousedown', onDocMouseDown, true);
      window.removeEventListener('blur', onBlur);
      detachKeys();
      if (nativeOn) { nativeKeyHandler = null; try { window.api.setSuppressKeys(false); window.api.nativeHookStop(); } catch (e) {} }
    };
  }

  async function startViewerPeer({ setStatus, showStage, showPicker, hostIp }) {
    const port = await window.api.getSignalingPort();

    const L = global.Logger || { log() {}, warn() {}, err() {} };
    L.log('viewer', `Kết nối signaling tới ${hostIp}:${port}…`);
    let signaling;
    try {
      signaling = await SignalingClient.connectSignaling(hostIp, port, { timeoutMs: 5000 });
      L.log('viewer', 'Signaling đã mở (WebSocket thông).');
    } catch (err) {
      L.err('viewer', `Signaling thất bại: ${err.message}`);
      setStatus(`Không kết nối được tới ${hostIp}. Kiểm tra Tailscale và máy host đã bật chia sẻ. (${err.message})`);
      return;
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);

    // --- Chẩn đoán ICE (dò lỗi kết nối media) ---
    const diag = { gather: 'new', conn: 'new', localHost: 0, localSrflx: 0, localOther: 0, remote: 0, addrs: [] };
    const typOf = (c) => { const m = / typ (\w+)/.exec(c || ''); return m ? m[1] : '?'; };
    const ipOf = (c) => { const p = (c || '').split(' '); return p.length > 4 ? p[4] : '?'; };
    pc.onicegatheringstatechange = () => { diag.gather = pc.iceGatheringState; L.log('ice', `gather=${pc.iceGatheringState}`); };
    pc.oniceconnectionstatechange = () => {
      diag.conn = pc.iceConnectionState;
      L.log('ice', `iceConnection=${pc.iceConnectionState}`, pc.iceConnectionState === 'failed' ? 'err' : 'info');
    };
    global.__iceDiag = diag;

    const dc = pc.createDataChannel('control');
    const metaCh = MetaChannel.attachMeta(pc.createDataChannel('meta', { ordered: true }));
    global.__meta = metaCh; // các tính năng (quality, clip, chat, screen, lock) dùng chung
    ClipboardSync.wireMeta(metaCh);
    Chat.wireMeta(metaCh);
    metaCh.on('screen-list', (m) => { if (global.ViewerToolbar) global.ViewerToolbar.setScreens(m.screens); });
    FileTransfer.attach(pc.createDataChannel('file', { ordered: true }));

    // Kênh 'lock': host gửi khung JPEG màn khoá (khi máy host bị khoá, WebRTC
    // video đứng vì Electron không chụp được secure desktop). Vẽ lên canvas phủ.
    const lockCh = pc.createDataChannel('lock', { ordered: true });
    lockCh.binaryType = 'arraybuffer';
    LockView.attach(lockCh, metaCh);

    pc.addTransceiver('video', { direction: 'recvonly' });
    const iceBuf = IceQueue.createCandidateBuffer();

    const video = document.getElementById('remoteVideo');
    let detachCapture = null;

    let connectWatchdog = setTimeout(() => {
      if (pc.connectionState !== 'connected') {
        setStatus(`[CHẨN ĐOÁN ICE] conn=${diag.conn} gather=${diag.gather}`
          + ` | local: host=${diag.localHost} srflx=${diag.localSrflx} other=${diag.localOther}`
          + ` | remote=${diag.remote} | IP: ${diag.addrs.join(', ') || '(không có)'}`);
      }
    }, 10000);

    pc.ontrack = (ev) => {
      L.log('viewer', 'ontrack — nhận được video, media đã thiết lập ✓');
      if (connectWatchdog) { clearTimeout(connectWatchdog); connectWatchdog = null; }
      video.srcObject = ev.streams[0];
      showStage();
      if (global.ViewerToolbar) global.ViewerToolbar.show();
      ClipboardSync.start();
      // KHÔNG hiện nút Chat nổi ở viewer — đã có 💬 Chat trên thanh công cụ; nút nổi
      // chỉ dùng cho HOST (host không có thanh công cụ). Tránh nút nổi che màn host.
      setStatus(`Đang điều khiển ${hostIp}.`);
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        const c = ev.candidate.candidate; const t = typOf(c);
        if (t === 'host') { diag.localHost++; if (diag.addrs.length < 6) diag.addrs.push(ipOf(c)); }
        else if (t === 'srflx') diag.localSrflx++; else diag.localOther++;
        L.log('ice', `local ${t} ${ipOf(c)}`);
        signaling.sendCandidate(ev.candidate);
      } else {
        L.log('ice', 'local candidates xong (null candidate).');
      }
    };
    pc.onconnectionstatechange = () => {
      if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
        setStatus('Mất kết nối. Quay lại màn hình chọn vai.');
        cleanup();
      }
    };

    signaling.onAnswer(async (desc) => {
      L.log('viewer', 'Nhận answer từ host, set remote description.');
      await pc.setRemoteDescription(desc);
      iceBuf.markReady((c) => pc.addIceCandidate(c).catch(() => {}));
    });
    signaling.onCandidate((cand) => {
      diag.remote++;
      L.log('ice', `remote ${typOf(cand && cand.candidate)} ${ipOf(cand && cand.candidate)}`);
      // Đệm candidate tới trước khi answer được set, tránh rớt.
      iceBuf.offer(cand, (c) => pc.addIceCandidate(c).catch(() => {}));
    });
    signaling.onError(() => { L.err('viewer', 'Lỗi kênh signaling.'); setStatus('Lỗi kênh signaling.'); });

    const engageState = Engage.createEngageState();
    global.__engage = engageState; // chat (Task 10) gọi onChatFocus
    let detachEngage = null;

    dc.onopen = () => {
      L.log('viewer', 'data channel "control" mở — điều khiển sẵn sàng.');
      let sendSeq = 0;
      detachCapture = ControlCapture.attachControlCapture(video, (evt) => {
        if (dc.readyState === 'open') {
          dc.send(Protocol.encodeControl(evt));
          sendSeq++;
          // buf>0 = kênh đang nghẽn phía gửi; seq để đối chiếu với 'host nhận #'.
          if (evt.t === 'scroll') L.log('ctrl', `viewer gửi #${sendSeq} scroll dy=${evt.dy} dx=${evt.dx}`);
          else if (evt.t !== 'mm') L.log('ctrl', `viewer gửi #${sendSeq} ${evt.t} ${evt.button || ''} down=${evt.down} (buf=${dc.bufferedAmount})`);
          else if (sendSeq % 120 === 0) L.log('ctrl', `viewer gửi #${sendSeq} mm buf=${dc.bufferedAmount}`);
        } else if (evt.t !== 'mm') {
          L.warn('ctrl', `kênh control chưa mở (${dc.readyState}) — bỏ ${evt.t}`);
        }
      });
      detachEngage = attachKeyForwarding(video, dc, engageState);
    };

    const offer = await pc.createOffer();
    if (global.SdpCodec) offer.sdp = SdpCodec.preferCodec(offer.sdp, 'H264');
    await pc.setLocalDescription(offer);
    L.log('viewer', 'Gửi offer tới host, chờ answer…');
    signaling.sendOffer(pc.localDescription);

    let cleanedUp = false;
    function cleanup() {
      if (cleanedUp) return; // tránh chạy 2 lần (nút Đóng + connectionstatechange)
      cleanedUp = true;
      if (connectWatchdog) { clearTimeout(connectWatchdog); connectWatchdog = null; }
      if (global.ViewerToolbar) global.ViewerToolbar.hide();
      if (detachCapture) detachCapture();
      if (detachEngage) detachEngage();
      if (global.Recorder) global.Recorder.stop();
      ClipboardSync.stop();
      Chat.reset();
      const cb = document.getElementById('btnChat'); if (cb) cb.style.display = 'none';
      global.__engage = null;
      global.__updateSuppress = null;
      global.__meta = null;
      try { metaCh.channel.close(); } catch {}
      try { dc.close(); } catch {}
      try { pc.close(); } catch {}
      try { signaling.close(); } catch {}
      global.__viewerDisconnect = null;
      showPicker();
    }

    // Nút "Đóng" trên thanh công cụ gọi để ngắt sạch (host vẫn chia sẻ, nối lại được).
    global.__viewerDisconnect = () => { L.log('viewer', 'Người dùng bấm Đóng — ngắt kết nối.'); cleanup(); };
  }

  global.startViewerPeer = startViewerPeer;
})(window);
