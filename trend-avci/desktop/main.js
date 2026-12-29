'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell, safeStorage, net, session, powerSaveBlocker } = require('electron');
const { Vault } = require('./core/vault');
const netguardModule = require('./core/netguard');
const { Files } = require('./core/files');
const { folders, videosDir } = require('./core/folders');
const ttsModule = require('./core/tts');
const { AceEngine } = require('./core/ace');
const { AceInstaller } = require('./core/ace-install');
const { createApi } = require('./core/api');
const { transport } = require('./transport');

const APP_ORIGIN = 'app://trendavci';
const WEB_ROOT = path.join(__dirname, '..', 'web');
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; " +
  "font-src 'self'; connect-src 'self' blob:; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'";
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

// Kurulu programa komut satırından yalnızca "--senaryo" verilebilir. Aksi halde biri kısayola
// hata ayıklama kapısı (--remote-debugging-port), sahte vekil sunucu veya şifreleme anahtarı
// kaydı ekleyip kasa açıldıktan sonra verileri okuyabilirdi.
if (app.isPackaged) {
  if (process.argv.slice(1).some((a) => a !== '--senaryo')) app.exit(1);
  delete process.env.SSLKEYLOGFILE;
}

let win = null;
let awakeId = null;
const startView = process.argv.includes('--senaryo') ? 'studio' : '';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
app.enableSandbox();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    if (argv.includes('--senaryo')) win.webContents.send('native-event', { type: 'open-view', view: 'studio' });
  });
  app.whenReady().then(start).catch((err) => {
    // Pencere açılamadıysa program arka planda görünmeden açık kalmasın.
    dialog.showErrorBox('Trend Avcı açılamadı', `Program başlatılırken bir hata oluştu. Bu yazının ekran görüntüsünü al.\n\n${err?.message || err}`);
    app.exit(1);
  });
}

function serveWeb(request) {
  const url = new URL(request.url);
  if (url.host !== 'trendavci') return new Response('', { status: 404 });
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.normalize(path.join(WEB_ROOT, rel));
  if (!file.startsWith(WEB_ROOT + path.sep)) return new Response('', { status: 403 });
  return fs.promises.readFile(file).then(
    (data) => new Response(data, {
      headers: {
        'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'content-security-policy': CSP,
        'x-content-type-options': 'nosniff',
      },
    }),
    () => new Response('', { status: 404 }),
  );
}

function platformUi() {
  return {
    async confirm(message, detail) {
      const r = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Hayır', 'Evet'], defaultId: 0, cancelId: 0, noLink: true, title: 'Trend Avcı', message, detail,
      });
      return r.response === 1;
    },
    openExternal: (url) => shell.openExternal(url),
    openFolder: async (dir) => { fs.mkdirSync(dir, { recursive: true }); await shell.openPath(dir); return { ok: true }; },
    reveal: (file) => { shell.showItemInFolder(file); return { ok: true }; },
    openFile: async (file) => { await shell.openPath(file); return { ok: true }; },
    trash: (target) => shell.trashItem(target),
    async chooseFolder(current) {
      const r = await dialog.showOpenDialog(win, {
        title: 'Videoların kaydedileceği klasör', defaultPath: current, buttonLabel: 'Bu klasörü seç', properties: ['openDirectory', 'createDirectory'],
      });
      return r.canceled ? '' : r.filePaths[0] || '';
    },
    async chooseEngine() {
      const r = await dialog.showOpenDialog(win, { title: 'ACE-Step-1.5 klasörünü seç', buttonLabel: 'Bu klasörü seç', properties: ['openDirectory'] });
      return r.canceled ? '' : r.filePaths[0] || '';
    },
    keepAwake(on) {
      if (on && awakeId === null) awakeId = powerSaveBlocker.start('prevent-app-suspension');
      if (!on && awakeId !== null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
    },
    secureScreen: (on) => win?.setContentProtection(on),
  };
}

function start() {
  Menu.setApplicationMenu(null);
  // Chromium'un yazım denetimi Google'dan sözlük indirir. Program kendiliğinden hiçbir yere bağlanmamalı:
  // dil listesi boşaltılır ve indirme adresi geçersiz bir yere çevrilir.
  session.defaultSession.setSpellCheckerDictionaryDownloadURL('https://0.0.0.0/');
  session.defaultSession.setSpellCheckerLanguages([]);
  session.defaultSession.setSpellCheckerEnabled(false);
  protocol.handle('app', serveWeb);

  const protector = process.platform === 'win32' && safeStorage.isEncryptionAvailable()
    ? { protect: (buf) => safeStorage.encryptString(buf.toString('base64')), unprotect: (buf) => Buffer.from(safeStorage.decryptString(buf), 'base64') }
    : null;
  const vault = new Vault(path.join(app.getPath('userData'), 'kasa'), protector);
  const netguard = new netguardModule.NetGuard({ vault, transport: (url, opts) => transport(net, url, opts) });
  const tts = process.platform === 'win32' ? new ttsModule.WindowsTts() : new ttsModule.EspeakTts();
  const files = new Files(videosDir(app));
  // Büyük dosyalar gezici profile (AppData\\Roaming) konmaz.
  const aceDir = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'TrendAvci-ACE-Step');
  const aceInstaller = new AceInstaller({ dir: aceDir, fetch: (url, o) => net.fetch(url, { ...o, credentials: 'omit', cache: 'no-store' }) });
  const ace = new AceEngine({ home: path.join(app.getPath('userData'), 'ace-step'), places: [aceDir, ...folders(app, ['downloads', 'documents', 'desktop'])] });
  app.on('will-quit', () => { ace.stop(); aceInstaller.cancel(); });
  const api = createApi({
    vault, netguard, tts, files, ace, aceInstaller, ui: platformUi(),
    info: () => ({ platform: process.platform === 'win32' ? 'windows' : 'linux', version: app.getVersion(), startView, outputDir: files.dir }),
  });

  ipcMain.handle('native', async (event, method, params) => {
    if (!event.senderFrame || !event.senderFrame.url.startsWith(`${APP_ORIGIN}/`)) {
      return { ok: false, error: { code: 'FORBIDDEN', message: 'İzin yok.' } };
    }
    try {
      return { ok: true, result: await api(String(method), params) };
    } catch (err) {
      return { ok: false, error: { code: err.code || 'ERROR', message: err.message || 'Hata' } };
    }
  });

  // Yalnızca ses kaydı izni verilir; kamera, konum, bildirim vb. reddedilir.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const audioOnly = permission === 'media' && (details.mediaTypes || []).every((t) => t === 'audio');
    callback(audioOnly && wc.getURL().startsWith(`${APP_ORIGIN}/`));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');

  win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    backgroundColor: '#0c0e14',
    icon: path.join(WEB_ROOT, 'icons', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !app.isPackaged,
      spellcheck: false,
      // Simge durumuna küçültülünce de otomatik mod ve video üretimi sürsün.
      backgroundThrottling: false,
    },
  });
  // Görüntü süreci çökerse boş ekranda kalma: yeniden yükle (parolasızsa kendiliğinden açılır).
  win.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    vault.lock();
    setTimeout(() => { if (win && !win.isDestroyed()) win.reload(); }, 500);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.loadURL(`${APP_ORIGIN}/index.html`);
}

app.on('window-all-closed', () => app.quit());
