// Komut paneli: her ekranın üstüne açılır.
import { h, clear, toast } from '../dom.js';
import { state, save } from '../store.js';
import { call } from '../native.js';
import { HELP, parseCommand, askAssistant, notesText } from '../commands.js';
import { engine } from '../auto/engine.js';
import { saveText } from '../media/produce.js';
import { openStudio } from './studio.js';
import { searchTools, rememberSearch } from './searchbox.js';

let history = [];
export const resetCommands = () => { history = []; };

export function commandPanel(app) {
  const messages = h('div', { class: 'messages', 'aria-live': 'polite' });
  const input = h('input', { type: 'text', placeholder: 'Komut veya soru yaz (“yardım”)', maxLength: 1000 });
  const panel = h('aside', { class: 'command', hidden: true, 'aria-label': 'Komut paneli' });

  const say = (role, text, actions = []) => {
    history.push({ role, text, actions });
    history = history.slice(-40);
    paint();
  };

  async function run(action) {
    const value = action.value || '';
    switch (action.type) {
      case 'help':
        say('assistant', HELP.join('\n'));
        break;
      case 'search':
        app.pendingSearch = { q: value };
        app.go('discover');
        break;
      case 'trends':
        app.pendingSearch = { trends: true };
        app.go('discover');
        break;
      case 'video':
        openStudio({ topic: value, write: Boolean(value) });
        app.go('studio');
        break;
      case 'auto_start':
        await engine.start();
        say('assistant', 'Otomatik mod başlatıldı.');
        break;
      case 'auto_stop':
        await engine.stop();
        say('assistant', 'Otomatik mod durduruldu.');
        break;
      case 'add_topic':
        if (value && !state.auto.topics.includes(value) && state.auto.topics.length < 10) {
          state.auto.topics.push(value);
          await save('auto');
          say('assistant', `“${value}” takip edilecek konulara eklendi.`);
        }
        break;
      case 'note':
        if (value) {
          state.notes.list.push({ text: value, at: Date.now() });
          await save('notes');
          say('assistant', 'Geliştirme listesine yazdım. “notları dışa aktar” ile dosya olarak alabilirsin.');
        }
        break;
      case 'export_notes': {
        if (!state.notes.list.length) {
          say('assistant', 'Liste boş. “not <istek>” yazarak ekleyebilirsin.');
          break;
        }
        const file = await saveText('gelistirme-istekleri.txt', notesText(state.notes.list, app.info.version));
        say('assistant', `Kaydedildi: ${file.name}`);
        if (app.info.platform === 'android') await call('file.share', { path: file.path });
        else await call('file.reveal', { path: file.path });
        break;
      }
      case 'open':
        app.go(value);
        break;
      default:
        break;
    }
  }

  const safeRun = (action) => run(action).catch((e) => toast(e.message, 'error'));

  async function submit(e) {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    rememberSearch('command', text).catch(() => {});
    say('user', text);
    const command = parseCommand(text);
    if (command) {
      await safeRun(command);
      return;
    }
    if (state.settings.ai.provider === 'offline') {
      say('assistant', 'Bu komutu tanımadım. “yardım” yazarak hazır komutları görebilirsin. Serbest sorular için Ayarlar’dan bir yapay zekâ seç.');
      return;
    }
    const waiting = h('div', { class: 'msg assistant' }, '…');
    messages.append(waiting);
    try {
      const answer = await askAssistant(history);
      say('assistant', answer.reply, answer.actions);
    } catch (err) {
      say('assistant', `Yanıt alınamadı: ${err.message}`);
    } finally {
      waiting.remove();
    }
  }

  function paint() {
    clear(messages).append(...history.map((m) => h('div', { class: `msg ${m.role}` },
      h('div', {}, m.text),
      m.actions?.length ? h('div', { class: 'chips' }, m.actions.map((a) => h('button', {
        class: 'chip', title: a.value,
        onClick: (e) => { e.target.disabled = true; safeRun(a); },
      }, a.value ? `${a.label}: ${a.value}` : a.label))) : null)));
    messages.scrollTop = messages.scrollHeight;
  }

  const tools = searchTools({ input, key: 'command' });
  panel.append(
    h('header', { class: 'view-head' }, h('h2', {}, 'Komut paneli'), h('button', { class: 'ghost small', onClick: () => { panel.hidden = true; } }, 'Kapat')),
    h('p', { class: 'hint' }, 'Yardımcı yalnızca listelenen işlemleri önerebilir; onaylamadan hiçbir şey yapmaz. Yeni özellik isteklerini “not …” ile biriktir.'),
    messages,
    tools.panel,
    h('form', { class: 'searchbar', onSubmit: submit }, input, tools.buttons, h('button', { class: 'primary', type: 'submit' }, 'Gönder')));
  paint();

  return {
    element: panel,
    toggle() {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) input.focus();
    },
  };
}
