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

    let signaling;
    try {
      signaling = await SignalingClient.connectSignaling(hostIp, port, { timeoutMs: 5000 });
    } catch (err) {
      setStatus(`Không kết nối được tới ${hostIp}. Kiểm tra Tailscale và máy host đã bật chia sẻ. (${err.message})`);
      return;
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const dc = pc.createDataChannel('control');
    const metaCh = MetaChannel.attachMeta(pc.createDataChannel('meta', { ordered: true }));
    global.__meta = metaCh; // các tính năng (quality, clip, chat, screen, lock) dùng chung
    ClipboardSync.wireMeta(metaCh);
    Chat.wireMeta(metaCh);
    metaCh.on('screen-list', (m) => { if (global.ViewerToolbar) global.ViewerToolbar.setScreens(m.screens); });
    FileTransfer.attach(pc.createDataChannel('file', { ordered: true }));
    pc.addTransceiver('video', { direction: 'recvonly' });
    const iceBuf = IceQueue.createCandidateBuffer();

    const video = document.getElementById('remoteVideo');
    let detachCapture = null;

    let connectWatchdog = setTimeout(() => {
      if (pc.connectionState !== 'connected') {
        setStatus(`Signaling đã thông nhưng không thiết lập được media với ${hostIp}. `
          + 'Kiểm tra: host còn bật chia sẻ, tường lửa cho phép, và cả hai máy đã chạy bản app mới nhất.');
      }
    }, 12000);

    pc.ontrack = (ev) => {
      if (connectWatchdog) { clearTimeout(connectWatchdog); connectWatchdog = null; }
      video.srcObject = ev.streams[0];
      showStage();
      if (global.ViewerToolbar) global.ViewerToolbar.show();
      ClipboardSync.start();
      const cb = document.getElementById('btnChat'); if (cb) cb.style.display = 'block';
      setStatus(`Đang điều khiển ${hostIp}.`);
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) signaling.sendCandidate(ev.candidate);
    };
    pc.onconnectionstatechange = () => {
      if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
        setStatus('Mất kết nối. Quay lại màn hình chọn vai.');
        cleanup();
      }
    };

    signaling.onAnswer(async (desc) => {
      await pc.setRemoteDescription(desc);
      iceBuf.markReady((c) => pc.addIceCandidate(c).catch(() => {}));
    });
    signaling.onCandidate((cand) => {
      // Đệm candidate tới trước khi answer được set, tránh rớt.
      iceBuf.offer(cand, (c) => pc.addIceCandidate(c).catch(() => {}));
    });
    signaling.onError(() => setStatus('Lỗi kênh signaling.'));

    const engageState = Engage.createEngageState();
    global.__engage = engageState; // chat (Task 10) gọi onChatFocus
    let detachEngage = null;

    dc.onopen = () => {
      detachCapture = ControlCapture.attachControlCapture(video, (evt) => {
        if (dc.readyState === 'open') dc.send(Protocol.encodeControl(evt));
      });
      detachEngage = attachKeyForwarding(video, dc, engageState);
    };

    const offer = await pc.createOffer();
    if (global.SdpCodec) offer.sdp = SdpCodec.preferCodec(offer.sdp, 'H264');
    await pc.setLocalDescription(offer);
    signaling.sendOffer(pc.localDescription);

    function cleanup() {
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
      showPicker();
    }
  }

  global.startViewerPeer = startViewerPeer;
})(window);
