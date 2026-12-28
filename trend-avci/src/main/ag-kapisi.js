// Uygulamanın internete çıkan TEK noktası. Yalnız https, yalnız izinli adresler, yerel ağ yasak,
// her anahtar yalnız kendi şirketinin adresine gider.
import { lookup as dnsLookup } from 'node:dns';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

const EN_COK_BAYT = 6 * 1024 * 1024;
const SURE_MS = 15_000;
const EN_COK_YONLENDIRME = 3;

export class AgHatasi extends Error {
  constructor(mesaj, kod = 'ag') {
    super(mesaj);
    this.kod = kod;
  }
}

const yasak = new BlockList();
for (const [ag, bit] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) yasak.addSubnet(ag, bit, 'ipv4');
const genelV6 = new BlockList();
genelV6.addSubnet('2000::', 3, 'ipv6');
for (const [ag, bit] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  yasak.addSubnet(ag, bit, 'ipv6');
}

/** Yerel ağ, bu bilgisayar ve özel amaçlı bütün adresler için true. */
export function yerelAdresMi(ip) {
  const tur = isIP(ip);
  if (tur === 4) return yasak.check(ip, 'ipv4');
  if (tur === 6) return !genelV6.check(ip, 'ipv6') || yasak.check(ip, 'ipv6');
  return true;
}

/** Bağlantıda kullanılan IP'nin kendisi denetlenir; DNS ile yerel ağa kaçış olmaz. */
export function guvenliLookup(host, secenek, geri, cozucu = dnsLookup) {
  cozucu(host, { ...secenek, all: true }, (hata, adresler) => {
    if (hata) return geri(hata);
    if (!adresler.length || adresler.some((a) => yerelAdresMi(a.address))) {
      return geri(new AgHatasi('Yerel ağ adresine bağlanmak yasak.', 'yerel'));
    }
    if (secenek.all) return geri(null, adresler);
    return geri(null, adresler[0].address, adresler[0].family);
  });
}

export function adresDenetle(adres) {
  let u;
  try {
    u = new URL(adres);
  } catch {
    throw new AgHatasi('Adres geçersiz.', 'adres');
  }
  if (u.protocol !== 'https:') throw new AgHatasi('Yalnız https adreslerine izin var.', 'adres');
  if (u.username || u.password) throw new AgHatasi('Adreste kullanıcı adı ya da parola olamaz.', 'adres');
  if (u.port) throw new AgHatasi('Özel bağlantı noktasına izin yok.', 'adres');
  const host = u.hostname;
  if (isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.') || /\.(local|localhost|internal|lan|home|arpa)\.?$/.test(host)) {
    throw new AgHatasi('Yerel ya da sayısal adreslere izin yok.', 'yerel');
  }
  return u;
}

/** Gerçek taşıma: bir https isteği yapar, yönlendirmeyi kendisi izlemez. */
export function httpsTasima(u, basliklar, { agent, govde, sureMs = SURE_MS, enCok = EN_COK_BAYT } = {}) {
  return new Promise((tamam, hata) => {
    const istek = https.request(
      u,
      { method: govde ? 'POST' : 'GET', headers: basliklar, signal: AbortSignal.timeout(sureMs), ...(agent ? { agent } : { lookup: guvenliLookup }) },
      (y) => {
        const parcalar = [];
        let boy = 0;
        y.on('data', (p) => {
          boy += p.length;
          if (boy > enCok) y.destroy(new AgHatasi('Yanıt çok büyük.', 'buyuk'));
          else parcalar.push(p);
        });
        y.on('end', () => tamam({ durum: y.statusCode, basliklar: y.headers, govde: Buffer.concat(parcalar) }));
        y.on('error', hata);
      },
    );
    istek.on('error', hata);
    istek.end(govde);
  });
}

function ac(govde, kodlama = '', enCok = EN_COK_BAYT) {
  const s = { maxOutputLength: enCok };
  const k = kodlama.trim().toLowerCase();
  if (!k || k === 'identity') return govde;
  if (k === 'gzip' || k === 'x-gzip') return gunzipSync(govde, s);
  if (k === 'br') return brotliDecompressSync(govde, s);
  if (k === 'deflate') return inflateSync(govde, s);
  throw new AgHatasi('Yanıt biçimi desteklenmiyor.');
}

export function metneCevir(govde, icerikTuru = '') {
  const bas = govde.subarray(0, 200).toString('latin1');
  const ad = /charset=["']?([\w-]+)/i.exec(icerikTuru)?.[1] ?? /<\?xml[^>]*encoding=["']([\w-]+)/i.exec(bas)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(ad).decode(govde);
  } catch {
    return new TextDecoder().decode(govde);
  }
}

