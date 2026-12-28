// Otomatik mod: belirli aralıklarla tarar, yenileri kaydeder, istenirse video üretir.
// Ücretsiz hak bitince ilgili işi durdurur; hak yenilenince kaydedilmiş sıradan devam eder.
import { state, save, remember } from '../store.js';
import { searchAll, trendingAll, enabledSources } from '../sources/index.js';
import { makeScript } from '../ai/make.js';
import { produce } from '../media/produce.js';
import { jobs } from '../jobs.js';
import { call } from '../native.js';
import { LIMITS, roll, nextPtMidnight } from '../quota.js';

// Elle arama için kota payı bırakılır.
export const AUTO_SEARCH_RESERVE = 20;
const MAX_QUEUE = 200;
export const UNLIMITED = 1000;
const listeners = new Set();

export const today = (ts = Date.now()) => new Date(ts).toLocaleDateString('sv-SE');
const hm = (ts) => new Date(ts).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function produceItem(item, { signal, onProgress }) {
  const settings = structuredClone(state.settings);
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
    if (a.produce && engine.pending() && (a.producedDay !== today(now) || a.producedCount < engine.cap())) {
      due.push(Math.max(now + 5000, a.paused.ai || 0));
    }
    if (a.paused.youtube > now) due.push(a.paused.youtube);
    return Math.min(3600000, Math.max(5000, Math.min(...due) - now));
  },

  pending() {
    return state.auto.queue.find((id) => state.library.items[id] && !state.auto.processed[id]) || null;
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
    if (a.paused.youtube > now) sources = sources.filter((s) => s !== 'youtube');
    roll(state.usage, now);
    if (sources.includes('youtube') && a.topics.length && state.usage.search >= LIMITS.search - AUTO_SEARCH_RESERVE) {
      sources = sources.filter((s) => s !== 'youtube');
      a.paused.youtube = nextPtMidnight(now);
      engine.log(`YouTube arama hakkının otomatik mod payı doldu; ${hm(a.paused.youtube)} sonrasında devam edecek.`);
    }
    const results = a.topics.length
      ? await Promise.all(a.topics.slice(0, 10).map((q) => deps.searchAll({ q, sources, days: 7, sort: 'mixed' })))
      : [await deps.trendingAll({ sources })];
    let fresh = 0;
    for (const res of results) {
      if (res.quota) {
        a.paused.youtube = res.quota.retryAt;
        engine.log(`${res.quota.message} Devam zamanı: ${hm(res.quota.retryAt)}.`);
      }
      for (const e of res.errors.filter((x) => !res.quota || x.source !== 'youtube')) engine.log(`${e.source}: ${e.message}`);
      const added = remember(res.items, 'auto');
      fresh += added.length;
      for (const item of added) if (!a.processed[item.id] && !a.queue.includes(item.id)) a.queue.push(item.id);
    }
    a.queue = a.queue.filter((id) => state.library.items[id] && !a.processed[id]).slice(-MAX_QUEUE);
    a.lastRun = deps.now();
    engine.log(`Tarama bitti: ${fresh} yeni içerik kaydedildi.`);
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
    if (a.producedCount >= engine.cap() || (a.paused.ai || 0) > now) return;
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
      recordProduced({ title: script.title, result, sourceUrl: item.url });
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

export function recordProduced({ title, result, sourceUrl }) {
  state.library.produced.unshift({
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
}
