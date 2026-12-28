// Vikipedi (en çok okunan yazılar) ve Hacker News.
import { getJson, plain, webUrl, HttpError } from '../net.js';

const SKIP = /^(Ana_Sayfa|Anasayfa|Main_Page|Hauptseite|Özel:|Special:|Vikipedi:|Wikipedia:|Dosya:|File:|Şablon:|Kategori:|Spezial:|Служебная:|Заглавная_страница)/;
const pad = (n) => String(n).padStart(2, '0');
const page = (lang, title) => `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;

export async function mostRead({ lang = 'tr' }) {
  let lastError;
  for (const back of [1, 2, 3]) {
    const d = new Date(Date.now() - back * 86400e3);
    const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/${lang}.wikipedia.org/all-access/${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`;
    try {
      const res = await getJson(url);
      return (res.items?.[0]?.articles || []).filter((a) => !SKIP.test(a.article)).slice(0, 30).map((a) => ({
        id: `wikipedia:${lang}:${a.article}`,
        source: 'wikipedia',
        kind: 'article',
        title: String(a.article).replaceAll('_', ' '),
        url: page(lang, a.article),
        snippet: '',
        author: 'Vikipedi',
        publishedAt: d.getTime(),
        metric: Number(a.views) || 0,
        metricLabel: 'okunma',
      }));
    } catch (err) {
      lastError = err;
      if (!(err instanceof HttpError && err.status === 404)) throw err;
    }
  }
  throw lastError;
}

export async function search({ q, lang = 'tr' }) {
  const res = await getJson(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=15&srsearch=${encodeURIComponent(q)}`);
  return (res.query?.search || []).map((r) => ({
    id: `wikipedia:${lang}:${String(r.title).replaceAll(' ', '_')}`,
    source: 'wikipedia',
    kind: 'article',
    title: String(r.title),
    url: page(lang, String(r.title)),
    snippet: plain(r.snippet),
    author: 'Vikipedi',
    publishedAt: Date.parse(r.timestamp) || 0,
    metric: 0,
    metricLabel: '',
  }));
}

export async function summary({ title, lang = 'tr' }) {
  const res = await getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`);
  return String(res.extract || '').slice(0, 1500);
}

export async function hackerNews({ q = '' }) {
  const url = q
    ? `https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=20&query=${encodeURIComponent(q)}`
    : 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=25';
  const res = await getJson(url);
  return (res.hits || []).map((h) => ({
    id: `hn:${h.objectID}`,
    source: 'hn',
    kind: 'article',
    title: String(h.title || ''),
    url: webUrl(h.url) || `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}`,
    snippet: '',
    author: 'Hacker News',
    publishedAt: Date.parse(h.created_at) || 0,
    metric: Number(h.points) || 0,
    metricLabel: 'puan',
  })).filter((i) => i.title);
}
