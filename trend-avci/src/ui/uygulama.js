// Arayüz. Dışarıdan gelen her metin yalnız textContent ile yazılır.
const $ = (id) => document.getElementById(id);
const GRUPLAR = { video: 'Video ve trend', haber: 'Haber', topluluk: 'Bilgi ve topluluk' };
const adlar = (tur) => new Intl.DisplayNames('tr', { type: tur });
const sayiYaz = new Intl.NumberFormat('tr', { notation: 'compact', maximumFractionDigits: 1 });
const tarihYaz = new Intl.DateTimeFormat('tr', { day: 'numeric', month: 'short', year: 'numeric' });

let durum = null;
let aramaNo = 0;
let sonArama = null;
let bildirimZamani;

class IslemHatasi extends Error {}

async function cagir(ad, veri) {
  const y = await window.trend.cagir(ad, veri);
  if (y.tamam) return y.sonuc;
  if (y.hata.kod === 'kilitli') kilitGoster();
  throw Object.assign(new IslemHatasi(y.hata.mesaj), y.hata);
}

function el(etiket, ozellik = {}, ...cocuk) {
  const e = document.createElement(etiket);
  for (const [k, v] of Object.entries(ozellik)) {
    if (k === 'tikla') e.addEventListener('click', v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...cocuk.filter((c) => c !== null && c !== ''));
  return e;
}

function bildir(mesaj) {
  $('bildirim').textContent = mesaj;
  $('bildirim').hidden = false;
  clearTimeout(bildirimZamani);
  bildirimZamani = setTimeout(() => ($('bildirim').hidden = true), 5000);
}

/** Hata olursa bildirir, ekranı kaydedilmiş duruma geri döndürür. */
async function dene(is, basari) {
  try {
    const y = await is();
    if (basari) bildir(basari);
    return y;
  } catch (e) {
    bildir(e instanceof IslemHatasi ? e.message : 'Beklenmeyen bir hata oldu.');
    return null;
  }
}
async function guncelle(ad, veri, basari) {
  const y = await dene(() => cagir(ad, veri), basari);
  if (y) durum = y;
  if (durum) ciz();
  if (y && ad === 'anahtarYaz') sesleriGetir();
  return Boolean(y);
}

// ---------- Kilit ----------
let kasaVar = false;
let beklemeSayaci;

async function kilitGoster() {
  durum = null;
  sonArama = null;
  aramaNo++;
  clearInterval(beklemeSayaci);
  // Kilitliyken eski içerik ekranın arkasında bile kalmaz.
  for (const id of ['sonuclar', 'kayit-liste', 'gecmis', 'hatalar', 'arama-durum', 'rss-liste', 'anahtarlar', 'kaynaklar', 'ses-durum']) $(id).replaceChildren();
  for (const i of document.querySelectorAll('input:not([type=checkbox], [type=range]), textarea')) i.value = '';
  sesleriTemizle();
  $('uygulama').hidden = true;
  $('bildirim').hidden = true;
  kasaVar = (await window.trend.cagir('kasaDurumu')).sonuc?.var ?? true;
  $('kilit-aciklama').textContent = kasaVar
    ? 'Devam etmek için parolanızı yazın.'
    : 'Uygulamayı korumak için en az 8 karakterlik bir parola belirleyin.';
  $('tekrar-alani').hidden = kasaVar;
  $('kilit-dugme').textContent = kasaVar ? 'Kilidi aç' : 'Parolayı belirle';
  $('kilit-dugme').disabled = false;
  $('kilit-hata').textContent = '';
  $('kilit').hidden = false;
  $('parola').focus();
}

function beklet(ms) {
  const bitis = Date.now() + ms;
  $('kilit-dugme').disabled = true;
  clearInterval(beklemeSayaci);
  const yaz = () => {
    const sn = Math.ceil((bitis - Date.now()) / 1000);
    $('kilit-hata').textContent = sn > 0 ? `Parola yanlış. ${sn} saniye sonra yeniden deneyin.` : '';
    if (sn <= 0) {
      clearInterval(beklemeSayaci);
      $('kilit-dugme').disabled = false;
    }
  };
  yaz();
  beklemeSayaci = setInterval(yaz, 500);
}

$('kilit-form').addEventListener('submit', async (o) => {
  o.preventDefault();
  if ($('kilit-dugme').disabled) return;
  const parola = $('parola').value;
  if (!kasaVar && parola !== $('parola2').value) {
    $('kilit-hata').textContent = 'İki parola aynı değil.';
    return;
  }
  $('kilit-dugme').disabled = true;
  $('kilit-hata').textContent = '';
  try {
    durum = await cagir(kasaVar ? 'kasaAc' : 'kasaOlustur', { parola });
    $('parola').value = $('parola2').value = '';
    $('kilit').hidden = true;
    $('uygulama').hidden = false;
    hazirla();
    ekranAc('kesfet');
  } catch (e) {
    $('parola').select();
    if (e.kalanMs) return beklet(e.kalanMs);
    $('kilit-hata').textContent = e.message;
  }
  $('kilit-dugme').disabled = false;
});
$('kilitle').addEventListener('click', () => cagir('kilitle'));
window.trend.kilitlenince(kilitGoster);

// ---------- Ortak çizim ----------
function hazirla() {
  const doldur = (id, kodlar, tur) =>
    $(id).replaceChildren(...kodlar.map((k) => el('option', { value: k, textContent: adlar(tur).of(k) })));
  doldur('ulke', durum.ulkeler, 'region');
  doldur('dil', durum.diller, 'language');
  doldur('ses-dil', durum.sesDilleri, 'language');
  $('ses-motor').replaceChildren(...[...durum.motorlar, CIHAZ].map((m) => el('option', { value: m.kimlik, textContent: m.ad })));
  motorDegisti();
  $('arama-durum').textContent = 'Bir konu arayın ya da trendleri getirin.';
  ciz();
}

function ekranAc(ad) {
  for (const e of document.querySelectorAll('.ekran')) e.hidden = e.id !== ad;
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.ekran === ad) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
}
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => ekranAc(b.dataset.ekran));

