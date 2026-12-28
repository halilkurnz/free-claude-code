// Sahne görselleri ve klipleri: kullanıcının kendi dosyaları, Pexels / Pixabay (anahtarla),
// Wikimedia Commons (anahtarsız) veya uygulamanın çizdiği arka plan.
// Her görsel "gerektiğinde açılır"; böylece uzun videoda bellek dolmaz.
import { getJson, getBytes, plain, webUrl } from '../net.js';
import { probeVideo, stillFrame } from './clips.js';

const FREE_LICENSE = /^(cc0|public domain|pd\b|cc by(-sa)?( |$))/i;
const MAX_CLIP = 20 * 1024 * 1024; // telefonun yanıt sınırının altında

async function pexels(query, orientation) {
  const res = await getJson(`https://api.pexels.com/v1/search?per_page=12&orientation=${orientation}&query=${encodeURIComponent(query)}`, { auth: 'pexels' });
  return (res.photos || []).map((p) => ({
    url: p.src?.large2x || p.src?.large,
    credit: { text: `Fotoğraf: ${p.photographer} (Pexels)`, license: 'Pexels Lisansı', url: webUrl(p.url) },
  }));
}

async function pixabay(query, orientation) {
  const dir = orientation === 'portrait' ? 'vertical' : 'horizontal';
  const res = await getJson(`https://pixabay.com/api/?image_type=photo&safesearch=true&per_page=12&orientation=${dir}&q=${encodeURIComponent(query.slice(0, 90))}`, { auth: 'pixabay' });
  return (res.hits || []).map((h) => ({
    url: h.largeImageURL || h.webformatURL,
    credit: { text: `Görsel: ${h.user} (Pixabay)`, license: 'Pixabay İçerik Lisansı', url: webUrl(h.pageURL) },
  }));
}

async function commons(query) {
  const res = await getJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=15'
    + `&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime%7Csize&iiurlwidth=1600`);
  return Object.values(res.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .map((p) => p.imageinfo?.[0])
    .filter((i) => i && /image\/(jpeg|png)/.test(i.mime) && i.width >= 800 && FREE_LICENSE.test(i.extmetadata?.LicenseShortName?.value || ''))
    .map((i) => ({
      url: i.thumburl || i.url,
      credit: {
        text: `Görsel: ${plain(i.extmetadata?.Artist?.value) || 'Wikimedia Commons'}`.slice(0, 160),
        license: i.extmetadata.LicenseShortName.value,
        url: webUrl(i.descriptionurl),
      },
    }));
}

// En yakın 1280 genişlikli (dikeyde yükseklikli) sürümü seçer: kalite yeterli, indirme küçük.
export function pickRendition(files, orientation) {
  const usable = files.filter((f) => f.url && f.width && f.height);
  const score = (f) => {
    const long = Math.max(f.width, f.height);
    return (long < 960 ? 2000 : 0) + Math.abs(long - (orientation === 'portrait' ? 1920 : 1280));
  };
  return usable.filter((f) => !(f.size > MAX_CLIP)).sort((a, b) => score(a) - score(b))[0] || null;
}

async function pexelsVideo(query, orientation) {
  const res = await getJson(`https://api.pexels.com/videos/search?per_page=10&orientation=${orientation}&query=${encodeURIComponent(query)}`, { auth: 'pexels' });
  return (res.videos || []).map((v) => ({
    url: pickRendition((v.video_files || []).filter((f) => f.file_type === 'video/mp4').map((f) => ({ url: f.link, width: f.width, height: f.height, size: f.size })), orientation)?.url,
    credit: { text: `Video: ${v.user?.name || 'Pexels'} (Pexels)`, license: 'Pexels Lisansı', url: webUrl(v.url) },
  }));
}

async function pixabayVideo(query, orientation) {
  const res = await getJson(`https://pixabay.com/api/videos/?safesearch=true&per_page=10&q=${encodeURIComponent(query.slice(0, 90))}`, { auth: 'pixabay' });
  return (res.hits || []).map((h) => ({
    url: pickRendition(Object.values(h.videos || {}), orientation)?.url,
    credit: { text: `Video: ${h.user} (Pixabay)`, license: 'Pixabay İçerik Lisansı', url: webUrl(h.pageURL) },
  }));
}

const PHOTOS = { pexels, pixabay, commons };
const VIDEOS = { pexels: pexelsVideo, pixabay: pixabayVideo };

export async function decodeImage(blob) {
  const bitmap = await createImageBitmap(blob);
  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest <= 2600) return bitmap;
  const scale = 2600 / longest;
  const width = Math.round(bitmap.width * scale) || 2600;
  bitmap.close();
  return createImageBitmap(blob, { resizeWidth: width, resizeQuality: 'high' });
}

const imageVisual = (blob, credit) => ({ kind: 'image', credit, open: () => decodeImage(blob) });
const videoVisual = (blob, credit, start = 0, length = 0) => ({ kind: 'video', credit, blob, start, length });

async function loadImage(url, credit) {
  const { bytes, type } = await getBytes(url, { timeoutMs: 45000 });
  const blob = new Blob([bytes], { type: type || 'image/jpeg' });
  (await decodeImage(blob)).close(); // bozuk dosyayı şimdi ele
  return imageVisual(blob, credit);
}

async function loadVideo(url, credit) {
  const { bytes, type } = await getBytes(url, { timeoutMs: 120000 });
  const blob = new Blob([bytes], { type: type || 'video/mp4' });
  await probeVideo(blob);
  return videoVisual(blob, credit);
}

