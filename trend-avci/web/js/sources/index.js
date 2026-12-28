// Tüm kaynaklarda elle arama ve trend toplama.
import * as yt from './youtube.js';
import { trends, news, customFeed, COUNTRIES } from './feeds.js';
import * as wiki from './wiki.js';
import * as more from './more.js';
import { rate } from './score.js';
import { state, save } from '../store.js';

export const SOURCE_GROUPS = [
  ['Video ve trend', [['youtube', 'YouTube'], ['dailymotion', 'Dailymotion'], ['peertube', 'PeerTube (yalnız arama)'], ['archive', 'İnternet Arşivi (yalnız arama)'], ['trends', 'Google Trendler'], ['podcasts', 'Apple Podcast listesi']]],
  ['Haber', [['news', 'Google Haberler'], ['bing', 'Bing Haberler (yalnız arama)'], ...more.NEWS_FEEDS.map(([key, name]) => [key, name])]],
  ['Bilgi ve topluluk', [['wikipedia', 'Vikipedi'], ['mastodon', 'Mastodon gündemi'], ['lemmy', 'Lemmy forumları'], ['hn', 'Hacker News (teknoloji)'], ['rss', 'Eklediğim RSS akışları']]],
];
export const SOURCES = SOURCE_GROUPS.flatMap(([, list]) => list);
export const SOURCE_NAMES = { ...Object.fromEntries(SOURCES), link: 'Bağlantı' };

export const enabledSources = () => SOURCES.map(([k]) => k).filter((k) => (k === 'rss' ? state.settings.customFeeds.length > 0 : state.settings.sources[k]));

// Açık olan sitelerde aramayı tarayıcıda açmak için (ücretsiz API'si olmayanlar).
export const EXTERNAL = [
  ['YouTube', (q) => `https://www.youtube.com/results?search_query=${q}&sp=CAMSAhAB`],
  ['TikTok', (q) => `https://www.tiktok.com/search?q=${q}`],
  ['Instagram', (q) => `https://www.instagram.com/explore/search/keyword/?q=${q}`],
  ['Facebook', (q) => `https://www.facebook.com/search/videos/?q=${q}`],
  ['Reddit', (q) => `https://www.reddit.com/search/?q=${q}&sort=top`],
  ['X', (q) => `https://x.com/search?q=${q}`],
];

const lang = () => COUNTRIES[state.settings.country]?.lang || 'tr';

function byLength(items, length) {
  if (!length || length === 'any') return items;
  return items.filter((i) => {
    if (i.kind !== 'video') return true;
    if (length === 'short') return i.duration <= 240;
    if (length === 'medium') return i.duration > 240 && i.duration <= 1200;
    return i.duration > 1200;
  });
}

// Farklı kaynakların sayıları karşılaştırılamaz; "öne çıkanlar" her kaynaktan sırayla alır.
export function interleave(groups) {
  const out = [];
  for (let i = 0; groups.some((g) => i < g.length); i += 1) for (const g of groups) if (i < g.length) out.push(g[i]);
  return out;
}

export function arrange(groups, sort, query = '') {
  if (sort === 'recent') return groups.flat().sort((a, b) => b.publishedAt - a.publishedAt);
  if (sort === 'views') return groups.flat().sort((a, b) => b.metric - a.metric);
  if (sort === 'sources') return interleave(groups);
  return rate(groups.flat(), { query });
}

async function gather(tasks) {
  const settled = await Promise.allSettled(tasks.map(([, run]) => run()));
  const groups = [];
  const errors = [];
  let quota = null;
  settled.forEach((r, i) => {
    const source = tasks[i][0];
    if (r.status === 'fulfilled') groups.push(r.value);
    else {
      errors.push({ source, message: r.reason?.message || 'Hata' });
      if (r.reason?.code === 'QUOTA') quota = r.reason;
    }
  });
  return { groups, errors, quota };
}

