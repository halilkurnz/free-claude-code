# Trend Avcı: ürün şartnamesi (1.8.0)

Bu belge uygulamanın ne yaptığını anlatır. Sıfırdan yazarken bitirme ölçütü budur.

## 1. Amaç ve teslim
- Her konuda çok izlenen/okunan içeriği bulan, ondan özgünlük katarak sesli ve altyazılı video üreten,
  yanında yayın için metin dosyası veren, kurulabilir uygulama.
- Windows: tek kurulum dosyası (EXE), tek kısayol, yönetici izni istemez.
- Android (10+): APK. **Yalnız kullanıcı isteyince.**
- Arayüz tümüyle Türkçe. Kullanıcı yazılımcı değil.

## 2. Teknik tercih (denenmiş yapı)
- Ortak web arayüzü (ES modülleri, paketleyici yok) + Windows için Electron, Android için Java + WebView.
- MP4: WebCodecs + mp4-muxer; klip çözme: mediabunny. Sürümler için resmî sayfaları kontrol et.
- Node.js 22.12+, kurulum dosyası için NSIS.

## 3. Ekranlar
Keşfet · Stüdyo · Atölye · Müzik · Otomatik · Kayıtlar · Ayarlar · Komut · Kilitle

### Keşfet
- Elle arama ve "Trendleri getir"; ülke, dil, süre, tarih ve sıralama filtreleri.
- Kaynaklar (açılıp kapanır, seçim kalıcı):
  - Video ve trend: YouTube (anahtar), Dailymotion, PeerTube*, İnternet Arşivi*, Google Trendler, Apple Podcast listesi
  - Haber: Google Haberler, Bing Haberler*, TRT Haber, Anadolu Ajansı, NTV, Hürriyet, Sözcü, DW Türkçe, Euronews Türkçe, Webtekno
  - Bilgi ve topluluk: Vikipedi, Mastodon, Lemmy, Hacker News, kullanıcının RSS/Atom akışları
  - (* yalnız aramada sonuç verir)
- Kart: başlık, kaynak, sayı, tarih, "Özgün video", "Benzer video", Kaydet, Aç. Bir kaynak hata verirse
  diğerleri çalışır, hata adıyla gösterilir.
- **Video adresinden üret:** adres + isteğe bağlı not. YouTube: oEmbed/Data API + Gemini ile video inceleme
  (yalnız herkese açık video; konuşmayı yazıya dökme ya da alıntılama yok). TikTok, Vimeo, Dailymotion:
  başlık bilgisi. Diğer siteler: kullanıcı onayıyla sayfa başlığı ve açıklaması. Instagram/Facebook:
  kullanıcının notu. Notlar metin dosyası yapılabilir.

### Arama kutularının hepsinde
"G 🎤" Google mikrofonu (Android: sistem tanıması; Windows: Speech-to-Text anahtarı varsa o, yoksa Gemini),
arama geçmişi, favoriler.

### Stüdyo
Üstte iki sekme: **Video hazırla** ve **Kendi sesim**. Video sekmesinde adım düğmeleri.
1. Konu: kısa (62 sn–3 dk) veya uzun (8, 10, 15, 20, 30 dk); özgün/benzer.
2. Senaryo: başlık seçenekleri, sahneler (metin, ekran ifadesi, görsel arama sözcüğü), uzun videoda bölümler,
   açıklama, etiket, hashtag, kapak yazısı, sabit yorum.
3. Görünüm ve ses, canlı önizleme ve oynat/durdur:
   - Video: 9:16, 16:9, 1:1, 4:5; 720p/1080p/4K; 24/30 kare; yerleşim, yakınlaştırma, müzik, başlık, ilerleme çubuğu
   - Görseller: Wikimedia, Pexels, Pixabay (resim/klip), programda üretilen, kullanıcının resim ve videoları
   - Ses: dil, ağız/üslup, cihaz sesi, Gemini sesi, kendi sesinin kopyası, kendi okuması, sessiz; hız, perde
   - Altyazı: 14 biçim (kalın kontur, karaoke, zıplayan, tek sözcük, dolan renk, daktilo, neon, geçişli,
     altı çizili, kutu, haber bandı, balon, sinema, sade), 7 yazı tipi, renkler, sürükleyerek yer, ikinci
     dil, dil başına SRT, aç/kapa
   - Filigran: logo (yer, boyut, saydamlık), kanal adı
4. Ses–altyazı eşleme: satır satır dinle, zaman ve metin düzelt, otomatik hizala.
5. Üret: MP4 + SRT + metin dosyası.

### Kendi sesim
Okunacak örnek metin (sayılar ve kısa paragraf) + onay cümlesi; kayıt ya da dosya; ses analizi (perde, hız);
yazılan cümleyi dinleme; Gemini ses kopyalama (açık onayla) veya en yakın cihaz sesi (hiçbir şey gönderilmez).

### Otomatik
Konu listesi ve trend taraması; aralıklı çalışır; isteğe bağlı otomatik video (günlük sınır); ücretsiz hak
bitince bekler, yenilenince kuyruktan sürdürür; günlük (log). Uygulama açık ve kilidi çözülmüşken çalışır.

