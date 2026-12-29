# Müzik yapay zekâları (29 Aralık 2026 araştırması)

## Seçilen: ACE-Step 1.5
- Kod: https://github.com/ace-step/ACE-Step-1.5 (MIT lisansı; adres ACE-Music/ACE-Step-1.5 olarak da açılıyor)
- Kurulum rehberi: https://github.com/ace-step/ACE-Step-1.5/blob/main/docs/en/INSTALL.md
- Windows paketi (rehberdeki resmî bağlantı): https://files.acemusic.ai/acemusic/win/ACE-Step-1.5.7z
- Kurulumsuz deneme: https://acemusic.ai

Neden: sözlü ve enstrümantal üretir, dil listesinde Türkçe var, örnek ses dosyası kabul eder, lisansı ticari kullanıma açık ve program
bağlanabilsin diye yerel bir servisi (`start_api_server.bat`, 127.0.0.1:8001) var. İncelenenler arasında dördünü birden belgeleyen tek proje buydu.
İster: yaklaşık 10 GB disk; ekran kartı belleği en az 4 GB (yalnız temel model), 6 GB ve üstü önerilir. İşlemciyle de çalışır ama yavaştır.
Zayıf yanı: bağımsız bir karşılaştırma, vokalde hafif metalik ses olduğunu yazıyor (https://www.it-jim.com/blog/best-open-source-ai-music-generator/).

## Diğer adaylar
| Proje | Neden seçilmedi |
|---|---|
| HeartMuLa (https://github.com/HeartMuLa/heartlib), Apache 2.0 | Örnek ses henüz desteklenmiyor, bağlanılacak yerel servis belgelenmemiş |
| YuE, DiffRhythm 2, Muse; Apache 2.0 | Karşılaştırmada daha zayıf ya da çok yavaş |
| LeVo 2 | Sesi daha doğal bulunmuş ama lisansı ticari kullanıma kapalı |

## Neden modelin kendisi depoda değil
Model dosyaları yaklaşık 10 GB; GitHub tek dosyada 100 MB'tan büyüğünü kabul etmez. Depoda bağlantı kodu, resmî adresler ve bu belge durur.

## Ücretli seçenek
Google Lyria 3.5 (`lyria-3.5`): şarkı başına yaklaşık 0,08 ABD doları, ücretsiz hakkı yok. Model adı Google'ın belgesinden; 3.5'in fiyatı ikincil
kaynaktan (https://cellcog.ai/blog/lyria-3-5/), okunabilen resmî fiyat sayfası yalnız Lyria 3'ü gösteriyordu.
ACE Music'in yeni bulut API'si kullandıkça ödemeli göründüğü için eklenmedi.

## Gerçek kurulum denemesi (30 Aralık 2026, GTX 1070 8 GB, 8 GB RAM)
Paket 2,4 GB (açılınca 7,6 GB), modeller ayrıca 10,09 GB. Programın gönderdiği istek türleri doğrudan sunucuya gönderildi:
60 sn sözlü 28 sn'de, 120 sn enstrümantal 49 sn'de, örnek sesli 30 sn 20 sn'de, 180 sn sözlü 73 sn'de üretildi.
- Paketin `start_api_server.bat` dosyası bu bilgisayarda bellek yetmediği için çöktü. `desktop/ace-step/baslat.py` az bellekle açar.
- Paket kurulum dosyasına konamaz: toplam 18 GB, Windows 4 GB'tan büyük EXE çalıştırmaz. `core/ace-install.js` paketi sabit adres ve SHA-256 ile
  indirir, modelleri paketin `model_downloader.py` dosyasıyla alır. `core/ace.js` sunucuyu gizli açar; son müzikten 5 dakika sonra ve çıkışta kapatır.
- WAV çıktısı 32 bit, saniyede 384 KB: program 90 saniyeden uzunda MP3 ister, yoksa 40 MB yanıt sınırı aşılır.
- Bellek hatasından sonra gelen istek takılabiliyor; ACE-Step kapatılıp yeniden açılmalı.
