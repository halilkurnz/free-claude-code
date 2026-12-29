// Notaları sese çevirir. Bütün çalgılar burada sentezlenir (hazır ses kaydı yok).
// Uzun parçada bellek taşmasın diye 30 saniyelik dilimler hâlinde işlenir.
import { randomFrom } from './compose.js';

export const SONG_RATE = 44100;
const WINDOW = 30;
const PREROLL = 9; // en uzun nota + yankı kuyruğu: dilim sınırında ses kesilmez
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

const cache = new Map();
const remember = (key, make) => {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
};

function noise(ctx) {
  const data = remember('noise', () => {
    const rnd = randomFrom(7);
    return Float32Array.from({ length: SONG_RATE }, () => rnd() * 2 - 1);
  });
  const buffer = ctx.createBuffer(1, data.length, SONG_RATE);
  buffer.copyToChannel(data, 0);
  return buffer;
}

// Çekilen tel (Karplus-Strong): gitar ve saz sesi.
export function stringSamples(midi, bright) {
  return remember(`s${midi}:${bright}`, () => {
    const period = SONG_RATE / hz(midi);
    const size = Math.floor(period - 0.5);
    const frac = period - 0.5 - size;
    const rnd = randomFrom(midi * 31);
    const out = new Float32Array(Math.round(SONG_RATE * 2.6));
    let low = 0;
    for (let i = 0; i <= size; i += 1) {
      low += ((rnd() * 2 - 1) - low) * bright;
      out[i] = low;
    }
    const loss = 0.994 + Math.min(0.0045, (80 - midi) * 0.0001);
    for (let i = size + 2; i < out.length; i += 1) {
      const a = out[i - size] * (1 - frac) + out[i - size - 1] * frac;
      const b = out[i - size - 1] * (1 - frac) + out[i - size - 2] * frac;
      out[i] = (a + b) * 0.5 * loss;
    }
    let peak = 1e-6;
    for (const x of out) peak = Math.max(peak, Math.abs(x));
    const fade = SONG_RATE * 0.3;
    for (let i = 0; i < out.length; i += 1) out[i] = (out[i] / peak) * Math.min(1, (out.length - i) / fade);
    return out;
  });
}

function impulse(ctx) {
  const data = remember('room', () => [11, 12].map((seed) => {
    const rnd = randomFrom(seed);
    let low = 0;
    return Float32Array.from({ length: Math.round(SONG_RATE * 2.2) }, (_, i) => {
      low += ((rnd() * 2 - 1) - low) * 0.45;
      return low * Math.exp((-3.2 * i) / SONG_RATE);
    });
  }));
  const buffer = ctx.createBuffer(2, data[0].length, SONG_RATE);
  data.forEach((d, c) => buffer.copyToChannel(d, c));
  return buffer;
}