### Kayıtlar, Ayarlar, Komut
- Kayıtlar: kaydedilen içerikler, üretilen videolar.
- Ayarlar: anahtarlar (yalnız yazılır), yapay zekâ sağlayıcısı (Gemini, Groq, OpenRouter, Anthropic, OpenAI,
  özel sunucu, yok), kaynaklar, ülke, RSS, marka, güvenlik (otomatik kilit 10 dk, ekran görüntüsü engeli).
- Komut: "ara …", "video …", "otomatik başlat/durdur", "konu ekle …", "not …", "yardım".

### 1.4.0 ile eklenenler
- Keşfet: 0–100 dikkat puanı ve nedeni, aynı konunun birleşmesi, kart/liste/sıkışık görünüm, sıralama ve süzgeçler, çoklu seçim, hızlı üretim.
- Stüdyo: adım adım sayfalar; Müzik sekmesi (8 tarz, telifsiz arşiv, sık kullanılanlar, kendi dosyan); görsel türleri ve kaynak durumu; şablonlar.
- Ses: Azure, Cartesia ve ajan sesleri. Kendi sesi: duraklamadan bölme, sahne sahne seçeneği, eksik sesi yenileme.
- Otomatik: yalnız bul / bana sor / tam otomatik, puanlı sıra, en düşük puan, yasaklı sözcük, üretim saatleri, şablon.
- Kayıtlar: ayrıntı, oynat, klasör, sil (geri dönüşüm kutusu), senaryoyu yeniden aç, benzer öneriler.
- Ayarlar: Genel (kayıt klasörü, parola), Servisler, Ajanlar, Kaynaklar, Marka.
- Her üretim tek klasör: video, altyazılar, metin.

### Atölye (1.5.0)
- Uzun video dosyası (MP4, MKV, MOV, WebM) diskten parça parça okunur, internete yüklenmez. Kullanma hakkı kutusu zorunludur.
- Tür (maç, film, belgesel), an sayısı ve süresi; ses yükselmesi, görüntü değişimi ve konuşma yoğunluğuna göre seçim.
- İsteğe bağlı: aday anların sesi Groq'ta yazıya çevrilir, seçili yapay zekâ en iyilerini seçer ve başlık yazar; altyazı da bundan çıkar.
- İzleme, başı/sonu saniye saniye düzeltme, elle an ekleme; tek video ya da her an ayrı video; özgün ses, isteğe bağlı müzik.

### Müzik (1.6.0)
- Videolardan bağımsız çalışır: kendi sekmesi, ilerlemesi, kayıt listesi ve klasörü vardır; video üretilirken de çalışır.
- **Enstrümantal müzik** ve **Sözlü şarkı** ayrı seçeneklerdir.
- Besteleyen: programın bestecisi (ücretsiz, internetsiz, 12 tarz, 15 sn–10 dk, yalnız enstrümantal), ACE-Step 1.5 (ücretsiz, kullanıcının
  bilgisayarında ya da sitesinde), Google Lyria 3.5 (ücretli, isteğe bağlı).
- Örneğe benzet: ses/video dosyası, YouTube bağlantısı (Gemini anahtarıyla) ya da doğrudan ses dosyası bağlantısı. Yalnız tarz, tempo, ton ve hava alınır.
- Kayıt: WAV ve bilgi metni, her müzik ayrı klasörde.
- Dublaj (1.7.0): konuşma Groq'ta yazıya, seçili yapay zekâda süreye sığacak çeviriye, seçilen seste konuşmaya çevrilir. Özgün ses konuşma
  sırasında kısılır ya da kapanır, dışında aynen kalır. Tek ses kullanılır, dudak hareketi değişmez. Başlık ve altyazı da çevrilir.
- Dublajsız videoda altyazı başka dilde gösterilebilir; iki dilin dosyası da kaydedilir.

## 4. Güvenlik (zorunlu)
"Güvenlik açıklarını tara. Başka bir kişi tarafından ulaşılabilir olmasın. Saldırılara karşı güvenli bir
programlar olsun."
- **İstisna (kullanıcının isteği, 1.4.0):** program açılışta parola sormaz; kasa anahtarı Windows hesabına bağlı (DPAPI) saklanır.
  İsteyen parola koyabilir. Aşağıdakilerin hepsi geçerliliğini korur.
- Parola (en az 8) → scrypt → AES-256-GCM kasa; yanlış parolada artan bekleme; OS anahtar deposuna bağlama.
- Arayüz internete doğrudan çıkamaz; tek yerel ağ kapısı: izin listesi, yalnız https, yerel IP engeli,
  her anahtar yalnız kendi şirketine, yeni adres için kullanıcı onayı.
- innerHTML/eval/uzak betik yok; dış metin düz metin. Electron sigortaları ve ASAR bütünlüğü.
- Yerel işlem listesi kapalıdır; dosya yazma yalnız .mp4, .txt, .srt, .wav.

## 5. Dürüstlük ve telif
Başkasının videosu indirilmez, görüntü/ses/cümle kopyalanmaz; yalnız kullanma hakkı olan dosyalar.
Fiyat ve ücretsiz sınırlar resmî sayfadan doğrulanır. Denenmeyen şeye "denendi" denmez.

## 6. Henüz yapılmamış (yol haritası)
`YOL-HARITASI.md`'ye bak (sıfırdan paketinde: yenilenmiş ekranlar ve maliyet hesabı; ardından Video
Atölyesi'nin kalanı: dublaj, animasyon/puzzle/sunucu görselleri).
