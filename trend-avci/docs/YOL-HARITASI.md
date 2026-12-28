# Yol haritası

Her aşama çalışan bir uygulama bırakır. Biten işaretlenir; denenmeyen açıkça yazılır.

- [x] **1. İskelet, kasa, arama (0.1.0):** güvenli Windows uygulaması, parola kasası, Keşfet (20 kaynak + RSS),
  geçmiş, favoriler, kayıtlar, temel ayarlar, kurulum dosyası.
- [x] **1b. Seslendirme (0.2.0):** Gemini, ElevenLabs, Google Cloud ve bilgisayarın kendi sesleri; model
  karşılaştırma, tahmini ücret, WAV kaydı. OpenAI eklenmedi: ses modelleri 6 Ocak 2027'de kapanıyor.
- [ ] **2. Yapay zekâ ve senaryo:** sağlayıcı seçimi ve anahtarları, maliyet hesabı, Stüdyo 1-2 (konu, senaryo),
  kartlarda "Özgün video" / "Benzer video", video adresinden üretme, Google mikrofonu.
- [ ] **3. İlk video:** görünüm ve ses, canlı önizleme (oynat/durdur), görsel kaynakları, cihaz sesi,
  temel altyazı, MP4 + SRT + metin dosyası.
- [ ] **4. Altyazı ve kalite:** 14 altyazı biçimi, sürükleyerek yer, iki dil, filigran, ses–altyazı eşleme, uzun video, 4K.
- [ ] **5. Kendi sesim:** örnek metin, kayıt, analiz, ses kopyalama.
- [ ] **6. Otomatik ve Komut:** sürekli tarama, ücretsiz hak bitince bekleme, kuyruk, günlük.
- [ ] **7. Video Atölyesi:** uzun video yükleme, önemli anlar, dublaj, animasyon/puzzle/sunucu görselleri.
- [ ] **Android APK:** yalnız kullanıcı "yap" deyince.

## Henüz denenmeyenler
- Windows'ta çalıştırma, kurulum EXE'si, Windows anahtar deposu, ekran görüntüsü engeli.
- Gerçek anahtarla YouTube araması ve seslendirme (istek biçimi resmî tanımdan; yalnız örnek yanıtla denendi).
- Gerçek siteden denenen kaynaklar: Google Haberler, Google Trendler, Hacker News. Vikipedi 429 (çok istek) döndürdü.
  Diğerleri için bilgisayarda `npm run kaynak-dene` çalıştırılmalı; RSS adresleri doğrulanmadı.
