# Trend Avcı 1.3.0

Kullanıcının Trend Avcı 1.2.0 programının devamı. Ekranlar ve kayıtlar aynıdır; seslendirmeye birden fazla
yapay zekâ modeli eklendi (Gemini 3.8, ElevenLabs, Google Cloud).

## Kurulum
`TrendAvci-Kurulum-1.3.0.exe` dosyasına çift tıklayın. 1.2.0'ın üzerine kurulur, kasanıza dokunmaz.
İmzasız olduğu için Windows SmartScreen uyarı gösterebilir.

## Geliştirme
- `npm install`, `npm start`, `npm test`
- `npm run test:arayuz`: gerçek programı örnek yanıtlarla dener (Playwright; Linux'ta root olmayan kullanıcı ve `xvfb-run`).
- `npm run derle`: kurulum EXE'sini `dist/` içine üretir (`makensis` PATH'te olmalı).
