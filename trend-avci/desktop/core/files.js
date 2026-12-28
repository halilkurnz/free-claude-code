'use strict';
// Üretilen dosyalar yalnızca seçilen kayıt klasörüne, temizlenmiş adlarla yazılır.
// Her üretim kendi alt klasörünü alır; arayüz yol veremez, yalnızca verilen kimliği kullanır.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const EXTENSIONS = new Set(['.mp4', '.txt', '.srt', '.wav']);
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const MAX_CHUNK = 4 * 1024 * 1024;
const MAX_FILE = 3 * 1024 * 1024 * 1024;

function sanitizeName(name) {
  const raw = String(name ?? '');
  const ext = path.extname(raw).toLowerCase();
  if (!EXTENSIONS.has(ext)) throw Object.assign(new Error('Bu dosya türü kaydedilemez.'), { code: 'BAD_TYPE' });
  return cleanBase(raw.slice(0, -ext.length)) + ext;
}

function cleanBase(raw) {
  let base = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 80)
    .replace(/[. ]+$/g, '');
  // Windows "CON.yedek.mp4" gibi adları da aygıt adı sayabilir: ilk noktaya kadar olan kısma bakılır.
  if (!base || RESERVED.test(base.split('.')[0].trim())) base = `dosya-${Date.now()}`;
  return base;
}

class Files {
  constructor(dir) {
    this.defaultDir = dir;
    this.dir = dir;
    this.roots = new Set([dir]);
    this.folders = new Map();
    this.open = new Map();
    this.saved = new Set();
  }

  setDir(dir, old = []) {
    this.dir = dir || this.defaultDir;
    this.roots = new Set([this.defaultDir, this.dir, ...old]);
    this.folders.clear();
  }

  // Seçilen klasöre gerçekten yazılabiliyor mu?
  static checkWritable(dir) {
    const probe = path.join(dir, `.${crypto.randomUUID()}.part`);
    fs.writeFileSync(probe, '', { flag: 'wx' });
    fs.rmSync(probe, { force: true });
  }

  // Yalnızca kayıt klasörlerinin içindeki, var olan dosya ve klasörler gösterilebilir ya da silinebilir.
  owns(target) {
    if (typeof target !== 'string' || !path.isAbsolute(target)) return false;
    let real;
    try {
      real = fs.realpathSync(target);
    } catch {
      return false;
    }
    if (!fs.statSync(real).isDirectory() && !EXTENSIONS.has(path.extname(real).toLowerCase())) return false;
    return [...this.roots].some((root) => {
      try {
        const rel = path.relative(fs.realpathSync(root), real);
        return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
      } catch {
        return false;
      }
    });
  }

  folder(name) {
    const base = cleanBase(name);
    fs.mkdirSync(this.dir, { recursive: true });
    let dir = path.join(this.dir, base);
    for (let i = 2; ; i += 1) {
      try {
        fs.mkdirSync(dir);
        break;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
        dir = path.join(this.dir, `${base} (${i})`);
      }
    }
    const id = crypto.randomUUID();
    this.folders.set(id, dir);
    return { id, path: dir, name: path.basename(dir) };
  }

  // Üretim yarıda kalırsa boş klasör bırakılmaz.
  dropFolder(id) {
    const dir = this.folders.get(id);
    this.folders.delete(id);
    if (dir) try { fs.rmdirSync(dir); } catch { /* içinde dosya var: kalsın */ }
    return { ok: true };
  }

  uniquePath(dir, name) {
    const ext = path.extname(name);
    const base = name.slice(0, -ext.length);
    let candidate = path.join(dir, name);
    for (let i = 2; fs.existsSync(candidate); i += 1) candidate = path.join(dir, `${base} (${i})${ext}`);
    return candidate;
  }

  start(name, folder = '') {
    const clean = sanitizeName(name);
    const dir = folder ? this.folders.get(folder) : this.dir;
    if (!dir) throw Object.assign(new Error('Kayıt klasörü bulunamadı.'), { code: 'NO_FOLDER' });
    if (this.open.size >= 8) throw Object.assign(new Error('Çok fazla açık dosya.'), { code: 'BUSY' });
    fs.mkdirSync(dir, { recursive: true });
    const id = crypto.randomUUID();
    const tmp = path.join(dir, `.${id}.part`);
    const fd = fs.openSync(tmp, 'wx');
    this.open.set(id, { fd, tmp, dir, name: clean, size: 0 });
    return { id, name: clean };
  }

  append(id, base64) {
    const f = this.open.get(id);
    if (!f) throw Object.assign(new Error('Dosya açık değil.'), { code: 'NO_FILE' });
    if (typeof base64 !== 'string' || base64.length > MAX_CHUNK * 1.4) throw Object.assign(new Error('Parça çok büyük.'), { code: 'TOO_BIG' });
    return this.put(id, f, Buffer.from(base64, 'base64'), f.size);
  }

  // Uzun videolar diske yazılırken dosyanın başı sonradan güncellenir: konum belirtilir.
  write(id, base64, position) {
    const f = this.open.get(id);
    if (!f) throw Object.assign(new Error('Dosya açık değil.'), { code: 'NO_FILE' });
    if (typeof base64 !== 'string' || base64.length > MAX_CHUNK * 1.4) throw Object.assign(new Error('Parça çok büyük.'), { code: 'TOO_BIG' });
    if (!Number.isSafeInteger(position) || position < 0 || position > MAX_FILE) throw Object.assign(new Error('Geçersiz istek.'), { code: 'BAD_PARAM' });
    return this.put(id, f, Buffer.from(base64, 'base64'), position);
  }

  put(id, f, buf, position) {
    if (position + buf.length > MAX_FILE) {
      this.abort(id);
      throw Object.assign(new Error('Dosya çok büyük.'), { code: 'TOO_BIG' });
    }
    for (let done = 0; done < buf.length;) done += fs.writeSync(f.fd, buf, done, buf.length - done, position + done);
    f.size = Math.max(f.size, position + buf.length);
    return { size: f.size };
  }

  finish(id) {
    const f = this.open.get(id);
    if (!f) throw Object.assign(new Error('Dosya açık değil.'), { code: 'NO_FILE' });
    fs.closeSync(f.fd);
    this.open.delete(id);
    const target = this.uniquePath(f.dir, f.name);
    fs.renameSync(f.tmp, target);
    this.saved.add(target);
    return { path: target, name: path.basename(target) };
  }

  abort(id) {
    const f = this.open.get(id);
    if (!f) return { ok: true };
    this.open.delete(id);
    try { fs.closeSync(f.fd); } catch { /* zaten kapalı */ }
    fs.rmSync(f.tmp, { force: true });
    return { ok: true };
  }
}

module.exports = { Files, sanitizeName };
