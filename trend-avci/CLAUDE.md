# Trend Avcı (sıfırdan yazım)

Kullanıcıyla Türkçe konuş; yazılımcı değil. Önce docs/SARTNAME.md ve docs/ISTEKLER.md dosyalarını oku.
Güvenlik bölümü zorunlu. Yalnız Windows için derle; APK'yı kullanıcı "yap" deyince yap.
Küçük aşamalarla ilerle, her aşamada çalışan bir uygulama bırak ve test yaz. Dış servislerin adreslerini,
model adlarını, fiyat ve sınırlarını resmî sayfadan doğrula. Anahtarları sohbete isteme. Denenmeyeni söyle.

## Kod düzeni
- `src/main/kasa.js` şifreli kasa · `ag-kapisi.js` internete çıkan tek yer · `kaynaklar.js` arama kaynakları ·
  `islemler.js` arayüzün çağırabildiği kapalı işlem listesi · `main.js` pencere ve Electron koruması · `src/ui` arayüz.
- Yeni site eklemek: `kaynaklar.js` içinde `host` ile birlikte. Yeni anahtar: `anahtarlar.js`. Yeni ses modeli: `ses.js` içinde `MOTORLAR`.
- Uygulama çalışırken hiçbir npm paketine bağlı değildir; paket eklemeden önce gerekçesini yaz.
- Sıradaki iş için `docs/YOL-HARITASI.md`'ye bak.

## Komutlar
- `npm start` · `npm test` · `npm run kaynak-dene` (gerçek siteler) · `npm run derle` (`dist/` içine kurulum EXE'si)
- `npm run test:arayuz`: Playwright ister; Linux'ta root olmayan kullanıcıyla ve `xvfb-run` ile (sandbox zorunlu).
