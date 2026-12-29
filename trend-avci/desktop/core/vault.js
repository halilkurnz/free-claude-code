'use strict';
// Şifreli kasa: ayarlar, kütüphane ve API anahtarları yalnızca burada durur.
// Parola -> scrypt -> anahtar şifreleme anahtarı -> rastgele veri anahtarı (AES-256-GCM).
// Windows'ta başlık dosyası ayrıca DPAPI ile (safeStorage) o Windows hesabına bağlanır.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCRYPT = { N: 1 << 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const MAGIC = Buffer.from('TAD1');
const AAD = Buffer.from('trend-avci/data/v1');
const MIN_PASSWORD = 8;
const MAX_VALUE = 8 * 1024 * 1024;
const DATA_KEYS = new Set(['settings', 'library', 'auto', 'usage', 'notes', 'voice', 'music', 'songs']);
const SECRET_NAMES = new Set(['youtube', 'speech', 'gemini', 'groq', 'openrouter', 'openai', 'anthropic', 'pexels', 'pixabay', 'elevenlabs', 'googletts', 'cartesia', 'azure', 'pollinations', 'custom']);
// Kullanıcının eklediği ajanların anahtarları; her biri kendi adresine bağlıdır.
const AGENT_SECRET = /^agent-[a-z0-9]{4,12}$/;
const FREE_TRIES = 5;

class VaultError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function kdf(password, salt, params) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password.normalize('NFKC'), salt, 32, { ...params, maxmem: SCRYPT.maxmem }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

function seal(key, plain, aad) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), data };
}

function open(key, iv, tag, data, aad) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

function writeAtomic(file, buf) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function emptyState() {
  return { values: {}, secrets: {}, hosts: [], output: '', oldOutputs: [] };
}

class Vault {
  constructor(dir, protector = null, now = () => Date.now()) {
    this.dir = dir;
    this.protector = protector;
    this.now = now;
    this.key = null;
    this.state = null;
    this.queue = Promise.resolve();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.headerFile = path.join(dir, 'vault.bin');
    this.dataFile = path.join(dir, 'data.bin');
    this.lockFile = path.join(dir, 'attempts.json');
    this.autoFile = path.join(dir, 'auto.bin');
    this.autoFailed = false; // Parolasız anahtar bu çalıştırmada işe yaramadı.
    this.unreadable = false; // Kayıtlar ne parolasız ne de parolayla okunabiliyor.
  }

  // Parola denemeleri sıraya girer; aynı anda birden fazla deneme sayacı atlatamaz.
  serial(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  exists() {
    return fs.existsSync(this.headerFile) || this.passwordless();
  }

  // Parolasız açılış: veri anahtarı yalnızca bu Windows hesabının açabildiği biçimde (DPAPI) saklanır.
  // Bu anahtar açamadıysa ve parolalı başlık da varsa parola sorulur.
  passwordless() {
    return fs.existsSync(this.autoFile) && !(this.autoFailed && fs.existsSync(this.headerFile));
  }

  // İşe yaramayan dosyalar silinmez, kasa klasöründe kenara alınır.
  setAside(files) {
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
    const dir = path.join(this.dir, `eski-${stamp}`);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const f of files) if (fs.existsSync(f)) fs.renameSync(f, path.join(dir, path.basename(f)));
  }

  writeAuto(dataKey) {
    if (!this.protector) throw new VaultError('NO_PROTECTOR', 'Bu cihazda parolasız açılış güvenle yapılamıyor.');
    writeAtomic(this.autoFile, Buffer.concat([Buffer.from('A'), this.protector.protect(dataKey)]));
  }

