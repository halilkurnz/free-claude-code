// Arka plan müziği uygulama içinde sentezlenir (hazır kayıt yok) ve seslendirmeyle karıştırılır.
// Karıştırma parça parça yapılır: saatlerce süren videoda da bellek sabit kalır.
const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

export const RATE = 48000;

// pad: uzun ses türü · arp: vuruş başına kısa nota sayısı · kick: davul · cut: tizlik sınırı (Hz)
const STYLES = {
  calm: { bpm: 72, bars: 2, pad: 'triangle', cut: 1300, chords: [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]] },
  energetic: { bpm: 112, bars: 1, pad: 'triangle', cut: 2600, arp: 2, kick: true, chords: [[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]] },
  hopeful: { bpm: 84, bars: 2, pad: 'triangle', cut: 2100, arp: 1, chords: [[48, 52, 55], [53, 57, 60], [57, 60, 64], [55, 59, 62]] },
  mystery: { bpm: 60, bars: 2, pad: 'sine', cut: 900, arp: 0.5, chords: [[50, 53, 57], [46, 50, 53], [43, 46, 50], [45, 49, 52]] },
  tense: { bpm: 96, bars: 1, pad: 'sawtooth', cut: 620, arp: 2, kick: true, chords: [[45, 48, 52], [45, 48, 53], [44, 47, 52], [45, 48, 52]] },
  lofi: { bpm: 78, bars: 1, pad: 'sine', cut: 1100, arp: 1, kick: true, chords: [[50, 53, 57, 60], [55, 59, 62, 65], [48, 52, 55, 59], [57, 60, 64, 67]] },
  epic: { bpm: 90, bars: 1, pad: 'sawtooth', cut: 1500, kick: true, chords: [[45, 52, 57], [41, 48, 53], [48, 55, 60], [43, 50, 55]] },
  playful: { bpm: 124, bars: 1, pad: 'sine', cut: 3200, arp: 2, chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]] },
};
export const MUSIC_STYLES = [['calm', 'Sakin'], ['hopeful', 'Umutlu'], ['lofi', 'Yumuşak ritim (lo-fi)'], ['playful', 'Neşeli'], ['energetic', 'Hareketli'], ['epic', 'Görkemli'], ['mystery', 'Gizemli'], ['tense', 'Gerilimli']];

function tone(ctx, out, { type, hz, start, end, peak, attack, release, detune = 0 }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = hz;
  osc.detune.value = detune;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + attack);
  gain.gain.setValueAtTime(peak, Math.max(start + attack, end - release));
  gain.gain.linearRampToValueAtTime(0, end);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(end + 0.05);
}

function kick(ctx, out, at) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.setValueAtTime(130, at);
  osc.frequency.exponentialRampToValueAtTime(45, at + 0.14);
  gain.gain.setValueAtTime(0.5, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + 0.25);
}

// [from, to) aralığında başlayan notaları, "from" sıfır olacak şekilde yerleştirir.
function addMusic(ctx, destination, { from, to, duration, kind }) {
  const style = STYLES[kind];
  const beat = 60 / style.bpm;
  const length = beat * 4 * style.bars;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = style.cut;
  filter.connect(destination);
  const at = (t) => t - from;
  for (let n = Math.ceil(from / length - 1e-9); n * length < Math.min(to, duration); n += 1) {
    const t = n * length;
    const chord = style.chords[n % style.chords.length];
    const end = Math.min(duration, t + length + 0.4);
    const note = (type, hz, peak, attack, release, detune) => tone(ctx, filter, { type, hz, start: at(t), end: at(end), peak, attack, release, detune });
    for (const m of chord) {
      note(style.pad, freq(m), style.pad === 'sawtooth' ? 0.045 : 0.07, 0.7, 0.8, -5);
      note('sine', freq(m + 12), 0.035, 0.9, 0.8, 5);
    }
    note('sine', freq(chord[0] - 12), 0.14, 0.3, 0.5, 0);
    if (style.arp) {
      const gap = beat / style.arp;
      for (let k = 0; k * gap < length - 1e-6; k += 1) {
        const start = t + k * gap;
        if (start >= duration) break;
        tone(ctx, filter, { type: 'triangle', hz: freq(chord[k % chord.length] + 24), start: at(start), end: at(start + gap * 0.9), peak: 0.06, attack: 0.01, release: Math.min(0.5, gap * 0.4) });
      }
    }
    if (style.kick) for (let k = 0; k * beat < length - 1e-6 && t + k * beat < duration; k += 1) kick(ctx, destination, at(t + k * beat));
  }
}

const WINDOW = 30;
const PREROLL = 8; // en uzun notadan uzun: parça sınırında nota kesilmez

async function renderMusic(from, seconds, duration, kind) {
  const lead = Math.min(PREROLL, from);
  const ctx = new OfflineAudioContext(2, Math.ceil((seconds + lead) * RATE), RATE);
  addMusic(ctx, ctx.destination, { from: from - lead, to: from + seconds, duration, kind });
  const out = await ctx.startRendering();
  const skip = Math.round(lead * RATE);
  return [out.getChannelData(0).slice(skip), out.getChannelData(1).slice(skip)];
}

