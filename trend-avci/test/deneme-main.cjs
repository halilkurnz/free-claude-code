'use strict';
// Yalnız test: gerçek programı, internet yerine örnek yanıtlarla açar.
const path = require('node:path');
const dns = require('node:dns');
dns.promises.lookup = async () => [{ address: '8.8.8.8', family: 4 }];
dns.lookup = (_h, o, cb) => (cb || o)(null, [{ address: '8.8.8.8', family: 4 }]);
const { app, dialog } = require('electron');
dialog.showMessageBox = async () => ({ response: 1 }); // onay pencereleri: Evet
app.setPath('userData', process.env.TREND_DENEME);
// Windows'un hesap korumasını (DPAPI) Linux'ta taklit eder; parolasız açılış böyle denenir.
const v = require('../desktop/core/vault.js');
const Asil = v.Vault;
v.Vault = class extends Asil { constructor(dir) { super(dir, { protect: (b) => Buffer.from(b).reverse(), unprotect: (b) => Buffer.from(b).reverse() }); } };
app.setPath('downloads', path.join(process.env.TREND_DENEME, 'indirilenler'));
app.setPath('documents', process.env.TREND_DENEME);
app.setPath('desktop', process.env.TREND_DENEME);
app.setPath('videos', path.join(process.env.TREND_DENEME, 'videolar'));
// Açılış denemesi (acilis.mjs): silinmiş klasörlerde Electron'un attığı hatayı taklit eder.
const eksik = (process.env.TREND_EKSIK || '').split(',').filter(Boolean);
if (eksik.length) {
  const asilYol = app.getPath.bind(app);
  app.getPath = (ad) => { if (eksik.includes(ad)) throw new Error(`Failed to get '${ad}' path`); return asilYol(ad); };
  dialog.showErrorBox = (baslik, metin) => console.log(`HATA KUTUSU ${baslik} ${metin}`);
}

const ses = (saniye) => {
  const b = Buffer.alloc(Math.round(24000 * saniye) * 2);
  for (let i = 0; i < b.length / 2; i += 1) b.writeInt16LE(Math.round(6000 * Math.sin(i / 20)), i * 2);
  return b;
};
const wav = (pcm) => {
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};
const t = require.resolve('../desktop/transport.js');
require(t);
require.cache[t].exports.transport = async (_net, url, o) => {
  const u = new URL(url);
  console.log('ISTEK', u.host, u.pathname, String(o.body || '').slice(0, 1500).replace(/\n/g, '\\n'));
  const json = (x) => ({ status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(x)) });
  if (u.host === 'api.elevenlabs.io') {
    if (u.pathname === '/v2/voices') return json({ voices: [{ voice_id: 'e1', name: 'Defne' }, { voice_id: 'e2', name: 'Kaan' }] });
    return { status: 200, headers: { 'content-type': 'audio/pcm' }, body: ses(7) };
  }
  if (u.host === 'texttospeech.googleapis.com') {
    if (u.pathname === '/v1/voices') return json({ voices: ['Chirp3-HD-Kore', 'Chirp3-HD-Puck', 'Wavenet-A'].map((n) => ({ name: `tr-TR-${n}`, ssmlGender: 'FEMALE' })) });
    return json({ audioContent: wav(ses(3)).toString('base64') });
  }
  // Atölye dublajı: her satırın çevirisi, istenen sayıda.
  if (u.host === 'generativelanguage.googleapis.com' && String(o.body).includes('You write dubbing scripts')) {
    const istek = JSON.parse(o.body).contents[0].parts[0].text;
    const { lines } = JSON.parse(istek.slice(istek.lastIndexOf('\n') + 1));
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: 'Turning points', description: 'Short summary.', lines: lines.map((_, i) => `This is dubbed line number ${i + 1}.`) }) }] } }] });
  }
  if (u.host === 'generativelanguage.googleapis.com' && String(o.body).includes('You translate video subtitles')) {
    const istek = JSON.parse(o.body).contents[0].parts[0].text;
    const { lines } = JSON.parse(istek.slice(istek.lastIndexOf('\n') + 1));
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: lines.map((_, i) => `Subtitle ${i + 1}`) }) }] } }] });
  }
  // Atölye: aday anlardan ikisini seçen yapay zekâ.
  if (u.host === 'generativelanguage.googleapis.com' && String(o.body).includes('Candidate moments')) return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: 'Maçın kırılma anları', description: 'Özet.', tags: ['maç'], hashtags: ['#maç'], moments: [{ n: 1, title: 'Seçilen an bir', why: 'Anlatıcı heyecanlanıyor' }, { n: 3, title: 'Seçilen an iki', why: 'Sonucu değiştiriyor' }] }) }] } }] });
  if (u.host === 'generativelanguage.googleapis.com') return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: wav(ses(3)).toString('base64') } }] } }] });
  if (u.host === 'news.google.com') {
    const madde = (t, i) => `<item><title>${t} - Haber ${i}</title><link>https://news.google.com/a${i}</link><pubDate>${new Date(Date.now() - i * 3600e3).toUTCString()}</pubDate></item>`;
    return { status: 200, headers: { 'content-type': 'application/xml' }, body: Buffer.from(`<rss><channel>${['Bilim insanları yeni bir gezegen keşfetti', 'Kutup ışıkları neden ilk kez Ankara semalarında görüldü', 'İstanbul hava durumu bugün'].map((x, i) => madde(x, i + 1)).join('')}</channel></rss>`) };
  }
  if (u.host === 'api.openverse.org' && u.pathname.includes('/audio')) return json({ results: [{ id: 'aaaaaaaa-1111-2222-3333-444444444444', title: 'Calm Morning', creator: 'Ada', license: 'by', license_version: '4.0', foreign_landing_url: 'https://www.jamendo.com/track/1', url: 'https://prod-1.storage.jamendo.com/a.mp3', duration: 95000, genres: ['ambient'], mature: false }] });
  if (u.host.endsWith('jamendo.com')) return { status: 200, headers: { 'content-type': 'audio/wav' }, body: wav(ses(12)) };
  if (u.host === '127.0.0.1:8001') { // ACE-Step
    // Taklit sunucu yalnız program sahte ACE-Step'i açtıktan sonra yanıt verir.
    if (!require('node:fs').existsSync(path.join(process.env.TREND_DENEME, 'ace-acik'))) throw new Error('kapalı');
    if (u.pathname === '/health') return json({ data: { status: 'ok' }, code: 200, error: null });
    if (u.pathname === '/release_task') return json({ data: { task_id: 'g1', status: 'queued' }, code: 200, error: null });
    if (u.pathname === '/query_result') return json({ data: [{ task_id: 'g1', status: 1, result: JSON.stringify([{ file: '/v1/audio?path=%2Ftmp%2Fa.wav', status: 1 }]) }], code: 200, error: null });
    if (u.pathname === '/v1/audio') return { status: 200, headers: { 'content-type': 'audio/wav' }, body: wav(ses(12)) };
  }
  if (u.host === '127.0.0.1:8880') return { status: 200, headers: { 'content-type': 'audio/wav' }, body: wav(ses(3)) };
  if (u.host === 'api.groq.com') return json({ words: Array.from({ length: 200 }, (_, i) => ({ word: i ? `sözcük${i}` : 'Bu', start: i * 0.6 + 0.1, end: i * 0.6 + 0.4 })), text: '' });
  return { status: 404, headers: {}, body: Buffer.from('') };
};
require('../desktop/main.js');
