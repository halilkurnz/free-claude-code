// Parola kasası: parola -> scrypt -> (cihaz sırrı ile HKDF) -> veri anahtarını açar -> AES-256-GCM veri.
// Bu dosya Electron'a bağlı değildir; işletim sistemi anahtar deposu "cihazDeposu" olarak dışarıdan verilir.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, scrypt } from 'node:crypto';
import { open, readFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const KDF = { N: 2 ** 17, r: 8, p: 1 };
const VERI_AAD = Buffer.from('trend-avci-veri-1');
const EN_AZ_PAROLA = 8;
const EN_COK_PAROLA = 256;
const EN_UZUN_BEKLEME_MS = 15 * 60_000;

export class KasaHatasi extends Error {
  constructor(kod, mesaj, ek = {}) {
    super(mesaj);
    this.kod = kod;
    Object.assign(this, ek);
  }
}

/** İlk 2 yanlışta bekleme yok; sonra 5 sn, 10 sn, 20 sn ... en çok 15 dk. */
export function beklemeSuresi(yanlis) {
  return yanlis < 3 ? 0 : Math.min(5000 * 2 ** (yanlis - 3), EN_UZUN_BEKLEME_MS);
}

function sifrele(anahtar, veri, aad) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', anahtar, iv).setAAD(aad);
  const metin = Buffer.concat([c.update(veri), c.final()]);
  return { iv: iv.toString('base64'), etiket: c.getAuthTag().toString('base64'), metin: metin.toString('base64') };
}

function coz(anahtar, kutu, aad) {
  const etiket = Buffer.from(kutu.etiket, 'base64');
  const d = createDecipheriv('aes-256-gcm', anahtar, Buffer.from(kutu.iv, 'base64'), { authTagLength: 16 });
  d.setAAD(aad).setAuthTag(etiket);
  return Buffer.concat([d.update(Buffer.from(kutu.metin, 'base64')), d.final()]);
}