function ciz() {
  const a = durum.ayarlar;
  $('ulke').value = a.ulke;
  $('dil').value = a.dil;
  $('kilit-dakika').value = a.kilitDakika;
  $('ekran-engeli').checked = a.ekranEngeli;
  favoriCiz();
  gecmisCiz();
  kaynakCiz();
  sonucCiz();
  kayitCiz();
  anahtarCiz();
  rssCiz();
  sesBilgiCiz();
}

function kart(o, kayitli) {
  const sure = o.sure === null ? '' : `${Math.floor(o.sure / 60)}:${String(o.sure % 60).padStart(2, '0')}`;
  return el('article', { className: 'kart' },
    el('div', { className: 'bilgi' },
      el('span', { textContent: o.kaynakAdi }),
      o.sayi === null ? '' : el('b', { textContent: `${sayiYaz.format(o.sayi)} ${o.birim}` }),
      sure && el('span', { textContent: sure }),
      o.tarih ? el('span', { textContent: tarihYaz.format(new Date(o.tarih)) }) : ''),
    el('h2', { textContent: o.baslik }),
    o.sahip && el('div', { className: 'bilgi', textContent: o.sahip }),
    o.ozet && el('p', { textContent: o.ozet }),
    el('div', { className: 'satir' },
      el('button', { textContent: 'Aç', title: 'Tarayıcıda aç', tikla: () => dene(() => cagir('ac', { url: o.url })) }),
      kayitli
        ? el('button', { textContent: 'Kaydı sil', tikla: () => guncelle('kayitSil', { url: o.url }, 'Kayıt silindi.') })
        : el('button', { textContent: 'Kaydet', tikla: () => guncelle('kaydet', { url: o.url }, 'Kaydedildi.') })));
}

// ---------- Keşfet ----------
function favoriCiz() {
  const s = $('sorgu').value.trim();
  const f = Boolean(durum?.favoriler.includes(s));
  $('favori').setAttribute('aria-pressed', f);
  $('favori').textContent = f ? 'Favoriden çıkar' : 'Favoriye ekle';
  $('favori').disabled = !s;
}
$('sorgu').addEventListener('input', favoriCiz);
$('favori').addEventListener('click', () => guncelle('favoriDegistir', { sorgu: $('sorgu').value }));