  // Program açılırken: parola gerekmiyorsa kasayı açar, ilk açılışta parolasız kasa oluşturur.
  start() {
    return this.serial(async () => {
      if (this.key) return this.status();
      this.autoFailed = false;
      if (this.passwordless()) {
        let dataKey;
        try {
          if (!this.protector) throw new Error('koruma yok');
          dataKey = this.protector.unprotect(fs.readFileSync(this.autoFile).subarray(1));
          if (dataKey.length !== 32) throw new Error('boy');
          this.load(dataKey);
        } catch (err) {
          this.autoFailed = true;
          if (!this.passwordless()) return this.status();
          this.unreadable = true;
          throw err instanceof VaultError ? err : new VaultError('WRONG_DEVICE', 'Kayıtlı veriler bu Windows hesabıyla açılamadı.');
        }
      } else if (this.protector && !this.exists()) {
        const dataKey = crypto.randomBytes(32);
        this.writeAuto(dataKey);
        this.key = dataKey;
        this.state = emptyState();
        this.persist();
      }
      return this.status();
    });
  }

  // Okunamayan kasayı kenara alıp boş bir kasayla devam eder.
  startFresh() {
    return this.serial(async () => {
      if (this.key || !this.unreadable) throw new VaultError('EXISTS', 'Var olan kayıtların yerine yenisi açılamaz.');
      if (!this.protector) throw new VaultError('NO_PROTECTOR', 'Bu cihazda parolasız açılış güvenle yapılamıyor.');
      this.setAside([this.dataFile, this.lockFile, this.autoFile, this.headerFile]);
      this.autoFailed = false;
      this.unreadable = false;
      const dataKey = crypto.randomBytes(32);
      this.writeAuto(dataKey);
      this.key = dataKey;
      this.state = emptyState();
      this.persist();
      return this.status();
    });
  }

  // Parolayı kaldırır. Kasa açıkken ve parola bir kez doğrulandıktan sonra çağrılır.
  removePassword(password) {
    return this.serial(async () => {
      this.requireUnlocked();
      if (this.passwordless()) return this.status();
      const k = await this.guarded(password);
      this.writeAuto(k);
      k.fill(0);
      fs.rmSync(this.headerFile, { force: true });
      return this.status();
    });
  }

  setPassword(password) {
    return this.serial(async () => {
      this.requireUnlocked();
      if (!this.passwordless()) throw new VaultError('EXISTS', 'Parola zaten belirlenmiş.');
      this.checkNewPassword(password);
      await this.writeHeader(password, this.key);
      fs.rmSync(this.autoFile, { force: true });
      return this.status();
    });
  }

  attempts() {
    try {
      const a = JSON.parse(fs.readFileSync(this.lockFile, 'utf8'));
      return { failed: Number(a.failed) || 0, until: Number(a.until) || 0 };
    } catch {
      return { failed: 0, until: 0 };
    }
  }

  status() {
    const a = this.attempts();
    return {
      exists: this.exists(),
      unlocked: this.key !== null,
      passwordless: this.passwordless(),
      autoFailed: this.autoFailed,
      canSkipPassword: Boolean(this.protector),
      failedAttempts: a.failed,
      lockedUntil: a.until > this.now() ? a.until : 0,
    };
  }

  requireUnlocked() {
    if (!this.key) throw new VaultError('LOCKED', 'Kasa kilitli. Parolanı gir.');
  }

