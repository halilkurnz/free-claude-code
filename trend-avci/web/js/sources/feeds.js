// Google Trends, Google Haberler ve kullanıcının eklediği RSS/Atom akışları.
import { getText, parseXml, plain, webUrl } from '../net.js';

export const COUNTRIES = {
  TR: { name: 'Türkiye', lang: 'tr' },
  US: { name: 'ABD', lang: 'en' },
  GB: { name: 'Birleşik Krallık', lang: 'en' },
  DE: { name: 'Almanya', lang: 'de' },
  FR: { name: 'Fransa', lang: 'fr' },
  ES: { name: 'İspanya', lang: 'es' },
  RU: { name: 'Rusya', lang: 'ru' },
  AZ: { name: 'Azerbaycan', lang: 'az' },
  SA: { name: 'Suudi Arabistan', lang: 'ar' },
  EG: { name: 'Mısır', lang: 'ar' },
};

const first = (node, name) => node.getElementsByTagNameNS('*', name)[0]?.textContent?.trim() || '';

export function parseTraffic(text) {
  const m = /([\d.,]+)\s*([KkMm]|B\b|Mn)?/.exec(String(text || ''));
  if (!m) return 0;
  const unit = (m[2] || '').toUpperCase();
  if (!unit) return Number(m[1].replace(/[.,]/g, '')) || 0;
  const base = Number(m[1].replace(',', '.')) || 0;
  return Math.round(base * (unit === 'K' || unit === 'B' ? 1e3 : 1e6));
}

export async function trends({ region = 'TR' }) {
  const xml = parseXml(await getText(`https://trends.google.com/trending/rss?geo=${encodeURIComponent(region)}`));
  return [...xml.getElementsByTagName('item')].slice(0, 30).map((item) => {
    const title = first(item, 'title');
    const news = [...item.getElementsByTagNameNS('*', 'news_item')].slice(0, 4).map((n) => ({
      title: plain(first(n, 'news_item_title')),
      url: webUrl(first(n, 'news_item_url')),
      source: first(n, 'news_item_source'),
    }));
    return {
      id: `trends:${region}:${title.toLocaleLowerCase('tr')}`,
      source: 'trends',
      kind: 'topic',
      title,
      url: news[0]?.url || `https://trends.google.com/trending?geo=${region}`,
      snippet: news.map((n) => n.title).join(' • '),
      author: 'Google Trendler',
      publishedAt: Date.parse(first(item, 'pubDate')) || 0,
      metric: parseTraffic(first(item, 'approx_traffic')),
      metricLabel: 'arama',
      related: news,
    };
  }).filter((i) => i.title);
}

export async function news({ q = '', region = 'TR', days = 0 }) {
  const lang = COUNTRIES[region]?.lang || 'tr';
  const tail = `hl=${lang}&gl=${encodeURIComponent(region)}&ceid=${encodeURIComponent(region)}:${lang}`;
  const url = q
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(days ? `${q} when:${days}d` : q)}&${tail}`
    : `https://news.google.com/rss?${tail}`;
  const xml = parseXml(await getText(url));
  return [...xml.getElementsByTagName('item')].slice(0, 30).map((item) => {
    const publisher = first(item, 'source');
    let title = plain(first(item, 'title'));
    if (publisher && title.endsWith(` - ${publisher}`)) title = title.slice(0, -(publisher.length + 3));
    const link = webUrl(first(item, 'link'));
    return {
      id: `news:${first(item, 'guid') || link}`.slice(0, 300),
      source: 'news',
      kind: 'article',
      title,
      url: link,
      snippet: plain(first(item, 'description')).slice(0, 300),
      author: publisher,
      publishedAt: Date.parse(first(item, 'pubDate')) || 0,
      metric: 0,
      metricLabel: '',
    };
  }).filter((i) => i.title && i.url);
}

export async function customFeed({ url, name = '', q = '' }) {
  const xml = parseXml(await getText(url));
  let nodes = [...xml.getElementsByTagName('item')];
  if (!nodes.length) nodes = [...xml.getElementsByTagName('entry')];
  const needle = q.toLocaleLowerCase('tr');
  return nodes.slice(0, 50).map((n) => {
    const linkNode = [...n.getElementsByTagName('link')].find((l) => !l.getAttribute('rel') || l.getAttribute('rel') === 'alternate');
    const link = webUrl(linkNode?.getAttribute('href') || linkNode?.textContent?.trim() || '');
    const title = plain(first(n, 'title'));
    const snippet = plain(first(n, 'description') || first(n, 'summary') || first(n, 'content')).slice(0, 300);
    return {
      id: `rss:${link || title}`.slice(0, 300),
      source: 'rss',
      kind: 'article',
      title,
      url: link,
      snippet,
      author: name || new URL(url).hostname,
      publishedAt: Date.parse(first(n, 'pubDate') || first(n, 'published') || first(n, 'updated')) || 0,
      metric: 0,
      metricLabel: '',
    };
  }).filter((i) => i.title && (!needle || `${i.title} ${i.snippet}`.toLocaleLowerCase('tr').includes(needle)));
}
