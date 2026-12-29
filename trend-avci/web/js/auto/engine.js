// Otomatik mod: belirli aralıklarla tarar, yenileri kaydeder, istenirse video üretir.
// Ücretsiz hak bitince ilgili işi durdurur; hak yenilenince kaydedilmiş sıradan devam eder.
import { state, save, remember } from '../store.js';
import { searchAll, trendingAll, enabledSources } from '../sources/index.js';
import { makeScript } from '../ai/make.js';
import { produce } from '../media/produce.js';
import { jobs } from '../jobs.js';
import { call } from '../native.js';
import { LIMITS, roll, nextPtMidnight } from '../quota.js';
import { isDull, keywords, alike } from '../sources/score.js';
import { withTemplate } from '../templates.js';

// Elle arama için kota payı bırakılır.
export const AUTO_SEARCH_RESERVE = 20;
const MAX_QUEUE = 200;
export const UNLIMITED = 1000;
const listeners = new Set();

export const today = (ts = Date.now()) => new Date(ts).toLocaleDateString('sv-SE');
const hm = (ts) => new Date(ts).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function produceItem(item, { signal, onProgress }, how = 'auto') {
  const settings = withTemplate(structuredClone(state.settings), how === 'auto' ? state.auto.template : '');
  if (settings.video.voiceEngine === 'record') settings.video.voiceEngine = 'native';
  // Gözetimsiz üretimde kullanıcının dosyaları elde yok; arşiv görselleri kullanılır.
  if (settings.video.visuals === 'own') settings.video.visuals = 'auto';
  onProgress('Senaryo yazılıyor', 0.01);
  const script = await makeScript({
    item, mode: state.auto.mode, settings, signal,
    onProgress: (label, p) => onProgress(label, p * 0.05),
    onWait: (s) => onProgress(`Ücretsiz sınır: ${s} saniye bekleniyor`, 0.01),
  });
  return { script, result: await produce({ script, settings, sourceUrl: item.url, signal, onProgress }) };
}

export const deps = { searchAll, trendingAll, produceItem, now: () => Date.now() };

