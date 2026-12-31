# Yol haritası

- [x] **1.2.0 temeli:** Keşfet, Kayıtlar, Stüdyo, Otomatik, Ayarlar, Komut, kasa (kullanıcının kendi programı).
- [x] **1.3.0 Seslendirme:** Gemini 3.8 Flash ve Flash-Lite, ElevenLabs, Google Cloud; model karşılaştırma,
  yaklaşık ücret. OpenAI eklenmedi: ses modelleri 6 Ocak 2027'de kapanıyor.
- [x] **1.4.0:** parolasız açılış, klasörler, müzik, görsel ve ses kaynakları, ajanlar, dikkat puanı, öneriler, yeni görünüm.
- [ ] **Sırada:** ISTEKLER.md maddelerini 1.2.0 ile karşılaştırıp eksikleri çıkarmak; senaryo için maliyet hesabı; Video Atölyesi.
- [x] **Android APK (1.4.1):** aynı arayüz, Java + WebView. Ekran kapalıyken üretim (arka plan hizmeti) yok.

## Henüz denenmeyenler (1.4.1)
- Windows'ta kurulum, eski sürümün üzerine yükseltme ve DPAPI ile parolasız açılış (Linux'ta taklit korumayla denendi).
- Openverse ve Wikimedia'ya gerçek bağlantı (28 Aralık 2026'da bulut ortamının paylaşılan adresi sınıra takıldı: 429).
  NASA ve Art Institute of Chicago gerçek bağlantıyla denendi, çalışıyor.
- Android: sanal telefonda (Android 14) kasa, dosya kaydı, bağlantı ve telefon sesi denendi. Sanal telefonda WebView boş sayfada
  bile çöktüğü için **uygulama ekranları ve video üretimi Android'de hiç denenmedi**; yalnız bilgisayarda telefon boyutunda, köprü
  taklidiyle denendi. Gerçek telefonda kurulum, mikrofon, konuşma tanıma, paylaşma ve Türkçe telefon sesi de denenmedi.
- Gerçek anahtarla Gemini, ElevenLabs, Google Cloud, Azure, Cartesia, Groq, Pollinations; gerçek kayıtla ses kopyası.
- Gerçek bir dış ajanla bağlantı (Ollama vb.).
