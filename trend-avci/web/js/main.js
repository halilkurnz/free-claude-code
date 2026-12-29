// Uygulamanın girişi: kilit, gezinme ve alttaki iş çubuğu.
import { h, clear, toast, dropVideos } from './dom.js';
import { call, onNativeEvent } from './native.js';
import { state, loadAll, unload } from './store.js';
import { jobs } from './jobs.js';
import { engine } from './auto/engine.js';
import { lockView } from './views/lock.js';
import { discoverView } from './views/discover.js';
import { libraryView } from './views/library.js';
import { studioView, openStudio, resetStudio } from './views/studio.js';
import { workshopView, resetWorkshop } from './views/workshop.js';
import { musicView, resetMusic } from './views/music.js';
import { maker } from './music/maker.js';
import { autoView } from './views/auto.js';
import { settingsView, openSettingsTab } from './views/settings.js';
import { icon } from './icons.js';
import { commandPanel, resetCommands } from './views/command.js';

const VIEWS = [
  // İş akışı sırası: konuyu bul, videoyu yap, otomatiğe bağla, sonuçlara bak.
  ['discover', 'Keşfet', discoverView, 'Konu bul'],
  ['studio', 'Stüdyo', studioView, 'Video hazırla'],
  ['workshop', 'Atölye', workshopView, 'Uzun videodan kısa'],
  ['music', 'Müzik', musicView, 'Sıfırdan müzik üret'],
  ['auto', 'Otomatik', autoView, 'Kendiliğinden üret'],
  ['library', 'Kayıtlar', libraryView, 'Videolar ve konular'],
  ['settings', 'Ayarlar', settingsView, 'Servisler ve klasör'],
];

const root = document.getElementById('app');
let main = null;
let nav = null;
let locked = true;
let lastActivity = Date.now();
let lockTimer = null;