// type: dalga · n: üst üste ses sayısı · a/r: yükselme ve sönme · decay: çalınca sönen ses · cut: tizlik sınırı · wet: yankı
const VOICES = {
  epiano: { layers: [['sine', 1, 1], ['sine', 2, 0.25], ['triangle', 4, 0.07]], a: 0.006, decay: 1.6, cut: 2400, wet: 0.25, gain: 0.5 },
  piano: { layers: [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.14], ['sine', 5, 0.05]], a: 0.004, decay: 2.1, cut: 3600, wet: 0.35, gain: 0.5 },
  bell: { layers: [['sine', 1, 1], ['sine', 2.76, 0.28], ['sine', 5.4, 0.1]], a: 0.004, decay: 1.8, cut: 7000, wet: 0.55, gain: 0.34 },
  pad: { layers: [['triangle', 1, 1, -7], ['triangle', 1, 1, 7], ['sine', 2, 0.3]], a: 0.5, r: 0.7, cut: 1500, wet: 0.5, gain: 0.26 },
  drone: { layers: [['sawtooth', 0.5, 0.7, -6], ['sawtooth', 0.5, 0.7, 6], ['sine', 1, 0.5]], a: 0.6, r: 0.7, cut: 520, wet: 0.5, gain: 0.24 },
  strings: { layers: [['sawtooth', 1, 0.6, -8], ['sawtooth', 1, 0.6, 8], ['sawtooth', 1, 0.4, 0]], a: 0.28, r: 0.45, cut: 1900, wet: 0.45, gain: 0.19 },
  staccato: { layers: [['sawtooth', 1, 0.6, -6], ['sawtooth', 1, 0.6, 6]], a: 0.012, decay: 0.28, cut: 2200, wet: 0.4, gain: 0.3 },
  brass: { layers: [['sawtooth', 1, 0.7, -4], ['sawtooth', 1, 0.7, 4], ['square', 0.5, 0.2]], a: 0.07, r: 0.16, cut: 1700, wet: 0.4, gain: 0.26 },
  square: { layers: [['square', 1, 0.6], ['triangle', 1, 0.6]], a: 0.008, r: 0.07, cut: 3400, wet: 0.22, gain: 0.2, vibrato: 5 },
  saw: { layers: [['sawtooth', 1, 0.5, -9], ['sawtooth', 1, 0.5, 9], ['square', 0.5, 0.2]], a: 0.012, r: 0.1, cut: 3000, wet: 0.28, gain: 0.23, vibrato: 6 },
  chip: { layers: [['square', 1, 1]], a: 0.002, decay: 0.32, cut: 9000, wet: 0.04, gain: 0.13 },
  pluck: { layers: [['sawtooth', 1, 0.6, -6], ['square', 1, 0.4, 6]], a: 0.004, decay: 0.4, cut: 2900, wet: 0.25, gain: 0.26 },
  stab: { layers: [['sawtooth', 1, 0.6, -10], ['sawtooth', 1, 0.6, 10]], a: 0.004, decay: 0.3, cut: 2300, wet: 0.3, gain: 0.26 },
  guitar: { layers: [['sawtooth', 1, 0.7, -5], ['sawtooth', 1, 0.7, 5], ['square', 1, 0.3]], a: 0.004, r: 0.04, cut: 2100, wet: 0.12, gain: 0.3, drive: true },
  strum: { string: 0.45, wet: 0.2, gain: 0.34 },
  string: { string: 0.6, wet: 0.25, gain: 0.5 },
  saz: { string: 0.95, wet: 0.22, gain: 0.62 },
  round: { layers: [['sine', 1, 1], ['triangle', 2, 0.18]], a: 0.012, r: 0.08, cut: 900, wet: 0, gain: 0.62 },
  sub: { layers: [['sine', 1, 1], ['triangle', 1, 0.3]], a: 0.008, r: 0.12, cut: 420, wet: 0, gain: 0.72 },
  synth: { layers: [['sawtooth', 1, 0.6], ['sine', 1, 0.8]], a: 0.006, r: 0.04, cut: 800, wet: 0, gain: 0.5 },
  offbeat: { layers: [['sawtooth', 1, 0.6], ['sine', 1, 0.8]], a: 0.006, r: 0.05, cut: 700, wet: 0, gain: 0.52 },
  pick: { layers: [['sawtooth', 1, 0.6], ['sine', 1, 0.8]], a: 0.004, r: 0.03, cut: 950, wet: 0, gain: 0.46 },
};

function playNote(ctx, bus, n, at) {
  const voice = VOICES[n.voice] || VOICES.epiano;
  const out = ctx.createGain();
  const pan = ctx.createStereoPanner();
  pan.pan.value = n.pan || 0;
  out.connect(pan);
  pan.connect(voice.drive ? bus.drive : bus.dry);
  if (voice.wet) {
    const send = ctx.createGain();
    send.gain.value = voice.wet;
    pan.connect(send).connect(bus.wet);
  }
  const level = n.v * voice.gain;
  if (voice.string) {
    const samples = stringSamples(n.m, voice.string);
    const buffer = ctx.createBuffer(1, samples.length, SONG_RATE);
    buffer.copyToChannel(samples, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const end = at + Math.min(2.5, Math.max(0.25, n.d * 1.4));
    out.gain.setValueAtTime(level, at);
    out.gain.setValueAtTime(level, Math.max(at, end - 0.12));
    out.gain.linearRampToValueAtTime(0, end);
    source.connect(out);
    source.start(at);
    source.stop(end + 0.02);
    return;
  }
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = Math.min(16000, voice.cut * (0.75 + n.v * 0.5));
  filter.connect(out);
  let end;
  out.gain.setValueAtTime(0, at);
  out.gain.linearRampToValueAtTime(level, at + voice.a);
  if (voice.decay) {
    end = at + Math.min(voice.decay * 2.2, 4.5);
    out.gain.setTargetAtTime(0, at + voice.a, voice.decay / 2.6);
  } else {
    end = at + Math.max(n.d, voice.a + 0.02) + voice.r;
    out.gain.setValueAtTime(level, Math.max(at + voice.a, end - voice.r));
    out.gain.linearRampToValueAtTime(0, end);
  }
  for (const [type, ratio, gain, detune = 0] of voice.layers) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = hz(n.m) * ratio;
    osc.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = gain;
    osc.connect(g).connect(filter);
    if (voice.vibrato && n.d > 0.35) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.2;
      depth.gain.setValueAtTime(0, at);
      depth.gain.linearRampToValueAtTime(voice.vibrato, at + 0.35);
      lfo.connect(depth).connect(osc.detune);
      lfo.start(at);
      lfo.stop(end);
    }
    osc.start(at);
    osc.stop(end + 0.02);
  }
}

