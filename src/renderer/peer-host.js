'use strict';

// Renderer classic script. Phụ thuộc global: Protocol.
(function (global) {
  const RTC_CONFIG = { iceServers: [] };

  async function startHostPeer({ setStatus, showPicker, ip }) {
    const res = await window.api.hostStartSignaling(ip);
    if (res && res.ok === false) {
      setStatus(res.error || 'Không mở được cổng chia sẻ.');
      showPicker();
      return;
    }

    const sourceId = await window.api.captureScreenSource();
    if (!sourceId) {
      setStatus('Không lấy được nguồn màn hình.');
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: sourceId,
          maxWidth: 3840,
          maxHeight: 2160,
          maxFrameRate: 30,
        },
      },
    });

    const track = stream.getVideoTracks()[0];
    const settings = track.getSettings();
    const hostW = settings.width || window.screen.width;
    const hostH = settings.height || window.screen.height;

    let pc = null;
    let iceBuf = null;

    window.api.onSignalingError((m) => setStatus(`Lỗi signaling: ${m}`));

    window.api.onSignalingIn(async (msg) => {
      if (msg.kind === 'offer') {
        if (pc) { try { pc.close(); } catch {} global.__meta = null; } // đóng kết nối cũ khi viewer nối lại
        pc = new RTCPeerConnection(RTC_CONFIG);
        iceBuf = IceQueue.createCandidateBuffer();
        stream.getTracks().forEach((t) => pc.addTrack(t, stream));

        pc.onicecandidate = (ev) => {
          if (ev.candidate) window.api.hostSignalingOut({ kind: 'candidate', data: ev.candidate });
        };
        pc.onconnectionstatechange = () => {
          if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
            setStatus('Máy điều khiển đã ngắt. Vẫn đang chia sẻ, chờ kết nối mới…');
          }
        };
        pc.ondatachannel = (ev) => {
          const ch = ev.channel;
          if (ch.label === 'meta') {
            global.__meta = MetaChannel.attachMeta(ch);
            return;
          }
          // kênh 'control'
          ch.onmessage = (m) => {
            let evt;
            try { evt = Protocol.decodeControl(m.data); } catch { return; }
            window.api.injectControl(evt, hostW, hostH);
          };
        };

        await pc.setRemoteDescription(msg.data);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        window.api.hostSignalingOut({ kind: 'answer', data: pc.localDescription });
        iceBuf.markReady((c) => pc.addIceCandidate(c).catch(() => {}));
        setStatus('Đã có máy điều khiển kết nối.');
      } else if (msg.kind === 'candidate') {
        // Đệm candidate nếu tới trước khi set remote description.
        if (iceBuf) iceBuf.offer(msg.data, (c) => pc.addIceCandidate(c).catch(() => {}));
      }
    });

    setStatus(`Đang chia sẻ màn hình (${hostW}×${hostH}). Chờ máy điều khiển kết nối tới ${ip}…`);
  }

  global.startHostPeer = startHostPeer;
})(window);