function gecmisCiz() {
  const cip = (s, sil, silAdi) => el('span', { className: 'cip' },
    el('button', { type: 'button', textContent: s, title: `Ara: ${s}`, tikla: () => { $('sorgu').value = s; ara(s); } }),
    el('button', { type: 'button', textContent: '×', 'aria-label': `${silAdi}: ${s}`, title: silAdi, tikla: sil }));
  const bolum = (ad, liste, sil, silAdi) => el('div', { className: 'grup' }, el('h3', { textContent: ad }),
    liste.length ? el('div', { className: 'cipler' }, ...liste.map((s) => cip(s, () => sil(s), silAdi)))
      : el('span', { className: 'ince', textContent: 'Henüz yok.' }));
  $('gecmis').replaceChildren(
    bolum('Favoriler', durum.favoriler, (s) => guncelle('favoriDegistir', { sorgu: s }), 'Favoriden çıkar'),
    bolum('Geçmiş', durum.gecmis, (s) => guncelle('gecmisSil', { sorgu: s }), 'Geçmişten sil'),
    durum.gecmis.length ? el('button', { type: 'button', textContent: 'Bütün geçmişi sil', tikla: () => guncelle('gecmisSil', {}) }) : '',
  );
}

function kaynakCiz() {
  const secili = durum.ayarlar.kaynaklar;
  $('kaynak-sayi').textContent = `(${secili.length + durum.ayarlar.rss.length} açık)`;
  // Kutular yerinde güncellenir ki klavye odağı ve kaydırma yeri kaybolmasın.
  if ($('kaynaklar').childElementCount) {
    for (const k of $('kaynaklar').querySelectorAll('input')) k.checked = secili.includes(k.value);
    return;
  }
  $('kaynaklar').replaceChildren(...Object.entries(GRUPLAR).map(([g, ad]) => el('div', { className: 'grup' },
    el('h3', { textContent: ad }),
    el('div', { className: 'secenekler' }, ...durum.kaynaklar.filter((k) => k.grup === g).map((k) => {
      const kutu = el('input', { type: 'checkbox', value: k.kimlik, checked: secili.includes(k.kimlik) });
      kutu.addEventListener('change', () => {
        const yeni = [...$('kaynaklar').querySelectorAll('input:checked')].map((x) => x.value);
        guncelle('ayarla', { kaynaklar: yeni });
      });
      return el('label', { className: 'onay' }, kutu, `${k.ad}${k.yalnizArama ? ' (yalnız aramada)' : ''}`);
    })))));
}

function sonucCiz() {
  if (!sonArama) return;
  const kayitli = new Set(durum.kayitlar.map((k) => k.url));
  $('sonuclar').replaceChildren(...sonArama.ogeler.map((o) => kart(o, kayitli.has(o.url))));
}

async function ara(sorgu) {
  const no = ++aramaNo;
  $('arama-durum').textContent = sorgu ? `“${sorgu}” aranıyor…` : 'Trendler getiriliyor…';
  $('hatalar').replaceChildren();
  $('sonuclar').replaceChildren();
  sonArama = null;
  try {
    const y = await cagir('ara', {
      sorgu, ulke: $('ulke').value, dil: $('dil').value, gun: Number($('gun').value), sure: $('sure').value, sirala: $('sirala').value,
    });
    if (no !== aramaNo || !durum) return; // daha yeni bir arama başladı
    sonArama = y;
    durum.gecmis = y.gecmis;
    gecmisCiz();
    sonucCiz();
    const atlanan = y.atlanan.length ? ` Yalnız aramada çalışanlar atlandı: ${y.atlanan.join(', ')}.` : '';
    $('arama-durum').textContent = (!y.kaynakSayisi ? 'Hiç kaynak seçili değil. Kaynaklar bölümünden en az birini açın.'
      : y.ogeler.length ? `${y.ogeler.length} sonuç.` : 'Sonuç bulunamadı.') + atlanan;
    if (y.hatalar.length) {
      $('hatalar').append('Sonuç alınamayan kaynaklar:',
        el('ul', {}, ...y.hatalar.map((h) => el('li', { textContent: `${h.ad}: ${h.mesaj}` }))),
        el('button', { textContent: 'Yeniden dene', tikla: () => ara(sorgu) }));
    }
  } catch (e) {
    if (no === aramaNo) $('arama-durum').textContent = e.message;
  }
}
$('arama-form').addEventListener('submit', (o) => {
  o.preventDefault();
  const s = $('sorgu').value.trim();
  if (s) ara(s);
  else $('arama-durum').textContent = 'Aramak için bir konu yazın.';
});
$('trendler').addEventListener('click', () => ara(''));
for (const id of ['ulke', 'dil']) $(id).addEventListener('change', () => guncelle('ayarla', { [id]: $(id).value }));