async function guvenliYaz(dosya, icerik) {
  const gecici = `${dosya}.yeni`;
  const f = await open(gecici, 'w', 0o600);
  try {
    await f.writeFile(icerik);
    await f.sync();
  } finally {
    await f.close();
  }
  // Windows'ta virüs tarayıcı dosyayı kısa süre tutabilir.
  for (let i = 0; ; i++) {
    try {
      return await rename(gecici, dosya);
    } catch (e) {
      if (i >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      await new Promise((r) => setTimeout(r, 50 * 2 ** i));
    }
  }
}

async function okuVarsa(dosya) {
  try {
    return await readFile(dosya, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

export function parolaDenetle(parola) {
  if (typeof parola !== 'string' || [...parola].length < EN_AZ_PAROLA) {
    throw new KasaHatasi('parola-kisa', `Parola en az ${EN_AZ_PAROLA} karakter olmalı.`);
  }
  if (parola.length > EN_COK_PAROLA) throw new KasaHatasi('parola-uzun', 'Parola çok uzun.');
}

export class Kasa {
  #klasor;
  #cihaz;
  #simdi;
  #kdf;
  #veriAnahtari = null;
  #baslik = null;
  #yazma = Promise.resolve();
  #mesgul = false;
  veri = null;

  /**
   * cihazDeposu: { var(): Promise<boolean>, sifrele(metin): Promise<Buffer>, coz(buffer): Promise<string> }
   */
  constructor(klasor, cihazDeposu, { simdi = Date.now, kdf = KDF } = {}) {
    this.#klasor = klasor;
    this.#cihaz = cihazDeposu;
    this.#simdi = simdi;
    this.#kdf = kdf;
  }

  get #dosya() {
    return path.join(this.#klasor, 'kasa.json');
  }

  get #denemeDosyasi() {
    return path.join(this.#klasor, 'deneme.json');
  }

  get acik() {
    return this.#veriAnahtari !== null;
  }

  async varMi() {
    return (await okuVarsa(this.#dosya)) !== null;
  }

  async olustur(parola, ilkVeri) {
    parolaDenetle(parola);
    return this.#tekTek(async () => {
      if (await this.varMi()) throw new KasaHatasi('kasa-var', 'Kasa zaten oluşturulmuş.');
      const anahtar = randomBytes(32);
      this.#baslik = await this.#baslikYap(parola, anahtar);
      this.#veriAnahtari = anahtar;
      this.veri = ilkVeri;
      try {
        await this.kaydet();
      } catch (e) {
        this.kilitle();
        throw e;
      }
    });
  }

  async ac(parola) {
    return this.#tekTek(async () => {
      const { baslik, anahtar, kutu } = await this.#dogrula(parola);
      let veri;
      try {
        veri = JSON.parse(coz(anahtar, kutu, VERI_AAD).toString('utf8'));
      } catch {
        throw new KasaHatasi('kasa-bozuk', 'Kasa dosyası bozulmuş ya da değiştirilmiş.');
      }
      this.#baslik = baslik;
      this.#veriAnahtari = anahtar;
      this.veri = veri;
    });
  }

  async parolaDegistir(eski, yeni) {
    this.#acikOlmali();
    parolaDenetle(yeni);
    return this.#tekTek(async () => {
      await this.#dogrula(eski);
      this.#acikOlmali();
      const onceki = this.#baslik;
      const baslik = await this.#baslikYap(yeni, this.#veriAnahtari);
      this.#acikOlmali(); // arada kilitlendiyse eski parola geçerli kalır
      this.#baslik = baslik;
      try {
        await this.kaydet();
      } catch (e) {
        if (this.acik) this.#baslik = onceki;
        throw e;
      }
    });
  }

  /** Parolayı denetler, yanlış denemeleri sayar ve bekletir. */
  async #dogrula(parola) {
    if (typeof parola !== 'string' || parola.length > EN_COK_PAROLA) {
      throw new KasaHatasi('parola-yanlis', 'Parola yanlış.');
    }
    const deneme = await this.#denemeOku();
    const kalan = deneme.sonraki - this.#simdi();
    if (kalan > 0) {
      throw new KasaHatasi('bekle', `Çok fazla yanlış deneme. ${Math.ceil(kalan / 1000)} saniye bekleyin.`, { kalanMs: kalan });
    }
    await this.#yazma;
    const { baslik, veri: kutu } = await this.#oku();
    const sarma = await this.#sarmaAnahtari(parola, baslik);
    let anahtar;
    try {
      anahtar = coz(sarma, baslik.sarili, this.#aad(baslik));
    } catch {
      const yanlis = deneme.yanlis + 1;
      const bekle = beklemeSuresi(yanlis);
      await this.#denemeYaz({ yanlis, sonraki: this.#simdi() + bekle });
      throw new KasaHatasi(
        'parola-yanlis',
        bekle ? `Parola yanlış. ${Math.ceil(bekle / 1000)} saniye bekleyin.` : 'Parola yanlış.',
        { kalanMs: bekle },
      );
    }
    if (deneme.yanlis) await this.#denemeYaz({ yanlis: 0, sonraki: 0 });
    return { baslik, anahtar, kutu };
  }

  /** Veriyi o anki haliyle şifreler; yazmalar sırayla yapılır, kilitlense bile başlayan yazma tamamlanır. */
  kaydet() {
    this.#acikOlmali();
    const veri = sifrele(
      this.#veriAnahtari,
      Buffer.from(JSON.stringify(this.veri), 'utf8'),
      VERI_AAD,
    );
    const icerik = JSON.stringify({ baslik: this.#baslik, veri });
    const is = this.#yazma.then(() => guvenliYaz(this.#dosya, icerik));
    this.#yazma = is.catch(() => {});
    return is;
  }

  yazmalarBitsin() {
    return this.#yazma;
  }

  kilitle() {
    this.#veriAnahtari?.fill(0);
    this.#veriAnahtari = null;
    this.#baslik = null;
    this.veri = null;
  }

  #acikOlmali() {
    if (!this.acik) throw new KasaHatasi('kilitli', 'Uygulama kilitli.');
  }

  // Aynı anda gelen denemeler bekleme süresini atlatamasın.
  async #tekTek(is) {
    if (this.#mesgul) throw new KasaHatasi('mesgul', 'Önceki işlem sürüyor.');
    this.#mesgul = true;
    try {
      return await is();
    } finally {
      this.#mesgul = false;
    }
  }

  #aad(baslik) {
    return Buffer.from(JSON.stringify([baslik.surum, baslik.kdf, baslik.cihaz]));
  }

  async #baslikYap(parola, anahtar) {
    const baslik = {
      surum: 1,
      kdf: { ...this.#kdf, tuz: randomBytes(32).toString('base64') },
      cihaz: null,
    };
    if (await this.#cihaz.var()) {
      baslik.cihaz = (await this.#cihaz.sifrele(randomBytes(32).toString('base64'))).toString('base64');
    }
    baslik.sarili = sifrele(await this.#sarmaAnahtari(parola, baslik), anahtar, this.#aad(baslik));
    return baslik;
  }

  async #sarmaAnahtari(parola, baslik) {
    let sir = Buffer.alloc(0);
    if (baslik.cihaz) {
      try {
        sir = Buffer.from(await this.#cihaz.coz(Buffer.from(baslik.cihaz, 'base64')), 'base64');
      } catch {
        throw new KasaHatasi(
          'cihaz',
          'Kasa bu Windows kullanıcısına ait değil ya da Windows anahtar deposuna ulaşılamıyor.',
        );
      }
    }
    const { N, r, p, tuz } = baslik.kdf;
    const tuzBuf = Buffer.from(tuz, 'base64');
    const ham = await scryptAsync(parola.normalize('NFKC'), tuzBuf, 32, { N, r, p, maxmem: 256 * N * r });
    return Buffer.from(hkdfSync('sha256', Buffer.concat([ham, sir]), tuzBuf, 'trend-avci-sarma-1', 32));
  }

  async #oku() {
    const ham = await okuVarsa(this.#dosya);
    if (ham === null) throw new KasaHatasi('kasa-yok', 'Kasa bulunamadı.');
    try {
      const kasa = JSON.parse(ham);
      const { surum, kdf, sarili } = kasa.baslik;
      const { N, r, p } = this.#kdf;
      const uygun = surum === 1 && kdf.N === N && kdf.r === r && kdf.p === p;
      if (!uygun || typeof kdf.tuz !== 'string' || !sarili.metin || !kasa.veri.metin) throw new Error();
      return kasa;
    } catch {
      throw new KasaHatasi('kasa-bozuk', 'Kasa dosyası bozulmuş ya da değiştirilmiş.');
    }
  }

  async #denemeOku() {
    try {
      const d = JSON.parse(await okuVarsa(this.#denemeDosyasi));
      const yanlis = Number.isInteger(d.yanlis) && d.yanlis >= 0 ? d.yanlis : 0;
      // Saat ileri/geri alınsa bile en uzun beklemeden fazlası uygulanmaz.
      const sonraki = Math.min(Number(d.sonraki) || 0, this.#simdi() + EN_UZUN_BEKLEME_MS);
      return { yanlis, sonraki };
    } catch {
      return { yanlis: 0, sonraki: 0 };
    }
  }

  #denemeYaz(d) {
    return guvenliYaz(this.#denemeDosyasi, JSON.stringify(d));
  }
}