// Seçilen müzik dosyası: çözülür, ses düzeyi eşitlenir ve video boyunca yumuşak geçişle döner.
export async function trackRender(bytes) {
  const probe = new OfflineAudioContext(2, 1, RATE);
  let buffer;
  try {
    buffer = await probe.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  } catch {
    throw new Error('Müzik dosyası açılamadı. MP3, OGG, M4A ya da WAV dene.');
  }
  const L = buffer.getChannelData(0);
  const R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
  const n = L.length;
  if (n < RATE * 2) throw new Error('Müzik dosyası çok kısa.');
  let sum = 0;
  let peak = 1e-6;
  for (let i = 0; i < n; i += 7) { sum += L[i] * L[i]; peak = Math.max(peak, Math.abs(L[i])); }
  const gain = Math.min(0.2 / Math.max(1e-4, Math.sqrt(sum / Math.ceil(n / 7))), 0.95 / peak);
  const cross = Math.min(RATE * 2, Math.floor(n / 4));
  const loop = n - cross;
  return (from, seconds) => {
    const count = Math.ceil(seconds * RATE);
    const first = Math.round(from * RATE);
    const out = [new Float32Array(count), new Float32Array(count)];
    for (let i = 0; i < count; i += 1) {
      const at = first + i;
      const k = at % loop;
      const mix = k < cross && at >= loop ? k / cross : 1;
      out[0][i] = (L[k] * mix + (mix < 1 ? L[loop + k] * (1 - mix) : 0)) * gain;
      out[1][i] = (R[k] * mix + (mix < 1 ? R[loop + k] * (1 - mix) : 0)) * gain;
    }
    return out;
  };
}

// Kısa dinleme örneği (tek kanal).
export async function previewMusic(kind, render = renderMusic, seconds = 14) {
  const [l, r] = await render(0, seconds, seconds, kind);
  const fade = RATE;
  return l.map((x, i) => ((x + r[i]) / 2) * Math.min(1, (l.length - i) / fade) * 0.7);
}

const limit = (x) => {
  const a = Math.abs(x);
  return a <= 0.85 ? x : Math.sign(x) * (0.85 + 0.15 * Math.tanh((a - 0.85) / 0.15));
};

// voice: [{ samples, rate, start }]  ·  Parçalar sırayla (baştan sona) istenmelidir.
export function createMixer({ voice, duration, music = 'calm', volume = 25, render = renderMusic }) {
  const length = Math.ceil(duration * RATE);
  const level = STYLES[music] || render !== renderMusic ? Math.max(0, Math.min(100, volume)) / 100 : 0;
  const parts = voice.filter((v) => v.samples?.length).map((v) => {
    const at = Math.round(v.start * RATE);
    return { ...v, at, end: at + Math.floor((v.samples.length * RATE) / v.rate) };
  }).sort((a, b) => a.at - b.at);
  const down = 1 - Math.exp(-1 / (0.08 * RATE));
  const up = 1 - Math.exp(-1 / (0.25 * RATE));
  let gain = level;
  let cache = null;

  async function musicAt(index) {
    const n = Math.floor(index / (WINDOW * RATE));
    if (cache?.n !== n) {
      const from = n * WINDOW;
      cache = { n, offset: from * RATE, data: await render(from, Math.min(WINDOW, duration - from), duration, music) };
    }
    return cache;
  }

  return {
    length,
    async block(from, frames) {
      const n = Math.max(0, Math.min(frames, length - from));
      const left = new Float32Array(n);
      const right = new Float32Array(n);
      if (level > 0) {
        const fadeFrom = Math.max(0, (duration - 1.8) * RATE);
        const near = parts.filter((p) => p.end + 0.05 * RATE > from && p.at - 0.15 * RATE < from + n);
        let bed = await musicAt(from);
        for (let i = 0; i < n; i += 1) {
          const at = from + i;
          if (at >= bed.offset + WINDOW * RATE) bed = await musicAt(at);
          // Konuşma sırasında müzik kısılır.
          let talking = false;
          for (const p of near) if (at >= p.at - 0.15 * RATE && at < p.end + 0.05 * RATE) { talking = true; break; }
          const target = talking ? level * 0.35 : level;
          gain += (target - gain) * (target < gain ? down : up);
          const fade = at > fadeFrom ? Math.max(0, (length - at) / (length - fadeFrom)) : 1;
          const k = at - bed.offset;
          left[i] = (bed.data[0][k] || 0) * gain * fade;
          right[i] = (bed.data[1][k] || 0) * gain * fade;
        }
      }
      for (const p of parts) {
        const a = Math.max(from, p.at);
        const b = Math.min(from + n, p.end);
        const step = p.rate / RATE;
        for (let at = a; at < b; at += 1) {
          const x = (at - p.at) * step;
          const k = Math.floor(x);
          const f = x - k;
          const s = p.samples[k] * (1 - f) + (p.samples[k + 1] ?? p.samples[k]) * f;
          left[at - from] += s;
          right[at - from] += s;
        }
      }
      for (let i = 0; i < n; i += 1) {
        left[i] = limit(left[i]);
        right[i] = limit(right[i]);
      }
      return [left, right];
    },
  };
}
