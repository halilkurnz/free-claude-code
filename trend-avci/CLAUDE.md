# Trend Avcı (1.2.0 üzerine)

Kullanıcıyla Türkçe konuş; yazılımcı değil. Önce docs/SARTNAME.md ve docs/ISTEKLER.md dosyalarını oku.
Güvenlik bölümü zorunlu. Yalnız Windows için derle; APK'yı kullanıcı "yap" deyince yap.
Küçük aşamalarla ilerle, her aşamada çalışan bir uygulama bırak ve test yaz. Dış servislerin adreslerini,
model adlarını, fiyat ve sınırlarını resmî sayfadan doğrula. Anahtarları sohbete isteme. Denenmeyeni söyle.

Temel, kullanıcının kendi 1.2.0 programıdır: görünümünü ve davranışını koru, sıfırdan yazma.

## Kod düzeni
- `desktop/` Electron: `core/vault.js` kasa · `core/netguard.js` internete çıkan tek yer · `core/api.js` kapalı işlem listesi.
- `web/js/` arayüz (paketleyici yok): `views/` ekranlar · `media/` ses, altyazı, video · `ai/` senaryo · `sources/` arama · `auto/` otomatik mod.
- Yapay zekâ sesleri `web/js/media/cloud-voice.js` içindeki `CLOUD` tablosunda. Yeni anahtar üç yere eklenir:
  `vault.js` SECRET_NAMES, `netguard.js` AUTH ve BUILTIN_HOSTS, `views/settings.js` GROUPS.
- Görsel kaynakları `media/visuals.js`, müzik `media/music.js`, dış ajanlar `ai/agents.js`, konu puanı `sources/score.js`, hızlı üretim `quick.js`.
- Atölye (uzun videodan kısa): `views/workshop.js` ekran · `media/longvideo.js` dosya okuma · `media/moments.js` an seçimi (saf) · `ai/pickmoments.js` konuşmaya göre seçim · `media/recut.js` üretim.
- Açılışta parola istenmez (kullanıcının isteği); veri anahtarı DPAPI ile korunur (`auto.bin`). İsteyen Ayarlar’dan parola koyar.
- Paket adı, `productName` ve kurulum klasörü değişirse eski kasa bulunamaz; değiştirme.

## Komutlar
README.md'ye bak.
