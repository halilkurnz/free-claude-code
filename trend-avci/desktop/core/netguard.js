'use strict';
// Programın internete açılan tek kapısı. Arayüz kodu doğrudan internete çıkamaz (CSP);
// her istek burada izin listesinden, IP denetiminden ve anahtar kurallarından geçer.
const dns = require('node:dns');
const net = require('node:net');
const crypto = require('node:crypto');
const { AGENT_SECRET } = require('./vault');

const BUILTIN_HOSTS = new Set([
  'www.googleapis.com',
  'generativelanguage.googleapis.com',
  'news.google.com',
  'trends.google.com',
  'i.ytimg.com',
  'wikimedia.org',
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'hn.algolia.com',
  'www.youtube.com',
  'www.tiktok.com',
  'vimeo.com',
  'api.dailymotion.com',
  's1.dmcdn.net',
  's2.dmcdn.net',
  'sepiasearch.org',
  'archive.org',
  'www.bing.com',
  'mastodon.social',
  'lemmy.world',
  'rss.marketingtools.apple.com',
  'www.trthaber.com',
  'www.aa.com.tr',
  'www.ntv.com.tr',
  'www.hurriyet.com.tr',
  'www.sozcu.com.tr',
  'rss.dw.com',
  'tr.euronews.com',
  'www.webtekno.com',
  'speech.googleapis.com',
  'texttospeech.googleapis.com',
  'api.elevenlabs.io',
  'api.pexels.com',
  'images.pexels.com',
  'videos.pexels.com',
  'pixabay.com',
  'cdn.pixabay.com',
  'api.groq.com',
  'openrouter.ai',
  'api.openai.com',
  'api.anthropic.com',
  'api.openverse.org',
  'cdn.freesound.org',
  'images-api.nasa.gov',
  'images-assets.nasa.gov',
  'api.artic.edu',
  'www.artic.edu',
  'api.cartesia.ai',
  'gen.pollinations.ai',
]);
const JAMENDO = /^([a-z0-9-]{1,40}\.){1,3}jamendo\.com$/; // Openverse'ün gösterdiği müzik dosyaları
const AZURE = /^[a-z0-9]{3,30}\.tts\.speech\.microsoft\.com$/;
const WIKIPEDIA = /^[a-z]{2,3}(-[a-z]{2,8})?\.wikipedia\.org$/;

// Her anahtar yalnızca kendi adresine eklenir.
const AUTH = {
  youtube: { host: 'www.googleapis.com', path: '/youtube/', header: (k) => ({ 'x-goog-api-key': k }) },
  speech: { host: 'speech.googleapis.com', path: '/v1/speech', header: (k) => ({ 'x-goog-api-key': k }) },
  gemini: { host: 'generativelanguage.googleapis.com', path: '/', header: (k) => ({ 'x-goog-api-key': k }) },
  groq: { host: 'api.groq.com', path: '/', header: (k) => ({ authorization: `Bearer ${k}` }) },
  openrouter: { host: 'openrouter.ai', path: '/api/', header: (k) => ({ authorization: `Bearer ${k}` }) },
  openai: { host: 'api.openai.com', path: '/', header: (k) => ({ authorization: `Bearer ${k}` }) },
  anthropic: { host: 'api.anthropic.com', path: '/', header: (k) => ({ 'x-api-key': k, 'anthropic-version': '2023-06-01' }) },
  googletts: { host: 'texttospeech.googleapis.com', path: '/v1/', header: (k) => ({ 'x-goog-api-key': k }) },
  elevenlabs: { host: 'api.elevenlabs.io', path: '/', header: (k) => ({ 'xi-api-key': k }) },
  cartesia: { host: 'api.cartesia.ai', path: '/', header: (k) => ({ authorization: `Bearer ${k}`, 'cartesia-version': '2026-08-14' }) },
  azure: { hostPattern: AZURE, path: '/cognitiveservices/', header: (k) => ({ 'ocp-apim-subscription-key': k, 'x-microsoft-outputformat': 'riff-24khz-16bit-mono-pcm' }) },
  pollinations: { host: 'gen.pollinations.ai', path: '/', header: (k) => ({ authorization: `Bearer ${k}` }) },
  pexels: { host: 'api.pexels.com', path: '/', header: (k) => ({ authorization: k }) },
  pixabay: { host: 'pixabay.com', path: '/api/', query: 'key' },
};