const app = {
  info: { platform: '', version: '', outputDir: '' },
  pendingSearch: undefined,
  current: 'discover',
  passwordless: false,
  refreshShell() { const at = app.current; shell(); app.go(at); },

  go(name) {
    if (locked) return;
    const view = VIEWS.find((v) => v[0] === name) || VIEWS[0];
    app.current = view[0];
    dropVideos(main);
    clear(main).append(view[2](app));
    main.scrollTop = 0;
    for (const b of nav.querySelectorAll('button[data-view]')) {
      const on = b.dataset.view === app.current;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
  },

  produceFrom(item, mode) {
    openStudio({ item, mode, write: true });
    app.go('studio');
  },

  async lock() {
    if (locked) return;
    app.passwordless = false;
    locked = true;
    clearInterval(lockTimer);
    engine.halt();
    jobs.current?.cancel();
    dropVideos(root);
    resetStudio();
    resetWorkshop();
    resetMusic();
    resetCommands();
    app.pendingSearch = undefined;
    unload();
    const status = await call('vault.lock');
    clear(root).append(lockView(status, unlocked));
  },
};

function jobBar() {
  const label = h('span', { class: 'job-label' });
  const bar = h('progress', { max: 1, value: 0 });
  const cancel = h('button', { class: 'ghost small', onClick: () => jobs.current?.cancel() }, 'İptal');
  const box = h('div', { class: 'jobbar', hidden: true, role: 'status' }, label, bar, cancel);
  jobs.subscribe((job) => {
    box.hidden = !job;
    if (!job) return;
    label.textContent = `${job.step} · %${Math.round(job.progress * 100)}${jobs.waiting ? ` (+${jobs.waiting} sırada)` : ''}`;
    bar.value = job.progress;
  });
  return box;
}

const jobsElement = jobBar();

function shell() {
  const panel = commandPanel(app);
  main = h('main', { class: 'main', id: 'main' });
  nav = h('nav', { class: 'nav', 'aria-label': 'Bölümler' },
    h('div', { class: 'brand' }, h('img', { src: 'icons/icon.png', alt: '' }), h('span', {}, 'Trend Avcı')),
    VIEWS.map(([name, label, , hint]) => h('button', { dataset: { view: name }, onClick: () => app.go(name) }, icon(name), h('span', { class: 'nav-text' }, h('span', {}, label), h('small', {}, hint)))),
    h('div', { class: 'nav-bottom' },
      h('button', { class: 'nav-extra', onClick: () => panel.toggle() }, icon('help'), h('span', {}, 'Yardımcı')),
      app.passwordless ? null : h('button', { class: 'nav-extra nav-lock', onClick: () => app.lock() }, icon('lock'), h('span', {}, 'Kilitle'))));
  clear(root).append(h('div', { class: 'shell' }, nav, main, panel.element, jobsElement));
}

function watchIdle() {
  lastActivity = Date.now();
  clearInterval(lockTimer);
  lockTimer = setInterval(() => {
    const minutes = state.settings?.security.autoLockMin;
    if (!minutes || app.passwordless || jobs.busy || maker.busy || state.auto?.enabled) {
      lastActivity = Date.now();
      return;
    }
    if (Date.now() - lastActivity > minutes * 60000) app.lock();
  }, 10000);
}

// goTo: açılınca gidilecek Ayarlar sekmesi (anahtarları yeniden girmek için).
async function unlocked(goTo = '') {
  await loadAll();
  app.info = await call('app.info');
  app.passwordless = Boolean((await call('vault.status')).passwordless);
  locked = false;
  shell();
  await call('ui.secureScreen', { on: state.settings.security.secureScreen }).catch(() => {});
  if (goTo) {
    openSettingsTab(goTo);
    app.go('settings');
    toast('Yeni kayıt açıldı. Anahtarlarını buraya yeniden gir; şifreli olarak kaydedilir.', 'info', 6000);
  } else if (app.info.startView === 'studio') app.go('studio');
  else app.go('discover');
  watchIdle();
  engine.resume();
}

for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
  window.addEventListener(type, () => { lastActivity = Date.now(); }, { passive: true });
}

window.addEventListener('unhandledrejection', (e) => {
  if (e.reason?.code === 'LOCKED') return;
  toast(e.reason?.message || 'Beklenmeyen bir hata oluştu.', 'error');
});

// Android'de geri tuşu.
window.__back = () => {
  if (locked) return false;
  const panel = document.querySelector('.command');
  if (panel && !panel.hidden) {
    panel.hidden = true;
    return true;
  }
  if (app.current !== 'discover') {
    app.go('discover');
    return true;
  }
  return false;
};

onNativeEvent((data) => {
  if (data?.type === 'open-view' && !locked) app.go(data.view);
});

async function boot() {
  if (!window.VideoEncoder || !window.AudioEncoder) {
    clear(root).append(h('div', { class: 'lock' }, h('div', { class: 'lock-card' }, h('h1', {}, 'Güncelleme gerekiyor'),
      h('p', {}, 'Bu cihazdaki web görünümü video oluşturamıyor. Telefonda Play Store’dan “Android System WebView” ve “Chrome” uygulamalarını güncelle.'))));
    return;
  }
  try {
    let status = await call('vault.status');
    if (status.unlocked) await call('vault.lock');
    // Parola istemeyen kasa kendiliğinden açılır; ilk kurulumda parola sorulmaz.
    try {
      status = await call('vault.start');
    } catch (err) {
      if (!status.passwordless) toast(err.message, 'error', 15000); // Öteki durumu kilit ekranı anlatır.
    }
    if (status.unlocked) return void await unlocked();
    clear(root).append(lockView({ ...status, unlocked: false }, unlocked));
  } catch (err) {
    clear(root).append(h('div', { class: 'lock' }, h('div', { class: 'lock-card' }, h('h1', {}, 'Açılamadı'), h('p', {}, err.message))));
  }
}

boot();
