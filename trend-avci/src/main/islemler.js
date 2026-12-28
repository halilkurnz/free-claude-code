// Arayüzün çağırabildiği KAPALI işlem listesi. Burada olmayan hiçbir şey arayüzden yapılamaz.
import { adresDenetle, AgHatasi } from './ag-kapisi.js';
import { ANAHTARLAR } from './anahtarlar.js';
import { DILLER, KAYNAKLAR, topluAra, ULKELER } from './kaynaklar.js';
import { beslemeOku, duzMetin } from './metin.js';
import { EN_COK_METIN, MOTORLAR, motorTanimlari, SES_DILLERI, seslendir } from './ses.js';

const EN_COK_GECMIS = 50;
const EN_COK_KAYIT = 2000;
const ONBELLEK_MS = 10 * 60_000;
const VARSAYILAN_KAPALI = ['peertube', 'mastodon', 'lemmy', 'hn'];

export function ilkVeri() {
  return {
    surum: 1,
    ayarlar: {
      ulke: 'TR', dil: 'tr', kilitDakika: 10, ekranEngeli: true, rss: [],
      kaynaklar: KAYNAKLAR.map((k) => k.kimlik).filter((k) => !VARSAYILAN_KAPALI.includes(k)),
    },
    anahtarlar: {}, kayitlar: [], gecmis: [], favoriler: [],
  };
}

class GirdiHatasi extends Error {
  kod = 'girdi';
}
const metin = (x, enCok, ad) => {
  if (typeof x !== 'string' || x.length > enCok) throw new GirdiHatasi(`${ad} geçersiz.`);
  return x.trim();
};
const biri = (x, liste, ad) => {
  if (!liste.includes(x)) throw new GirdiHatasi(`${ad} geçersiz.`);
  return x;
};

/**
 * ortam: { tarayicidaAc(url), onaySor(baslik, ayrinti): Promise<boolean>, ekranEngeli(bool),
 *          wavKaydet(onerilenAd, buffer): Promise<boolean> }
 */
