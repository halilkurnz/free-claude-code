// Örnek müziği bu bilgisayarda dinler: tempo, ton ve canlılık. Yalnız genel özellik çıkarılır, ezgi kopyalanmaz.
import { envelope, resample } from '../media/pcm.js';
import { STYLES } from './compose.js';

// Vuruş aralığı: ses yükselişlerinin kendisiyle en çok örtüştüğü gecikme.
export function findTempo(samples, rate) {
  const frame = 0.01;
  const env = envelope(samples, rate, frame);
  const rise = new Float32Array(env.length);
  for (let i = 1; i < env.length; i += 1) rise[i] = Math.max(0, Math.log1p(env[i] * 60) - Math.log1p(env[i - 1] * 60));
  const mean = rise.reduce((a, b) => a + b, 0) / Math.max(1, rise.length);
  for (let i = 0; i < rise.length; i += 1) rise[i] -= mean;
  const score = (lag) => {
    const k = Math.floor(lag);
    const f = lag - k;
    let sum = 0;
    for (let i = 0; i + k + 1 < rise.length; i += 1) sum += rise[i] * (rise[i + k] * (1 - f) + rise[i + k + 1] * f);
    return sum / Math.max(1, rise.length - k);
  };
  let best = { bpm: 0, value: 0 };
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const lag = 60 / bpm / frame;
    if (lag * 4 >= rise.length) continue;
    // 110 dolayı tercih edilir: yarım ve iki kat tempo yanılmasını azaltır.
    const prefer = Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.7) ** 2);
    const value = (score(lag) + 0.6 * score(lag * 2) + 0.4 * score(lag * 4)) * prefer;
    if (value > best.value) best = { bpm, value };
  }
  return Math.round(best.bpm);
}

const PROFILES = { // Krumhansl–Kessler ton profilleri
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};

function correlate(a, b) {
  const ma = a.reduce((x, y) => x + y, 0) / a.length;
  const mb = b.reduce((x, y) => x + y, 0) / b.length;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i += 1) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / (Math.sqrt(aa * bb) || 1);
}

export function findKey(samples, rate) {
  const low = 8000;
  const x = resample(samples, rate, low);
  const size = 4096;
  const chroma = new Array(12).fill(0);
  const steps = Math.min(40, Math.floor(x.length / size));
  for (let n = 0; n < steps; n += 1) {
    const off = Math.floor((n * (x.length - size)) / Math.max(1, steps - 1));
    for (let midi = 45; midi < 84; midi += 1) {
      // Goertzel: tek frekansın gücü.
      const w = (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / low;
      const c = 2 * Math.cos(w);
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < size; i += 1) {
        const s = x[off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)) + c * s1 - s2;
        s2 = s1;
        s1 = s;
      }
      chroma[midi % 12] += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2));
    }
  }
  let best = { key: 0, scale: 'major', value: -2 };
  for (const [scale, profile] of Object.entries(PROFILES)) {
    for (let key = 0; key < 12; key += 1) {
      const value = correlate(chroma, profile.map((_, i) => profile[(i - key + 12) % 12]));
      if (value > best.value) best = { key, scale, value };
    }
  }
  return best;
}

export function analyzeSong(samples, rate) {
  const part = samples.subarray(0, Math.min(samples.length, rate * 90));
  const bpm = findTempo(part, rate);
  const { key, scale } = findKey(part, rate);
  const env = envelope(part, rate, 0.05);
  const peak = env.reduce((a, b) => Math.max(a, b), 1e-6);
  const mean = env.reduce((a, b) => a + b, 0) / Math.max(1, env.length);
  // Dolgun ve hızlı müzik daha canlı sayılır (kaba tahmin).
  const energy = Math.round(Math.min(100, Math.max(10, (mean / peak) * 70 + (((bpm || 100) - 60) / 120) * 50)));
  return { bpm, key, scale, energy, seconds: samples.length / rate };
}

// Bestecinin tarzları arasından tempo ve tona en yakını (yapay zekâ incelemesi yoksa kullanılan kaba tahmin).
export function nearestStyle({ bpm, scale, energy }) {
  const drums = energy >= 40;
  const cost = ([, s]) => Math.abs(Math.log2(s.bpm / (bpm || 100))) * 3 + ((s.scale === 'major') === (scale === 'major') ? 0 : 1) + (Boolean(s.drums) === drums ? 0 : 1);
  return Object.entries(STYLES).filter(([id]) => id !== 'anadolu' && id !== 'game').sort((a, b) => cost(a) - cost(b))[0][0];
}