// ---------- Seslendirme ----------
const CIHAZ = { kimlik: 'cihaz', ad: 'Bu bilgisayarın sesleri (ücretsiz)', anahtar: null, uslup: false, hiz: [0.5, 1.5], modeller: [],
  not: 'İnternete hiçbir şey gönderilmez. Şimdilik yalnız dinlenir, dosyaya kaydedilmez.' };
let sesler = [];
let sesAdresleri = [];
let sesIstegi = 0;
let sesUretiliyor = false;
const motorAl = () => [...durum.motorlar, CIHAZ].find((m) => m.kimlik === $('ses-motor').value);
const modelAl = () => motorAl().modeller.find((m) => m.kimlik === $('ses-model').value);
const anahtarVar = (m) => !m.anahtar || durum.anahtarlar.find((a) => a.kimlik === m.anahtar).var;

function sesleriTemizle() {
  speechSynthesis.cancel();
  sesIstegi++;
  sesler = [];
  for (const a of $('ses-liste').querySelectorAll('audio')) a.pause();
  $('ses-liste').replaceChildren();
  sesAdresleri.forEach((a) => URL.revokeObjectURL(a));
  sesAdresleri = [];
  $('ses-dur').hidden = true;
}

function motorDegisti() {
  const m = motorAl();
  speechSynthesis.cancel();
  $('ses-model').replaceChildren(...(m.modeller.length ? m.modeller : [{ kimlik: '', ad: 'Windows sesi' }])
    .map((x) => el('option', { value: x.kimlik, textContent: x.ad })));
  $('uslup-alani').hidden = !m.uslup;
  if (m.hiz) [$('ses-hiz').min, $('ses-hiz').max, $('ses-hiz').value] = [...m.hiz, 1];
  hizYaz();
  sesleriGetir();
}

function cihazSesleri() {
  const dil = $('ses-dil').value;
  return speechSynthesis.getVoices().filter((v) => v.localService && v.lang.toLowerCase().startsWith(dil)).map((v) => ({ kimlik: v.voiceURI, ad: v.name, model: null }));
}

async function sesleriGetir() {
  const no = ++sesIstegi;
  const m = motorAl();
  sesler = [];
  sesSecenekCiz('');
  if (m === CIHAZ) sesler = cihazSesleri();
  else if (anahtarVar(m)) {
    $('ses-durum').textContent = 'Sesler getiriliyor…';
    let mesaj = '';
    try {
      const y = await cagir('sesListesi', { motor: m.kimlik, dil: $('ses-dil').value });
      if (no === sesIstegi) sesler = y;
    } catch (e) {
      mesaj = `Sesler alınamadı: ${e.message}`;
    }
    if (no !== sesIstegi || !durum) return;
    $('ses-durum').textContent = mesaj;
  }
  sesSecenekCiz();
}

function sesSecenekCiz(bos) {
  const uygun = sesler.filter((s) => !s.model || s.model === $('ses-model').value);
  $('ses-ses').replaceChildren(...(uygun.length ? uygun.map((s) => el('option', { value: s.kimlik, textContent: s.ad }))
    : [el('option', { value: '', textContent: bos ?? 'Ses yok' })]));
  sesBilgiCiz();
}

