'use strict';

// Renderer classic script. Phụ thuộc global: Protocol.
(function (global) {
  const RTC_CONFIG = { iceServers: [] };

  async function startHostPeer({ setStatus, showPicker, ip }) {
    await window.api.hostStartSignaling(ip);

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

    window.api.onSignalingIn(async (msg) => {
      if (msg.kind === 'offer') {
        pc = new RTCPeerConnection(RTC_CONFIG);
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
          const dc = ev.channel;
          dc.onmessage = (m) => {
            let evt;
            try { evt = Protocol.decodeControl(m.data); } catch { return; }
            window.api.injectControl(evt, hostW, hostH);
          };
        };

        await pc.setRemoteDescription(msg.data);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        window.api.hostSignalingOut({ kind: 'answer', data: pc.localDescription });
        setStatus('Đã có máy điều khiển kết nối.');
      } else if (msg.kind === 'candidate' && pc) {
        try { await pc.addIceCandidate(msg.data); } catch {}
      }
    });

    setStatus(`Đang chia sẻ màn hình (${hostW}×${hostH}). Chờ máy điều khiển kết nối tới ${ip}…`);
  }

  global.startHostPeer = startHostPeer;
})(window);