function durumMesaji(durum, metin, anahtarli) {
  if (/BILLING_DISABLED|billing to be enabled/i.test(metin)) return ['Hesapta faturalandırma açık değil.', 'anahtar'];
  if (/SERVICE_DISABLED|has not been used in project/i.test(metin)) return ['Bu servis Google Cloud projenizde açılmamış.', 'anahtar'];
  if (/API_KEY_SERVICE_BLOCKED/.test(metin)) return ['Anahtarın bu servise izni yok.', 'anahtar'];
  if (/quota_exceeded/.test(metin)) return ['Kredi hakkınız doldu.', 'kota'];
  if (/paid_plan_required|payment_required/.test(metin)) return ['Bu seçenek ücretli plan istiyor.', 'kota'];
  if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded/.test(metin)) return ['Ücretsiz kullanım sınırı doldu.', 'kota'];
  if (/API_KEY_INVALID|API key not valid/i.test(metin)) return ['Anahtar geçersiz.', 'anahtar'];
  if (durum === 429) return ['Çok sık istek yapıldı; biraz sonra yeniden deneyin.', 'kota'];
  if (anahtarli && (durum === 401 || durum === 403)) return ['Anahtar geçersiz ya da yetkisi yok.', 'anahtar'];
  if (durum === 401 || durum === 403) return [`Site erişime izin vermedi (${durum}).`, 'izin'];
  if (durum === 404) return ['Adres bulunamadı (404).', 'yok'];
  return [`Site hata verdi (${durum}).`, 'site'];
}

export class AgKapisi {
  #izinli;
  #anahtarlar;
  #anahtarOku;
  #kullaniciHostlari;
  #tasima;

  /**
   * izinli: sabit host kümesi; anahtarlar: { ad: { host, baslik } }
   * anahtarOku(ad): kasadaki anahtar; kullaniciHostlari(): kullanıcının tek tek onayladığı hostlar
   */
  constructor({ izinli, anahtarlar = {}, anahtarOku = () => null, kullaniciHostlari = () => [], tasima = httpsTasima }) {
    this.#izinli = new Set(izinli);
    this.#anahtarlar = anahtarlar;
    this.#anahtarOku = anahtarOku;
    this.#kullaniciHostlari = kullaniciHostlari;
    this.#tasima = tasima;
  }

  #hostDenetle(u) {
    if (!this.#izinli.has(u.hostname) && !this.#kullaniciHostlari().includes(u.hostname)) {
      throw new AgHatasi(`İzin listesinde olmayan adres: ${u.hostname}`, 'izinsiz');
    }
  }

  /** gonder verilirse JSON olarak POST edilir; yalnız anahtarlı servislere gönderim yapılabilir. */
  async #istek(adres, { anahtar, tur = 'application/json', gonder, sureMs, enCok } = {}) {
    if (gonder && !anahtar) throw new AgHatasi('Bu adrese veri gönderilemez.', 'izinsiz');
    let u = adresDenetle(adres);
    this.#hostDenetle(u);
    const basliklar = { accept: `${tur}, */*;q=0.5`, 'accept-encoding': 'gzip, br', 'user-agent': 'feed-reader/1.0' };
    if (anahtar) {
      const tanim = this.#anahtarlar[anahtar];
      if (!tanim || tanim.host !== u.hostname) throw new AgHatasi('Anahtar bu adrese gönderilemez.', 'anahtar');
      const deger = this.#anahtarOku(anahtar);
      if (!deger) throw new AgHatasi('Anahtar girilmemiş.', 'anahtar');
      basliklar[tanim.baslik] = deger;
    }
    const govde = gonder ? Buffer.from(JSON.stringify(gonder)) : undefined;
    if (govde) Object.assign(basliklar, { 'content-type': 'application/json', 'content-length': govde.length });
    for (let i = 0; ; i++) {
      let y;
      try {
        y = await this.#tasima(u, basliklar, { govde, sureMs, enCok });
      } catch (e) {
        if (e instanceof AgHatasi) throw e;
        if (e.name === 'TimeoutError' || e.name === 'AbortError') throw new AgHatasi('Site zamanında yanıt vermedi.', 'sure');
        if (['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH'].includes(e.code)) throw new AgHatasi('İnternet bağlantısı yok ya da site bulunamadı.', 'baglanti');
        throw new AgHatasi(`Bağlantı kurulamadı${e.code ? ` (${e.code})` : ''}.`, 'baglanti');
      }
      if ([301, 302, 303, 307, 308].includes(y.durum) && y.basliklar.location) {
        // Anahtarlı istek yönlendirme izlemez: anahtar başka yere gidemez.
        if (anahtar || i >= EN_COK_YONLENDIRME) throw new AgHatasi('Site beklenmeyen bir adrese yönlendirdi.', 'yonlendirme');
        u = adresDenetle(new URL(y.basliklar.location, u).href);
        this.#hostDenetle(u);
        continue;
      }
      let ham;
      try {
        ham = ac(y.govde, y.basliklar['content-encoding'], enCok);
      } catch (e) {
        throw e instanceof AgHatasi ? e : new AgHatasi('Yanıt okunamadı.');
      }
      if (y.durum < 200 || y.durum > 299) throw new AgHatasi(...durumMesaji(y.durum, metneCevir(ham.subarray(0, 20_000)), Boolean(anahtar)));
      return { ham, tur: y.basliklar['content-type'] };
    }
  }

  async al(adres, secenek) {
    const { ham, tur } = await this.#istek(adres, secenek);
    return metneCevir(ham, tur);
  }

  async ham(adres, secenek) {
    return (await this.#istek(adres, secenek)).ham;
  }

  async json(adres, secenek) {
    const metin = await this.al(adres, secenek);
    try {
      return JSON.parse(metin);
    } catch {
      throw new AgHatasi('Site beklenmeyen bir yanıt verdi.', 'bicim');
    }
  }
}
