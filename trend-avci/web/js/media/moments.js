// Uzun videoda önemli anları seçen saf işlevler (testte de çalışır).
// Girdi: çeyrek saniyelik ses düzeyleri ve seyrek görüntü değişimi ölçümleri. İçeriği "anlamaz", işaretlere bakar.
export const STEP = 0.25;

// lead: olayın an içindeki yeri (maçta golden önceki atak da görünsün diye sona yakın).
export const KINDS = {
  sport: { name: 'Maç, yarışma', hint: 'Seyircinin ve anlatıcının birden yükseldiği yerler', lead: 0.65, rise: 0.4, loud: 0.45, visual: 0.05, talk: 0.1 },
  film: { name: 'Film, dizi', hint: 'Sesin ve görüntünün hareketlendiği yerler', lead: 0.5, rise: 0.25, loud: 0.35, visual: 0.35, talk: 0.05 },
  talk: { name: 'Belgesel, konuşma', hint: 'Kesintisiz ve vurgulu konuşulan yerler', lead: 0.4, rise: 0.1, loud: 0.25, visual: 0.1, talk: 0.55 },
};

const clamp = (x) => Math.min(1, Math.max(0, x));
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

function prefix(values) {
  const sums = new Float64Array(values.length + 1);
  for (let i = 0; i < values.length; i += 1) sums[i + 1] = sums[i] + values[i];
  return (from, to) => {
    const a = Math.max(0, Math.min(values.length, from));
    const b = Math.max(a, Math.min(values.length, to));
    return b > a ? (sums[b] - sums[a]) / (b - a) : 0;
  };
}

export const toDb = (loud) => Float32Array.from(loud, (x) => 20 * Math.log10(Math.max(x, 1e-4)));

// Her çeyrek saniye için 0..1 arası işaretler ve toplam puan.
export function signals({ loud, visual = [], duration }, kind = 'sport') {
  const k = KINDS[kind] || KINDS.sport;
  const n = Math.max(1, Math.ceil(duration / STEP));
  const db = toDb(loud.length ? loud : [0]);
  const sorted = Float32Array.from(db).sort();
  const floor = quantile(sorted, 0.2);
  const mean = prefix(db);
  const per = (s) => Math.round(s / STEP);
  // Goller iki saatin binde biri kadar sürebilir: ölçek yalnız yüzdelikten değil, en gürültülü iki saniyeden de alınır.
  let burst = -Infinity;
  for (let i = 0; i < db.length; i += per(1)) burst = Math.max(burst, mean(i, i + per(2)));
  const usual = quantile(sorted, 0.99);
  const top = (usual + Math.max(usual, burst)) / 2;
  const range = top - floor;
  const heard = top > -60 && range > 1.5;

  const changes = visual.map((v) => v.change).sort((a, b) => a - b);
  const most = Math.max(quantile(changes, 0.98), (changes[changes.length - 1] || 0) * 0.5); // kısa süren hareket de ölçeği belirlesin
  const visualAt = new Float32Array(n);
  visual.forEach((v, i) => {
    const until = Math.min(n, per(visual[i + 1]?.t ?? duration));
    for (let j = per(v.t); j < until; j += 1) visualAt[j] = most > 0.004 ? clamp(v.change / most) : 0;
  });
  const visualMean = prefix(visualAt);

  const parts = { rise: new Float32Array(n), loud: new Float32Array(n), visual: new Float32Array(n), talk: new Float32Array(n) };
  const score = new Float32Array(n);
  const active = prefix(Float32Array.from(db, (x) => (x > floor + range * 0.35 && x > -50 ? 1 : 0)));
  // Ses yoksa puan yalnız görüntüden gelir.
  const weight = heard ? k : { rise: 0, loud: 0, visual: 1, talk: 0 };
  for (let i = 0; i < n; i += 1) {
    if (heard) {
      const now = mean(i - 2, i + per(2.5));
      parts.loud[i] = clamp((now - floor) / range);
      parts.rise[i] = clamp((now - mean(i - per(45), i - 2)) / Math.max(6, range * 0.6));
      parts.talk[i] = clamp((active(i - per(5), i + per(5)) - 0.4) / 0.6);
    }
    parts.visual[i] = visualMean(i - per(3), i + per(3));
    for (const p of Object.keys(parts)) score[i] += weight[p] * parts[p][i];
  }
  return { score, parts, db, heard, weight };
}

const REASONS = { rise: 'Ses birden yükseliyor', loud: 'Sesin en güçlü yerlerinden', visual: 'Görüntü çok hareketli', talk: 'Kesintisiz konuşma' };

