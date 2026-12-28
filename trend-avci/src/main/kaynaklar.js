// Arama kaynakları. Her kaynak: al(kapi, istek) -> öğe listesi. istek.sorgu boşsa trend listesi istenir.
import { beslemeOku, duzMetin, httpsAdres, isoTarih, sade, sayi } from './metin.js';

const RSS = 'application/rss+xml, application/xml, text/xml';
const ADET = 25;
export const ULKELER = ['TR', 'US', 'GB', 'DE', 'FR', 'ES', 'IT', 'NL', 'AZ', 'RU', 'SA', 'BR', 'JP', 'IN'];
export const DILLER = ['tr', 'en', 'de', 'fr', 'es', 'it', 'nl', 'az', 'ru', 'ar', 'pt', 'ja', 'hi'];
export const ANAHTARLAR = {
  youtube: { ad: 'YouTube Data API', host: 'www.googleapis.com', baslik: 'x-goog-api-key' },
};

const adres = (taban, p) => {
  const u = new URL(taban);
  for (const [k, v] of Object.entries(p)) if (v !== null && v !== undefined && v !== '') u.searchParams.append(k, v);
  return u.href;
};
const gunOnce = (gun) => new Date(Date.now() - gun * 86_400_000);
const icerir = (sorgu) => {
  const s = sade(sorgu).split(/\s+/).filter(Boolean);
  return (o) => {
    const m = sade(`${o.baslik} ${o.ozet ?? ''}`);
    return s.every((k) => m.includes(k));
  };
};

function sureOku(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '');
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : null;
}

/** Akışlar aramayı desteklemez: son haberler içinde sözcük aranır. */
function besleme(url) {
  return async (kapi, { sorgu }) => {
    const l = beslemeOku(await kapi.al(url, { tur: RSS }));
    return (sorgu ? l.filter(icerir(sorgu)) : l).slice(0, ADET);
  };
}

const haber = (kimlik, ad, url) => ({ kimlik, ad, grup: 'haber', host: [new URL(url).hostname], al: besleme(url) });

async function youtube(kapi, { sorgu, ulke, dil, gun, sure }) {
  const taban = 'https://www.googleapis.com/youtube/v3/';
  const s = { anahtar: 'youtube' };
  let v;
  if (sorgu) {
    const r = await kapi.json(adres(`${taban}search`, {
      part: 'id', type: 'video', q: sorgu, maxResults: ADET, order: 'viewCount', regionCode: ulke, relevanceLanguage: dil,
      publishedAfter: gun ? gunOnce(gun).toISOString().replace(/\.\d+Z/, 'Z') : null,
      videoDuration: { kisa: 'short', orta: 'medium', uzun: 'long' }[sure],
    }), s);
    const kimlikler = (r.items ?? []).map((x) => x.id?.videoId).filter(Boolean);
    if (!kimlikler.length) return [];
    v = await kapi.json(adres(`${taban}videos`, { part: 'snippet,statistics,contentDetails', id: kimlikler.join(',') }), s);
  } else {
    v = await kapi.json(adres(`${taban}videos`, {
      part: 'snippet,statistics,contentDetails', chart: 'mostPopular', regionCode: ulke, maxResults: ADET,
    }), s);
  }
  return (v.items ?? []).map((x) => ({
    baslik: x.snippet?.title, ozet: x.snippet?.description, sahip: x.snippet?.channelTitle,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(x.id)}`, tarih: isoTarih(x.snippet?.publishedAt),
    sayi: sayi(x.statistics?.viewCount), birim: 'izlenme', sure: sureOku(x.contentDetails?.duration),
  }));
}

async function dailymotion(kapi, { sorgu, ulke, dil, gun }) {
  const r = await kapi.json(adres('https://api.dailymotion.com/videos', {
    country: sorgu ? null : ulke.toLowerCase(), created_after: gun ? Math.floor(gunOnce(gun) / 1000) : null,
    fields: 'created_time,description,duration,id,owner.screenname,title,url,views_total',
    languages: dil, limit: ADET, search: sorgu, sort: sorgu ? 'visited' : 'trending',
  }));
  return (r.list ?? []).map((x) => ({
    baslik: x.title, ozet: x.description, sahip: x['owner.screenname'], url: x.url, tarih: isoTarih(x.created_time),
    sayi: sayi(x.views_total), birim: 'izlenme', sure: sayi(x.duration),
  }));
}

async function peertube(kapi, { sorgu, dil, gun }) {
  const r = await kapi.json(adres('https://sepiasearch.org/api/v1/search/videos', {
    search: sorgu, count: ADET, sort: '-match', 'languageOneOf[]': dil, startDate: gun ? gunOnce(gun).toISOString() : null,
  }));
  return (r.data ?? []).map((x) => ({
    baslik: x.name, ozet: x.description, sahip: x.channel?.displayName, url: x.url, tarih: isoTarih(x.publishedAt),
    sayi: sayi(x.views), birim: 'izlenme', sure: sayi(x.duration),
  }));
}

async function arsiv(kapi, { sorgu, gun }) {
  // Lucene işleçleri etkisizleştirilir: yalnız sözcükler aranır.
  const sozcukler = sorgu.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  if (!sozcukler) return [];
  const u = new URL('https://archive.org/advancedsearch.php');
  const tarih = gun ? ` AND publicdate:[${gunOnce(gun).toISOString().slice(0, 10)} TO 9999-12-31]` : '';
  u.searchParams.set('q', `(${sozcukler.toLowerCase()}) AND mediatype:movies${tarih}`);
  for (const f of ['identifier', 'title', 'description', 'downloads', 'publicdate', 'creator']) u.searchParams.append('fl[]', f);
  u.searchParams.set('sort[]', 'downloads desc');
  u.searchParams.set('rows', ADET);
  u.searchParams.set('output', 'json');
  const r = await kapi.json(u.href);
  const tek = (x) => (Array.isArray(x) ? x[0] : x);
  return (r.response?.docs ?? []).map((x) => ({
    baslik: tek(x.title), ozet: tek(x.description), sahip: tek(x.creator),
    url: `https://archive.org/details/${encodeURIComponent(x.identifier)}`, tarih: isoTarih(x.publicdate),
    sayi: sayi(x.downloads), birim: 'indirme',
  }));
}