export async function searchAll({ q, sources = enabledSources(), length = 'any', days = 0, sort = 'attention' }) {
  const usage = state.usage;
  const region = state.settings.country;
  const tasks = [];
  if (sources.includes('youtube')) tasks.push(['youtube', () => yt.search({ q, region, lang: lang(), order: days || sort === 'views' ? 'viewCount' : 'relevance', length, days, usage })]);
  if (sources.includes('news')) tasks.push(['news', () => news({ q, region, days })]);
  if (sources.includes('wikipedia')) tasks.push(['wikipedia', () => wiki.search({ q, lang: lang() })]);
  if (sources.includes('trends')) {
    tasks.push(['trends', async () => {
      const needle = q.toLocaleLowerCase('tr');
      return (await trends({ region })).filter((i) => `${i.title} ${i.snippet}`.toLocaleLowerCase('tr').includes(needle));
    }]);
  }
  if (sources.includes('hn')) tasks.push(['hn', () => wiki.hackerNews({ q })]);
  if (sources.includes('rss')) for (const f of state.settings.customFeeds) tasks.push(['rss', () => customFeed({ ...f, q })]);
  if (sources.includes('dailymotion')) tasks.push(['dailymotion', () => more.dailymotion({ q, lang: lang(), days })]);
  if (sources.includes('peertube')) tasks.push(['peertube', () => more.peertube({ q })]);
  if (sources.includes('archive')) tasks.push(['archive', () => more.archive({ q })]);
  if (sources.includes('bing')) tasks.push(['bing', () => more.bingNews({ q, region, lang: lang() })]);
  if (sources.includes('mastodon')) tasks.push(['mastodon', () => more.mastodon({ q })]);
  if (sources.includes('lemmy')) tasks.push(['lemmy', () => more.lemmy({ q })]);
  if (sources.includes('podcasts')) tasks.push(['podcasts', () => more.podcasts({ q, region })]);
  for (const feed of more.NEWS_FEEDS) if (sources.includes(feed[0])) tasks.push([feed[0], () => more.newsFeed(feed, { q })]);
  const res = await gather(tasks);
  await save('usage');
  return { items: arrange(res.groups.map((g) => byLength(g, length)), sort, q), errors: res.errors, quota: res.quota };
}

export async function trendingAll({ sources = enabledSources(), length = 'any', sort = 'attention', category = '' } = {}) {
  const usage = state.usage;
  const region = state.settings.country;
  const tasks = [];
  if (sources.includes('youtube')) {
    tasks.push(['youtube', () => (length === 'any'
      ? yt.popular({ region, category, usage })
      : yt.search({ region, lang: lang(), order: 'viewCount', length, days: 7, usage }))]);
  }
  if (sources.includes('trends')) tasks.push(['trends', () => trends({ region })]);
  if (sources.includes('news')) tasks.push(['news', () => news({ region })]);
  if (sources.includes('wikipedia')) tasks.push(['wikipedia', () => wiki.mostRead({ lang: lang() })]);
  if (sources.includes('hn')) tasks.push(['hn', () => wiki.hackerNews({})]);
  if (sources.includes('rss')) for (const f of state.settings.customFeeds) tasks.push(['rss', () => customFeed(f)]);
  if (sources.includes('dailymotion')) tasks.push(['dailymotion', () => more.dailymotion({ lang: lang() })]);
  if (sources.includes('mastodon')) tasks.push(['mastodon', () => more.mastodon({})]);
  if (sources.includes('lemmy')) tasks.push(['lemmy', () => more.lemmy({})]);
  if (sources.includes('podcasts')) tasks.push(['podcasts', () => more.podcasts({ region })]);
  for (const feed of more.NEWS_FEEDS) if (sources.includes(feed[0])) tasks.push([feed[0], () => more.newsFeed(feed)]);
  const res = await gather(tasks);
  await save('usage');
  return { items: arrange(res.groups.map((g) => byLength(g, length)), sort), errors: res.errors, quota: res.quota };
}

export { yt, COUNTRIES };