export function islemleriKur({ kasa, kapi, ortam, kilitle }) {
  let bilinen = new Map(); // yalnız aramada görülen adres açılabilir ya da kaydedilebilir
  let onbellek = new Map();
  let uretilenler = new Map(); // son sesler; yalnız bellekte durur, kilitlenince silinir
  let sesNo = 0;
  let sesMesgul = false;

  const durum = () => {
    const { ayarlar, anahtarlar, gecmis, favoriler, kayitlar } = kasa.veri;
    return {
      ayarlar, gecmis, favoriler, kayitlar,
      anahtarlar: Object.entries(ANAHTARLAR).map(([kimlik, a]) => ({ kimlik, ad: a.ad, nereden: a.nereden, var: Boolean(anahtarlar[kimlik]) })),
      kaynaklar: KAYNAKLAR.map(({ kimlik, ad, grup, yalnizArama }) => ({ kimlik, ad, grup, yalnizArama: Boolean(yalnizArama) })),
      ulkeler: ULKELER, diller: DILLER, motorlar: motorTanimlari(), sesDilleri: SES_DILLERI,
    };
  };
  const kaydetVeDon = async () => {
    await kasa.kaydet();
    return durum();
  };
  const acildi = () => {
    ortam.ekranEngeli(kasa.veri.ayarlar.ekranEngeli);
    return durum();
  };

  const acikIslemler = {
    durum,

    async ara(g) {
      const istek = {
        sorgu: metin(g?.sorgu, 200, 'Arama'), ulke: biri(g.ulke, ULKELER, 'Ülke'), dil: biri(g.dil, DILLER, 'Dil'),
        gun: biri(g.gun, [0, 1, 7, 30, 365], 'Tarih'), sure: biri(g.sure, ['', 'kisa', 'orta', 'uzun'], 'Süre'),
        sirala: biri(g.sirala, ['karisik', 'sayi', 'tarih'], 'Sıralama'),
      };
      const { ayarlar, anahtarlar } = kasa.veri;
      if (istek.sorgu) {
        const eski = kasa.veri.gecmis.filter((s) => s !== istek.sorgu);
        kasa.veri.gecmis = [istek.sorgu, ...eski].slice(0, EN_COK_GECMIS);
        await kasa.kaydet();
      }
      const imza = JSON.stringify([istek, ayarlar.kaynaklar, ayarlar.rss, Object.keys(anahtarlar)]);
      let kayit = onbellek.get(imza);
      if (!kayit || Date.now() - kayit.zaman > ONBELLEK_MS) {
        const benimOnbellek = onbellek;
        const sonuc = await topluAra(kapi, istek, {
          secili: ayarlar.kaynaklar, rss: ayarlar.rss, anahtarVar: (a) => Boolean(anahtarlar[a]),
        });
        kayit = { zaman: Date.now(), sonuc };
        // Hatalı sonuç saklanmaz ki "yeniden dene" gerçekten denesin. Arada kilitlendiyse hiç saklanmaz.
        if (!sonuc.hatalar.length && benimOnbellek === onbellek) {
          if (onbellek.size > 30) onbellek.clear();
          onbellek.set(imza, kayit);
        }
      }
      if (!kasa.acik) throw new GirdiHatasi('Uygulama kilitlendi.');
      if (bilinen.size > 5000) bilinen.clear();
      for (const o of kayit.sonuc.ogeler) bilinen.set(o.url, o);
      return { ...kayit.sonuc, gecmis: kasa.veri.gecmis };
    },

    async ac({ url }) {
      if (!bilinen.has(url) && !kasa.veri.kayitlar.some((k) => k.url === url)) throw new GirdiHatasi('Bu adres açılamaz.');
      await ortam.tarayicidaAc(adresDenetle(url).href);
    },

    async kaydet({ url }) {
      const o = bilinen.get(url);
      if (!o) throw new GirdiHatasi('Kaydedilecek içerik bulunamadı.');
      if (!kasa.veri.kayitlar.some((k) => k.url === url)) {
        if (kasa.veri.kayitlar.length >= EN_COK_KAYIT) throw new GirdiHatasi('Kayıt sınırı doldu; önce eski kayıtları silin.');
        kasa.veri.kayitlar.unshift({ ...o, kayitTarihi: new Date().toISOString() });
      }
      return kaydetVeDon();
    },

    kayitSil({ url }) {
      kasa.veri.kayitlar = kasa.veri.kayitlar.filter((k) => k.url !== url);
      return kaydetVeDon();
    },

    gecmisSil({ sorgu }) {
      kasa.veri.gecmis = sorgu === undefined ? [] : kasa.veri.gecmis.filter((s) => s !== sorgu);
      return kaydetVeDon();
    },

    favoriDegistir({ sorgu }) {
      const s = metin(sorgu, 200, 'Arama');
      if (!s) throw new GirdiHatasi('Önce bir arama yazın.');
      const f = kasa.veri.favoriler;
      kasa.veri.favoriler = f.includes(s) ? f.filter((x) => x !== s) : [s, ...f].slice(0, 100);
      return kaydetVeDon();
    },

    ayarla(g) {
      const a = kasa.veri.ayarlar;
      const yeni = { ...a };
      if ('ulke' in g) yeni.ulke = biri(g.ulke, ULKELER, 'Ülke');
      if ('dil' in g) yeni.dil = biri(g.dil, DILLER, 'Dil');
      if ('kilitDakika' in g) yeni.kilitDakika = biri(g.kilitDakika, [1, 5, 10, 30, 60], 'Kilit süresi');
      if ('ekranEngeli' in g) yeni.ekranEngeli = biri(g.ekranEngeli, [true, false], 'Ekran engeli');
      if ('kaynaklar' in g) {
        if (!Array.isArray(g.kaynaklar)) throw new GirdiHatasi('Kaynaklar geçersiz.');
        yeni.kaynaklar = KAYNAKLAR.map((k) => k.kimlik).filter((k) => g.kaynaklar.includes(k));
      }
      kasa.veri.ayarlar = yeni;
      ortam.ekranEngeli(yeni.ekranEngeli);
      return kaydetVeDon();
    },

    async rssEkle({ url }) {
      const u = adresDenetle(metin(url, 500, 'Adres'));
      if (kasa.veri.ayarlar.rss.some((r) => r.url === u.href)) throw new GirdiHatasi('Bu akış zaten ekli.');
      if (kasa.veri.ayarlar.rss.length >= 20) throw new GirdiHatasi('En çok 20 akış eklenebilir.');
      const onay = await ortam.onaySor(
        `"${u.hostname}" adresine izin verilsin mi?`,
        `Uygulama bu siteye bağlanıp şu akışı okuyacak:\n${u.href}\n\nYalnız güvendiğiniz siteleri ekleyin.`,
      );
      if (!onay || !kasa.acik) return durum();
      const giris = { url: u.href, ad: u.hostname.replace(/^www\./, '') };
      kasa.veri.ayarlar.rss = [...kasa.veri.ayarlar.rss, giris];
      try {
        const m = await kapi.al(u.href, { tur: 'application/rss+xml, application/atom+xml, application/xml' });
        beslemeOku(m);
        if (kasa.acik) giris.ad = duzMetin(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(m)?.[1].replace(/<!\[CDATA\[|\]\]>/g, ''), 60) || giris.ad;
      } catch (e) {
        if (kasa.acik) kasa.veri.ayarlar.rss = kasa.veri.ayarlar.rss.filter((r) => r !== giris);
        throw new GirdiHatasi(`Akış eklenmedi: ${e instanceof AgHatasi ? e.message : 'RSS ya da Atom akışı bulunamadı.'}`);
      }
      return kaydetVeDon();
    },

    rssSil({ url }) {
      kasa.veri.ayarlar.rss = kasa.veri.ayarlar.rss.filter((r) => r.url !== url);
      return kaydetVeDon();
    },

    /** Anahtar yalnız yazılır; hiçbir işlem anahtarı geri vermez. */
    anahtarYaz({ kimlik, deger }) {
      biri(kimlik, Object.keys(ANAHTARLAR), 'Anahtar türü');
      const d = metin(deger, 400, 'Anahtar');
      if (d && !/^[\x21-\x7e]{10,400}$/.test(d)) throw new GirdiHatasi('Anahtar biçimi geçersiz; boşluksuz yapıştırın.');
      if (d) kasa.veri.anahtarlar[kimlik] = d;
      else delete kasa.veri.anahtarlar[kimlik];
      return kaydetVeDon();
    },

    async sesListesi({ motor, dil }) {
      const m = MOTORLAR.find((x) => x.kimlik === motor);
      if (!m) throw new GirdiHatasi('Ses servisi geçersiz.');
      biri(dil, SES_DILLERI, 'Dil');
      const l = await m.sesler(kapi, { dil });
      return l.filter((s) => /^[\w-]{1,80}$/.test(s.kimlik)).slice(0, 300)
        .map((s) => ({ kimlik: s.kimlik, ad: duzMetin(s.ad, 60), model: s.model ?? null }));
    },

    async seslendir(g) {
      const m = MOTORLAR.find((x) => x.kimlik === g.motor);
      if (!m) throw new GirdiHatasi('Ses servisi geçersiz.');
      const model = biri(g.model, m.modeller.map((x) => x.kimlik), 'Model');
      const istek = {
        motor: m.kimlik, model, dil: biri(g.dil, SES_DILLERI, 'Dil'), metin: metin(g.metin, EN_COK_METIN, 'Metin'),
        uslup: m.uslup ? metin(g.uslup ?? '', 300, 'Üslup') : '', ses: g.ses, hiz: 1,
      };
      if (!istek.metin) throw new GirdiHatasi('Önce okunacak metni yazın.');
      if (typeof g.ses !== 'string' || !/^[\w-]{1,80}$/.test(g.ses)) throw new GirdiHatasi('Önce bir ses seçin.');
      if (m.hiz && g.hiz !== undefined) {
        if (typeof g.hiz !== 'number' || !(g.hiz >= m.hiz[0] && g.hiz <= m.hiz[1])) throw new GirdiHatasi('Hız geçersiz.');
        istek.hiz = g.hiz;
      }
      if (sesMesgul) throw new GirdiHatasi('Önceki seslendirme sürüyor.');
      sesMesgul = true;
      const benim = uretilenler;
      try {
        const { wav, sure } = await seslendir(kapi, istek);
        if (!kasa.acik || benim !== uretilenler) throw new GirdiHatasi('Uygulama kilitlendi.');
        const no = ++sesNo;
        uretilenler.set(no, { wav, ad: `seslendirme-${no}-${m.kimlik}.wav` });
        if (uretilenler.size > 8) uretilenler.delete(uretilenler.keys().next().value);
        return { no, sure, wav };
      } finally {
        sesMesgul = false;
      }
    },

    async sesKaydet({ no }) {
      const s = uretilenler.get(no);
      if (!s) throw new GirdiHatasi('Bu ses artık bellekte değil; yeniden üretin.');
      return { kaydedildi: await ortam.wavKaydet(s.ad, s.wav) };
    },

    async parolaDegistir({ eski, yeni }) {
      await kasa.parolaDegistir(eski, yeni);
      return durum();
    },
  };

  const kilitliIslemler = {
    async kasaDurumu() {
      return { var: await kasa.varMi(), acik: kasa.acik };
    },
    async kasaOlustur({ parola }) {
      await kasa.olustur(parola, ilkVeri());
      return acildi();
    },
    async kasaAc({ parola }) {
      await kasa.ac(parola);
      return acildi();
    },
    kilitle: () => kilitle(),
  };

  return {
    /** Her zaman { tamam, sonuc } ya da { hata } döner; iç ayrıntı sızdırmaz. */
    async cagir(ad, veri) {
      try {
        const v = veri ?? {};
        if (typeof ad !== 'string' || typeof v !== 'object' || Array.isArray(v)) throw new GirdiHatasi('Geçersiz istek.');
        if (Object.hasOwn(kilitliIslemler, ad)) return { tamam: true, sonuc: await kilitliIslemler[ad](v) };
        if (!Object.hasOwn(acikIslemler, ad)) throw new GirdiHatasi('Bilinmeyen işlem.');
        if (!kasa.acik) return { hata: { kod: 'kilitli', mesaj: 'Uygulama kilitli.' } };
        return { tamam: true, sonuc: await acikIslemler[ad](v) };
      } catch (e) {
        if (e?.kod) return { hata: { kod: e.kod, mesaj: e.message, kalanMs: e.kalanMs ?? 0 } };
        console.error('İşlem hatası:', ad, e?.code ?? e?.name);
        return { hata: { kod: 'ic', mesaj: 'Beklenmeyen bir hata oldu. Yeniden deneyin.' } };
      }
    },
    temizle() {
      bilinen = new Map();
      onbellek = new Map();
      uretilenler = new Map();
    },
  };
}
