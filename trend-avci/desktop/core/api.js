'use strict';
// Arayüzün çağırabileceği işlemlerin tam listesi. Listede olmayan hiçbir şey çalışmaz.
const { approvableOrigin, parseUrl } = require('./netguard');
const { AGENT_SECRET } = require('./vault');
const ACE = require('./ace');

const fail = (code, message) => Object.assign(new Error(message), { code });
const str = (v, max = 2000) => {
  if (typeof v !== 'string' || v.length > max) throw fail('BAD_PARAM', 'Geçersiz istek.');
  return v;
};

function createApi({ vault, netguard, tts, files, ace, aceInstaller, ui, info }) {
  // Kasa açılınca kullanıcının seçtiği kayıt klasörü geçerli olur.
  const opened = (status) => {
    if (status.unlocked) {
      const { dir, old } = vault.output();
      files.setDir(dir, old);
    }
    return status;
  };
  const moveOutput = (dir) => {
    vault.setOutput(dir, files.dir === dir ? '' : files.dir);
    const next = vault.output();
    files.setDir(next.dir, next.old);
    return { dir: files.dir, isDefault: files.dir === files.defaultDir };
  };

  const open = {
    'app.info': () => info(),
    'vault.status': () => vault.status(),
    'vault.start': async () => opened(await vault.start()),
    'vault.startFresh': async () => opened(await vault.startFresh()),
    'vault.create': (p) => vault.create(str(p.password, 200)),
    'vault.unlock': async (p) => opened(await vault.unlock(str(p.password, 200))),
    'vault.lock': () => vault.lock(),
    'vault.reset': async () => {
      const ok = await ui.confirm('Tüm veriler silinsin mi?', 'Parola, API anahtarları, ayarlar ve kayıtlar kalıcı olarak silinir. Ürettiğin video dosyaları silinmez.');
      return ok ? vault.reset() : vault.status();
    },
  };

  const locked = {
    'vault.verify': (p) => vault.verify(str(p.password, 200)),
    'vault.changePassword': (p) => vault.changePassword(str(p.oldPassword, 200), str(p.newPassword, 200)),
    'vault.removePassword': (p) => vault.removePassword(str(p.password, 200)),
    'vault.setPassword': (p) => vault.setPassword(str(p.password, 200)),
    'output.get': () => ({ dir: files.dir, isDefault: files.dir === files.defaultDir }),
    'output.choose': async () => {
      const dir = await ui.chooseFolder(files.dir);
      if (!dir) return { dir: files.dir, isDefault: files.dir === files.defaultDir };
      try {
        files.constructor.checkWritable(dir);
      } catch {
        throw fail('NOT_WRITABLE', 'Bu klasöre dosya yazılamıyor. Başka bir klasör seç.');
      }
      return moveOutput(dir);
    },
    'output.reset': () => moveOutput(''),
    'data.get': (p) => ({ value: vault.get(str(p.key, 40)) }),
    'data.set': (p) => { vault.set(str(p.key, 40), p.value); return { ok: true }; },
    'secret.set': (p) => {
      const name = str(p.name, 40);
      let origin = null;
      if (name === 'custom' || AGENT_SECRET.test(name)) {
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
    'ace.status': () => ({ ...ace.status(), install: aceInstaller.status() }),
    'ace.install': async () => {
      if (!aceInstaller.status().phase) {
        const { dir } = ace.status();
        const ok = await ui.confirm('ACE-Step indirilip kurulsun mu?', `${dir ? 'Eksik modeller' : 'Program files.acemusic.ai adresinden (2,4 GB), modeller'} huggingface.co adresinden iner (yaklaşık 10 GB). Klasör: ${dir || aceInstaller.dir}`);
        if (ok) aceInstaller.start((ready) => ace.remember(ready), dir);
      }
      return { ...ace.status(), install: aceInstaller.status() };
    },
    'ace.installCancel': () => { aceInstaller.cancel(); return { ok: true }; },
    'ace.choose': async () => {
      const dir = await ui.chooseEngine();
      if (dir) { ace.stop(); ace.remember(dir); }
      return { ...ace.status(), install: aceInstaller.status() };
    },
    // Kullanıcı müzik isteyince çalışır. Bulunan klasör ilk seferde bir kez sorulur.
    'ace.start': async () => {
      const s = ace.status();
      if (!s.installed) throw fail('NO_ENGINE', 'ACE-Step bilgisayarında bulunamadı. Müzik sekmesinden klasörünü göster.');
      if (!s.trusted) {
        const ok = await ui.confirm('ACE-Step, Trend Avcı müzik üretirken kendiliğinden açılsın mı?', `Bulunan klasör: ${s.dir}\nBir kez sorulur. Müzikten sonra kendiliğinden kapanır.`);
        if (!ok) return { approved: false };
        ace.remember(s.dir);
      }
      if (!vault.hosts().includes(ACE.URL_BASE)) vault.addHost(ACE.URL_BASE);
      if (!ace.status().running) {
        // Kullanıcı ACE-Step'i kendisi açtıysa ikincisi açılmaz.
        const own = await netguard.fetch({ url: `${ACE.URL_BASE}/health`, timeoutMs: 3000 }).then((r) => r.status === 200, () => false);
        if (own) return { approved: true };
      }
      ace.start();
      return { approved: true };
    },
    'ace.idle': () => { ace.idle(); return { ok: true }; },
    'ace.stop': () => { ace.stop(); return { ok: true }; },
    'tts.voices': async () => ({ voices: await tts.voices() }),
    'tts.synthesize': async (p) => {
      const wav = await tts.synthesize({ text: str(p.text, 6000), voice: str(p.voice || '', 300), rate: p.rate, pitch: p.pitch });
      return { base64: wav.toString('base64') };
    },
    'file.start': (p) => files.start(str(p.name, 300), str(p.folder || '', 60)),
    'file.folder': (p) => files.folder(str(p.name, 300)),
    'file.dropFolder': (p) => files.dropFolder(str(p.id, 60)),
    'file.append': (p) => files.append(str(p.id, 60), p.base64),
    'file.write': (p) => files.write(str(p.id, 60), p.base64, p.position),
    'file.finish': (p) => files.finish(str(p.id, 60)),
    'file.abort': (p) => files.abort(str(p.id, 60)),
    'file.reveal': (p) => {
      const target = str(p.path, 1000);
      if (!files.owns(target)) return ui.openFolder(files.dir);
      return ui.reveal(target);
    },
    'file.exists': (p) => ({ exists: files.owns(str(p.path, 1000)) }),
    'file.play': (p) => {
      const target = str(p.path, 1000);
      if (!files.owns(target) || !/\.(mp4|wav)$/i.test(target)) throw fail('NO_FILE', 'Dosya bulunamadı. Taşınmış ya da silinmiş olabilir.');
      return ui.openFile(target);
    },
    // Silme her zaman kullanıcıya sorulur ve dosyalar Geri Dönüşüm Kutusu'na gider.
    'file.trash': async (p) => {
      const target = str(p.path, 1000);
      if (!files.owns(target)) throw fail('NO_FILE', 'Dosya bulunamadı. Taşınmış ya da silinmiş olabilir.');
      const ok = await ui.confirm('Bu üretim Geri Dönüşüm Kutusu’na taşınsın mı?', target);
      if (ok) await ui.trash(target);
      return { ok };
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
