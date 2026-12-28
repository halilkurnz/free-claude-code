'use strict';
// Chromium ağ katmanı: Windows'un sertifika deposunu ve vekil sunucu ayarını kullanır.
// Yönlendirmeler burada izlenmez; NetGuard her adımı yeniden denetler.
const fail = (code, message) => Object.assign(new Error(message), { code });

function transport(net, url, { method, headers, body, timeoutMs, maxBytes }) {
  return new Promise((resolve, reject) => {
    const request = net.request({ url, method, redirect: 'manual', useSessionCookies: false, credentials: 'omit' });
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      finish(reject, fail('TIMEOUT', 'Sunucu zamanında yanıt vermedi.'));
      request.abort();
    }, timeoutMs);
    for (const [k, v] of Object.entries(headers)) request.setHeader(k, v);
    request.on('redirect', (status, _method, redirectUrl) => {
      finish(resolve, { status, headers: { location: redirectUrl }, body: Buffer.alloc(0) });
      request.abort();
    });
    request.on('response', (response) => {
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          finish(reject, fail('TOO_BIG', 'Yanıt çok büyük.'));
          request.abort();
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        const flat = {};
        for (const [k, v] of Object.entries(response.headers)) flat[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
        finish(resolve, { status: response.statusCode, headers: flat, body: Buffer.concat(chunks) });
      });
      response.on('error', () => finish(reject, fail('NETWORK', 'Bağlantı koptu.')));
    });
    request.on('error', (err) => finish(reject, fail('NETWORK', `Bağlantı kurulamadı (${err.message}).`)));
    if (body !== null && body !== undefined) request.write(body);
    request.end();
  });
}

module.exports = { transport };
