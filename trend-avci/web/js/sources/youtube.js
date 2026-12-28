import { getJson, HttpError, webUrl } from '../net.js';
import { spend, exhaust, QuotaError, nextPtMidnight } from '../quota.js';

const API = 'https://www.googleapis.com/youtube/v3';
const ID = /^[\w-]{11}$/;

export function parseDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
  if (!m) return 0;
  return (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Number(m[4] || 0);
}

async function api(path, params, usage, kind) {
  const u = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') u.searchParams.set(k, String(v));
  spend(usage, kind, 1);
  try {
    return await getJson(u.href, { auth: 'youtube' });
  } catch (err) {
    if (err instanceof HttpError && err.status === 403 && /quota|rateLimit/i.test(err.body)) {
      exhaust(usage, kind);
      throw new QuotaError('YouTube günlük ücretsiz kotası doldu.', nextPtMidnight());
    }
    if (err instanceof HttpError && (err.status === 400 || err.status === 403) && /API key|keyInvalid|accessNotConfigured|has not been used/i.test(err.body)) {
      throw new Error('YouTube anahtarı kabul edilmedi. Google Cloud’da "YouTube Data API v3" etkin olmalı.');
    }
    throw err;
  }
}

function toItem(v) {
  const s = v.snippet || {};
  const views = Number(v.statistics?.viewCount);
  return {
    id: `youtube:${v.id}`,
    source: 'youtube',
    kind: 'video',
    title: String(s.title || ''),
    url: `https://www.youtube.com/watch?v=${v.id}`,
    snippet: String(s.description || '').slice(0, 400),
    thumbnail: webUrl(s.thumbnails?.medium?.url || ''),
    author: String(s.channelTitle || ''),
    publishedAt: Date.parse(s.publishedAt) || 0,
    metric: Number.isFinite(views) ? views : 0,
    metricLabel: 'izlenme',
    duration: parseDuration(v.contentDetails?.duration),
    tags: (s.tags || []).slice(0, 15).map(String),
  };
}

async function details(ids, usage) {
  const clean = ids.filter((id) => ID.test(id)).slice(0, 50);
  if (!clean.length) return [];
  const res = await api('videos', { part: 'snippet,statistics,contentDetails', id: clean.join(',') }, usage, 'units');
  const byId = new Map((res.items || []).map((v) => [v.id, toItem(v)]));
  return clean.map((id) => byId.get(id)).filter(Boolean);
}

export async function search({ q = '', region = 'TR', lang = 'tr', order = 'viewCount', length = 'any', days = 0, max = 25, usage }) {
  const res = await api('search', {
    part: 'snippet', type: 'video', maxResults: max, order, regionCode: region, relevanceLanguage: lang, safeSearch: 'moderate', q,
    videoDuration: length === 'any' ? '' : length,
    publishedAfter: days ? new Date(Date.now() - days * 86400e3).toISOString() : '',
  }, usage, 'search');
  return details((res.items || []).map((i) => i.id?.videoId || ''), usage);
}

export async function popular({ region = 'TR', category = '', max = 25, usage }) {
  const res = await api('videos', {
    part: 'snippet,statistics,contentDetails', chart: 'mostPopular', regionCode: region, maxResults: max, videoCategoryId: category,
  }, usage, 'units');
  return (res.items || []).filter((v) => ID.test(v.id)).map(toItem);
}

export async function videoById({ id, usage }) {
  return (await details([id], usage))[0] || null;
}
