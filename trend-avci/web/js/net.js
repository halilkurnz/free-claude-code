import { call } from './native.js';

export class HttpError extends Error {
  constructor(status, body, retryAfterMs) {
    let detail = '';
    try {
      const o = JSON.parse(body);
      detail = o?.error?.message || o?.detail?.message || '';
    } catch {
      detail = '';
    }
    super(`${status === 429 ? 'Bu servisin kullanım sınırı şu an dolu, biraz sonra tekrar dene' : `Sunucu hatası ${status}`}${detail ? `: ${detail.slice(0, 220)}` : ''}`);
    this.code = 'HTTP';
    this.status = status;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }
}

export async function request(url, options = {}) {
  const r = await call('net.fetch', { url, ...options });
  if (r.status >= 200 && r.status < 300) return r;
  const retry = Number(r.headers['retry-after']);
  const body = options.as === 'base64' ? '' : r.body;
  throw new HttpError(r.status, body, Number.isFinite(retry) && retry > 0 ? retry * 1000 : 0);
}

export const getText = async (url, options) => (await request(url, options)).body;
export const getJson = async (url, options) => JSON.parse(await getText(url, options));
export const postJson = async (url, data, options = {}) => JSON.parse((await request(url, {
  ...options, method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json' },
})).body);

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function getBytes(url, options = {}) {
  const r = await request(url, { ...options, as: 'base64', direct: true });
  // Telefonda büyük dosyalar metne çevrilmeden, tek kullanımlık yerel adresten okunur.
  if (r.bodyUrl) return { bytes: new Uint8Array(await (await fetch(r.bodyUrl)).arrayBuffer()), type: r.headers['content-type'] };
  return { bytes: base64ToBytes(r.body), type: r.headers['content-type'] };
}

export function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Kaynak beklenmeyen bir yanıt verdi.');
  return doc;
}

// HTML parçasını düz metne çevirir. Etiketler ayrıştırıcıya verilmeden önce silinir;
// böylece dışarıdan gelen metinden hiçbir öğe (ve olay özniteliği) oluşmaz. Kalan iş yalnızca &amp; gibi kodları çözmektir.
export function plain(html) {
  const text = String(html ?? '')
    .replace(/<(script|style)\b[^]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/?[a-zA-Z!?][^>]*>?/g, ' ');
  return (new DOMParser().parseFromString(text, 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim();
}

export function webUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}
