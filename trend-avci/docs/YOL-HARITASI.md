# Yol haritası

- [x] **1.2.0 temeli:** Keşfet, Kayıtlar, Stüdyo, Otomatik, Ayarlar, Komut, kasa (kullanıcının kendi programı).
- [x] **1.3.0 Seslendirme:** Gemini 3.8 Flash ve Flash-Lite, ElevenLabs, Google Cloud; model karşılaştırma,
  yaklaşık ücret. OpenAI eklenmedi: ses modelleri 6 Ocak 2027'de kapanıyor.
- [x] **1.4.0:** parolasız açılış, klasörler, müzik, görsel ve ses kaynakları, ajanlar, dikkat puanı, öneriler, yeni görünüm.
- [x] **1.5.0 Atölye, 1. adım:** uzun video dosyasını aç, önemli anları bul, düzelt, tek ya da ayrı kısa video yap.
- [x] **1.6.0 Müzik sekmesi:** enstrümantal ve sözlü, programın bestecisi, ACE-Step 1.5, Lyria 3.5, örneğe benzetme.
- [x] **1.7.0 Atölye, 2. adım:** seçilen anları başka dile dublajlama ve çeviri altyazı.
- [x] **1.7.1:** Müzik sekmesi gerçek ACE-Step kurulumuna uyduruldu.
- [x] **1.8.0:** ACE-Step programın içinden kurulur, açılır ve kapanır.
- [x] **1.8.1:** Eksik Windows klasörü (Belgeler vb.) açılışı engellemez; açılış hatası ekranda gösterilir. Kayıtlar
  parolasız açılamazsa parola sorulur; o da olmazsa eski kayıtlar kenara alınıp anahtarlar yeniden girilir.
- [ ] **Atölye, sonraki adımlar:** videonun tamamını dublajlama; konuşmacıya göre ayrı ses; örnek videodan animasyon/puzzle/sunucu tarzında benzer video;
  internet adresinden video (indirme yok kuralı nedeniyle nasıl olacağı kullanıcıyla konuşulacak).
- [ ] **Sırada:** ISTEKLER.md maddelerini 1.2.0 ile karşılaştırıp eksikleri çıkarmak; senaryo için maliyet hesabı.
- [ ] **Android APK:** yalnız kullanıcı "yap" deyince.

## Henüz denenmeyenler (1.8.1)
- “İndir ve kur”: gerçek adresten baştan sona indirme (taklit paketle denendi).
- Dublaj: gerçek konuşma, gerçek çeviri ve gerçek seslerle (örnek yanıtlarla denendi; yerleşim, kısılma ve altyazı ölçüldü).
- Programın gerçek ACE-Step'e bağlanması (aynı istekler gerçek kurulumda ayrıca denendi, sesler kulakla denetlenmedi), gerçek Lyria isteği, Gemini’nin gerçek bir müziği ya da YouTube bağlantısını dinlemesi.
- Atölye: gerçek film ya da maç kaydı, Windows'ta büyük dosya, AC3/DTS sesli film (ses okunamazsa görüntüye göre seçer), gerçek Groq ve
  Gemini ile seçim. ffmpeg ile yapılan 10 dakikalık (MP4) ve 2 saatlik (MKV) örneklerle Linux'ta denendi.
- Windows'ta kurulum, eski sürümün üzerine yükseltme ve DPAPI ile parolasız açılış (Linux'ta taklit korumayla denendi).
- Openverse ve Wikimedia'ya gerçek bağlantı (28 Aralık 2026'da bulut ortamının paylaşılan adresi sınıra takıldı: 429).
  NASA ve Art Institute of Chicago gerçek bağlantıyla denendi, çalışıyor.
- Gerçek anahtarla Gemini, ElevenLabs, Google Cloud, Azure, Cartesia, Groq, Pollinations; gerçek kayıtla ses kopyası.
- Gerçek bir dış ajanla bağlantı (Ollama vb.).