async function googleTrendler(kapi, { sorgu, ulke }) {
  const l = beslemeOku(await kapi.al(adres('https://trends.google.com/trending/rss', { geo: ulke }), { tur: RSS }));
  return l.map((x) => ({
    baslik: x.baslik, ozet: x.haberBaslik, tarih: x.tarih, birim: 'arama',
    url: x.haberUrl ?? adres('https://trends.google.com/trending', { geo: ulke }),
    sayi: sayi((x.trafik ?? '').replace(/\D/g, '')),
  })).filter(sorgu ? icerir(sorgu) : () => true);
}

async function applePodcast(kapi, { sorgu, ulke }) {
  const r = await kapi.json(`https://rss.marketingtools.apple.com/api/v2/${ulke.toLowerCase()}/podcasts/top/50/podcasts.json`);
  return (r.feed?.results ?? []).map((x, i) => ({
    baslik: x.name, sahip: x.artistName, ozet: `Ülke listesinde ${i + 1}. sırada`, url: x.url, tarih: null,
  })).filter(sorgu ? icerir(sorgu) : () => true).slice(0, ADET);
}

async function googleHaberler(kapi, { sorgu, ulke, dil, gun }) {
  const q = sorgu ? `${sorgu}${gun ? ` when:${gun}d` : ''}` : null;
  const url = adres(`https://news.google.com/rss${q ? '/search' : ''}`, { q, hl: dil, gl: ulke, ceid: `${ulke}:${dil}` });
  return beslemeOku(await kapi.al(url, { tur: RSS })).slice(0, ADET).map((x) => ({
    ...x, ozet: '', baslik: x.sahip && x.baslik.endsWith(` - ${x.sahip}`) ? x.baslik.slice(0, -x.sahip.length - 3) : x.baslik,
  }));
}

async function bingHaberler(kapi, { sorgu, ulke, dil }) {
  const url = adres('https://www.bing.com/news/search', { q: sorgu, format: 'rss', cc: ulke, setlang: dil });
  return beslemeOku(await kapi.al(url, { tur: RSS })).slice(0, ADET);
}

