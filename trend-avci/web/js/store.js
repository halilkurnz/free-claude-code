// Uygulama verisi. Diske yalnızca şifreli kasa üzerinden yazılır.
import { call } from './native.js';

export const DEFAULTS = {
  settings: {
    country: 'TR',
    searches: { history: {}, favorites: [] },
    sources: {
      youtube: true, trends: true, news: true, wikipedia: true, hn: false,
      dailymotion: true, peertube: true, archive: true, podcasts: true, bing: true,
      trt: true, aa: true, ntv: true, hurriyet: true, sozcu: true, dw: true, euronews: true, webtekno: true,
      mastodon: true, lemmy: true,
    },
    customFeeds: [],
    ai: { provider: 'gemini', models: {}, customUrl: '' },
    video: {
      format: '9:16', quality: '1080', fps: 30, seconds: 75, fit: 'cover', zoom: 100,
      language: 'tr-TR', dialect: '', voiceEngine: 'native', voice: '', geminiVoice: 'Kore', geminiModel: 'gemini-3.8-flash-tts',
      elevenModel: 'eleven_multilingual_v2', elevenVoice: '', googleModel: 'Chirp3-HD', googleVoice: '', rate: 1, pitch: 1,
      longMinutes: 0, headline: true, progressBar: true,
      captions: true, captionStyle: 'bold', captionColor: '#ffffff', captionHighlight: '#ffd400', captionOutline: '#000000',
      captionBox: '#080a0e', captionBoxOpacity: 72, captionScale: 100, captionFont: 'system', captionUppercase: false,
      captionWords: 0, captionX: 0.5, captionY: 0, captionPosition: 'bottom', captionOffset: 0,
      subMode: 'main', subLanguage: '', subColor: '#ffe680', subScale: 70, subExport: [],
      music: 'calm', musicVolume: 25, visuals: 'auto', media: 'photo', sampleAs: 'clip',
    },
    brand: {
      name: '', color: '#f4622d', watermark: true,
      logo: '', logoPosition: 'tr', logoX: 0.85, logoY: 0.08, logoSize: 16, logoOpacity: 90,
    },
    security: { autoLockMin: 10, secureScreen: true },
  },
  library: { items: {}, produced: [] },
  auto: {
    enabled: false, intervalMin: 60, topics: [], produce: false, maxPerDay: 3, mode: 'original',
    processed: {}, queue: [], paused: {}, lastRun: 0, producedDay: '', producedCount: 0, log: [],
  },
  usage: { day: '', search: 0, units: 0 },
  notes: { list: [] },
  voice: { sample: '', consent: '', key: '', keyAt: 0, analysis: null, accepted: false },
};

export const state = {};
const listeners = new Set();

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function merge(base, saved) {
  if (!isObject(base) || !isObject(saved)) return saved === undefined ? structuredClone(base) : saved;
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(saved)) {
    if (k === '__proto__' || k === 'constructor') continue;
    out[k] = Object.hasOwn(base, k) ? merge(base[k], v) : v;
  }
  return out;
}

export async function loadAll() {
  for (const key of Object.keys(DEFAULTS)) {
    const { value } = await call('data.get', { key });
    let saved;
    try {
      saved = value ? JSON.parse(value) : undefined;
    } catch {
      saved = undefined;
    }
    state[key] = merge(DEFAULTS[key], saved);
  }
}

export function unload() {
  for (const k of Object.keys(state)) delete state[k];
}

export async function save(key) {
  if (!state[key]) return;
  await call('data.set', { key, value: JSON.stringify(state[key]) });
  for (const fn of listeners) fn(key);
}

export function onSave(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const LIBRARY_LIMIT = 1500;

// Yeni bulunanları önbelleğe ekler; var olanın sayısını günceller. Yeni eklenenleri döndürür.
export function remember(items, from) {
  const lib = state.library.items;
  const fresh = [];
  const now = Date.now();
  for (const item of items) {
    const old = lib[item.id];
    if (old) {
      Object.assign(old, item, { seenAt: now, saved: old.saved, from: old.from, firstSeen: old.firstSeen });
    } else {
      lib[item.id] = { ...item, from, firstSeen: now, seenAt: now, saved: false };
      fresh.push(lib[item.id]);
    }
  }
  const ids = Object.keys(lib);
  if (ids.length > LIBRARY_LIMIT) {
    ids.filter((id) => !lib[id].saved)
      .sort((a, b) => lib[a].seenAt - lib[b].seenAt)
      .slice(0, ids.length - LIBRARY_LIMIT)
      .forEach((id) => delete lib[id]);
  }
  return fresh;
}
