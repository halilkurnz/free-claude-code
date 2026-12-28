'use strict';
// Yalnız test: gerçek programı, internet yerine örnek yanıtlarla açar.
const path = require('node:path');
const dns = require('node:dns');
dns.promises.lookup = async () => [{ address: '8.8.8.8', family: 4 }];
dns.lookup = (_h, o, cb) => (cb || o)(null, [{ address: '8.8.8.8', family: 4 }]);
const { app } = require('electron');
app.setPath('userData', process.env.TREND_DENEME);
app.setPath('videos', path.join(process.env.TREND_DENEME, 'videolar'));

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
  console.log('ISTEK', u.host, u.pathname, String(o.body || '').slice(0, 600));
  const json = (x) => ({ status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(x)) });
  if (u.host === 'api.elevenlabs.io') {
    if (u.pathname === '/v2/voices') return json({ voices: [{ voice_id: 'e1', name: 'Defne' }, { voice_id: 'e2', name: 'Kaan' }] });
    return { status: 200, headers: { 'content-type': 'audio/pcm' }, body: ses(7) };
  }
  if (u.host === 'texttospeech.googleapis.com') {
    if (u.pathname === '/v1/voices') return json({ voices: ['Chirp3-HD-Kore', 'Chirp3-HD-Puck', 'Wavenet-A'].map((n) => ({ name: `tr-TR-${n}`, ssmlGender: 'FEMALE' })) });
    return json({ audioContent: wav(ses(3)).toString('base64') });
  }
  if (u.host === 'generativelanguage.googleapis.com') return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: wav(ses(3)).toString('base64') } }] } }] });
  return { status: 404, headers: {}, body: Buffer.from('') };
};
require('../desktop/main.js');
