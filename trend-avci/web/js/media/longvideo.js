// Uzun video dosyasını okur: ses düzeyi, görüntü değişimi, küçük resimler ve seçilen anların sesi.
// Dosya belleğe alınmaz; gereken yerler diskten parça parça okunur. Hiçbir şey internete gönderilmez.
import { Input, BlobSource, ALL_FORMATS, CanvasSink, AudioBufferSink, EncodedPacketSink } from '../../vendor/mediabunny.min.mjs';
import { resample } from './pcm.js';
import { RATE } from './audio.js';
import { STEP } from './moments.js';

export async function openLong(blob) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  let video;
  try {
    video = await input.getPrimaryVideoTrack();
  } catch {
    throw new Error('Bu dosya açılamadı. MP4, MKV, MOV ya da WebM dene.');
  }
  if (!video) throw new Error('Dosyada görüntü yok.');
  if (!(await video.canDecode())) throw new Error('Bu videonun görüntü biçimi bu bilgisayarda açılamıyor. MP4 (H.264) biçimine çevirip dene.');
  let audio = await input.getPrimaryAudioTrack();
  const silent = !audio;
  if (audio && !(await audio.canDecode())) audio = null;
  const first = await video.getFirstTimestamp();
  const duration = (await video.computeDuration()) - first;
  if (!(duration > 5)) throw new Error('Video çok kısa.');
  return { input, video, audio, silent, first, duration, width: video.displayWidth, height: video.displayHeight, dispose: () => input.dispose?.() };
}

async function readLoudness(media, { signal, onProgress }) {
  const bins = Math.ceil(media.duration / STEP);
  const sums = new Float64Array(bins);
  const counts = new Float64Array(bins);
  let shown = 0;
  for await (const { buffer, timestamp } of new AudioBufferSink(media.audio).buffers(media.first, media.first + media.duration)) {
    signal?.throwIfAborted();
    const at = timestamp - media.first;
    const bin = Math.floor((at + buffer.duration / 2) / STEP);
    if (bin < 0 || bin >= bins) continue;
    let sum = 0;
    for (let c = 0; c < buffer.numberOfChannels; c += 1) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < data.length; i += 2) sum += data[i] * data[i];
    }
    sums[bin] += sum;
    counts[bin] += (buffer.length / 2) * buffer.numberOfChannels;
    if (at - shown > 20) { shown = at; onProgress(at / media.duration); }
  }
  return Float32Array.from(sums, (s, i) => (counts[i] ? Math.sqrt(s / counts[i]) : 0));
}

// Görüntü yalnız anahtar karelerden ölçülür: iki saatlik filmde bütün kareleri çözmek çok uzun sürerdi.
async function readChanges(media, { signal, onProgress }) {
  const every = Math.max(2, media.duration / 900);
  const packets = new EncodedPacketSink(media.video);
  const times = [];
  for (let t = 0; t < media.duration; t += every) {
    signal?.throwIfAborted();
    const key = await packets.getKeyPacket(media.first + t, { metadataOnly: true });
    if (key && key.timestamp !== times[times.length - 1] && key.timestamp >= media.first) times.push(key.timestamp);
  }
  const W = 32;
  const H = 18;
  const sink = new CanvasSink(media.video, { width: W, height: H, fit: 'fill', poolSize: 2 });
  const copy = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  const out = [];
  let previous = null;
  let i = 0;
  for await (const frame of sink.canvasesAtTimestamps(times)) {
    signal?.throwIfAborted();
    const t = times[i] - media.first;
    i += 1;
    if (i % 20 === 0) onProgress(i / times.length);
    if (!frame) continue;
    copy.drawImage(frame.canvas, 0, 0);
    const { data } = copy.getImageData(0, 0, W, H);
    let diff = 0;
    if (previous) for (let p = 0; p < data.length; p += 4) diff += Math.abs(data[p] - previous[p]) + Math.abs(data[p + 1] - previous[p + 1]) + Math.abs(data[p + 2] - previous[p + 2]);
    out.push({ t, change: diff / (W * H * 3 * 255) });
    previous = data;
  }
  return out;
}

export async function analyzeLong(media, { signal, onProgress = () => {} } = {}) {
  const loud = media.audio ? await readLoudness(media, { signal, onProgress: (p) => onProgress('Videonun sesi inceleniyor', p * 0.6) }) : new Float32Array(0);
  const visual = await readChanges(media, { signal, onProgress: (p) => onProgress('Videonun görüntüsü inceleniyor', 0.6 + p * 0.4) });
  return { loud, visual, duration: media.duration };
}

// Bir aralığın sesi, iki kanal ve 48 kHz. Çok kanallı filmde konuşma orta kanaldadır; iki kanala katılır.
export async function readSound(media, start, end) {
  const from = media.first + start;
  let rate = 0;
  let sides = null;
  for await (const { buffer, timestamp } of new AudioBufferSink(media.audio).buffers(from, media.first + end)) {
    if (!sides) {
      rate = buffer.sampleRate;
      const n = Math.ceil((end - start) * rate);
      sides = [new Float32Array(n), new Float32Array(n)];
    }
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    const offset = Math.round((timestamp - from) * rate);
    const n = sides[0].length;
    for (let i = Math.max(0, -offset); i < buffer.length && offset + i < n; i += 1) {
      let l = channels[0][i];
      let r = (channels[1] || channels[0])[i];
      if (channels.length >= 6) {
        const c = channels[2][i] * 0.7;
        l = (l + c + channels[4][i] * 0.5) * 0.7;
        r = (r + c + channels[5][i] * 0.5) * 0.7;
      }
      sides[0][offset + i] = l;
      sides[1][offset + i] = r;
    }
  }
  if (!sides) return null;
  return { left: resample(sides[0], rate, RATE), right: resample(sides[1], rate, RATE) };
}

export async function thumbnails(media, moments) {
  const sink = new CanvasSink(media.video, { width: 264, poolSize: 1 });
  const out = [];
  for (const m of moments) {
    const frame = await sink.getCanvas(media.first + (m.start + m.end) / 2);
    const canvas = new OffscreenCanvas(frame?.canvas.width || 264, frame?.canvas.height || 148);
    if (frame) canvas.getContext('2d').drawImage(frame.canvas, 0, 0);
    out.push(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
  }
  return out;
}
