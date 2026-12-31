// Masaüstü (Electron) ve Android köprüsü için ortak çağrı katmanı.
const pending = new Map();
let seq = 0;

export class NativeError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

window.__nativeResult = (id, json) => {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  p(JSON.parse(json));
};

// Telefon sürümü mü? Yalnız metin ve düğme seçiminde kullanılır.
export const ANDROID = Boolean(globalThis.window?.AndroidBridge);

function androidCall(method, raw) {
  // Adres burada tek biçime getirilir; yerel katman yine de kendi denetimini yapar.
  const params = typeof raw.url === 'string' && URL.canParse(raw.url) ? { ...raw, url: new URL(raw.url).href } : raw;
  return new Promise((resolve) => {
    seq += 1;
    const id = String(seq);
    pending.set(id, resolve);
    window.AndroidBridge.post(id, method, JSON.stringify(params));
  });
}

export async function call(method, params = {}) {
  let res;
  if (window.desktopBridge) res = await window.desktopBridge.call(method, params);
  else if (window.AndroidBridge) res = await androidCall(method, params);
  else throw new NativeError('NO_BRIDGE', 'Bu sayfa yalnızca Trend Avcı uygulaması içinde çalışır.');
  if (!res.ok) throw new NativeError(res.error.code, res.error.message);
  return res.result;
}

export function onNativeEvent(callback) {
  window.desktopBridge?.onEvent(callback);
  window.__nativeEvent = callback;
}
