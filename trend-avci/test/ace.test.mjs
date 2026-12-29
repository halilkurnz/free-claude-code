import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { AceEngine, URL_BASE } = require('../desktop/core/ace.js');
const { AceInstaller } = require('../desktop/core/ace-install.js');
const { createApi } = require('../desktop/core/api.js');
const temp = () => mkdtempSync(path.join(tmpdir(), 'ace-'));
const paket = (dir) => {
  for (const d of ['python_embeded', 'acestep']) mkdirSync(path.join(dir, d), { recursive: true });
  writeFileSync(path.join(dir, 'python_embeded', 'python.exe'), '');
  writeFileSync(path.join(dir, 'acestep', 'api_server.py'), '');
  return dir;
};
const MODELLER = ['acestep-v15-turbo', 'acestep-5Hz-lm-1.7B', 'Qwen3-Embedding-0.6B', 'vae'];
const modeller = (dir, adlar = MODELLER) => adlar.forEach((m) => {
  mkdirSync(path.join(dir, 'checkpoints', m), { recursive: true });
  writeFileSync(path.join(dir, 'checkpoints', m, 'model.safetensors'), '');
});
const taklit = () => {
  const acilan = [];
  return { acilan, spawn: (...a) => {
    const c = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), olu: false, kill() { this.olu = true; this.emit('exit'); }, a });
    acilan.push(c);
    return c;
  } };
};

test('ACE-Step bulunur, bir kez açılır, boşta kapanır', async () => {
  const kok = temp();
  const dir = paket(path.join(kok, 'indirilenler', 'ACE-Step', 'ACE-Step-1.5'));
  const { acilan, spawn } = taklit();
  const ace = new AceEngine({ home: path.join(kok, 'home'), places: [path.join(kok, 'indirilenler')], spawn, idleMs: 20 });
  assert.equal(ace.status().dir, dir);
  assert.equal(ace.status().trusted, false);
  assert.throws(() => ace.start(), /bulunamadı/, 'onaylanmamış klasör çalıştırılmaz');
  assert.throws(() => ace.remember(kok), /bulunamadı/);
  ace.remember(path.dirname(dir));
  modeller(dir, MODELLER.slice(1));
  assert.throws(() => ace.start(), /modelleri eksik/);
  modeller(dir);
  ace.start();
  ace.start();
  assert.equal(acilan.length, 1);
  const [komut, , ayar] = acilan[0].a;
  assert.equal(komut, path.join(dir, 'python_embeded', 'python.exe'));
  assert.equal(ayar.env.TREND_ACE_ROOT, dir);
  assert.equal(ayar.env.HF_HUB_OFFLINE, '1');
  ace.idle();
  await new Promise((r) => { setTimeout(r, 60); });
  assert.ok(acilan[0].olu);
  assert.equal(ace.status().running, false);
  assert.equal(ace.status().error, '');
  ace.start();
  acilan[1].stderr.emit('data', 'torch.OutOfMemoryError: CUDA out of memory.');
  acilan[1].emit('exit');
  assert.match(ace.status().error, /bellek yetmedi/);
});

test('ace.start bir kez sorar; hayır denirse hiçbir şey açılmaz', async () => {
  const kok = temp();
  modeller(paket(path.join(kok, 'ACE-Step-1.5')));
  const { acilan, spawn } = taklit();
  const ace = new AceEngine({ home: path.join(kok, 'home'), places: [kok], spawn });
  const hosts = [];
  let yanit = false;
  let soru = 0;
  const api = createApi({
    vault: { requireUnlocked() {}, hosts: () => hosts, addHost: (x) => hosts.push(x) }, netguard: { fetch: async () => { throw new Error('kapalı'); } },
    ace, aceInstaller: { status: () => ({ phase: '' }) }, ui: { confirm: async () => { soru += 1; return yanit; } },
  });
  assert.deepEqual(await api('ace.start'), { approved: false });
  assert.equal(acilan.length + hosts.length, 0);
  yanit = true;
  await api('ace.start');
  await api('ace.start');
  assert.deepEqual([soru, acilan.length, hosts], [2, 1, [URL_BASE]]);
});

const kur = (kok, veri, ek = {}) => new AceInstaller({
  dir: path.join(kok, 'ace'), needed: 1, pack: { url: 'https://ornek.test/a.7z', size: veri.length, sha256: createHash('sha256').update(veri).digest('hex') },
  fetch: async (_u, { headers }) => {
    const bas = Number(/\d+/.exec(headers.range || '')?.[0] || 0);
    return new Response(veri.subarray(bas), { status: bas ? 206 : 200 });
  },
  extract: async (_f, to) => { paket(to); }, models: async (d) => modeller(d), ...ek,
});

test('kurulum kaldığı yerden sürer, doğrular ve açar', async () => {
  const kok = temp();
  const veri = Buffer.from('0123456789'.repeat(1000));
  mkdirSync(path.join(kok, 'ace'));
  writeFileSync(path.join(kok, 'ace', 'ACE-Step-1.5.7z.part'), veri.subarray(0, 4000));
  const k = kur(kok, veri);
  let dir = '';
  await k.start((d) => { dir = d; });
  assert.equal(k.status().error, '');
  assert.ok(existsSync(path.join(dir, 'acestep', 'api_server.py')));
  assert.equal(existsSync(path.join(kok, 'ace', 'ACE-Step-1.5.7z.part')), false);
});

test('paket varsa yalnız eksik modeller iner; yarım kalırsa kurulu sayılmaz', async () => {
  const kok = temp();
  const dir = paket(path.join(kok, 'ACE-Step-1.5'));
  const yarim = kur(kok, Buffer.from('x'), { fetch: () => assert.fail('paket yeniden inmemeli'), models: async (d) => modeller(d, ['vae']) });
  let bitti = '';
  await yarim.start((d) => { bitti = d; }, dir);
  assert.equal(bitti, '');
  assert.match(yarim.status().error, /yarıda kaldı/);
  const tam = kur(kok, Buffer.from('x'), { fetch: () => assert.fail('paket yeniden inmemeli') });
  await tam.start((d) => { bitti = d; }, dir);
  assert.equal(bitti, dir);
});

test('değiştirilmiş paket açılmaz ve silinir', async () => {
  const kok = temp();
  const veri = Buffer.from('gerçek paket');
  let acildi = false;
  const k = kur(kok, veri, { fetch: async () => new Response(Buffer.alloc(veri.length)), extract: async () => { acildi = true; } });
  await k.start(() => {});
  assert.match(k.status().error, /aynı değil/);
  assert.equal(acildi, false);
  assert.equal(existsSync(path.join(kok, 'ace', 'ACE-Step-1.5.7z.part')), false);
  const dar = kur(temp(), veri, { needed: 1e18 });
  await dar.start(() => {});
  assert.match(dar.status().error, /boş yer/);
});

test('başlatma betiği yalnız bu bilgisayara açılır', () => {
  assert.match(readFileSync(new URL('../desktop/ace-step/baslat.py', import.meta.url), 'utf8'), /"--host", "127\.0\.0\.1", "--port", "8001"/);
});
