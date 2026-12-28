// Kullanıcının girebileceği anahtarlar. Her anahtar yalnız kendi "host" adresine gönderilir.
export const ANAHTARLAR = {
  youtube: { ad: 'YouTube Data API', host: 'www.googleapis.com', baslik: 'x-goog-api-key', nereden: 'Google Cloud Console' },
  gemini: { ad: 'Gemini', host: 'generativelanguage.googleapis.com', baslik: 'x-goog-api-key', nereden: 'Google AI Studio' },
  elevenlabs: { ad: 'ElevenLabs', host: 'api.elevenlabs.io', baslik: 'xi-api-key', nereden: 'ElevenLabs hesabı, API Keys' },
  googletts: { ad: 'Google Cloud Text-to-Speech', host: 'texttospeech.googleapis.com', baslik: 'x-goog-api-key', nereden: 'Google Cloud Console' },
};
