'use strict';
// Yalnız test: gerçek programı, internet yerine örnek yanıtlarla açar.
const path = require('node:path');
const dns = require('node:dns');
dns.promises.lookup = async () => [{ address: '8.8.8.8', family: 4 }];
dns.lookup = (_h, o, cb) => (cb || o)(null, [{ address: '8.8.8.8', family: 4 }]);
const { app } = require('electron');
app.setPath('userData', process.env.TREND_DENEME);
// Windows'un hesap korumasını (DPAPI) Linux'ta taklit eder; parolasız açılış böyle denenir.
const v = require('../desktop/core/vault.js');
const Asil = v.Vault;
v.Vault = class extends Asil { constructor(dir) { super(dir, { protect: (b) => Buffer.from(b).reverse(), unprotect: (b) => Buffer.from(b).reverse() }); } };
app.setPath('videos', path.join(process.env.TREND_DENEME, 'videolar'));

const t = require.resolve('../desktop/transport.js');
require(t);
require.cache[t].exports.transport = require('./sahte-ag.cjs').transport;
require('../desktop/main.js');
