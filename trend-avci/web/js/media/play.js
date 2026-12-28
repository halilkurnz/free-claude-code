// Ham ses örneklerini çalar. Aynı anda tek ses duyulur.
let current = null;

export function stopPlayback() {
  const playing = current;
  current = null;
  playing?.stop();
}

// parts: [{ samples, rate, at }] — "at" saniye cinsinden başlangıç. Dönen nesne o anki zamanı verir.
export function playParts(parts, { from = 0, to = Infinity, onEnd = () => {} } = {}) {
  stopPlayback();
  const ctx = new AudioContext();
  const base = ctx.currentTime + 0.05;
  let last = from;
  for (const p of parts) {
    if (!p.samples?.length) continue;
    const length = p.samples.length / p.rate;
    const begin = Math.max(from, p.at);
    const end = Math.min(to, p.at + length);
    if (end - begin <= 0) continue;
    const buffer = ctx.createBuffer(1, p.samples.length, p.rate);
    buffer.copyToChannel(p.samples, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(base + begin - from, begin - p.at, end - begin);
    last = Math.max(last, end);
  }
  let done = false;
  const handle = {
    time: () => from + Math.max(0, ctx.currentTime - base),
    stop() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      ctx.close().catch(() => {});
      onEnd();
    },
  };
  const timer = setTimeout(() => handle.stop(), (last - from + 0.3) * 1000);
  current = handle;
  return handle;
}

export const playSamples = (samples, rate) => playParts([{ samples, rate, at: 0 }]);