export const engine = {
  timer: null,
  running: false,
  working: false,
  nextAt: 0,

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  notify() {
    for (const fn of listeners) fn();
  },

  log(message) {
    state.auto.log.unshift({ at: deps.now(), message: String(message).slice(0, 300) });
    state.auto.log.length = Math.min(state.auto.log.length, 100);
    engine.notify();
  },

  async start() {
    state.auto.enabled = true;
    engine.running = true;
    await save('auto');
    call('ui.keepAwake', { on: true }).catch(() => {});
    engine.schedule(200);
  },

  async stop() {
    state.auto.enabled = false;
    engine.halt();
    engine.log('Otomatik mod durduruldu.');
    await save('auto');
  },

  // Kilitleme veya kapatma: ayarı değiştirmeden zamanlayıcıyı durdurur.
  halt() {
    engine.running = false;
    clearTimeout(engine.timer);
    engine.timer = null;
    engine.nextAt = 0;
    call('ui.keepAwake', { on: false }).catch(() => {});
    engine.notify();
  },

  resume() {
    if (!state.auto?.enabled || engine.running) return;
    engine.running = true;
    engine.log('Otomatik mod kaldığı yerden devam ediyor.');
    call('ui.keepAwake', { on: true }).catch(() => {});
    engine.schedule(1500);
  },

  schedule(delay) {
    clearTimeout(engine.timer);
    if (!engine.running) return;
    engine.nextAt = deps.now() + delay;
    engine.timer = setTimeout(() => engine.tick(), delay);
    engine.notify();
  },

  // Günlük video üst sınırı. "Sınırsız" yalnızca ücretsiz katmanlı sağlayıcılarda geçerlidir:
  // ücretli bir anahtarla gözetimsiz üretim fatura çıkarmasın diye 10'da durur.
  cap() {
    const max = state.auto.maxPerDay;
    if (max < UNLIMITED) return max;
    const { provider, models = {} } = state.settings.ai;
    const free = provider === 'gemini' || provider === 'groq' || (provider === 'openrouter' && /(:free|^openrouter\/free)$/.test(models.openrouter || 'openrouter/free'));
    return free ? max : 10;
  },

  nextDelay() {
    const a = state.auto;
    const now = deps.now();
    const due = [a.lastRun + a.intervalMin * 60000];
    if (a.produce && engine.pending() && engine.inHours(now) && (a.producedDay !== today(now) || a.producedCount < engine.cap())) {
      due.push(Math.max(now + 5000, a.paused.ai || 0));
    }
    if (a.paused.youtube > now) due.push(a.paused.youtube);
    return Math.min(3600000, Math.max(5000, Math.min(...due) - now));
  },

  // Sırada bekleyenler: elle öne alınanlar, sonra puanı yüksek olanlar.
  waiting() {
    const a = state.auto;
    const list = a.queue.filter((id) => state.library.items[id] && !a.processed[id]);
    const first = a.first || {};
    const score = (id) => (first[id] ? 1000 + first[id] / 1e13 : 0) + (a.order === 'score' ? state.library.items[id].score || 0 : 0);
    return a.order === 'score' || Object.keys(first).length ? [...list].sort((x, y) => score(y) - score(x)) : list;
  },

  pending() {
    const a = state.auto;
    return engine.waiting().find((id) => !a.approve || a.approved?.[id]) || null;
  },

  // Kuyruğa elle ekleme (Keşfet, Kayıtlar ve benzer öneriler buradan ekler).
  async enqueue(items) {
    const a = state.auto;
    const now = deps.now();
    remember(items, 'manual');
    for (const item of items) {
      delete a.processed[item.id];
      if (!a.queue.includes(item.id)) a.queue.push(item.id);
      (a.approved ||= {})[item.id] = now;
      (a.first ||= {})[item.id] = now;
    }
    await save('library');
    await save('auto');
    engine.notify();
  },

  async approve(id) {
    (state.auto.approved ||= {})[id] = deps.now();
    await save('auto');
    if (engine.running) engine.schedule(1000);
    engine.notify();
  },

  async skip(id) {
    state.auto.processed[id] = deps.now();
    await save('auto');
    engine.notify();
  },

  async promote(id) {
    (state.auto.first ||= {})[id] = deps.now();
    await save('auto');
    engine.notify();
  },

  // Üretim saatleri (örneğin yalnız gece). from === to ise her saat.
  inHours(ts = deps.now()) {
    const { hoursFrom: from = 0, hoursTo: to = 24 } = state.auto;
    if (from % 24 === to % 24) return true;
    const hour = new Date(ts).getHours();
    return from < to ? hour >= from && hour < to : hour >= from || hour < to;
  },

  // Sıkıcı, yasaklı, düşük puanlı ya da daha önce işlenmiş konuya benzeyenler sıraya alınmaz.
  wants(item, taken) {
    const a = state.auto;
    if ((item.score ?? 50) < a.minScore || isDull(item)) return false;
    const text = `${item.title} ${item.snippet || ''}`.toLocaleLowerCase('tr');
    if (String(a.block).split(',').map((w) => w.trim().toLocaleLowerCase('tr')).filter(Boolean).some((w) => text.includes(w))) return false;
    const keys = keywords(item.title);
    return !taken.some((k) => alike(k, keys));
  },

  async tick() {
    if (!engine.running || engine.working) return;
    engine.working = true;
    engine.notify();
    try {
      const a = state.auto;
      if (deps.now() - a.lastRun >= a.intervalMin * 60000 - 1000) await engine.collect();
      if (engine.running && a.produce) await engine.produceNext();
    } catch (err) {
      engine.log(`Hata: ${err.message}`);
    } finally {
      engine.working = false;
      if (state.auto && engine.running) engine.schedule(engine.nextDelay());
      engine.notify();
    }
  },

  async collect() {
    const a = state.auto;
    const now = deps.now();
    let sources = enabledSources();
    if (a.sources?.length) sources = sources.filter((s) => a.sources.includes(s));
    if (a.paused.youtube > now) sources = sources.filter((s) => s !== 'youtube');
    roll(state.usage, now);
    if (sources.includes('youtube') && a.topics.length && state.usage.search >= LIMITS.search - AUTO_SEARCH_RESERVE) {
      sources = sources.filter((s) => s !== 'youtube');
      a.paused.youtube = nextPtMidnight(now);
      engine.log(`YouTube arama hakkının otomatik mod payı doldu; ${hm(a.paused.youtube)} sonrasında devam edecek.`);
    }
    const results = a.topics.length
      ? await Promise.all(a.topics.slice(0, 10).map((q) => deps.searchAll({ q, sources, days: a.days || 0, sort: 'attention' })))
      : [await deps.trendingAll({ sources })];
    let fresh = 0;
    let queued = 0;
    const taken = [
      ...state.library.produced.slice(0, 100).map((p) => keywords(p.title)),
      ...a.queue.filter((id) => state.library.items[id]).map((id) => keywords(state.library.items[id].title)),
    ];
    for (const res of results) {
      if (res.quota) {
        a.paused.youtube = res.quota.retryAt;
        engine.log(`${res.quota.message} Devam zamanı: ${hm(res.quota.retryAt)}.`);
      }
      for (const e of res.errors.filter((x) => !res.quota || x.source !== 'youtube')) engine.log(`${e.source}: ${e.message}`);
      const added = remember(res.items, 'auto');
      fresh += added.length;
      for (const item of added) {
        if (a.processed[item.id] || a.queue.includes(item.id) || !engine.wants(item, taken)) continue;
        a.queue.push(item.id);
        taken.push(keywords(item.title));
        queued += 1;
      }
    }
    a.queue = a.queue.filter((id) => state.library.items[id] && !a.processed[id]);
    if (a.queue.length > MAX_QUEUE) a.queue = engine.waiting().slice(0, MAX_QUEUE);
    for (const map of [a.approved ||= {}, a.first ||= {}]) for (const id of Object.keys(map)) if (!a.queue.includes(id)) delete map[id];
    a.lastRun = deps.now();
    engine.log(`Tarama bitti: ${fresh} yeni içerik bulundu, ilgi çekici ${queued} tanesi sıraya alındı.`);
    await save('library');
    await save('auto');
  },

  async produceNext() {
    const a = state.auto;
    const now = deps.now();
    if (a.producedDay !== today(now)) {
      a.producedDay = today(now);
      a.producedCount = 0;
    }
    if (a.producedCount >= engine.cap() || (a.paused.ai || 0) > now || !engine.inHours(now)) return;
    const id = engine.pending();
    if (!id) return;
    if (state.settings.ai.provider === 'offline') {
      a.produce = false;
      engine.log('Otomatik üretim için Ayarlar’dan bir yapay zekâ sağlayıcısı seç. Üretim kapatıldı.');
      await save('auto');
      return;
    }
    const item = state.library.items[id];
    engine.log(`Üretiliyor: ${item.title}`);
    try {
      const { script, result } = await jobs.run(`Otomatik: ${item.title}`, (ctx) => deps.produceItem(item, ctx));
      a.processed[id] = deps.now();
      a.producedCount += 1;
      a.failStreak = 0;
      recordProduced({ title: script.title, result, sourceUrl: item.url, script, from: 'auto' });
      engine.log(`Video hazır: ${result.video.name}`);
      await save('library');
    } catch (err) {
      if (err.code === 'RATE' || err.code === 'QUOTA') {
        a.paused.ai = err.retryAt;
        engine.log(`${err.message} Devam zamanı: ${hm(err.retryAt)}.`);
      } else if (err.name === 'AbortError') {
        a.processed[id] = deps.now();
        engine.log('Üretim iptal edildi.');
      } else if (err.code === 'NO_KEY' || (err.code === 'HTTP' && ([401, 403].includes(err.status) || /api.?key/i.test(err.message)))) {
        a.produce = false;
        engine.log(`${err.message} Otomatik üretim kapatıldı; anahtarını Ayarlar’dan kontrol et.`);
      } else if (err.code === 'LOCKED') {
        engine.log('Kasa kilitlendi; üretim bekliyor.');
      } else {
        // Bağlantı veya sunucu kaynaklı sorunlarda içerik kuyrukta kalır; art arda 3 hatada ara verilir.
        const temporary = ['OFFLINE', 'NETWORK', 'TIMEOUT'].includes(err.code) || (err.code === 'HTTP' && err.status >= 500);
        a.failStreak = (a.failStreak || 0) + 1;
        if (!temporary || a.failStreak >= 6) a.processed[id] = deps.now();
        engine.log(`Üretilemedi (${item.title}): ${err.message}`);
        if (temporary || a.failStreak >= 3) {
          const minutes = temporary ? 10 : 30;
          a.paused.ai = deps.now() + minutes * 60000;
          engine.log(`${minutes} dakika sonra yeniden denenecek.`);
        }
      }
    }
    const ids = Object.keys(a.processed);
    if (ids.length > 2000) for (const old of ids.slice(0, ids.length - 2000)) delete a.processed[old];
    await save('auto');
  },
};

export function recordProduced({ title, result, sourceUrl, script = null, from = 'studio' }) {
  const v = state.settings.video;
  state.library.produced.unshift({
    id: `v${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`,
    from,
    folder: result.folder?.path || '',
    files: [result.video, result.text, result.srt, ...(result.extraSubtitles || [])].filter(Boolean).map((f) => f.name),
    tags: (script?.tags || []).slice(0, 15),
    language: v.language,
    // Senaryo saklanır: video sonradan yeniden düzenlenebilir.
    script: script && script.scenes.length <= 60 ? script : null,
    title,
    name: result.video.name,
    path: result.video.path,
    textPath: result.text.path,
    seconds: Math.round(result.duration),
    size: `${result.width}×${result.height}`,
    at: Date.now(),
    sourceUrl: sourceUrl || '',
  });
  state.library.produced.length = Math.min(state.library.produced.length, 300);
  state.library.produced.slice(120).forEach((p) => { p.script = null; });
  return state.library.produced[0];
}
