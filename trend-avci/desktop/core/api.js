'use strict';
// Arayüzün çağırabileceği işlemlerin tam listesi. Listede olmayan hiçbir şey çalışmaz.
const { approvableOrigin, parseUrl } = require('./netguard');

const fail = (code, message) => Object.assign(new Error(message), { code });
const str = (v, max = 2000) => {
  if (typeof v !== 'string' || v.length > max) throw fail('BAD_PARAM', 'Geçersiz istek.');
  return v;
};

function createApi({ vault, netguard, tts, files, ui, info }) {
  const open = {
    'app.info': () => info(),
    'vault.status': () => vault.status(),
    'vault.create': (p) => vault.create(str(p.password, 200)),
    'vault.unlock': (p) => vault.unlock(str(p.password, 200)),
    'vault.lock': () => vault.lock(),
    'vault.reset': async () => {
      const ok = await ui.confirm('Tüm veriler silinsin mi?', 'Parola, API anahtarları, ayarlar ve kayıtlar kalıcı olarak silinir. Ürettiğin video dosyaları silinmez.');
      return ok ? vault.reset() : vault.status();
    },
  };

  const locked = {
    'vault.verify': (p) => vault.verify(str(p.password, 200)),
    'vault.changePassword': (p) => vault.changePassword(str(p.oldPassword, 200), str(p.newPassword, 200)),
    'data.get': (p) => ({ value: vault.get(str(p.key, 40)) }),
    'data.set': (p) => { vault.set(str(p.key, 40), p.value); return { ok: true }; },
    'secret.set': (p) => {
      const name = str(p.name, 40);
      let origin = null;
      if (name === 'custom') {
        origin = parseUrl(str(p.url, 500)).origin;
        if (!vault.hosts().includes(origin)) throw fail('NOT_ALLOWED', 'Önce bu sunucu adresini onayla.');
      }
      vault.setSecret(name, str(p.value, 500), origin);
      return vault.secretNames();
    },
    'secret.delete': (p) => { vault.deleteSecret(str(p.name, 40)); return vault.secretNames(); },
    'secret.list': () => vault.secretNames(),
    'net.fetch': (p) => netguard.fetch(p),
    'net.approve': async (p) => {
      const origin = approvableOrigin(str(p.url, 500));
      if (vault.hosts().includes(origin)) return { approved: true, origin };
      const ok = await ui.confirm(
        `${origin} adresine bağlanılsın mı?`,
        'Programın bu adrese veri (ve varsa bu sunucu için girdiğin anahtarı) göndermesine izin verirsin. Adresi tanımıyorsan "Hayır" de.',
      );
      if (ok) vault.addHost(origin);
      return { approved: ok, origin };
    },
    'net.approved': () => ({ hosts: vault.hosts() }),
    'net.forget': (p) => { vault.removeHost(str(p.origin, 500)); return { hosts: vault.hosts() }; },
    'tts.voices': async () => ({ voices: await tts.voices() }),
    'tts.synthesize': async (p) => {
      const wav = await tts.synthesize({ text: str(p.text, 6000), voice: str(p.voice || '', 300), rate: p.rate, pitch: p.pitch });
      return { base64: wav.toString('base64') };
    },
    'file.start': (p) => files.start(str(p.name, 300)),
    'file.append': (p) => files.append(str(p.id, 60), p.base64),
    'file.write': (p) => files.write(str(p.id, 60), p.base64, p.position),
    'file.finish': (p) => files.finish(str(p.id, 60)),
    'file.abort': (p) => files.abort(str(p.id, 60)),
    'file.reveal': (p) => {
      const target = str(p.path, 1000);
      if (!files.saved.has(target)) return ui.openFolder(files.dir);
      return ui.reveal(target);
    },
    'ui.confirm': async (p) => ({ ok: await ui.confirm(str(p.message, 300), str(p.detail || '', 1000)) }),
    'ui.openExternal': async (p) => {
      const u = new URL(str(p.url, 2000));
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw fail('BAD_URL', 'Yalnızca web adresleri açılabilir.');
      await ui.openExternal(u.href);
      return { ok: true };
    },
    'ui.keepAwake': (p) => { ui.keepAwake(p.on === true); return { ok: true }; },
    'ui.secureScreen': (p) => { ui.secureScreen(p.on === true); return { ok: true }; },
  };

  return async function handle(method, params) {
    const p = params && typeof params === 'object' ? params : {};
    if (Object.hasOwn(open, method)) return open[method](p);
    if (Object.hasOwn(locked, method)) {
      vault.requireUnlocked();
      return locked[method](p);
    }
    throw fail('UNKNOWN', 'Bilinmeyen işlem.');
  };
}

module.exports = { createApi };
