# Trend Avcı (1.2.0 üzerine)

Kullanıcıyla Türkçe konuş; yazılımcı değil. Önce docs/SARTNAME.md ve docs/ISTEKLER.md dosyalarını oku.
Güvenlik bölümü zorunlu. **Her istek Windows (EXE) içindir.** Kullanıcı açıkça "APK" demedikçe APK derleme, gönderme, önerme.
Küçük aşamalarla ilerle, her aşamada çalışan bir uygulama bırak ve test yaz. Dış servislerin adreslerini,
model adlarını, fiyat ve sınırlarını resmî sayfadan doğrula. Anahtarları sohbete isteme. Denenmeyeni söyle.

Temel, kullanıcının kendi 1.2.0 programıdır: görünümünü ve davranışını koru, sıfırdan yazma.

## Kod düzeni
- `desktop/` Electron: `core/vault.js` kasa · `core/netguard.js` internete çıkan tek yer · `core/api.js` kapalı işlem listesi.
- `web/js/` arayüz (paketleyici yok): `views/` ekranlar · `media/` ses, altyazı, video · `ai/` senaryo · `sources/` arama · `auto/` otomatik mod.
- Yapay zekâ sesleri `web/js/media/cloud-voice.js` içindeki `CLOUD` tablosunda. Yeni anahtar üç yere eklenir:
  `vault.js` SECRET_NAMES, `netguard.js` AUTH ve BUILTIN_HOSTS (Android karşılıklarıyla), `views/settings.js` GROUPS.
- Görsel kaynakları `media/visuals.js`, müzik `media/music.js`, dış ajanlar `ai/agents.js`, konu puanı `sources/score.js`, hızlı üretim `quick.js`.
- Açılışta parola istenmez (kullanıcının isteği); veri anahtarı DPAPI ile korunur (`auto.bin`). İsteyen Ayarlar’dan parola koyar.
- Paket adı, `productName` ve kurulum klasörü değişirse eski kasa bulunamaz; değiştirme.

- `android/` telefon: Java + WebView, aynı `web/` klasörünü kullanır. `Kasa` = vault.js, `AgKapisi` = netguard.js, `AnaEkran` = api.js + main.js.
  Yeni adres, anahtar ya da işlem eklenince Java karşılığı da eklenir; `test/android.test.mjs` farkı yakalar.
- APK imza dosyası depoda yoktur, kullanıcıdadır. Paket adı ya da imza değişirse telefondaki uygulama güncellenemez.

## Komutlar
README.md'ye bak.
