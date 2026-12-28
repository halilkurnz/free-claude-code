// Videoyu cihazın kendi kodlayıcısıyla (WebCodecs) MP4 dosyasına çevirir.
// Kısa videolar bellekte, uzun videolar doğrudan diske yazılarak birleştirilir.
import { Muxer, ArrayBufferTarget, StreamTarget } from '../../vendor/mp4-muxer.mjs';
import { RATE } from './audio.js';

const nextTick = () => new Promise((resolve) => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => resolve();
  channel.port2.postMessage(0);
});

const drained = (encoder) => new Promise((resolve) => {
  const done = () => { clearTimeout(timer); encoder.removeEventListener('dequeue', done); resolve(); };
  const timer = setTimeout(done, 200);
  encoder.addEventListener('dequeue', done);
});

function videoCandidates(width, height) {
  const pixels = width * height;
  const level = pixels > 1920 * 1088 ? '34' : pixels > 1280 * 720 ? '2a' : '20';
  return [
    ...['6400', '4d00', '42e0'].map((profile) => ({ codec: `avc1.${profile}${level}`, mux: 'avc' })),
    { codec: pixels > 1920 * 1088 ? 'vp09.00.51.08' : 'vp09.00.41.08', mux: 'vp9' },
  ];
}

export async function pickVideo(width, height, fps, density = 0.13) {
  const bitrate = Math.round(Math.min(40e6, Math.max(2.2e6, width * height * fps * density)));
  for (const c of videoCandidates(width, height)) {
    const config = { codec: c.codec, width, height, framerate: fps, bitrate, ...(c.mux === 'avc' ? { avc: { format: 'avc' } } : {}) };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, mux: c.mux };
    } catch { /* sıradaki */ }
  }
  throw new Error('Bu cihaz seçilen çözünürlükte video kodlayamıyor. Daha düşük bir kalite seç.');
}

export async function pickAudio() {
  for (const c of [{ codec: 'mp4a.40.2', mux: 'aac' }, { codec: 'opus', mux: 'opus' }]) {
    const config = { codec: c.codec, sampleRate: RATE, numberOfChannels: 2, bitrate: 160000 };
    try {
      if ((await AudioEncoder.isConfigSupported(config)).supported) return { config, mux: c.mux };
    } catch { /* sıradaki */ }
  }
  throw new Error('Bu cihaz ses kodlayamıyor.');
}

async function encodeAudio(mixer, config, signal, onProgress) {
  const chunks = [];
  let failure = null;
  const encoder = new AudioEncoder({ output: (chunk, meta) => chunks.push([chunk, meta]), error: (e) => { failure = e; } });
  encoder.configure(config);
  const BLOCK = 4800;
  for (let off = 0; off < mixer.length; off += BLOCK) {
    signal?.throwIfAborted();
    const [left, right] = await mixer.block(off, BLOCK);
    const n = left.length;
    const data = new Float32Array(n * 2);
    data.set(left, 0);
    data.set(right, n);
    const frame = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((off / RATE) * 1e6), data });
    encoder.encode(frame);
    frame.close();
    while (encoder.encodeQueueSize > 30) await drained(encoder);
    if (off % (BLOCK * 100) === 0) {
      onProgress(off / mixer.length);
      await nextTick();
    }
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  return chunks;
}

// sink: verilmezse sonuç Blob olarak döner; verilirse { write(bytes, position) } ile parça parça yazılır.
export async function encodeVideo({ width, height, fps, duration, mixer, draw, sink = null, density, onProgress = () => {}, signal }) {
  const video = await pickVideo(width, height, fps, density);
  const sound = await pickAudio();
  const soundChunks = await encodeAudio(mixer, sound.config, signal, (p) => onProgress(p * 0.06));

  let writes = Promise.resolve();
  let queued = 0;
  let failure = null;
  const target = sink ? new StreamTarget({
    chunked: true,
    chunkSize: 2 * 1024 * 1024,
    onData: (data, position) => {
      const copy = data.slice();
      queued += copy.length;
      writes = writes.then(() => sink.write(copy, position)).then(() => { queued -= copy.length; }).catch((e) => { failure = e; });
    },
  }) : new ArrayBufferTarget();

  const muxer = new Muxer({
    target,
    video: { codec: video.mux, width, height, frameRate: fps },
    audio: { codec: sound.mux, sampleRate: RATE, numberOfChannels: 2 },
    fastStart: sink ? false : 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let next = 0;
  const addSound = (until) => {
    while (next < soundChunks.length && soundChunks[next][0].timestamp <= until) {
      muxer.addAudioChunk(soundChunks[next][0], soundChunks[next][1]);
      soundChunks[next] = null; // belleği bırak
      next += 1;
    }
  };

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        addSound(chunk.timestamp);
        muxer.addVideoChunk(chunk, meta);
      } catch (e) {
        failure = e;
      }
    },
    error: (e) => { failure = e; },
  });
  encoder.configure(video.config);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false });
  const total = Math.ceil(duration * fps);
  try {
    for (let i = 0; i < total; i += 1) {
      signal?.throwIfAborted();
      if (failure) throw failure;
      if (draw.prepare) await draw.prepare(i / fps);
      draw(ctx, i / fps);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) await drained(encoder);
      if (queued > 12 * 1024 * 1024) await writes;
      if (i % 4 === 0) {
        onProgress(0.06 + (i / total) * 0.94);
        await nextTick();
      }
    }
    await encoder.flush();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  if (failure) throw failure;
  addSound(Infinity);
  muxer.finalize();
  await writes;
  if (failure) throw failure;
  return { blob: sink ? null : new Blob([target.buffer], { type: 'video/mp4' }), codecs: `${video.config.codec} + ${sound.config.codec}` };
}
