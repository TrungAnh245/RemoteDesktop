'use strict';

// Glue renderer cho kênh 'meta' (JSON hai chiều). Phụ thuộc global: MetaProtocol.
// attachMeta(channel) -> { send(obj), on(type, fn), channel }.
(function (global) {
  function attachMeta(channel) {
    const handlers = {};
    channel.onmessage = (m) => {
      let o;
      try { o = MetaProtocol.decodeMeta(m.data); } catch (e) { return; }
      const h = handlers[o.type];
      if (h) h(o);
    };
    return {
      send(obj) {
        if (channel.readyState !== 'open') return;
        try { channel.send(MetaProtocol.encodeMeta(obj)); }
        catch (e) { /* vd message quá lớn — không để ném vào vòng poll clipboard */ }
      },
      on(type, fn) { handlers[type] = fn; },
      channel,
    };
  }
  global.MetaChannel = { attachMeta };
})(window);