function hizYaz() {
  $('hiz-yazi').textContent = Number($('ses-hiz').value).toLocaleString('tr', { minimumFractionDigits: 2 });
}

function sesBilgiCiz() {
  const m = motorAl();
  const model = modelAl();
  const n = $('ses-metin').value.trim().length;
  const hazir = anahtarVar(m);
  $('hiz-alani').hidden = !m.hiz || Boolean(model?.hizYok);
  const parca = [m.not];
  if (!hazir) parca.unshift(`Önce Ayarlar bölümünden ${m.anahtarAdi} anahtarını girin.`);
  else if (m === CIHAZ && !sesler.length) parca.unshift('Bu dilde yüklü ses yok. Windows Ayarları, Zaman ve dil, Konuşma bölümünden ekleyebilirsiniz.');
  if (n) {
    const sn = Math.round(n / 14);
    parca.push(`${n.toLocaleString('tr')} karakter, yaklaşık ${Math.floor(sn / 60)}:${String(sn % 60).padStart(2, '0')} dakika.`);
    if (model) parca.push(`Ücretsiz hak dışında yaklaşık ${((model.dolarBin * n) / 1000).toLocaleString('tr', { maximumSignificantDigits: 2 })} ABD doları.`);
  }
  $('ses-bilgi').textContent = parca.join(' ');
  $('ses-uret').disabled = sesUretiliyor || !hazir || !$('ses-ses').value;
}

function cihazlaOku(metin) {
  const ses = speechSynthesis.getVoices().find((v) => v.voiceURI === $('ses-ses').value);
  speechSynthesis.cancel();
  const o = new SpeechSynthesisUtterance(metin);
  o.voice = ses;
  o.lang = ses.lang;
  o.rate = Number($('ses-hiz').value);
  const bitti = () => ($('ses-dur').hidden = true);
  o.onend = o.onerror = bitti;
  $('ses-dur').hidden = false;
  speechSynthesis.speak(o);
}

$('ses-form').addEventListener('submit', async (o) => {
  o.preventDefault();
  if ($('ses-uret').disabled) return;
  const metin = $('ses-metin').value.trim();
  if (!metin) return ($('ses-durum').textContent = 'Önce okunacak metni yazın.');
  $('ses-durum').textContent = '';
  const m = motorAl();
  if (m === CIHAZ) return cihazlaOku(metin);
  const baslik = `${m.ad}, ${modelAl().ad}, ${$('ses-ses').selectedOptions[0].textContent}`;
  sesUretiliyor = true;
  sesBilgiCiz();
  $('ses-durum').textContent = 'Seslendiriliyor… Uzun metinlerde birkaç dakika sürebilir.';
  try {
    const y = await cagir('seslendir', {
      motor: m.kimlik, model: $('ses-model').value, ses: $('ses-ses').value, dil: $('ses-dil').value, metin,
      uslup: $('ses-uslup').value, ...(m.hiz ? { hiz: Number($('ses-hiz').value) } : {}),
    });
    if (!durum) return;
    const adres = URL.createObjectURL(new Blob([y.wav], { type: 'audio/wav' }));
    sesAdresleri.push(adres);
    $('ses-durum').textContent = 'Hazır. Karşılaştırmak için başka bir model seçip yeniden seslendirebilirsiniz.';
    $('ses-liste').prepend(el('article', { className: 'ses' },
      el('strong', { textContent: baslik }), el('span', { className: 'ince', textContent: metin.slice(0, 120) }),
      el('audio', { controls: true, controlslist: 'nodownload', src: adres }),
      el('div', {}, el('button', { type: 'button', textContent: 'WAV olarak kaydet',
        tikla: async () => (await dene(() => cagir('sesKaydet', { no: y.no })))?.kaydedildi && bildir('Ses kaydedildi.') }))));
    while ($('ses-liste').childElementCount > 8) {
      $('ses-liste').lastElementChild.remove();
      URL.revokeObjectURL(sesAdresleri.shift());
    }
  } catch (e) {
    if (durum) $('ses-durum').textContent = `Seslendirilemedi: ${e.message}`;
  } finally {
    sesUretiliyor = false;
    if (durum) sesBilgiCiz();
  }
});
// Aynı anda tek ses çalar.
$('ses-liste').addEventListener('play', (o) => {
  for (const a of $('ses-liste').querySelectorAll('audio')) if (a !== o.target) a.pause();
}, true);
$('ses-dur').addEventListener('click', () => { speechSynthesis.cancel(); $('ses-dur').hidden = true; });
$('ses-motor').addEventListener('change', motorDegisti);
$('ses-model').addEventListener('change', () => sesSecenekCiz());
$('ses-dil').addEventListener('change', sesleriGetir);
$('ses-ses').addEventListener('change', sesBilgiCiz);
$('ses-metin').addEventListener('input', sesBilgiCiz);
$('ses-hiz').addEventListener('input', hizYaz);
speechSynthesis.addEventListener('voiceschanged', () => { if (durum && motorAl() === CIHAZ) sesleriGetir(); });

