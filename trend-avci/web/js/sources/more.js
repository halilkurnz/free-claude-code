// Anahtar istemeyen ek kaynaklar: video siteleri, haber akışları, topluluklar.
import { getJson, getText, parseXml, plain, webUrl } from '../net.js';
import { customFeed } from './feeds.js';

const lower = (s) => String(s || '').toLocaleLowerCase('tr');
export const matching = (items, q) => (q ? items.filter((i) => lower(`${i.title} ${i.snippet}`).includes(lower(q))) : items);

const item = (source, key, data) => ({
  id: `${source}:${key}`.slice(0, 300), source, kind: 'article', snippet: '', author: '', publishedAt: 0, metric: 0, metricLabel: '', ...data,
});
const usable = (list) => list.filter((i) => i.title && i.url);

export async function dailymotion({ q = '', lang = 'tr', days = 0 }) {
  const params = new URLSearchParams({
    fields: 'id,title,description,url,views_total,created_time,duration,thumbnail_360_url,owner.screenname',
    limit: '25', sort: q ? 'relevance' : 'trending', family_filter: 'true',
  });
  if (q) params.set('search', q);
  else params.set('languages', lang);
  if (days) params.set('created_after', String(Math.floor(Date.now() / 1000) - days * 86400));
  const res = await getJson(`https://api.dailymotion.com/videos?${params}`);
  return usable((res.list || []).map((v) => item('dailymotion', v.id, {
    kind: 'video', title: plain(v.title), url: webUrl(v.url), snippet: plain(v.description).slice(0, 300),
    author: String(v['owner.screenname'] || ''), publishedAt: (Number(v.created_time) || 0) * 1000,
    metric: Number(v.views_total) || 0, metricLabel: 'izlenme', duration: Number(v.duration) || 0,
    thumbnail: webUrl(v.thumbnail_360_url),
  })));
}

export async function peertube({ q }) {
  const res = await getJson(`https://sepiasearch.org/api/v1/search/videos?count=20&nsfw=false&search=${encodeURIComponent(q)}`);
  return usable((res.data || []).filter((v) => !v.nsfw).map((v) => item('peertube', v.uuid, {
    kind: 'video', title: plain(v.name), url: webUrl(v.url), snippet: plain(v.description).slice(0, 300),
    author: String(v.channel?.displayName || v.account?.displayName || ''), publishedAt: Date.parse(v.publishedAt) || 0,
    metric: Number(v.views) || 0, metricLabel: 'izlenme', duration: Number(v.duration) || 0,
  })));
}

export async function archive({ q }) {
  const query = `(${q.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim()}) AND mediatype:movies`;
  const fields = ['identifier', 'title', 'downloads', 'publicdate', 'description', 'creator'].map((f) => `fl%5B%5D=${f}`).join('&');
  const res = await getJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&${fields}&sort%5B%5D=downloads+desc&rows=20&output=json`);
  const one = (x) => String((Array.isArray(x) ? x[0] : x) || '');
  return usable((res.response?.docs || []).map((d) => item('archive', d.identifier, {
    kind: 'video', title: plain(one(d.title)), url: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
    snippet: plain(one(d.description)).slice(0, 300), author: one(d.creator), publishedAt: Date.parse(d.publicdate) || 0,
    metric: Number(d.downloads) || 0, metricLabel: 'indirme',
  })));
}

// Bing bağlantıları kendi yönlendiricisinden geçer; asıl haber adresi "url" parametresindedir.
export function bingLink(raw) {
  try {
    const u = new URL(raw);
    if (u.hostname.endsWith('bing.com')) return webUrl(u.searchParams.get('url')) || webUrl(raw);
  } catch {
    return '';
  }
  return webUrl(raw);
}

export async function bingNews({ q, region = 'TR', lang = 'tr' }) {
  const xml = parseXml(await getText(`https://www.bing.com/news/search?format=rss&q=${encodeURIComponent(q)}&cc=${encodeURIComponent(region)}&setlang=${lang}`));
  const first = (node, name) => node.getElementsByTagNameNS('*', name)[0]?.textContent?.trim() || '';
  return usable([...xml.getElementsByTagName('item')].slice(0, 25).map((n) => {
    const url = bingLink(first(n, 'link'));
    return item('bing', url, {
      title: plain(first(n, 'title')), url, snippet: plain(first(n, 'description')).slice(0, 300),
      author: first(n, 'Source'), publishedAt: Date.parse(first(n, 'pubDate')) || 0,
    });
  }));
}

export async function mastodon({ q = '' }) {
  const res = await getJson('https://mastodon.social/api/v1/trends/links?limit=20');
  return matching(usable((Array.isArray(res) ? res : []).map((l) => item('mastodon', l.url, {
    title: plain(l.title), url: webUrl(l.url), snippet: plain(l.description).slice(0, 300), author: plain(l.provider_name),
    publishedAt: Date.parse(l.published_at) || 0,
    metric: (l.history || []).reduce((n, d) => n + (Number(d.uses) || 0), 0), metricLabel: 'paylaşım',
  }))), q);
}

export async function lemmy({ q = '' }) {
  const url = q
    ? `https://lemmy.world/api/v3/search?type_=Posts&sort=TopMonth&limit=25&q=${encodeURIComponent(q)}`
    : 'https://lemmy.world/api/v3/post/list?type_=All&sort=Hot&limit=25';
  const res = await getJson(url);
  return usable((res.posts || []).filter((p) => !p.post?.nsfw && !p.community?.nsfw).map((p) => item('lemmy', p.post.id, {
    title: plain(p.post.name), url: webUrl(p.post.url) || webUrl(p.post.ap_id), snippet: plain(p.post.body).slice(0, 300),
    author: String(p.community?.title || ''), publishedAt: Date.parse(p.post.published) || 0,
    metric: Number(p.counts?.score) || 0, metricLabel: 'puan',
  })));
}

export async function podcasts({ q = '', region = 'TR' }) {
  const res = await getJson(`https://rss.marketingtools.apple.com/api/v2/${region.toLowerCase()}/podcasts/top/50/podcasts.json`);
  return matching(usable((res.feed?.results || []).map((p, i) => item('podcasts', p.id, {
    title: plain(p.name), url: webUrl(p.url), author: plain(p.artistName),
    snippet: `Sırası: ${i + 1}. ${(p.genres || []).map((g) => g.name).join(', ')}`,
  }))), q);
}

// Hazır haber akışları: kimlik, ad, adres.
export const NEWS_FEEDS = [
  ['trt', 'TRT Haber', 'https://www.trthaber.com/sondakika.rss'],
  ['aa', 'Anadolu Ajansı', 'https://www.aa.com.tr/tr/rss/default?cat=guncel'],
  ['ntv', 'NTV', 'https://www.ntv.com.tr/gundem.rss'],
  ['hurriyet', 'Hürriyet', 'https://www.hurriyet.com.tr/rss/anasayfa'],
  ['sozcu', 'Sözcü', 'https://www.sozcu.com.tr/feeds-son-dakika'],
  ['dw', 'DW Türkçe', 'https://rss.dw.com/rdf/rss-tur-all'],
  ['euronews', 'Euronews Türkçe', 'https://tr.euronews.com/rss'],
  ['webtekno', 'Webtekno (teknoloji)', 'https://www.webtekno.com/rss.xml'],
];

export async function newsFeed([key, name, url], { q = '' } = {}) {
  const list = await customFeed({ url, name, q });
  return list.map((i) => ({ ...i, id: `${key}:${i.url || i.title}`.slice(0, 300), source: key }));
}
