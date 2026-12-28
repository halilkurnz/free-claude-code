// Stüdyo'nun "Kendi sesim" sayfası: kayıt, analiz, deneme dinlemesi ve videoda kullanma.
import { h, fill, field, select, toast } from '../dom.js';
import { call } from '../native.js';
import { state, save } from '../store.js';
import { stopPlayback } from '../media/play.js';
import { decode, VOICE_RATE } from '../media/voice.js';
import { CLOUD } from '../media/cloud-voice.js';
import { wavBytes } from '../media/pcm.js';
import { saveBlob } from '../media/produce.js';
import { base64ToBytes } from '../net.js';
import { myVoice, hasRecordings, clonedSpeech, closestDeviceVoice, READING_TEXT } from '../ai/voiceclone.js';
import { voiceCard, confirmCloneConsent } from './studio-voice.js';
import { playButton } from './play-button.js';

const SAMPLES = [
  ['Tanıtım', 'Merhaba! Bugün size çok ilginç bir şey anlatacağım. Sonuna kadar izlemeyi unutmayın.'],
  ['Haber', 'Günün öne çıkan gelişmelerini birlikte inceliyoruz. İşte bilmeniz gerekenler.'],
  ['Hikâye', 'Bir zamanlar küçük bir kasabada, kimsenin çözemediği bir sır saklıydı.'],
  ['Kayıt metni', READING_TEXT],
];

const ENGINES = { native: 'Cihaz sesi', gemini: CLOUD.gemini.label, elevenlabs: CLOUD.elevenlabs.label, googletts: CLOUD.googletts.label, clone: 'Kendi sesimin kopyası', record: 'Sahneleri kendim okuyorum', none: 'Sessiz' };

export function myVoicePanel({ onUse }) {
  const v = () => state.settings.video;
  const element = h('div', { class: 'my-voice' });
  const status = h('ul', { class: 'status-list' });
  const tryBox = h('section', { class: 'panel' });
  let text = SAMPLES[0][1];
  let last = null; // son dinlenen örnek

  async function paintStatus() {
    const keys = await call('secret.list');
    const line = (ok, done, missing) => h('li', { class: ok ? 'ok' : 'todo' }, ok ? `✓ ${done}` : `○ ${missing}`);
    fill(status,
      line(Boolean(myVoice().sample), 'Örnek okuma kaydedildi', 'Örnek okumayı kaydet (aşağıda 1. adım)'),
      line(Boolean(myVoice().consent), 'Onay cümlesi kaydedildi', 'Onay cümlesini kaydet (aşağıda 2. adım; yalnızca ses kopyası için)'),
      line(Boolean(keys.gemini), 'Google Gemini anahtarı ekli', 'Ses kopyası için Ayarlar’a Gemini anahtarı ekle'),
      h('li', {}, `Videolarda şu an kullanılan ses: ${ENGINES[v().voiceEngine] || v().voiceEngine}`));
  }

  const use = async (changes, message) => {
    Object.assign(v(), changes);
    await save('settings');
    toast(message);
    await paintStatus();
    onUse();
  };

  const loadClone = async () => {
    if (!hasRecordings()) throw new Error('Önce aşağıdaki iki kaydı yap (örnek okuma ve onay cümlesi).');
    if (!(await confirmCloneConsent())) return null;
    last = await clonedSpeech(text.slice(0, 600));
    return last;
  };

  const loadNearest = async () => {
    const match = await closestDeviceVoice(v().language);
    const { base64 } = await call('tts.synthesize', { text: text.slice(0, 600), voice: match.voice, rate: match.rate, pitch: match.pitch });
    last = await decode(base64ToBytes(base64));
    return last;
  };

  function paintTry() {
    const area = h('textarea', { rows: 3, maxLength: 600, value: text, class: 'try-text', 'aria-label': 'Dinlenecek metin', onInput: (e) => { text = e.target.value; } });
    fill(tryBox,
      h('h2', {}, 'Sesimle örnek dinle'),
      h('p', { class: 'hint' }, 'İstediğin cümleyi yaz ve nasıl duyulacağını dinle. Ses bir kez çalar; durdurmak için aynı düğmeye bas.'),
      field('Hazır örnek', select(SAMPLES.map(([name], i) => [String(i), name]), '0', (i) => { text = SAMPLES[Number(i)][1]; area.value = text; })),
      area,
      h('div', { class: 'row wrap' },
        playButton({ label: 'Sesimin kopyasıyla dinle', load: loadClone, className: 'primary' }),
        playButton({ label: 'Sesime en yakın cihaz sesiyle dinle', load: loadNearest, className: '' }),
        h('button', { type: 'button', class: 'ghost', onClick: () => stopPlayback() }, '■ Sesi durdur'),
        h('button', {
          type: 'button', class: 'ghost',
          onClick: async () => {
            if (!last) return toast('Önce bir örnek dinle.');
            try {
              const file = await saveBlob('sesim ornek.wav', new Blob([wavBytes(last, VOICE_RATE)], { type: 'audio/wav' }));
              toast(`Ses dosyası kaydedildi: ${file.name}`);
            } catch (err) {
              toast(err.message, 'error');
            }
            return undefined;
          },
        }, 'Son örneği dosyaya kaydet')));
  }

  const card = () => voiceCard({
    language: () => v().language,
    onChange: paintStatus,
    onUseDevice: (match) => use({ voiceEngine: 'native', voice: match.voice, pitch: match.pitch, rate: match.rate }, 'Videolarda sesine en yakın cihaz sesi kullanılacak.'),
    onUseClone: () => use({ voiceEngine: 'clone' }, 'Videolar senin sesinin yapay zekâ kopyasıyla seslendirilecek.'),
  });

  function refresh() {
    paintTry();
    fill(element,
      h('section', { class: 'panel' },
        h('h2', {}, 'Kendi sesim'),
        h('p', {}, 'Kendi sesini burada kaydedersin. Sonra videolarını ya sesinin yapay zekâ kopyasıyla, ya sesine en yakın cihaz sesiyle, ya da her sahneyi kendin okuyarak seslendirebilirsin.'),
        status,
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', onClick: () => use({ voiceEngine: 'record' }, 'Senaryodaki her sahnenin altında “Bu sahneyi oku” düğmesi açıldı.') }, 'Her sahneyi kendim okuyacağım'))),
      h('section', { class: 'panel' }, card()),
      tryBox);
    paintStatus().catch((e) => toast(e.message, 'error'));
  }

  return { element, refresh };
}
