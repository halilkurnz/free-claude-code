'use strict';
// ACE-Step'in resmî Windows paketini indirir, doğrular ve açar. Adres ve özet sabittir; arayüz değiştiremez.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const childProcess = require('node:child_process');
const { hasModels, python } = require('./ace');

const PACKAGE = {
  url: 'https://files.acemusic.ai/acemusic/win/ACE-Step-1.5.7z',
  size: 2403883448,
  sha256: '25402adb2a852a8792d0b562af7e9c7c5f84f35503542e0586fb6c033193e486', // 29 Aralık 2026'da resmî adresten inen dosya
};
const MODEL_BYTES = 10.09e9;
const NEEDED = 22e9; // arşiv 2,4 + açılmış 7,6 + modeller 10,1 GB ve pay
const fail = (code, message) => Object.assign(new Error(message), { code, shown: true });

function folderSize(dir) {
  let sum = 0;
  try {
    for (const d of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) if (d.isFile()) sum += fs.statSync(path.join(d.parentPath, d.name)).size;
  } catch { /* indirme sırasında dosyalar taşınabilir */ }
  return sum;
}

// Modelleri paketin kendi indiricisi alır; yarıda kalırsa kaldığı yerden sürer.
function runDownloader(dir, signal) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PYTHON|ACESTEP_|HF_)/i.test(k)));
  Object.assign(env, { PYTHONIOENCODING: 'utf-8', HF_HUB_DISABLE_TELEMETRY: '1', HF_HUB_DISABLE_PROGRESS_BARS: '1' });
  return new Promise((resolve, reject) => {
    const child = childProcess.spawn(python(dir), [path.join('acestep', 'model_downloader.py')], { cwd: dir, env, windowsHide: true, signal, stdio: 'ignore' });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('eksik'))));
  });
}

class AceInstaller {
  constructor({ dir, fetch, pack = PACKAGE, needed = NEEDED, extract, models }) {
    Object.assign(this, { dir, fetch, pack, needed, phase: '', done: 0, error: '', control: null });
    this.fetchModels = models || runDownloader;
    this.extract = extract || ((file, to, signal) => new Promise((resolve, reject) => {
      // Windows'un kendi tar.exe'si; adı PATH'ten aranmaz.
      const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      childProcess.execFile(tar, ['-xf', file, '-C', to], { windowsHide: true, signal, maxBuffer: 1024 * 1024 }, (err) => (err ? reject(signal.aborted ? err : fail('EXTRACT', 'Paket açılamadı. Windows’u güncelleyip tekrar dene ya da paketi 7-Zip ile kendin çıkar.')) : resolve()));
    }));
  }

  status() {
    return { phase: this.phase, done: this.done, total: this.phase === 'models' ? MODEL_BYTES : this.pack.size, error: this.error };
  }

  cancel() {
    this.control?.abort();
  }

  // engine: zaten bulunan paket (yalnız modelleri eksik). Biter bitmez onDone(klasör) çağrılır; hata status().error içinde durur.
  start(onDone, engine = '') {
    if (this.phase) return this.work;
    this.control = new AbortController();
    Object.assign(this, { phase: 'download', done: 0, error: '' });
    this.work = this.run(this.control.signal, engine).then(onDone).catch((err) => {
      this.error = this.control.signal.aborted ? '' : err.code === 'ENOSPC' ? 'Diskte yer kalmadı.' : err.shown ? err.message : 'İndirme yarıda kaldı. Tekrar basınca kaldığı yerden sürer.';
    }).finally(() => { this.phase = ''; });
    return this.work;
  }

  async run(signal, engine) {
    fs.mkdirSync(this.dir, { recursive: true });
    const needed = engine ? this.needed / 2 : this.needed;
    const disk = fs.statfsSync(engine || this.dir);
    if (disk.bavail * disk.bsize < needed) throw fail('SPACE', `Diskte yaklaşık ${Math.ceil(needed / 1e9)} GB boş yer gerekli.`);
    const dir = engine || await this.unpack(signal);
    if (!hasModels(dir)) {
      Object.assign(this, { phase: 'models', done: 0 });
      const count = setInterval(() => { this.done = Math.min(MODEL_BYTES, folderSize(path.join(dir, 'checkpoints'))); }, 3000);
      try {
        await this.fetchModels(dir, signal);
      } finally {
        clearInterval(count);
      }
      if (!hasModels(dir)) throw new Error('eksik');
    }
    return dir;
  }

  async unpack(signal) {
    const ready = path.join(this.dir, 'ACE-Step-1.5');
    if (fs.existsSync(path.join(ready, 'acestep', 'api_server.py'))) return ready;
    const file = path.join(this.dir, 'ACE-Step-1.5.7z.part');
    await this.download(file, signal);
    this.phase = 'verify';
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(file, { signal, highWaterMark: 1 << 20 })) hash.update(chunk);
    if (hash.digest('hex') !== this.pack.sha256) {
      fs.rmSync(file, { force: true });
      throw fail('HASH', 'İnen paket beklenenle aynı değil, güvenlik için silindi. Paket yenilenmiş olabilir: programın yeni sürümünü bekle.');
    }
    this.phase = 'extract';
    // Yarım kalmış açma, tamamlanmış kurulum sanılmasın diye önce ayrı klasöre açılır.
    const part = path.join(this.dir, 'aciliyor');
    fs.rmSync(part, { recursive: true, force: true });
    fs.mkdirSync(part);
    await this.extract(file, part, signal);
    const inner = [part, path.join(part, 'ACE-Step-1.5')].find((d) => fs.existsSync(path.join(d, 'acestep', 'api_server.py')));
    if (!inner) throw fail('EXTRACT', 'Paketin içi beklenenden farklı.');
    if (fs.existsSync(ready)) throw fail('EXISTS', 'ACE-Step klasörü zaten var. “Bende var, klasörünü göster” ile seç.');
    fs.renameSync(inner, ready);
    fs.rmSync(part, { recursive: true, force: true });
    fs.rmSync(file, { force: true });
    return ready;
  }

  async download(file, signal) {
    const { url, size } = this.pack;
    let have = fs.existsSync(file) ? fs.statSync(file).size : 0;
    if (have > size) { fs.rmSync(file); have = 0; }
    this.done = have;
    if (have === size) return;
    const res = await this.fetch(url, { signal, headers: have ? { range: `bytes=${have}-` } : {} });
    if (res.status !== 200 && res.status !== 206) throw fail('HTTP', `Paket indirilemedi (${res.status}). Daha sonra tekrar dene.`);
    if (res.status === 200) { have = 0; this.done = 0; }
    const out = await fs.promises.open(file, have ? 'a' : 'w');
    try {
      for await (const chunk of res.body) {
        signal.throwIfAborted();
        this.done += chunk.length;
        if (this.done > size) throw fail('HASH', 'İnen paket beklenenden büyük; indirme durduruldu.');
        await out.writeFile(chunk);
      }
    } finally {
      await out.close();
    }
    if (this.done !== size) throw new Error('eksik');
  }
}

module.exports = { AceInstaller, PACKAGE };
