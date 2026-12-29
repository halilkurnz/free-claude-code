'use strict';
// Windows'un Belgeler, İndirilenler gibi klasörleri silinmiş ya da taşınmış olabilir; Electron o zaman
// yol vermek yerine hata atar. Eksik bir klasör programın açılmasını engellememeli.
const path = require('node:path');

function folder(app, name) {
  try {
    return app.getPath(name) || '';
  } catch {
    return '';
  }
}

const folders = (app, names) => names.map((n) => folder(app, n)).filter(Boolean);

// Videolar klasörü yoksa kullanıcı klasöründe aynı yer kullanılır; ilk kayıtta kendiliğinden oluşur.
const videosDir = (app) => path.join(folder(app, 'videos') || path.join(folder(app, 'home') || app.getPath('userData'), 'Videos'), 'TrendAvci');

module.exports = { folders, videosDir };
