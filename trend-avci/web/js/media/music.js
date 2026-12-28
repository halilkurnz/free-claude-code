// Telif sorunu çıkarmayan müzikler: Openverse ve Wikimedia Commons (ikisi de anahtarsız).
// Yalnızca CC0, kamu malı ve CC BY lisanslı kayıtlar listelenir. CC BY olanların kaynağı metin dosyasına yazılır.
import { getJson, getBytes, plain, webUrl, base64ToBytes } from '../net.js';
import { state } from '../store.js';
import { trackRender } from './audio.js';

export const MOODS = [
  ['calm ambient', 'Sakin'], ['upbeat happy', 'Neşeli'], ['cinematic', 'Sinematik'], ['inspiring piano', 'İlham verici'], ['lofi', 'Lo-fi'],
  ['electronic', 'Elektronik'], ['dark suspense', 'Gerilim'], ['epic orchestral', 'Görkemli'], ['acoustic guitar', 'Akustik'], ['documentary', 'Belgesel'],
];

const LICENSES = { cc0: 'CC0', pdm: 'Kamu malı', by: 'CC BY' };
const PLAYABLE = /^https:\/\/(upload\.wikimedia\.org|cdn\.freesound\.org|([a-z0-9-]+\.)+jamendo\.com)\//;
const MAX_FILE = 25 * 1024 * 1024;

async function openverse(q, page) {
  const params = new URLSearchParams({ q, category: 'music', license: 'cc0,pdm,by', page_size: '20', page: String(page) });
  const res = await getJson(`https://api.openverse.org/v1/audio/?${params}`);
  return (res.results || [])
    .filter((t) => LICENSES[t.license] && PLAYABLE.test(t.url) && !t.mature && !(t.duration < 20000))
    .map((t) => ({
      id: `openverse:${t.id}`, provider: 'Openverse', title: plain(t.title) || 'Adsız', creator: plain(t.creator) || 'Bilinmiyor',
      license: `${LICENSES[t.license]}${t.license === 'pdm' ? '' : ` ${t.license_version || ''}`}`.trim(), url: t.url,
      page: webUrl(t.foreign_landing_url), seconds: Math.round((t.duration || 0) / 1000), genres: (t.genres || []).slice(0, 3).map(String),
    }));
}

async function commons(q, page) {
  const res = await getJson('https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=20'
    + `&gsroffset=${(page - 1) * 20}&gsrsearch=${encodeURIComponent(`${q} music filetype:audio`)}&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime%7Csize`);
  return Object.values(res.query?.pages || {}).sort((a, b) => a.index - b.index).flatMap((p) => {
    const i = p.imageinfo?.[0];
    const license = i?.extmetadata?.LicenseShortName?.value || '';
    if (!i || !(/^(cc0|public domain|pd\b)/i.test(license) || /^cc by \d/i.test(license)) || i.size > MAX_FILE || (i.duration && i.duration < 20)) return [];
    if (!/ogg|mpeg|mp3|wav|flac|opus/.test(i.mime)) return [];
    return [{
      id: `commons:${p.pageid}`, provider: 'Wikimedia Commons', title: String(p.title).replace(/^File:|\.\w+$/g, ''),
      creator: plain(i.extmetadata?.Artist?.value).slice(0, 80) || 'Bilinmiyor', license, url: i.url, page: webUrl(i.descriptionurl), seconds: Math.round(i.duration || 0), genres: [],
    }];
  });
}

export async function searchMusic(q, page = 1) {
  const settled = await Promise.allSettled([openverse(q, page), commons(q, page)]);
  const items = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const failed = settled.filter((r) => r.status === 'rejected');
  if (!items.length && failed.length) {
    if (failed.some((r) => r.reason?.status === 429)) throw new Error('Müzik arşivinin ücretsiz arama sınırı şu an dolu. Biraz sonra tekrar dene ya da “Programın çaldığı müzik” seçeneğini kullan.');
    throw failed[0].reason;
  }
  return items;
}

const files = new Map();

export async function trackBytes(track) {
  if (!files.has(track.id)) {
    const { bytes } = await getBytes(track.url, { timeoutMs: 120000 });
    files.set(track.id, bytes);
    if (files.size > 6) files.delete(files.keys().next().value);
  }
  return files.get(track.id);
}

export const isFavorite = (track) => (state.settings.musicFavorites || []).some((t) => t.id === track.id);

export const trackCredit = (t) => ({ text: `Müzik: “${t.title}” – ${t.creator} (${t.provider})`, license: t.license, url: t.page });

// Videoda kullanılacak müziği hazırlar: { music, render?, credit?, note }
export async function prepareMusic(v) {
  if (v.music === 'none') return { music: 'none' };
  if (v.music === 'own') {
    const own = state.music;
    if (!own?.data) throw new Error('Kendi müziğin seçili ama dosya yok. Stüdyo’daki Müzik bölümünden dosyanı ekle.');
    return { music: 'own', render: await trackRender(base64ToBytes(own.data)), credit: { text: `Müzik: ${own.name} (senin dosyan)`, license: '', url: '' } };
  }
  if (v.music === 'track' || v.music === 'favorites') {
    const list = state.settings.musicFavorites || [];
    const track = v.music === 'track' ? v.musicTrack : list[Math.floor(Math.random() * list.length)];
    if (!track?.url) throw new Error('Henüz müzik seçilmedi. Stüdyo’daki Müzik bölümünden bir parça seç.');
    return { music: 'track', render: await trackRender(await trackBytes(track)), credit: trackCredit(track) };
  }
  return { music: v.music };
}