const ALLOWED_REQUEST_HEADERS = new Set(['content-type', 'accept', 'accept-language']);
const MAX_BODY = 2 * 1024 * 1024;
// Ses kaydı gönderilen tek adres (ses tanıma ve ses kopyalama) için daha büyük sınır.
const MAX_MEDIA_BODY = 24 * 1024 * 1024;
const MEDIA_HOSTS = new Set(['generativelanguage.googleapis.com', 'speech.googleapis.com', 'api.groq.com']);
const MAX_RESPONSE = 40 * 1024 * 1024;
const USER_AGENT = 'TrendAvci/1.0 (kisisel masaustu uygulamasi)';

// Dosya yükleme (yalnız ses tanıma): alanlar burada güvenli biçimde birleştirilir.
function multipart(form) {
  if (!Array.isArray(form) || form.length > 12) throw new NetError('BAD_PARAM', 'Geçersiz istek.');
  const boundary = `----trend${crypto.randomBytes(16).toString('hex')}`;
  const safe = (v) => String(v ?? '').replace(/[\r\n"\\]/g, '_').slice(0, 100);
  const parts = [];
  for (const f of form) {
    const file = typeof f.base64 === 'string';
    parts.push(Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="${safe(f.name)}"${file ? `; filename="${safe(f.filename)}"\r\ncontent-type: ${safe(f.type)}` : ''}\r\n\r\n`));
    parts.push(file ? Buffer.from(f.base64, 'base64') : Buffer.from(String(f.value ?? '')), Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), type: `multipart/form-data; boundary=${boundary}` };
}

class NetError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function ipv4Parts(ip) {
  return ip.split('.').map(Number);
}

// true -> herkese açık olmayan (yerel/özel/ayrılmış) adres
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ipv4Parts(ip);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (!net.isIPv6(ip)) return true;
  const lower = ip.toLowerCase();
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  // Yalnızca 2000::/3 (küresel tekil adresler) herkese açıktır.
  return !/^[23][0-9a-f]{3}:/.test(lower) || lower.startsWith('2001:db8:') || lower.startsWith('2002:'); // 6to4 içine yerel adres gömülebilir
}

function isLoopbackHost(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
}

function parseUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 4000) throw new NetError('BAD_URL', 'Geçersiz adres.');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new NetError('BAD_URL', 'Geçersiz adres.');
  }
  if (u.username || u.password) throw new NetError('BAD_URL', 'Adres içinde kullanıcı adı veya parola olamaz.');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLoopbackHost(u.hostname))) {
    throw new NetError('INSECURE', 'Yalnızca şifreli (https) bağlantıya izin var.');
  }
  if (u.hostname.endsWith('.')) throw new NetError('BAD_URL', 'Geçersiz adres.');
  return u;
}

// Kullanıcının onaylayabileceği kaynak: https (herkese açık) veya bu bilgisayar.
function approvableOrigin(raw) {
  const u = parseUrl(raw);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!isLoopbackHost(u.hostname) && net.isIP(host) && isPrivateIp(host)) {
    throw new NetError('PRIVATE', 'Ev veya iş ağındaki adreslere izin verilmiyor.');
  }
  return u.origin;
}

function classify(u, approved) {
  if (approved.includes(u.origin)) return { local: isLoopbackHost(u.hostname), approved: true };
  const builtin = u.protocol === 'https:' && u.port === '' && (BUILTIN_HOSTS.has(u.hostname) || WIKIPEDIA.test(u.hostname) || JAMENDO.test(u.hostname) || AZURE.test(u.hostname));
  if (!builtin) throw new NetError('NOT_ALLOWED', `Bu adrese izin verilmedi: ${u.hostname}`);
  return { local: false, approved: false };
}

class NetGuard {
  constructor({ vault, transport, lookup }) {
    this.vault = vault;
    this.transport = transport;
    this.lookup = lookup || ((host) => dns.promises.lookup(host, { all: true }));
  }

  async checkAddress(u, info) {
    if (info.local) return;
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) {
      if (isPrivateIp(host)) throw new NetError('PRIVATE', 'Yerel ağ adreslerine istek engellendi.');
      return;
    }
    let list;
    try {
      list = await this.lookup(host);
    } catch {
      throw new NetError('OFFLINE', 'İnternet bağlantısı kurulamadı.');
    }
    if (!list.length || list.some((a) => isPrivateIp(a.address))) {
      throw new NetError('PRIVATE', 'Yerel ağ adreslerine istek engellendi.');
    }
  }

  applyAuth(u, headers, auth) {
    if (!auth) return;
    if (auth === 'custom' || AGENT_SECRET.test(auth)) {
      const s = this.vault.secret(auth);
      if (s && s.origin === u.origin) headers.authorization = `Bearer ${s.value}`;
      return;
    }
    const rule = Object.hasOwn(AUTH, auth) ? AUTH[auth] : null;
    if (!rule) throw new NetError('BAD_AUTH', 'Bilinmeyen anahtar türü.');
    if (u.protocol !== 'https:' || !(rule.hostPattern ? rule.hostPattern.test(u.hostname) : u.hostname === rule.host) || u.port !== '' || !u.pathname.startsWith(rule.path)) {
      throw new NetError('BAD_AUTH', 'Anahtar bu adrese gönderilemez.');
    }
    const s = this.vault.secret(auth);
    if (!s) throw new NetError('NO_KEY', `"${auth}" anahtarı kayıtlı değil. Ayarlar bölümünden ekle.`);
    if (rule.query) u.searchParams.set(rule.query, s.value);
    else Object.assign(headers, rule.header(s.value));
  }

  async fetch(req) {
    this.vault.requireUnlocked();
    const method = req.method === 'POST' ? 'POST' : 'GET';
    const form = method === 'POST' && req.form ? multipart(req.form) : null;
    const body = form ? form.body : method === 'POST' ? String(req.body ?? '') : null;
    const clean = {};
    for (const [k, v] of Object.entries(req.headers || {})) {
      const key = k.toLowerCase();
      if (ALLOWED_REQUEST_HEADERS.has(key) && typeof v === 'string' && !/[\r\n]/.test(v)) clean[key] = v;
    }
    if (form) clean['content-type'] = form.type;
    const timeoutMs = Math.min(Math.max(Number(req.timeoutMs) || 30000, 1000), 180000);
    let url = parseUrl(req.url);
    const firstOrigin = url.origin;
    const limit = url.protocol === 'https:' && MEDIA_HOSTS.has(url.hostname) && url.port === '' ? MAX_MEDIA_BODY : MAX_BODY;
    if (body && Buffer.byteLength(body) > limit) throw new NetError('TOO_BIG', 'İstek çok büyük.');

    for (let hop = 0; hop < 5; hop += 1) {
      const info = classify(url, this.vault.hosts());
      await this.checkAddress(url, info);
      const headers = { ...clean, 'user-agent': USER_AGENT };
      const target = new URL(url.href);
      // Yönlendirme başka bir adrese giderse anahtar eklenmez.
      if (url.origin === firstOrigin) this.applyAuth(target, headers, req.auth);
      const res = await this.transport(target.href, {
        method, headers, body: hop === 0 ? body : null, timeoutMs, maxBytes: MAX_RESPONSE,
      });
      if (res.status >= 300 && res.status < 400 && res.headers.location) {
        if (method === 'POST') throw new NetError('REDIRECT', 'Beklenmeyen yönlendirme engellendi.');
        url = parseUrl(new URL(res.headers.location, url).href);
        continue;
      }
      if (res.body.length > MAX_RESPONSE) throw new NetError('TOO_BIG', 'Yanıt çok büyük.');
      return {
        status: res.status,
        headers: {
          'content-type': res.headers['content-type'] || '',
          'retry-after': res.headers['retry-after'] || '',
        },
        body: req.as === 'base64' ? res.body.toString('base64') : res.body.toString('utf8'),
      };
    }
    throw new NetError('REDIRECT', 'Çok fazla yönlendirme.');
  }
}

module.exports = { NetGuard, NetError, isPrivateIp, parseUrl, approvableOrigin, BUILTIN_HOSTS, AUTH, MAX_RESPONSE };