  checkNewPassword(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > 200) {
      throw new VaultError('WEAK_PASSWORD', `Parola en az ${MIN_PASSWORD} karakter olmalı.`);
    }
  }

  readHeader() {
    const raw = fs.readFileSync(this.headerFile);
    const mode = raw.subarray(0, 1).toString();
    let body = raw.subarray(1);
    if (mode === 'P') {
      if (!this.protector) throw new VaultError('WRONG_DEVICE', 'Bu kasa başka bir bilgisayarda veya kullanıcıda oluşturulmuş.');
      try {
        body = this.protector.unprotect(body);
      } catch {
        throw new VaultError('WRONG_DEVICE', 'Bu kasa başka bir bilgisayarda veya kullanıcıda oluşturulmuş.');
      }
    }
    return JSON.parse(body.toString('utf8'));
  }

  async writeHeader(password, dataKey) {
    const salt = crypto.randomBytes(16);
    const params = { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p };
    const kek = await kdf(password, salt, params);
    const wrapped = seal(kek, dataKey, AAD);
    kek.fill(0);
    const header = Buffer.from(JSON.stringify({
      v: 1,
      kdf: params,
      salt: salt.toString('base64'),
      iv: wrapped.iv.toString('base64'),
      tag: wrapped.tag.toString('base64'),
      key: wrapped.data.toString('base64'),
    }));
    const out = this.protector
      ? Buffer.concat([Buffer.from('P'), this.protector.protect(header)])
      : Buffer.concat([Buffer.from('J'), header]);
    writeAtomic(this.headerFile, out);
  }

  async unwrap(password) {
    const h = this.readHeader();
    const kek = await kdf(password, Buffer.from(h.salt, 'base64'), h.kdf);
    try {
      return open(kek, Buffer.from(h.iv, 'base64'), Buffer.from(h.tag, 'base64'), Buffer.from(h.key, 'base64'), AAD);
    } finally {
      kek.fill(0);
    }
  }

  // Deneme sayacı kontrolden ÖNCE artırılır; program kapatılsa da deneme sayılır.
  async guarded(password) {
    if (!this.exists()) throw new VaultError('NO_VAULT', 'Henüz parola belirlenmemiş.');
    if (typeof password !== 'string' || password.length > 200) throw new VaultError('BAD_PASSWORD', 'Parola yanlış.');
    const a = this.attempts();
    if (a.until > this.now()) {
      const secs = Math.ceil((a.until - this.now()) / 1000);
      throw new VaultError('TOO_MANY', `Çok fazla hatalı deneme. ${secs} saniye bekle.`);
    }
    const failed = a.failed + 1;
    const delay = failed >= FREE_TRIES ? Math.min(30000 * 2 ** (failed - FREE_TRIES), 15 * 60000) : 0;
    writeAtomic(this.lockFile, Buffer.from(JSON.stringify({ failed, until: delay ? this.now() + delay : 0 })));
    let dataKey;
    try {
      dataKey = await this.unwrap(password);
    } catch (err) {
      if (err instanceof VaultError) throw err;
      throw new VaultError('BAD_PASSWORD', 'Parola yanlış.');
    }
    writeAtomic(this.lockFile, Buffer.from(JSON.stringify({ failed: 0, until: 0 })));
    return dataKey;
  }

  create(password) {
    return this.serial(async () => {
      if (this.exists()) throw new VaultError('EXISTS', 'Parola zaten belirlenmiş.');
      this.checkNewPassword(password);
      const dataKey = crypto.randomBytes(32);
      await this.writeHeader(password, dataKey);
      this.key = dataKey;
      this.state = emptyState();
      this.persist();
      return this.status();
    });
  }

  load(dataKey) {
    let state = emptyState();
    if (fs.existsSync(this.dataFile)) {
      const raw = fs.readFileSync(this.dataFile);
      if (!raw.subarray(0, 4).equals(MAGIC)) throw new VaultError('CORRUPT', 'Veri dosyası bozulmuş.');
      try {
        const plain = open(dataKey, raw.subarray(4, 16), raw.subarray(16, 32), raw.subarray(32), AAD);
        state = { ...emptyState(), ...JSON.parse(plain.toString('utf8')) };
      } catch {
        throw new VaultError('CORRUPT', 'Veri dosyası değiştirilmiş veya bozulmuş.');
      }
    }
    this.key = dataKey;
    this.state = state;
  }

  unlock(password) {
    return this.serial(async () => {
      try {
        this.load(await this.guarded(password));
      } catch (err) {
        // Yanlış parola buraya girmez: yalnız başka hesaba ait ya da bozuk kayıt.
        if (err.code === 'WRONG_DEVICE' || err.code === 'CORRUPT') this.unreadable = true;
        throw err;
      }
      this.unreadable = false;
      if (this.autoFailed) {
        // Parola doğru kasayı açtı: uymayan parolasız anahtar bir daha denenmesin.
        this.setAside([this.autoFile]);
        this.autoFailed = false;
      }
      return this.status();
    });
  }

  verify(password) {
    return this.serial(async () => {
      const k = await this.guarded(password);
      k.fill(0);
      return { ok: true };
    });
  }

  changePassword(oldPassword, newPassword) {
    return this.serial(async () => {
      this.requireUnlocked();
      this.checkNewPassword(newPassword);
      const k = await this.guarded(oldPassword);
      await this.writeHeader(newPassword, k);
      return { ok: true };
    });
  }

  lock() {
    if (this.key) this.key.fill(0);
    this.key = null;
    this.state = null;
    return this.status();
  }

  reset() {
    this.lock();
    this.autoFailed = false;
    this.unreadable = false;
    for (const f of [this.headerFile, this.autoFile, this.dataFile, this.lockFile]) fs.rmSync(f, { force: true });
    return this.status();
  }

  persist() {
    this.requireUnlocked();
    const sealed = seal(this.key, Buffer.from(JSON.stringify(this.state)), AAD);
    writeAtomic(this.dataFile, Buffer.concat([MAGIC, sealed.iv, sealed.tag, sealed.data]));
  }

  get(name) {
    this.requireUnlocked();
    if (!DATA_KEYS.has(name)) throw new VaultError('BAD_KEY', 'Bilinmeyen veri adı.');
    return this.state.values[name] ?? null;
  }

  set(name, value) {
    this.requireUnlocked();
    if (!DATA_KEYS.has(name)) throw new VaultError('BAD_KEY', 'Bilinmeyen veri adı.');
    if (typeof value !== 'string' || value.length > MAX_VALUE) throw new VaultError('TOO_BIG', 'Veri çok büyük.');
    this.state.values[name] = value;
    this.persist();
  }

  setSecret(name, value, origin = null) {
    this.requireUnlocked();
    if (!SECRET_NAMES.has(name) && !AGENT_SECRET.test(name)) throw new VaultError('BAD_KEY', 'Bilinmeyen anahtar adı.');
    if (typeof value !== 'string' || value.length < 4 || value.length > 500 || /[\r\n\0]/.test(value)) {
      throw new VaultError('BAD_SECRET', 'Anahtar geçersiz görünüyor.');
    }
    this.state.secrets[name] = { value: value.trim(), origin };
    this.persist();
  }

  deleteSecret(name) {
    this.requireUnlocked();
    delete this.state.secrets[name];
    this.persist();
  }

  // Anahtarların kendisi arayüze hiçbir zaman verilmez; yalnızca hangilerinin kayıtlı olduğu.
  secretNames() {
    this.requireUnlocked();
    return Object.fromEntries(Object.keys(this.state.secrets).map((k) => [k, true]));
  }

  secret(name) {
    this.requireUnlocked();
    return Object.hasOwn(this.state.secrets, name) ? this.state.secrets[name] : null;
  }

  // Kayıt klasörü arayüzden değiştirilemez; yalnızca Windows'un klasör penceresinden seçilir.
  output() {
    this.requireUnlocked();
    return { dir: this.state.output || '', old: [...(this.state.oldOutputs || [])] };
  }

  setOutput(dir, previous) {
    this.requireUnlocked();
    const old = new Set(this.state.oldOutputs || []);
    if (previous) old.add(previous);
    old.delete(dir);
    this.state.output = dir;
    this.state.oldOutputs = [...old].slice(-20);
    this.persist();
  }

  hosts() {
    this.requireUnlocked();
    return [...this.state.hosts];
  }

  addHost(origin) {
    this.requireUnlocked();
    if (!this.state.hosts.includes(origin)) {
      this.state.hosts.push(origin);
      this.persist();
    }
  }

  removeHost(origin) {
    this.requireUnlocked();
    this.state.hosts = this.state.hosts.filter((h) => h !== origin);
    for (const [name, s] of Object.entries(this.state.secrets)) {
      if (s.origin === origin) delete this.state.secrets[name];
    }
    this.persist();
  }
}

module.exports = { Vault, VaultError, MIN_PASSWORD, AGENT_SECRET };
