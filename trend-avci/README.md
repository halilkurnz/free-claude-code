# Trend Avcı 1.8.1

Kullanıcının Trend Avcı programının devamı: konu bulur, puanlar, senaryo yazar, seslendirir ve altyazılı video üretir.
1.6.0: videolardan bağımsız Müzik sekmesi (enstrümantal ve sözlü).
1.4.0: parolasız açılış, seçilebilir kayıt klasörü, her üretime ayrı klasör, telifsiz müzik arşivi, yeni görsel kaynakları,
Azure ve Cartesia sesleri, ajan ekleme, dikkat puanı, benzer öneriler, şablonlar, hızlı/toplu üretim ve yeni görünüm.
1.5.0: Atölye. Uzun video dosyasındaki önemli anları bulur, seçilenlerden kısa video yapar.
1.8.1: Belgeler, İndirilenler, Masaüstü ya da Videolar klasörü bulunmasa da program açılır; açılamazsa nedenini gösterir.
Kayıtlar parolasız açılamazsa parola sorar; o da olmazsa anahtarları yeniden girme ekranı gelir, eski kayıtlar silinmez.
1.8.0: ACE-Step tek düğmeyle kurulur, müzik üretirken kendisi açılır ve kapanır.
1.7.1: Müzik sekmesi gerçek ACE-Step kurulumuna uyduruldu.
1.7.0: Atölye dublajı (başka dilde seslendirme, süreye oturan çeviri) ve çeviri altyazı.

## Kurulum
`TrendAvci-Kurulum-1.8.1.exe` dosyasına çift tıklayın. Eski sürümün üzerine kurulur, kasanıza dokunmaz. Eski parola son bir kez
sorulur. İmzasız olduğu için Windows SmartScreen uyarı gösterebilir.

## Geliştirme
- `npm install`, `npm start`, `npm test`
- `npm run test:arayuz`: gerçek programı örnek yanıtlarla dener (Playwright; Linux'ta root olmayan kullanıcı ve `xvfb-run`).
- `npm run test:acilis`: eksik Windows klasörleriyle açılışı dener.
- `npm run test:atolye`: Atölye'yi ffmpeg ile yapılan örnek uzun videoyla dener.
- `npm run test:muzik`: Müzik sekmesini aynı koşullarda dener.
- `npm run derle`: kurulum EXE'sini `dist/` içine üretir (`makensis` PATH'te olmalı).