function hash(text) {
  let n = 2166136261;
  for (const ch of String(text)) n = Math.imul(n ^ ch.codePointAt(0), 16777619);
  return n >>> 0;
}

// İnternet veya görsel yoksa: konuya göre renklenen soyut arka plan.
export async function generated(seed, width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  let n = hash(seed);
  const rand = () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
  const hue = Math.floor(rand() * 360);
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, `hsl(${hue} 62% 22%)`);
  g.addColorStop(1, `hsl(${(hue + 55) % 360} 70% 10%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 9; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const r = (0.12 + rand() * 0.38) * Math.max(width, height);
    const c = ctx.createRadialGradient(x, y, 0, x, y, r);
    c.addColorStop(0, `hsl(${(hue + rand() * 90) % 360} 85% 60% / 0.28)`);
    c.addColorStop(1, 'hsl(0 0% 0% / 0)');
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, width, height);
  }
  return canvas.transferToImageBitmap();
}

export function chain(choice, keys) {
  if (choice === 'generated' || choice === 'own') return [];
  if (choice && choice !== 'auto') return [choice];
  return [keys.pexels ? 'pexels' : null, keys.pixabay ? 'pixabay' : null, 'commons'].filter(Boolean);
}

// Bir videodan k. sahne için alınacak parça. Her sahne farklı bir yerden başlar ve sahne boyunca
// akar; yalnızca videonun tamamı sahneden kısaysa başa döner.
export function clipWindow(duration, count, k, needed) {
  const slot = duration / count;
  const wanted = needed || slot;
  const start = Math.max(0, Math.min(k * slot, duration - wanted));
  return { slot, start, length: Math.max(0.5, Math.min(wanted, duration - start)) };
}

// Kullanıcının dosyaları sahnelere sırayla dağıtılır. Videolardan sahne sayısı kadar farklı an örneklenir.
export async function ownVisuals(files, count, { sampleAs = 'clip', seconds = [] } = {}) {
  const prepared = [];
  for (const f of files) {
    if (f.type.startsWith('image/')) prepared.push({ file: f, image: true });
    else prepared.push({ file: f, image: false, ...(await probeVideo(f)) });
  }
  if (!prepared.length) throw new Error('Kendi görsellerinden hiç dosya eklenmedi.');
  const owner = Array.from({ length: count }, (_, i) => prepared[i % prepared.length]);
  const used = new Map();
  const totals = owner.reduce((m, p) => m.set(p, (m.get(p) || 0) + 1), new Map());
  const credit = null;
  return owner.map((p, i) => {
    if (p.image) return imageVisual(p.file, credit);
    const k = used.get(p) || 0;
    used.set(p, k + 1);
    const { slot, start, length } = clipWindow(p.duration, totals.get(p), k, seconds[i]);
    const asFrame = sampleAs === 'frame' || (sampleAs === 'mixed' && i % 2 === 1);
    if (asFrame) return { kind: 'image', credit, open: () => stillFrame(p.file, k * slot + slot / 2) };
    return videoVisual(p.file, credit, start, length);
  });
}

export async function gatherVisuals(scenes, {
  choice = 'auto', media = 'photo', keys = {}, width, height, topic = '', own = [], sampleAs = 'clip', seconds = [], onProgress = () => {}, signal,
}) {
  if (choice === 'own') {
    const visuals = await ownVisuals(own, scenes.length, { sampleAs, seconds });
    onProgress(1);
    return { visuals, errors: [] };
  }
  const orientation = width < height ? 'portrait' : width > height ? 'landscape' : 'square';
  const used = new Set();
  const cache = new Map();
  const providers = chain(choice, keys);
  const errors = new Set();
  const out = [];
  const videoProviders = providers.filter((p) => VIDEOS[p]);
  if (media !== 'photo' && !videoProviders.length) errors.add('Video klip için Ayarlar bölümüne Pexels veya Pixabay anahtarı ekle; bu kez fotoğraf kullanıldı.');

  const find = async (kind, provider, query) => {
    const key = `${kind}|${provider}|${query}`;
    if (!cache.has(key)) cache.set(key, await (kind === 'video' ? VIDEOS : PHOTOS)[provider](query, orientation));
    return cache.get(key);
  };

  const pick = async (kind, list, queries) => {
    for (const provider of list) {
      for (const q of queries) {
        try {
          for (const candidate of await find(kind, provider, q)) {
            if (!candidate.url || used.has(candidate.url)) continue;
            used.add(candidate.url);
            try {
              return await (kind === 'video' ? loadVideo : loadImage)(candidate.url, candidate.credit);
            } catch (err) {
              errors.add(err.message);
            }
          }
        } catch (err) {
          errors.add(err.message);
          break;
        }
      }
    }
    return null;
  };

  for (let i = 0; i < scenes.length; i += 1) {
    signal?.throwIfAborted();
    const wanted = scenes[i].visual || topic;
    const queries = [...new Set([wanted, wanted.split(/\s+/).slice(0, 2).join(' '), wanted.split(/\s+/)[0], topic].filter(Boolean))];
    const wantVideo = media === 'video' || (media === 'mixed' && i % 2 === 0);
    let found = wantVideo ? await pick('video', videoProviders, queries) : null;
    if (!found) found = await pick('photo', providers, queries);
    if (!found) {
      const seed = `${wanted}-${i}`;
      found = { kind: 'image', credit: null, open: () => generated(seed, width, height) };
    }
    out.push(found);
    onProgress((i + 1) / scenes.length);
  }
  return { visuals: out, errors: [...errors] };
}