async function vikipedi(kapi, { sorgu, dil }) {
  const site = `https://${dil}.wikipedia.org`;
  if (sorgu) {
    const r = await kapi.json(adres(`${site}/w/api.php`, { action: 'query', list: 'search', srsearch: sorgu, srlimit: ADET, format: 'json' }));
    return (r.query?.search ?? []).map((x) => ({
      baslik: x.title, ozet: x.snippet, url: `${site}/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}`,
      tarih: isoTarih(x.timestamp),
    }));
  }
  // Okunma listesi bir-iki gün geriden yayımlanır.
  for (const gun of [1, 2]) {
    const t = gunOnce(gun).toISOString().slice(0, 10);
    try {
      const r = await kapi.json(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/${dil}.wikipedia/all-access/${t.replaceAll('-', '/')}`);
      return (r.items?.[0]?.articles ?? [])
        .filter((x) => !/^[^_:]+:[^_]/.test(x.article) && !/^(Ana_Sayfa|Main_Page|-)$/.test(x.article))
        .slice(0, ADET)
        .map((x) => ({
          baslik: x.article.replace(/_/g, ' '), url: `${site}/wiki/${encodeURIComponent(x.article)}`,
          tarih: isoTarih(t), sayi: sayi(x.views), birim: 'okunma',
        }));
    } catch (e) {
      if (e.kod !== 'yok' || gun === 2) throw e;
    }
  }
}

async function mastodon(kapi, { sorgu, dil }) {
  const etiket = sorgu.replace(/[^\p{L}\p{N}_]/gu, '');
  if (sorgu && !etiket) return [];
  const yol = sorgu ? `timelines/tag/${encodeURIComponent(etiket)}` : 'trends/statuses';
  const r = await kapi.json(`https://mastodon.social/api/v1/${yol}?limit=40`);
  const l = r.filter((x) => !x.sensitive);
  const dilde = l.filter((x) => x.language === dil);
  return (dilde.length ? dilde : l).slice(0, ADET).map((x) => ({
    baslik: duzMetin(x.content, 140) || duzMetin(x.card?.title, 140), sahip: x.account?.acct, url: x.url,
    tarih: isoTarih(x.created_at), sayi: (sayi(x.favourites_count) ?? 0) + (sayi(x.reblogs_count) ?? 0), birim: 'etkileşim',
  }));
}

async function lemmy(kapi, { sorgu, gun }) {
  const taban = 'https://lemmy.world/api/v3/';
  const sort = !sorgu || gun === 1 ? 'TopDay' : { 7: 'TopWeek', 30: 'TopMonth', 365: 'TopYear' }[gun] ?? 'TopAll';
  const r = await kapi.json(sorgu
    ? adres(`${taban}search`, { q: sorgu, type_: 'Posts', sort, limit: ADET })
    : adres(`${taban}post/list`, { sort, type_: 'All', limit: ADET }));
  return (r.posts ?? []).filter((x) => !x.post.nsfw).map((x) => ({
    baslik: x.post.name, ozet: x.post.body, sahip: x.community?.title, url: x.post.ap_id,
    tarih: isoTarih(x.post.published), sayi: sayi(x.counts?.score), birim: 'puan',
  }));
}

async function hackerNews(kapi, { sorgu, gun }) {
  const r = await kapi.json(adres('https://hn.algolia.com/api/v1/search', {
    query: sorgu, tags: sorgu ? 'story' : 'front_page', hitsPerPage: ADET,
    numericFilters: gun ? `created_at_i>${Math.floor(gunOnce(gun) / 1000)}` : null,
  }));
  return (r.hits ?? []).map((x) => ({
    baslik: x.title, sahip: x.author, url: `https://news.ycombinator.com/item?id=${encodeURIComponent(x.objectID)}`,
    tarih: isoTarih(x.created_at), sayi: sayi(x.points), birim: 'puan',
  }));
}

export const KAYNAKLAR = [
  { kimlik: 'youtube', ad: 'YouTube', grup: 'video', anahtar: 'youtube', host: ['www.googleapis.com'], al: youtube },
  { kimlik: 'dailymotion', ad: 'Dailymotion', grup: 'video', host: ['api.dailymotion.com'], al: dailymotion },
  { kimlik: 'peertube', ad: 'PeerTube', grup: 'video', yalnizArama: true, host: ['sepiasearch.org'], al: peertube },
  { kimlik: 'arsiv', ad: 'İnternet Arşivi', grup: 'video', yalnizArama: true, host: ['archive.org'], al: arsiv },
  { kimlik: 'gtrend', ad: 'Google Trendler', grup: 'video', host: ['trends.google.com'], al: googleTrendler },
  { kimlik: 'podcast', ad: 'Apple Podcast listesi', grup: 'video', host: ['rss.marketingtools.apple.com'], al: applePodcast },
  { kimlik: 'ghaber', ad: 'Google Haberler', grup: 'haber', host: ['news.google.com'], al: googleHaberler },
  { kimlik: 'bing', ad: 'Bing Haberler', grup: 'haber', yalnizArama: true, host: ['www.bing.com'], al: bingHaberler },
  haber('trt', 'TRT Haber', 'https://www.trthaber.com/manset_articles.rss'),
  haber('aa', 'Anadolu Ajansı', 'https://www.aa.com.tr/tr/rss/default?cat=guncel'),
  haber('ntv', 'NTV', 'https://www.ntv.com.tr/son-dakika.rss'),
  haber('hurriyet', 'Hürriyet', 'https://www.hurriyet.com.tr/rss/anasayfa'),
  haber('sozcu', 'Sözcü', 'https://www.sozcu.com.tr/feeds-rss-category-gundem'),
  haber('dw', 'DW Türkçe', 'https://rss.dw.com/rdf/rss-tur-all'),
  haber('euronews', 'Euronews Türkçe', 'https://tr.euronews.com/rss'),
  haber('webtekno', 'Webtekno', 'https://www.webtekno.com/rss.xml'),
  { kimlik: 'viki', ad: 'Vikipedi', grup: 'topluluk', host: ['wikimedia.org', ...DILLER.map((d) => `${d}.wikipedia.org`)], al: vikipedi },
  { kimlik: 'mastodon', ad: 'Mastodon', grup: 'topluluk', host: ['mastodon.social'], al: mastodon },
  { kimlik: 'lemmy', ad: 'Lemmy', grup: 'topluluk', host: ['lemmy.world'], al: lemmy },
  { kimlik: 'hn', ad: 'Hacker News', grup: 'topluluk', host: ['hn.algolia.com'], al: hackerNews },
];

export const IZINLI_HOSTLAR = [...new Set(KAYNAKLAR.flatMap((k) => k.host))];

function ogeYap(kaynak, x) {
  const baslik = duzMetin(x.baslik, 200);
  const url = httpsAdres(x.url);
  if (!baslik || !url) return null;
  return {
    kaynak: kaynak.kimlik, kaynakAdi: kaynak.ad, grup: kaynak.grup, baslik, url, ozet: duzMetin(x.ozet, 280),
    sahip: duzMetin(x.sahip, 80), tarih: x.tarih ?? null, sayi: x.sayi ?? null, birim: x.sayi == null ? '' : x.birim ?? '',
    sure: x.sure ?? null,
  };
}

function suzgec({ gun, sure }) {
  const sinir = gun ? gunOnce(gun).getTime() : 0;
  return (o) => {
    if (sinir && o.tarih && Date.parse(o.tarih) < sinir) return false;
    if (sure && o.sure !== null) {
      if (sure === 'kisa' && o.sure >= 240) return false;
      if (sure === 'orta' && (o.sure < 240 || o.sure > 1200)) return false;
      if (sure === 'uzun' && o.sure <= 1200) return false;
    }
    return true;
  };
}

function sirala(gruplar, bicim) {
  if (bicim === 'sayi') return gruplar.flat().sort((a, b) => (b.sayi ?? -1) - (a.sayi ?? -1));
  if (bicim === 'tarih') return gruplar.flat().sort((a, b) => (Date.parse(b.tarih) || 0) - (Date.parse(a.tarih) || 0));
  const sonuc = [];
  for (let i = 0; gruplar.some((g) => i < g.length); i++) for (const g of gruplar) if (i < g.length) sonuc.push(g[i]);
  return sonuc;
}

/** Bütün seçili kaynakları birlikte sorar. Biri bozulursa adı hatalar listesine girer, diğerleri sürer. */
export async function topluAra(kapi, istek, { secili, rss = [], anahtarVar = () => false }) {
  const kaynaklar = KAYNAKLAR.filter((k) => secili.includes(k.kimlik)).concat(
    rss.map((r) => ({ kimlik: `rss:${r.url}`, ad: r.ad, grup: 'topluluk', al: besleme(r.url) })),
  );
  const hatalar = [];
  const atlanan = [];
  const isler = kaynaklar.map(async (k) => {
    if (k.yalnizArama && !istek.sorgu) return atlanan.push(k.ad), [];
    if (k.anahtar && !anahtarVar(k.anahtar)) {
      hatalar.push({ ad: k.ad, mesaj: 'Ayarlar bölümünden anahtar girin.' });
      return [];
    }
    try {
      const gorulen = new Set();
      return (await k.al(kapi, istek)).map((x) => ogeYap(k, x)).filter(Boolean).filter(suzgec(istek))
        .filter((o) => !gorulen.has(o.url) && gorulen.add(o.url));
    } catch (e) {
      hatalar.push({ ad: k.ad, mesaj: e.kod ? e.message : 'Site beklenmeyen bir yanıt verdi.' });
      return [];
    }
  });
  const gruplar = await Promise.all(isler);
  return { ogeler: sirala(gruplar, istek.sirala), hatalar, atlanan, kaynakSayisi: kaynaklar.length };
}
