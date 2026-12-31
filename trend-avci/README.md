# Trend Avcı 1.4.1

Kullanıcının Trend Avcı programının devamı: konu bulur, puanlar, senaryo yazar, seslendirir ve altyazılı video üretir.
1.4.0: parolasız açılış, seçilebilir kayıt klasörü, her üretime ayrı klasör, telifsiz müzik arşivi, yeni görsel kaynakları,
Azure ve Cartesia sesleri, ajan ekleme, dikkat puanı, benzer öneriler, şablonlar, hızlı/toplu üretim ve yeni görünüm.

## Kurulum (Windows)
`TrendAvci-Kurulum-1.4.1.exe` dosyasına çift tıklayın. Eski sürümün üzerine kurulur, kasanıza dokunmaz. Eski parola son bir kez
sorulur. İmzasız olduğu için Windows SmartScreen uyarı gösterebilir.

## Kurulum (Android 10 ve üstü)
`TrendAvci-1.4.1.apk` dosyasını telefonda aç; Android "bilinmeyen uygulama yükleme" izni ister. Videolar
`İndirilenler/TrendAvci` klasörüne yazılır. Uygulama silinirse kasa (ayarlar, anahtarlar) da silinir; videolar kalır.
Üretim bitene kadar uygulama açık kalmalıdır. Windows ile telefon arasında kayıt eşitlemesi yoktur.

## Geliştirme
- `npm install`, `npm start`, `npm test`
- `npm run test:arayuz`: gerçek programı örnek yanıtlarla dener (Playwright; Linux'ta root olmayan kullanıcı ve `xvfb-run`).
- `npm run test:telefon`: arayüzü telefon boyutunda, köprünün taklidiyle dener.
- `npm run derle:apk`: APK'yı `android/build/` içine üretir (JDK 17+, `ANDROID_HOME`, imza dosyası; `android/derle.mjs` başına bak).
- `npm run derle`: kurulum EXE'sini `dist/` içine üretir (`makensis` PATH'te olmalı).
