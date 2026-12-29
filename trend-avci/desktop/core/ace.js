'use strict';
// ACE-Step'i (kullanıcının bilgisayarındaki müzik yapay zekâsı) arka planda açar ve kapatır.
// Arayüz klasör yolu gönderemez: yol yalnız bilinen yerlerden ya da kullanıcının seçim penceresinden gelir.
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

const URL_BASE = 'http://127.0.0.1:8001';
const SCRIPT = path.join(__dirname, '..', 'ace-step', 'baslat.py');
const IDLE_MS = 5 * 60000; // Bellek boşalsın diye son müzikten sonra bu kadar bekleyip kapatılır.
const TAIL = 8000;
const fail = (code, message) => Object.assign(new Error(message), { code });

const python = (dir) => path.join(dir, 'python_embeded', 'python.exe');
// ACE-Step dört klasörün de dolu olmasını ister; yarım inmişse sunucu bunu fark etmiyor.
const MODELS = ['acestep-v15-turbo', 'acestep-5Hz-lm-1.7B', 'Qwen3-Embedding-0.6B', 'vae'];
const hasModels = (dir) => MODELS.every((m) => {
  try {
    return fs.readdirSync(path.join(dir, 'checkpoints', m)).some((f) => f.endsWith('.safetensors'));
  } catch {
    return false;
  }
});
const isEngine = (dir) => fs.existsSync(python(dir)) && fs.existsSync(path.join(dir, 'acestep', 'api_server.py'));

class AceEngine {
  constructor({ home, places = [], spawn = childProcess.spawn, idleMs = IDLE_MS }) {
    Object.assign(this, { home, places, spawn, idleMs, child: null, tail: '', error: '', timer: null });
    this.config = path.join(home, 'konum.json');
  }

  saved() {
    try {
      const { dir } = JSON.parse(fs.readFileSync(this.config, 'utf8'));
      return typeof dir === 'string' && isEngine(dir) ? dir : '';
    } catch {
      return '';
    }
  }

  find() {
    return this.saved() || this.places.flatMap((p) => [p, path.join(p, 'ACE-Step-1.5'), path.join(p, 'ACE-Step', 'ACE-Step-1.5')]).find(isEngine) || '';
  }

  // Seçilen klasör paketin kendisi ya da onu içeren klasör olabilir.
  remember(chosen) {
    const dir = [chosen, path.join(chosen, 'ACE-Step-1.5'), path.join(chosen, 'ACE-Step', 'ACE-Step-1.5')].find(isEngine);
    if (!dir) throw fail('NO_ENGINE', 'Bu klasörde ACE-Step bulunamadı. Paketi çıkardığın “ACE-Step-1.5” klasörünü seç.');
    fs.mkdirSync(this.home, { recursive: true });
    fs.writeFileSync(this.config, JSON.stringify({ dir }));
    return dir;
  }

  status() {
    const dir = this.find();
    return { installed: Boolean(dir), dir, trusted: Boolean(this.saved()), models: Boolean(dir) && hasModels(dir), running: Boolean(this.child), error: this.error };
  }

  start() {
    clearTimeout(this.timer);
    if (this.child) return;
    const dir = this.saved();
    if (!dir) throw fail('NO_ENGINE', 'ACE-Step bilgisayarında bulunamadı.');
    if (!hasModels(dir)) throw fail('NO_MODELS', 'ACE-Step’in modelleri eksik. Müzik sekmesinde “İndir ve kur”a bas.');
    // Python, programın paketlenmiş dosyasının içini okuyamaz; betik her açılışta yeniden yazılır.
    fs.mkdirSync(this.home, { recursive: true });
    const script = path.join(this.home, 'baslat.py');
    fs.writeFileSync(script, fs.readFileSync(SCRIPT));
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PYTHON|ACESTEP_|HF_)/i.test(k)));
    Object.assign(env, {
      PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1',
      ACESTEP_INIT_LLM: 'false', ACESTEP_CONFIG_PATH: 'acestep-v15-turbo', ACESTEP_OFFLOAD_TO_CPU: 'false', ACESTEP_USE_FLASH_ATTENTION: 'false', ACESTEP_VAE_DECODE_CHUNK_SIZE: '64',
      TREND_ACE_ROOT: dir, TREND_PID: String(process.pid),
    });
    Object.assign(this, { tail: '', error: '' });
    const child = this.spawn(python(dir), [script], { cwd: dir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;
    // Günlük yalnız bellekte tutulur: içinde şarkı sözleri geçebilir.
    const keep = (d) => { this.tail = (this.tail + d).slice(-TAIL); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const ended = (text) => {
      if (this.child !== child) return;
      this.child = null;
      this.error = text;
    };
    child.on('error', () => ended('ACE-Step başlatılamadı. Virüs koruma programı engellemiş olabilir.'));
    child.on('exit', () => ended(/out of memory|paging file|MemoryError|not enough memory/i.test(this.tail)
      ? 'ACE-Step için bellek yetmedi. Ağır programları kapatıp tekrar dene.'
      : /10048|address already in use/i.test(this.tail) ? '8001 numaralı bağlantı noktasını başka bir program kullanıyor. Açık bir ACE-Step penceresi varsa kapat.'
        : `ACE-Step beklenmedik biçimde kapandı. ${this.tail.trim().split('\n').at(-1)?.slice(0, 200) || ''}`.trim()));
  }

  idle() {
    clearTimeout(this.timer);
    if (!this.child) return;
    this.timer = setTimeout(() => this.stop(), this.idleMs);
    this.timer.unref?.();
  }

  // Yalnız bu programın açtığı ACE-Step kapatılır.
  stop() {
    clearTimeout(this.timer);
    const { child } = this;
    this.child = null;
    child?.kill();
  }
}

module.exports = { AceEngine, hasModels, python, URL_BASE };
