import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, protocol, safeStorage, session, shell } from 'electron';
import { AgKapisi } from './ag-kapisi.js';
import { islemleriKur } from './islemler.js';
import { ANAHTARLAR } from './anahtarlar.js';
import { IZINLI_HOSTLAR } from './kaynaklar.js';
import { Kasa } from './kasa.js';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const ARAYUZ = path.join(BURASI, '..', 'ui');
const KOKEN = 'app://trend';
const TURLER = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", 'media-src blob:', "connect-src 'none'",
  "form-action 'none'", "base-uri 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types 'none'",
].join('; ');

// Ekran testleri geçici klasör ve örnek veri kullanır; kurulu uygulamada bu değişkenler etkisizdir.
const deneme = app.isPackaged ? null : process.env.TREND_DENEME_KLASORU;
if (deneme) app.setPath('userData', deneme);

let pencere = null;
let sonEtkinlik = Date.now();

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
app.enableSandbox();
// Chromium'un kendi arka plan bağlantıları (bileşen/sözlük indirme vb.) kapalı: tek ağ kapısı ag-kapisi.js.
for (const s of ['disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'no-pings']) app.commandLine.appendSwitch(s);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!pencere) return;
    if (pencere.isMinimized()) pencere.restore();
    pencere.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('web-contents-created', (_, wc) => {
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.on('will-redirect', (e) => e.preventDefault());
    wc.on('will-attach-webview', (e) => e.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  app.whenReady().then(baslat).catch((e) => {
    dialog.showErrorBox('Trend Avcı açılamadı', e?.message ?? 'Bilinmeyen hata');
    app.exit(1);
  });
}

async function dosyaVer(istek) {
  const u = new URL(istek.url);
  const yol = path.normalize(path.join(ARAYUZ, decodeURIComponent(u.pathname)));
  const tur = TURLER[path.extname(yol)];
  if (u.host !== 'trend' || !yol.startsWith(ARAYUZ + path.sep) || !tur) return new Response('', { status: 404 });
  try {
    return new Response(await readFile(yol), {
      headers: { 'content-type': `${tur}; charset=utf-8`, 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' },
    });
  } catch {
    return new Response('', { status: 404 });
  }
}

/** Windows anahtar deposu (DPAPI). Linux'ta gerçek depo yoksa bağlama yapılmaz. */
const cihazDeposu = {
  async var() {
    if (process.platform === 'linux' && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())) return false;
    return safeStorage.isAsyncEncryptionAvailable();
  },
  sifrele: (m) => safeStorage.encryptStringAsync(m),
  coz: async (b) => (await safeStorage.decryptStringAsync(b)).result,
};

async function baslat() {
  Menu.setApplicationMenu(null);

  // Bellekte yaşayan oturum: arama sonuçları diske önbelleklenmez. Arayüz yalnız app:// okuyabilir.
  const oturum = session.fromPartition('trend');
  for (const o of [oturum, session.defaultSession]) o.setSpellCheckerEnabled(false);
  session.defaultSession.webRequest.onBeforeRequest((_, geri) => geri({ cancel: true }));
  oturum.protocol.handle('app', dosyaVer);
  oturum.webRequest.onBeforeRequest((d, geri) => geri({ cancel: ![`${KOKEN}/`, `blob:${KOKEN}/`].some((k) => d.url.startsWith(k)) }));
  oturum.setPermissionRequestHandler((_wc, _izin, geri) => geri(false));
  oturum.setPermissionCheckHandler(() => false);
  oturum.on('will-download', (e) => e.preventDefault());

  const kasa = new Kasa(app.getPath('userData'), cihazDeposu);
  let tasima;
  if (deneme && process.env.TREND_ORNEK_VERI) ({ ornekTasima: tasima } = await import('../../test/ornek-tasima.js'));
  const kapi = new AgKapisi({
    izinli: [...IZINLI_HOSTLAR, ...Object.values(ANAHTARLAR).map((a) => a.host)], anahtarlar: ANAHTARLAR, tasima,
    anahtarOku: (ad) => kasa.veri?.anahtarlar[ad],
    kullaniciHostlari: () => (kasa.veri?.ayarlar.rss ?? []).map((r) => new URL(r.url).hostname),
  });

  const kilitle = () => {
    if (!kasa.acik) return;
    kasa.kilitle();
    islemler.temizle();
    if (pencere && !pencere.isDestroyed()) {
      pencere.setContentProtection(!deneme);
      pencere.webContents.send('trend:kilitlendi');
    }
  };
  const islemler = islemleriKur({
    kasa, kapi, kilitle,
    ortam: {
      tarayicidaAc: (url) => shell.openExternal(url),
      ekranEngeli: (acik) => pencere?.setContentProtection(acik && !deneme),
      wavKaydet: async (ad, veri) => {
        const r = await dialog.showSaveDialog(pencere, {
          title: 'Sesi kaydet', defaultPath: path.join(app.getPath('music'), ad), filters: [{ name: 'Ses dosyası', extensions: ['wav'] }],
        });
        if (r.canceled || !r.filePath) return false;
        // Dosya türü sabittir: başka uzantı yazılsa bile .wav olur.
        await writeFile(r.filePath.toLowerCase().endsWith('.wav') ? r.filePath : `${r.filePath}.wav`, veri);
        return true;
      },
      onaySor: async (message, detail) => {
        const r = await dialog.showMessageBox(pencere, {
          type: 'question', title: 'Trend Avcı', message, detail, buttons: ['İzin ver', 'Vazgeç'], defaultId: 1, cancelId: 1, noLink: true,
        });
        return r.response === 0;
      },
    },
  });

  ipcMain.handle('trend:islem', (olay, ad, veri) => {
    const cerceve = olay.senderFrame;
    if (!cerceve || cerceve !== pencere?.webContents.mainFrame || !cerceve.url.startsWith(`${KOKEN}/`)) {
      return { hata: { kod: 'izin', mesaj: 'İzin yok.' } };
    }
    return islemler.cagir(ad, veri);
  });

  setInterval(() => {
    if (kasa.acik && Date.now() - sonEtkinlik >= kasa.veri.ayarlar.kilitDakika * 60_000) kilitle();
  }, 5000);
  powerMonitor.on('lock-screen', kilitle);
  powerMonitor.on('suspend', kilitle);

  // Kapanırken yarım kalan kasa yazması beklenir.
  let kapaniyor = false;
  app.on('before-quit', (e) => {
    if (kapaniyor) return;
    e.preventDefault();
    kapaniyor = true;
    kasa.yazmalarBitsin().finally(() => {
      kasa.kilitle();
      app.quit();
    });
  });

  pencere = new BrowserWindow({
    width: 1280, height: 820, minWidth: 820, minHeight: 560, show: false, backgroundColor: '#12151c', title: 'Trend Avcı',
    webPreferences: {
      preload: path.join(BURASI, 'onyukleme.cjs'), session: oturum, contextIsolation: true, sandbox: true,
      nodeIntegration: false, webSecurity: true, webviewTag: false, spellcheck: false, devTools: !app.isPackaged,
    },
  });
  pencere.setContentProtection(!deneme);
  const wc = pencere.webContents;
  wc.on('input-event', () => {
    sonEtkinlik = Date.now();
  });
  // Arayüz çökerse siyah ekranda kalma: kilitle ve yeniden yükle. Sürekli çöküyorsa dur ve söyle.
  let cokmeler = [];
  wc.on('render-process-gone', (_, ayrinti) => {
    if (ayrinti.reason === 'clean-exit') return;
    kilitle();
    cokmeler = [...cokmeler.filter((t) => Date.now() - t < 60_000), Date.now()];
    if (cokmeler.length > 3) {
      dialog.showErrorBox('Trend Avcı', 'Ekran art arda çöktü. Uygulama kapanacak; kayıtlarınız güvende.');
      app.quit();
    } else wc.reload();
  });
  pencere.on('unresponsive', async () => {
    const { response } = await dialog.showMessageBox(pencere, {
      type: 'warning', title: 'Trend Avcı', message: 'Ekran yanıt vermiyor.', buttons: ['Bekle', 'Ekranı yenile'], defaultId: 0, noLink: true,
    });
    if (response === 1) wc.forcefullyCrashRenderer();
  });
  pencere.once('ready-to-show', () => pencere.show());
  pencere.on('closed', () => {
    pencere = null;
  });
  await pencere.loadURL(`${KOKEN}/index.html`);
}
