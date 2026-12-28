// "Kendi sesim": örnek okuma ve onay kaydı, analiz, deneme ve en yakın cihaz sesi.
import { h, fill, toast } from '../dom.js';
import { call } from '../native.js';
import { state, save } from '../store.js';
import { recordButton } from '../media/recorder.js';
import { playButton } from './play-button.js';
import { CONSENT_TEXT, READING_TEXT, myVoice, hasRecordings, saveRecording, forgetVoice, closestDeviceVoice } from '../ai/voiceclone.js';
import { base64ToBytes } from '../net.js';
import { decode, VOICE_RATE } from '../media/voice.js';

const PRIVACY = 'Kayıtların bu cihazda şifreli tutulur. “Sesimin kopyası” seçeneğini kullanırsan örnek ve onay kaydın Google’a gönderilir. '
  + 'Google’ın ücretsiz katman şartlarına göre gönderdiklerin ürünlerini geliştirmek için kullanılabilir ve insanlar tarafından incelenebilir. Bunu istemiyorsan “En yakın cihaz sesi” seçeneğini kullan; o seçenekte hiçbir kayıt gönderilmez.';

// Sesin Google'a ilk gönderilişinden önce açık onay alınır.
export async function confirmCloneConsent() {
  if (myVoice().accepted) return true;
  const { ok } = await call('ui.confirm', { message: 'Ses kaydın Google’a gönderilsin mi?', detail: PRIVACY });
  if (!ok) return false;
  state.voice = { ...myVoice(), accepted: true };
  await save('voice');
  return true;
}

export function voiceCard({ language, onUseDevice, onUseClone, onChange = () => {} }) {
  const box = h('div', { class: 'voice-card' });
  const fail = (e) => toast(e.message, 'error', 10000);

  const upload = (kind) => h('input', {
    type: 'file', accept: 'audio/*', 'aria-label': 'Ses dosyası yükle',
    onChange: async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        await saveRecording(kind, file);
        toast('Ses dosyası alındı.');
        paint();
      } catch (err) {
        fail(err);
      }
    },
  });

  const listen = (kind) => playButton({ label: 'Dinle', load: () => decode(base64ToBytes(myVoice()[kind])) });

  const step = (kind, title, text, maxSeconds) => h('div', { class: 'voice-step' },
    h('b', {}, title, myVoice()[kind] ? h('span', { class: 'ok' }, ' · Kayıtlı ✓') : null),
    h('p', { class: 'read-text' }, text),
    h('div', { class: 'row wrap' },
      recordButton({
        label: myVoice()[kind] ? 'Yeniden kaydet' : '🎤 Kaydet', maxSeconds, raw: true,
        onRecorded: async (blob) => { await saveRecording(kind, blob); paint(); },
        onError: fail,
      }),
      myVoice()[kind] ? listen(kind) : null,
      h('label', { class: 'file-inline' }, 'veya dosya seç: ', upload(kind))));

  function paint() {
    onChange();
    const mine = myVoice();
    const a = mine.analysis;
    const nearest = h('button', {
      type: 'button', disabled: !mine.sample,
      onClick: async () => {
        nearest.disabled = true;
        try {
          const match = await closestDeviceVoice(language(), (p) => { nearest.textContent = `Sesler karşılaştırılıyor… %${Math.round(p * 100)}`; });
          await onUseDevice(match);
          toast(`En yakın cihaz sesi seçildi: ${match.name} (perde ${match.pitch}, hız ${match.rate}).`, 'info', 8000);
        } catch (err) {
          fail(err);
          nearest.disabled = false;
          nearest.textContent = 'En yakın cihaz sesini bul ve kullan';
        }
      },
    }, 'En yakın cihaz sesini bul ve kullan');

    fill(box,
      h('h3', {}, 'Ses kayıtlarım'),
      h('p', { class: 'hint' }, 'Sessiz bir odada, telefonu veya mikrofonu ağzından bir karış uzakta tut ve aşağıdaki iki metni kendi normal hızında oku.'),
      step('sample', '1. Örnek okuma (yaklaşık 20 saniye)', READING_TEXT, 30),
      step('consent', '2. Onay cümlesi (aynen oku)', CONSENT_TEXT, 15),
      a?.pitch ? h('p', { class: 'hint' }, `Analiz: ortalama perde ${Math.round(a.pitch)} Hz (${a.gender === 'erkek' ? 'erkek' : 'kadın'} ses aralığı), konuşma hızı saniyede ${a.pace.toFixed(1)} hece.`) : null,
      hasRecordings() ? null : h('p', { class: 'hint' }, 'Aşağıdaki düğmeler kayıtları yaptıkça açılır.'),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'primary', disabled: !hasRecordings(), onClick: async () => { if (await confirmCloneConsent()) await onUseClone(); } }, 'Videolarda sesimin kopyasını kullan'),
        nearest,
        h('button', {
          type: 'button', class: 'ghost danger', disabled: !mine.sample && !mine.consent,
          onClick: async () => {
            const { ok } = await call('ui.confirm', { message: 'Ses kayıtların bu cihazdan silinsin mi?' });
            if (ok) { await forgetVoice(); paint(); }
          },
        }, 'Kayıtlarımı sil')),
      h('p', { class: 'hint' }, PRIVACY),
      h('p', { class: 'hint' }, 'Yalnızca kendi sesini kullan. Başkasının sesini izinsiz kopyalamak yasaktır. Ses kopyalamanın ücretsiz hakkı sınırlıdır ve Google bu özelliği her hesaba açmayabilir.'));
  }
  paint();
  return box;
}
