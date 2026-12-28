// Dışarıdan gelen metni düz metne çevirir; basit RSS/Atom/RDF okuyucu. HTML hiçbir zaman arayüze geçmez.
const VARLIK = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };

export function varlikCoz(s) {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (tum, k) => {
    if (k[0] === '#') {
      const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    }
    return VARLIK[k.toLowerCase()] ?? tum;
  });
}

export function duzMetin(s, enCok = 300) {
  if (typeof s !== 'string') return '';
  const t = varlikCoz(varlikCoz(s.slice(0, 20_000)).replace(/<[^<>]{0,5000}>/g, ' '))
    // denetim ve yazı yönü değiştiren gizli karakterler
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const h = [...t];
  return h.length > enCok ? `${h.slice(0, enCok - 1).join('')}…` : t;
}

/** Karşılaştırma için: büyük/küçük harf, şapka ve Türkçe harf farkını kaldırır. */
export function sade(s) {
  return s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}

export function httpsAdres(s) {
  try {
    const u = new URL(String(s).trim());
    if (u.protocol === 'http:') u.protocol = 'https:';
    return u.protocol === 'https:' && !u.username && !u.password && u.href.length < 2000 ? u.href : null;
  } catch {
    return null;
  }
}

export function isoTarih(s) {
  if (s === null || s === undefined || s === '') return null;
  const d = new Date(typeof s === 'number' ? s * 1000 : s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function sayi(s) {
  if (s === null || s === undefined || s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/** <ad ...>içerik</ad> bloklarını sırayla verir; geri izlemesiz, doğrusal zamanlı. */
function* bloklar(xml, ad) {
  let i = 0;
  while ((i = xml.indexOf(`<${ad}`, i)) !== -1) {
    const sonraki = xml[i + ad.length + 1];
    if (!sonraki || !/[\s>/]/.test(sonraki)) {
      i += ad.length + 1;
      continue;
    }
    const acSon = xml.indexOf('>', i);
    if (acSon === -1) return;
    const nitelik = xml.slice(i + ad.length + 1, acSon);
    if (nitelik.endsWith('/')) {
      yield { nitelik, ic: '' };
      i = acSon + 1;
      continue;
    }
    const son = xml.indexOf(`</${ad}>`, acSon);
    if (son === -1) return;
    yield { nitelik, ic: xml.slice(acSon + 1, son) };
    i = son + ad.length + 3;
  }
}

const cdata = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, ic) => ic.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
const ilk = (x, ...adlar) => {
  for (const ad of adlar) for (const b of bloklar(x, ad)) if (b.ic.trim()) return varlikCoz(b.ic).trim();
  return '';
};

export function beslemeOku(xml, enCok = 60) {
  const temiz = cdata(xml);
  const liste = [];
  const atom = !/<item[\s>]/.test(temiz);
  for (const { ic } of bloklar(temiz, atom ? 'entry' : 'item')) {
    let adres = ilk(ic, 'link');
    if (atom) {
      const baglar = [...bloklar(ic, 'link')].map((b) => b.nitelik);
      const sec = baglar.find((n) => !/\brel=/.test(n) || /\brel=["']alternate/.test(n)) ?? baglar[0] ?? '';
      adres = varlikCoz(/\bhref=["']([^"']+)/.exec(sec)?.[1] ?? '');
    }
    const url = httpsAdres(adres || ilk(ic, 'guid'));
    const baslik = duzMetin(ilk(ic, 'title'), 200);
    if (!baslik) continue;
    liste.push({
      baslik,
      url,
      tarih: isoTarih(ilk(ic, 'pubDate', 'published', 'dc:date', 'updated')),
      ozet: duzMetin(ilk(ic, 'description', 'summary'), 280),
      sahip: duzMetin(ilk(ic, 'source', 'News:Source'), 80),
      trafik: ilk(ic, 'ht:approx_traffic'),
      haberUrl: httpsAdres(ilk(ic, 'ht:news_item_url')),
      haberBaslik: duzMetin(ilk(ic, 'ht:news_item_title'), 200),
    });
    if (liste.length >= enCok) break;
  }
  if (!liste.length && !/<(rss|feed|rdf:RDF)[\s>]/i.test(temiz)) throw new Error('RSS ya da Atom akışı bulunamadı.');
  return liste;
}