// ---------- Kayıtlar ----------
function kayitCiz() {
  const s = $('kayit-ara').value.trim().toLocaleLowerCase('tr');
  const l = durum.kayitlar.filter((k) => `${k.baslik} ${k.kaynakAdi} ${k.sahip}`.toLocaleLowerCase('tr').includes(s));
  $('kayit-durum').textContent = !durum.kayitlar.length ? 'Henüz kayıt yok. Keşfet ekranındaki Kaydet düğmesiyle ekleyin.'
    : l.length ? `${l.length} kayıt.` : 'Bu aramaya uyan kayıt yok.';
  $('kayit-liste').replaceChildren(...l.map((k) => kart(k, true)));
}
$('kayit-ara').addEventListener('input', kayitCiz);

// ---------- Ayarlar ----------
function anahtarCiz() {
  $('anahtarlar').replaceChildren(...durum.anahtarlar.map((a) => {
    const kutu = el('input', { type: 'password', maxLength: 400, autocomplete: 'off', placeholder: a.var ? 'Yeni anahtarla değiştir' : `Alınacak yer: ${a.nereden}`, 'aria-label': `${a.ad} anahtarı` });
    const form = el('form', { className: 'liste-satir' }, el('span', { textContent: `${a.ad}: ${a.var ? 'kayıtlı' : 'girilmedi'}` }), kutu,
      el('button', { textContent: 'Kaydet' }),
      a.var ? el('button', { type: 'button', textContent: 'Sil', tikla: () => guncelle('anahtarYaz', { kimlik: a.kimlik, deger: '' }, 'Anahtar silindi.') }) : '');
    form.addEventListener('submit', (o) => {
      o.preventDefault();
      if (kutu.value.trim()) guncelle('anahtarYaz', { kimlik: a.kimlik, deger: kutu.value }, 'Anahtar kaydedildi.');
    });
    return form;
  }));
}
function rssCiz() {
  $('rss-liste').replaceChildren(...durum.ayarlar.rss.map((r) => el('div', { className: 'liste-satir' },
    el('span', { textContent: `${r.ad} (${r.url})` }),
    el('button', { textContent: 'Sil', tikla: () => guncelle('rssSil', { url: r.url }, 'Akış silindi.') }))));
}
$('rss-form').addEventListener('submit', async (o) => {
  o.preventDefault();
  if (await guncelle('rssEkle', { url: $('rss-url').value })) $('rss-url').value = '';
});
$('kilit-dakika').addEventListener('change', () => guncelle('ayarla', { kilitDakika: Number($('kilit-dakika').value) }, 'Kilit süresi değişti.'));
$('ekran-engeli').addEventListener('change', () => guncelle('ayarla', { ekranEngeli: $('ekran-engeli').checked }));
$('parola-form').addEventListener('submit', async (o) => {
  o.preventDefault();
  if ($('yeni').value !== $('yeni2').value) return bildir('İki yeni parola aynı değil.');
  if (await guncelle('parolaDegistir', { eski: $('eski').value, yeni: $('yeni').value }, 'Parola değişti.')) o.target.reset();
});

kilitGoster();