// Sınırı yakındaki en sessiz yere çeker: cümle ya da tezahürat ortasından kesilmesin.
export function quietNear(db, time, reach = 1.5) {
  const at = Math.round(time / STEP);
  let best = at;
  let low = Infinity;
  for (let i = Math.max(0, at - Math.round(reach / STEP)); i <= Math.min(db.length - 1, at + Math.round(reach / STEP)); i += 1) {
    const cost = db[i] + Math.abs(i - at) * 0.15;
    if (cost < low) { low = cost; best = i; }
  }
  return best * STEP;
}

// Birbiriyle çakışmayan en iyi anlar, zaman sırasıyla. length: hedef süre (saniye).
export function findMoments(track, { kind = 'sport', count = 5, length = 15 } = {}) {
  const { duration } = track;
  const seconds = Math.min(length, duration);
  const s = signals(track, kind);
  const { lead } = KINDS[kind] || KINDS.sport;
  const open = Float32Array.from(s.score);
  // Uzun yayınlarda açılış jeneriği ve kapanış yazıları atlanır.
  if (duration > 1200) {
    open.fill(-1, 0, Math.round((duration * 0.01) / STEP));
    open.fill(-1, Math.round((duration * 0.96) / STEP));
  }
  const found = [];
  while (found.length < count) {
    let at = -1;
    for (let i = 0; i < open.length; i += 1) if (open[i] >= 0 && (at < 0 || open[i] > open[at])) at = i;
    if (at < 0) break;
    const peak = at * STEP;
    let start = Math.min(Math.max(0, peak - seconds * lead), duration - seconds);
    let end = start + seconds;
    if (s.heard) {
      const reach = Math.min(1.5, seconds / 8);
      if (start > 0) start = quietNear(s.db, start, reach);
      if (end < duration) end = Math.min(duration, quietNear(s.db, end, reach));
    }
    const near = Math.round(seconds / 2 / STEP);
    const clash = found.some((m) => start < m.end && end > m.start);
    if (!clash && end - start >= Math.min(3, duration)) {
      const why = Object.keys(REASONS).map((p) => [p, s.weight[p] * s.parts[p][at]]).filter(([, x]) => x > 0.05).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([p]) => REASONS[p]);
      found.push({ start, end, score: Math.round(clamp(s.score[at]) * 100), why });
      // Seçilenler videonun tek bir dakikasına yığılmasın.
      const spread = Math.round((duration * 0.04) / STEP);
      for (let i = Math.max(0, at - spread); i < Math.min(open.length, at + spread); i += 1) if (open[i] > 0) open[i] *= 0.75;
    }
    open.fill(-1, Math.max(0, at - (clash ? 2 : near)), at + (clash ? 2 : near) + 1);
  }
  return found.sort((a, b) => a.start - b.start);
}

// Elle düzeltme: an videonun içinde ve en az 2 saniye kalır.
export function nudge(moment, edge, by, duration) {
  const next = { ...moment, [edge]: moment[edge] + by };
  next.start = Math.max(0, next.start);
  next.end = Math.min(duration, next.end);
  return next.end - next.start >= 2 && next.end - next.start <= 180 ? next : moment;
}

// Yapay zekânın seçimi: geçersiz numaralar atılır, en çok "count" an kalır.
export function parsePicks(text, candidates, count) {
  let data;
  try {
    data = JSON.parse(String(text).slice(String(text).indexOf('{'), String(text).lastIndexOf('}') + 1));
  } catch {
    data = null;
  }
  if (!Array.isArray(data?.moments)) throw new Error('Yapay zekâ beklenen biçimde yanıt vermedi.');
  const line = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const used = new Set();
  const moments = [];
  for (const m of data.moments) {
    const i = Number(m?.n) - 1;
    if (!candidates[i] || used.has(i) || moments.length >= count) continue;
    used.add(i);
    moments.push({ ...candidates[i], title: line(m.title, 80), why: [line(m.why, 160), ...candidates[i].why].filter(Boolean).slice(0, 2) });
  }
  if (!moments.length) throw new Error('Yapay zekâ hiçbir an seçmedi.');
  const list = (x, n) => (Array.isArray(x) ? x.map((t) => line(t, 40)).filter(Boolean).slice(0, n) : []);
  return {
    moments: moments.sort((a, b) => a.start - b.start),
    title: line(data.title, 100), description: line(data.description, 1200), tags: list(data.tags, 15),
    hashtags: list(data.hashtags, 8).map((t) => `#${t.replace(/[^\p{L}\p{N}_]/gu, '')}`).filter((t) => t.length > 1),
  };
}
