// Arka plan müziği uygulama içinde sentezlenir (hazır kayıt yok) ve seslendirmeyle karıştırılır.
// Karıştırma parça parça yapılır: saatlerce süren videoda da bellek sabit kalır.
const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

export const RATE = 48000;

const STYLES = {
  calm: { bpm: 72, bars: 2, chords: [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]] },
  energetic: { bpm: 112, bars: 1, chords: [[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]] },
};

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
  filter.frequency.value = kind === 'calm' ? 1300 : 2600;
  filter.connect(destination);
  const at = (t) => t - from;
  for (let n = Math.ceil(from / length - 1e-9); n * length < Math.min(to, duration); n += 1) {
    const t = n * length;
    const chord = style.chords[n % style.chords.length];
    const end = Math.min(duration, t + length + 0.4);
    const note = (type, hz, peak, attack, release, detune) => tone(ctx, filter, { type, hz, start: at(t), end: at(end), peak, attack, release, detune });
    for (const m of chord) {
      note('triangle', freq(m), 0.07, 0.7, 0.8, -5);
      note('sine', freq(m + 12), 0.035, 0.9, 0.8, 5);
    }
    note('sine', freq(chord[0] - 12), 0.14, 0.3, 0.5, 0);
    if (kind === 'energetic') {
      for (let k = 0; k < 8; k += 1) {
        const start = t + k * (beat / 2);
        if (start >= duration) break;
        tone(ctx, filter, { type: 'triangle', hz: freq(chord[k % 3] + 24), start: at(start), end: at(start + beat * 0.45), peak: 0.06, attack: 0.01, release: 0.18 });
        if (k % 2 === 0) kick(ctx, destination, at(start));
      }
    }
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

const limit = (x) => {
  const a = Math.abs(x);
  return a <= 0.85 ? x : Math.sign(x) * (0.85 + 0.15 * Math.tanh((a - 0.85) / 0.15));
};

// voice: [{ samples, rate, start }]  ·  Parçalar sırayla (baştan sona) istenmelidir.
export function createMixer({ voice, duration, music = 'calm', volume = 25, render = renderMusic }) {
  const length = Math.ceil(duration * RATE);
  const level = STYLES[music] ? Math.max(0, Math.min(100, volume)) / 100 : 0;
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
