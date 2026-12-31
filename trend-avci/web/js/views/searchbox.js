// Her arama kutusunun yanındaki araçlar: mikrofon, geçmiş ve favoriler.
import { h, fill, toast } from '../dom.js';
import { call, ANDROID } from '../native.js';
import { state, save } from '../store.js';
import { startRecording } from '../media/recorder.js';
import { transcribe, cleanTranscript, onAndroid, canTranscribe } from '../ai/listen.js';

const LIMIT = 30;

const store = () => {
  const s = state.settings.searches || (state.settings.searches = { history: {}, favorites: [] });
  s.history ||= {};
  s.favorites ||= [];
  return s;
};

export function addHistory(list, text, limit = LIMIT) {
  const value = String(text || '').trim().slice(0, 200);
  if (!value) return list;
  return [value, ...list.filter((x) => x.toLocaleLowerCase('tr') !== value.toLocaleLowerCase('tr'))].slice(0, limit);
}

export async function rememberSearch(key, text) {
  const s = store();
  s.history[key] = addHistory(s.history[key] || [], text);
  await save('settings');
}

const NO_KEY = `Google mikrofonu için Ayarlar bölümüne Google Gemini (ücretsiz) ya da Cloud Speech-to-Text anahtarı ekle.${ANDROID ? ' Kutuya dokunup klavyedeki mikrofonla da konuşarak yazabilirsin.' : ' Windows’ta kutuya tıklayıp Windows + H tuşlarıyla da konuşarak yazabilirsin.'}`;

function micButton(input, onText) {
  const label = () => [h('span', { class: 'g-logo', 'aria-hidden': 'true' }, 'G'), '🎤'];
  const button = h('button', { type: 'button', class: 'icon mic', title: 'Google mikrofonu ile sesli ara', 'aria-label': 'Sesle ara' }, label());
  let recording = null;
  let timer = null;
  const reset = () => {
    button.disabled = false;
    button.classList.remove('recording');
    fill(button, label());
  };
  const apply = (text) => {
    if (!text) return toast('Ses anlaşılamadı. Tekrar dene.');
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    onText?.(text);
    return undefined;
  };
  const finish = async () => {
    const current = recording;
    if (!current) return;
    recording = null;
    clearTimeout(timer);
    button.disabled = true;
    button.textContent = '…';
    try {
      apply(await transcribe(await current.stop(), 'tr-TR'));
    } catch (err) {
      toast(err.message, 'error', 9000);
    } finally {
      reset();
    }
  };
  const record = async () => {
    if (!(await canTranscribe())) return toast(NO_KEY, 'error', 10000);
    try {
      recording = await startRecording();
    } catch {
      return toast('Mikrofona erişilemedi. Cihaz ayarlarından izin ver.', 'error');
    }
    button.classList.add('recording');
    button.textContent = '■';
    toast('Google mikrofonu dinliyor. Konuş, bitince ■ düğmesine bas. Ses, yazıya çevrilmek için Google’a gönderilir.', 'info', 4000);
    timer = setTimeout(finish, 15000);
    return undefined;
  };
  button.addEventListener('click', async () => {
    if (recording) return finish();
    if (onAndroid()) {
      button.disabled = true;
      try {
        apply(cleanTranscript((await call('speech.listen', { language: 'tr-TR' })).text));
        return undefined;
      } catch (err) {
        if (err.code !== 'NO_SPEECH') return toast(err.message, 'error');
      } finally {
        button.disabled = false;
      }
    }
    return record();
  });
  return button;
}

// input: arama kutusu; key: geçmişin tutulacağı ad; onPick: listeden veya sesle seçilince yapılacak iş.
export function searchTools({ input, key, onPick = () => {} }) {
  const panel = h('div', { class: 'history-panel', hidden: true });
  const toggle = h('button', { type: 'button', class: 'icon', title: 'Geçmiş ve favoriler', 'aria-label': 'Geçmiş ve favoriler', 'aria-expanded': 'false' }, '🕘');
  const star = h('button', { type: 'button', class: 'icon', title: 'Favorilere ekle', 'aria-label': 'Favorilere ekle' }, '☆');

  const isFavorite = (text) => store().favorites.includes(text.trim());
  const markStar = () => {
    const on = Boolean(input.value.trim()) && isFavorite(input.value);
    star.textContent = on ? '★' : '☆';
    star.setAttribute('aria-pressed', String(on));
  };
  input.addEventListener('input', markStar);

  async function flip(text) {
    const s = store();
    const value = text.trim().slice(0, 200);
    if (!value) return input.focus();
    s.favorites = s.favorites.includes(value) ? s.favorites.filter((x) => x !== value) : [value, ...s.favorites].slice(0, 100);
    await save('settings');
    markStar();
    if (!panel.hidden) paint();
    return undefined;
  }
  star.addEventListener('click', () => flip(input.value));

  const close = () => {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  };
  const pick = (text) => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close();
    onPick(text);
  };
  const row = (text, favorite) => h('div', { class: 'history-row' },
    h('button', { type: 'button', class: 'history-text', onClick: () => pick(text) }, text),
    h('button', { type: 'button', class: 'icon', 'aria-label': favorite ? 'Favoriden çıkar' : 'Favorilere ekle', onClick: () => flip(text) }, favorite ? '★' : '☆'));

  function paint() {
    const s = store();
    const recent = (s.history[key] || []).filter((x) => !s.favorites.includes(x));
    fill(panel,
      s.favorites.length ? [h('h4', {}, 'Favoriler'), s.favorites.map((x) => row(x, true))] : null,
      recent.length ? [h('h4', {}, 'Son aramalar'), recent.map((x) => row(x, false))] : null,
      !s.favorites.length && !recent.length ? h('p', { class: 'hint' }, 'Henüz geçmiş yok.') : null,
      h('div', { class: 'row' },
        recent.length ? h('button', {
          type: 'button', class: 'ghost small',
          onClick: async () => { delete s.history[key]; await save('settings'); paint(); },
        }, 'Geçmişi temizle') : null,
        h('button', { type: 'button', class: 'ghost small', onClick: close }, 'Kapat')));
  }
  toggle.addEventListener('click', () => {
    if (!panel.hidden) return close();
    paint();
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    return undefined;
  });
  markStar();
  return { buttons: h('div', { class: 'search-tools' }, micButton(input, pick), toggle, star), panel };
}
