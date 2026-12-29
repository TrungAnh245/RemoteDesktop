'use strict';

// Renderer classic script. Phụ thuộc global: SignalingClient, Protocol, ControlCapture.
(function (global) {
  const RTC_CONFIG = { iceServers: [] }; // Tailscale lo mạng; không STUN/TURN.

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
    pc.addTransceiver('video', { direction: 'recvonly' });
    const iceBuf = IceQueue.createCandidateBuffer();

    const video = document.getElementById('remoteVideo');
    let detachCapture = null;

    pc.ontrack = (ev) => {
      video.srcObject = ev.streams[0];
      showStage();
      if (global.ViewerToolbar) global.ViewerToolbar.show();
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

    dc.onopen = () => {
      detachCapture = ControlCapture.attachControlCapture(video, (evt) => {
        if (dc.readyState === 'open') dc.send(Protocol.encodeControl(evt));
      });
      // Hook phím đặc biệt (Alt+Tab, phím Windows) — Task 8.
      if (global.KeyHook) {
        global.__keyHook = global.KeyHook.startKeyHook((evt) => {
          if (dc.readyState === 'open') dc.send(Protocol.encodeControl(evt));
        });
      }
    };

    const offer = await pc.createOffer();
    if (global.SdpCodec) offer.sdp = SdpCodec.preferCodec(offer.sdp, 'H264');
    await pc.setLocalDescription(offer);
    signaling.sendOffer(pc.localDescription);

    function cleanup() {
      if (global.ViewerToolbar) global.ViewerToolbar.hide();
      if (detachCapture) detachCapture();
      if (global.__keyHook) { global.__keyHook.stop(); global.__keyHook = null; }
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
