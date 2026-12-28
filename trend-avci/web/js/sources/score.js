// Dikkat puanı: farklı kaynaklardaki aynı konuyu birleştirir ve 0–100 arası puan verir.
// Ham izlenme sayıları kaynaklar arasında karşılaştırılamaz; her içerik önce kendi kaynağı içinde sıralanır.
const STOP = new Set(('ve ile bir bu şu için gibi daha çok en da de mi mı ne nasıl neden kim kadar sonra önce olarak olan oldu olacak var yok son dakika haber haberi haberleri '
  + 'video canlı izle yeni tüm her ama ki ya veya göre ise değil etti dedi açıkladı açıklama açıklaması geldi bugün yarın dün the a an of to in on for and or is are was with from at by how what why new official').split(' '));
const DULL = [
  /\b(hava durumu|namaz vakt|iftar vakt|sahur vakt|burç yorum|günlük burç|nöbetçi eczane|elektrik kesinti|su kesinti|çekiliş sonuç|çekiliş sonuçları|sayısal loto|çılgın sayısal|süper loto|on numara|şans topu|milli piyango|kaç tl|altın fiyat|döviz kuru|maç özet|hangi kanalda|saat kaçta|puan durumu|dizi fragman|\d+\. ?bölüm|ilk 11|weather forecast|lottery|horoscope)/i,
  /\b(taziye|vefat ilan|resmî gazete|resmi gazete|ihale ilan|ana sayfa|çerez politikası)/i,
];
const CURIOUS = /(\?|neden|nasıl|gizem|sır\b|sırrı|şaşırt|ilk kez|keşfe|keşif|rekor|bilinmeyen|tarihi|inanılmaz|ortaya çık|gerçek|why|how|secret|mystery|first|discover|record|surpris)/i;

const fold = (s) => String(s || '').toLocaleLowerCase('tr');
export function keywords(text) {
  const words = fold(text).replace(/['’][a-zçğıöşü]+/g, '').match(/[\p{L}\p{N}]{3,}/gu) || [];
  // İlk beş harf: Türkçe ekler ("deprem", "depremde") aynı sayılsın.
  return new Set(words.filter((w) => !STOP.has(w)).map((w) => w.slice(0, 5)));
}

export function alike(a, b) {
  if (!a.size || !b.size) return false;
  let same = 0;
  for (const w of a) if (b.has(w)) same += 1;
  const small = Math.min(a.size, b.size);
  return small <= 2 ? same === small && same > 0 && (small === 2 || Math.max(a.size, b.size) <= 6) : same >= 3 || same / small >= 0.6;
}

export const isDull = (item) => DULL.some((r) => r.test(item.title));

function ranks(items, value) {
  const known = items.map((i) => value(i)).filter((x) => x > 0).sort((a, b) => a - b);
  return (i) => {
    const x = value(i);
    if (!(x > 0) || !known.length) return null;
    return known.length === 1 ? 0.6 : known.filter((k) => k <= x).length / known.length;
  };
}

export const perHour = (i, now = Date.now()) => (i.metric && i.publishedAt ? i.metric / Math.max(2, (now - i.publishedAt) / 3600e3) : 0);

// query: elle aramada, başlığı aramayla ilgili olanlar öne alınır.
export function rate(items, { now = Date.now(), query = '' } = {}) {
  const bySource = Map.groupBy ? Map.groupBy(items, (i) => i.source) : items.reduce((m, i) => m.set(i.source, [...(m.get(i.source) || []), i]), new Map());
  const wanted = keywords(query);
  const scored = [];
  for (const list of bySource.values()) {
    const size = ranks(list, (i) => i.metric);
    const pace = ranks(list, (i) => perHour(i, now));
    list.forEach((item, place) => {
      const why = [];
      const s = size(item);
      const p = pace(item);
      let score = 12 + 26 * (s ?? 0.55 * (1 - place / Math.max(1, list.length)));
      if (p !== null) score += 20 * p;
      else score += 6;
      if (p !== null && p > 0.8 && list.length > 4 && item.source !== 'wikipedia') why.push('Hızlı yükseliyor');
      else if (s !== null && s > 0.85 && list.length > 4) why.push('Kaynağında en çok ilgi görenlerden');
      const hours = item.publishedAt ? (now - item.publishedAt) / 3600e3 : 72;
      score += hours < 6 ? 16 : hours < 24 ? 13 : hours < 72 ? 8 : hours < 24 * 14 ? 3 : 0;
      if (hours < 6) why.push('Çok yeni');
      if (CURIOUS.test(item.title)) { score += 6; why.push('Merak uyandıran başlık'); }
      if (item.title.length < 8 && item.source !== 'trends' && item.source !== 'wikipedia') score -= 8;
      if (isDull(item)) score -= 45;
      const keys = keywords(`${item.title} ${item.source === 'trends' ? (item.related || []).map((r) => r.title).join(' ') : ''}`);
      if (wanted.size) {
        const own = keywords(`${item.title} ${item.snippet}`);
        const hit = [...wanted].filter((w) => own.has(w)).length / wanted.size;
        score += 30 * hit - 15;
      }
      scored.push({ item, score, why, keys: item.source === 'trends' ? keywords(item.title) : keys, wide: keys });
    });
  }
  // Aynı olayı anlatan içerikler tek satırda toplanır; kaç ayrı kaynakta geçtiği puanı yükseltir.
  scored.sort((a, b) => b.score - a.score);
  const groups = [];
  for (const x of scored) {
    const g = groups.find((y) => y.members.length < 20 && (alike(y.lead.keys, x.keys) || (x.item.source === 'trends' && alike(x.keys, y.lead.keys)) || (y.lead.item.source === 'trends' && alike(y.lead.wide, x.keys))));
    if (g && !(x.item.kind === 'video' && g.lead.item.kind === 'video')) g.members.push(x);
    else groups.push({ lead: x, members: [x] });
  }
  return groups.map(({ lead, members }) => {
    const sources = [...new Set(members.map((m) => m.item.source))];
    const why = [...lead.why];
    let { score } = lead;
    if (sources.length > 1) {
      score += Math.min(24, (sources.length - 1) * 9);
      why.unshift(`${sources.length} ayrı kaynakta gündemde`);
    }
    return {
      ...lead.item, score: Math.round(Math.min(99, Math.max(1, score))), why: why.slice(0, 3),
      also: members.filter((m) => m !== lead).slice(0, 6).map((m) => ({ title: m.item.title, source: m.item.source, url: m.item.url, author: m.item.author })),
    };
  }).sort((a, b) => b.score - a.score);
}
