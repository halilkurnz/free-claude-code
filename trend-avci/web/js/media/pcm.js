// Ham ses üzerinde çalışan saf işlevler (tarayıcı nesnesi kullanmaz; testte de çalışır).

export function resample(samples, from, to) {
  if (from === to) return samples;
  const out = new Float32Array(Math.max(1, Math.round((samples.length * to) / from)));
  const step = from / to;
  // Örnek hızı düşürülürken komşu örnekler ortalanır (kaba alçak geçiren süzgeç).
  const span = step > 1 ? Math.floor(step) : 1;
  for (let i = 0; i < out.length; i += 1) {
    const at = i * step;
    const k = Math.floor(at);
    const f = at - k;
    if (span > 1) {
      let sum = 0;
      let n = 0;
      for (let j = k; j < k + span && j < samples.length; j += 1) { sum += samples[j]; n += 1; }
      out[i] = n ? sum / n : 0;
    } else {
      out[i] = (samples[k] || 0) * (1 - f) + (samples[k + 1] ?? samples[k] ?? 0) * f;
    }
  }
  return out;
}

export function wavBytes(samples, rate) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i += 1) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  }
  return bytes;
}

export function envelope(samples, rate, frameSeconds = 0.01) {
  const size = Math.max(1, Math.round(rate * frameSeconds));
  const out = new Float32Array(Math.ceil(samples.length / size));
  for (let f = 0; f < out.length; f += 1) {
    const end = Math.min(samples.length, (f + 1) * size);
    let sum = 0;
    for (let i = f * size; i < end; i += 1) sum += samples[i] * samples[i];
    out[f] = Math.sqrt(sum / Math.max(1, end - f * size));
  }
  return out;
}

// Konuşma olan aralıklar (saniye). Kısa boşluklar birleştirilir; uzunlar "duraklama" sayılır.
export function speechSpans(samples, rate, { minGap = 0.14, minSpan = 0.05 } = {}) {
  const frame = 0.01;
  const env = envelope(samples, rate, frame);
  if (!env.length) return [];
  const sorted = Float32Array.from(env).sort();
  const peak = sorted[Math.floor(sorted.length * 0.98)] || 0;
  if (peak < 0.003) return [];
  const floor = sorted[Math.floor(sorted.length * 0.1)] || 0;
  const threshold = Math.max(Math.min(floor * 3, peak * 0.25), peak * 0.07);
  const spans = [];
  let start = -1;
  for (let f = 0; f <= env.length; f += 1) {
    const voiced = f < env.length && env[f] >= threshold;
    if (voiced && start < 0) start = f;
    if (!voiced && start >= 0) {
      const span = { start: start * frame, end: Math.min(f * frame, samples.length / rate) };
      const last = spans[spans.length - 1];
      if (last && span.start - last.end < minGap) last.end = span.end;
      else spans.push(span);
      start = -1;
    }
  }
  return spans.filter((s) => s.end - s.start >= minSpan);
}

// Sesin temel frekansı (Hz): öz ilinti ile, yalnızca sesli kareler; ortanca ve yayılım döner.
export function analyzePitch(samples, rate) {
  const low = 8000;
  const x = rate > low ? resample(samples, rate, low) : samples;
  const sr = Math.min(rate, low);
  const size = Math.round(sr * 0.04);
  const hop = Math.round(sr * 0.02);
  const minLag = Math.floor(sr / 400);
  const maxLag = Math.ceil(sr / 60);
  const env = envelope(x, sr, 0.04);
  const loud = Math.max(...env, 0) * 0.15;
  const found = [];
  for (let off = 0; off + size + maxLag < x.length; off += hop) {
    let energy = 0;
    for (let i = 0; i < size; i += 1) energy += x[off + i] * x[off + i];
    if (Math.sqrt(energy / size) < loud) continue;
    const scores = new Float32Array(maxLag + 1);
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      let ab = 0;
      let bb = 0;
      for (let i = 0; i < size; i += 1) {
        ab += x[off + i] * x[off + i + lag];
        bb += x[off + i + lag] * x[off + i + lag];
      }
      scores[lag] = ab / (Math.sqrt(energy * bb) || 1);
      best = Math.max(best, scores[lag]);
    }
    if (best < 0.55) continue;
    // En güçlüye yakın ilk tepe: yarım frekansa (oktav) kayma önlenir.
    for (let lag = minLag + 1; lag < maxLag; lag += 1) {
      if (scores[lag] >= best * 0.9 && scores[lag] >= scores[lag - 1] && scores[lag] >= scores[lag + 1]) {
        found.push(sr / lag);
        break;
      }
    }
  }
  if (found.length < 5) return { median: 0, low: 0, high: 0 };
  found.sort((a, b) => a - b);
  const at = (q) => found[Math.floor(q * (found.length - 1))];
  return { median: at(0.5), low: at(0.1), high: at(0.9) };
}

// Perdeyi bozmadan hızlandırma/yavaşlatma (WSOLA). factor > 1: daha kısa.
export function stretch(samples, rate, factor) {
  if (Math.abs(factor - 1) < 0.02 || samples.length < rate * 0.1) return samples;
  const size = Math.round(rate * 0.04);
  const half = size >> 1;
  const search = Math.round(rate * 0.012);
  const window = new Float32Array(size);
  for (let i = 0; i < size; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const out = new Float32Array(Math.round(samples.length / factor) + size);
  let previous = 0;
  for (let k = 0; k * half + size < out.length; k += 1) {
    const ideal = Math.round(k * half * factor);
    if (ideal + size + search >= samples.length) break;
    let best = ideal;
    if (k > 0) {
      const target = previous + half;
      let score = -Infinity;
      for (let d = -search; d <= search; d += 1) {
        const at = ideal + d;
        if (at < 0) continue;
        let s = 0;
        for (let i = 0; i < half; i += 4) s += samples[at + i] * (samples[target + i] || 0);
        if (s > score) { score = s; best = at; }
      }
    }
    for (let i = 0; i < size; i += 1) out[k * half + i] += samples[best + i] * (k === 0 && i < half ? 1 : window[i]);
    previous = best;
  }
  return out.subarray(0, Math.round(samples.length / factor));
}

// İki kanallı (sol, sağ, sol, sağ…) 16 bit örnekleri WAV dosyasının parçalarına çevirir.
export function wavStereo(interleaved, rate) {
  const head = wavBytes(new Float32Array(0), rate);
  const view = new DataView(head.buffer);
  const size = interleaved.length * 2;
  view.setUint32(4, 36 + size, true);
  view.setUint16(22, 2, true);
  view.setUint32(28, rate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint32(40, size, true);
  return [head, interleaved];
}