const NOISES = { // [süzgeç, frekans, sönme, düzey]
  hat: ['highpass', 8200, 0.045, 0.26], shaker: ['highpass', 5600, 0.06, 0.16], crash: ['highpass', 4200, 1.1, 0.3],
  snare: ['highpass', 1500, 0.16, 0.5], clap: ['bandpass', 1500, 0.15, 0.85], tek: ['bandpass', 3300, 0.06, 0.7],
};
const TONES = { // [başlangıç Hz, bitiş Hz, düşüş süresi, sönme, düzey]
  kick: [150, 46, 0.09, 0.3, 0.95], snare: [230, 170, 0.05, 0.12, 0.35], tom: [140, 72, 0.16, 0.34, 0.75], dum: [130, 78, 0.07, 0.28, 0.85], tek: [620, 480, 0.02, 0.05, 0.25],
};

function playHit(ctx, bus, hit, at, noiseBuffer) {
  const wet = { snare: 0.16, clap: 0.22, tom: 0.3, crash: 0.3, tek: 0.15 }[hit.kind] || 0;
  const connect = (gain) => {
    gain.connect(bus.dry);
    if (!wet) return;
    const send = ctx.createGain();
    send.gain.value = wet;
    gain.connect(send).connect(bus.wet);
  };
  const shape = (level, decay) => {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level * hit.v, at);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + decay);
    connect(gain);
    return gain;
  };
  if (TONES[hit.kind]) {
    const [from, to, drop, decay, level] = TONES[hit.kind];
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + drop);
    osc.connect(shape(level, decay));
    osc.start(at);
    osc.stop(at + decay);
  }
  if (NOISES[hit.kind]) {
    const [type, frequency, decay, level] = NOISES[hit.kind];
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    source.connect(filter).connect(shape(level, decay));
    // Başlangıç noktası vuruşun kendisinden türetilir: her üretimde aynı ses çıkar.
    source.start(at, (hit.t * 7.31) % 0.9);
    source.stop(at + decay);
  }
}

async function renderWindow(score, from, seconds) {
  const lead = Math.min(PREROLL, from);
  const start = from - lead;
  const ctx = new OfflineAudioContext(2, Math.ceil((lead + seconds) * SONG_RATE), SONG_RATE);
  const dry = ctx.createGain();
  dry.connect(ctx.destination);
  const wet = ctx.createConvolver();
  wet.normalize = true;
  wet.buffer = impulse(ctx);
  wet.connect(ctx.destination);
  const drive = ctx.createWaveShaper();
  drive.curve = Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i / 256 - 1) * 5) * 0.42);
  drive.connect(dry);
  const bus = { dry, wet, drive };
  const inside = (x) => x.t >= start && x.t < from + seconds;
  for (const n of score.notes) if (inside(n)) playNote(ctx, bus, n, n.t - start);
  const buffer = noise(ctx);
  for (const x of score.hits) if (inside(x)) playHit(ctx, bus, x, x.t - start, buffer);
  const out = await ctx.startRendering();
  const skip = Math.round(lead * SONG_RATE);
  return [out.getChannelData(0).subarray(skip), out.getChannelData(1).subarray(skip)];
}

const soft = (x) => {
  const a = Math.abs(x);
  return a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
};

// Sonuç: iki kanallı 16 bit örnekler (sol, sağ, sol, sağ…).
export async function renderScore(score, { signal, onProgress = () => {} } = {}) {
  const frames = Math.floor(score.duration * SONG_RATE);
  const pcm = new Int16Array(frames * 2);
  // Ses düzeyi en dolu bölümden (nakarat) ölçülür; bütün parça aynı kazançla işlenir.
  const loudest = score.sections.find((s) => s.kind === 'chorus') || score.sections[0];
  const probe = await renderWindow(score, loudest.start, Math.min(10, score.duration - loudest.start));
  let sum = 0;
  let count = 0;
  for (const channel of probe) for (let i = 0; i < channel.length; i += 5) { sum += channel[i] ** 2; count += 1; }
  const gain = Math.min(6, 0.17 / Math.max(1e-4, Math.sqrt(sum / count)));
  const fadeFrom = Math.floor((score.duration - Math.min(2.5, score.duration * 0.08)) * SONG_RATE);
  for (let at = 0; at < frames;) {
    signal?.throwIfAborted();
    const n = Math.min(WINDOW * SONG_RATE, frames - at);
    const [left, right] = await renderWindow(score, at / SONG_RATE, n / SONG_RATE);
    for (let i = 0; i < n; i += 1) {
      const g = gain * (at + i > fadeFrom ? (frames - at - i) / (frames - fadeFrom) : 1);
      pcm[(at + i) * 2] = Math.round(soft(left[i] * g) * 32767);
      pcm[(at + i) * 2 + 1] = Math.round(soft(right[i] * g) * 32767);
    }
    at += n;
    onProgress(at / frames);
  }
  signal?.throwIfAborted();
  return { pcm, rate: SONG_RATE, seconds: frames / SONG_RATE };
}
