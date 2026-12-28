// Ayarlar: anahtarlar (yalnızca yazılır, geri okunmaz), sağlayıcı, kaynaklar, marka, güvenlik.
import { h, clear, field, select, toggle, toast, fill, colorPicker, group } from '../dom.js';
import { call } from '../native.js';
import { state, save } from '../store.js';
import { PROVIDERS, listModels, generate, modelFor } from '../ai/providers.js';
import { SOURCES, COUNTRIES } from '../sources/index.js';
import { forgetVoices } from '../media/cloud-voice.js';
import { openLink } from './common.js';

const KEYS = [
  ['youtube', 'YouTube Data API anahtarı', 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'Ücretsiz. YouTube araması için gerekli.'],
  ['speech', 'Google mikrofonu (Cloud Speech-to-Text) anahtarı', 'https://console.cloud.google.com/apis/library/speech.googleapis.com', 'İsteğe bağlı. Ayda 60 dakikası ücretsiz; Google Cloud faturalandırmasının açık olmasını ister.'],
  ['gemini', 'Google Gemini anahtarı', PROVIDERS.gemini.keyUrl, 'Ücretsiz katman. Senaryo ve isteğe bağlı yapay zekâ sesi.'],
  ['elevenlabs', 'ElevenLabs anahtarı', 'https://elevenlabs.io/app/developers/api-keys', 'Seslendirme. Ayda 10.000 kredi ücretsiz; ücretsiz plan ticari kullanıma izin vermez.'],
  ['googletts', 'Google Cloud Text-to-Speech anahtarı', 'https://console.cloud.google.com/apis/library/texttospeech.googleapis.com', 'Seslendirme. Aylık ücretsiz hakkı geniştir; faturalandırmanın açık olmasını ister.'],
  ['groq', 'Groq anahtarı', PROVIDERS.groq.keyUrl, 'Ücretsiz katman.'],
  ['openrouter', 'OpenRouter anahtarı', PROVIDERS.openrouter.keyUrl, 'Ücretsiz modeller var.'],
  ['anthropic', 'Anthropic (Claude) anahtarı', PROVIDERS.anthropic.keyUrl, 'Ücretli; Claude aboneliğinden ayrıdır.'],
  ['openai', 'OpenAI anahtarı', PROVIDERS.openai.keyUrl, 'Ücretli. Yalnız senaryo için.'],
  ['pexels', 'Pexels anahtarı', 'https://www.pexels.com/api/', 'Ücretsiz. Daha iyi stok görseller.'],
  ['pixabay', 'Pixabay anahtarı', 'https://pixabay.com/api/docs/', 'Ücretsiz. Daha iyi stok görseller.'],
];

export function settingsView(app) {
  const keysBox = h('section', { class: 'panel' });
  const aiBox = h('section', { class: 'panel' });
  const feedsBox = h('section', { class: 'panel' });
  const securityBox = h('section', { class: 'panel' });
  const s = () => state.settings;
  const persist = () => save('settings');
  const run = (task) => Promise.resolve().then(task).catch((e) => toast(e.message, 'error', 9000));

  async function paintKeys() {
    const saved = await call('secret.list');
    const row = ([name, label, url, hint]) => {
      const input = h('input', { type: 'password', autocomplete: 'off', placeholder: saved[name] ? 'Kayıtlı (değiştirmek için yenisini yapıştır)' : 'Anahtarı yapıştır', maxLength: 500, 'aria-label': label });
      return h('div', { class: 'key-row' },
        h('div', { class: 'key-label' }, h('b', {}, label), saved[name] ? h('span', { class: 'ok' }, 'Kayıtlı ✓') : null, h('span', { class: 'hint' }, hint)),
        h('form', { class: 'searchbar', onSubmit: (e) => {
          e.preventDefault();
          run(async () => {
            if (!input.value.trim()) return;
            await call('secret.set', { name, value: input.value.trim() });
            input.value = '';
            forgetVoices();
            toast('Anahtar şifreli kasaya kaydedildi.');
            await paintKeys();
          });
        } },
        input,
        h('button', { type: 'submit' }, 'Kaydet'),
        saved[name] ? h('button', { type: 'button', class: 'ghost', onClick: () => run(async () => { await call('secret.delete', { name }); await paintKeys(); }) }, 'Sil') : null,
        h('button', { type: 'button', class: 'ghost', onClick: () => openLink(url) }, 'Anahtar al')));
    };
    fill(keysBox, 
      h('h2', {}, 'API anahtarları'),
      h('p', { class: 'hint' }, 'Anahtarlar bu cihazda şifreli tutulur, ekranda bir daha gösterilmez ve yalnızca kendi şirketinin adresine gönderilir.'),
      ...KEYS.map(row));
  }

  function paintAi() {
    const ai = s().ai;
    const info = PROVIDERS[ai.provider] || PROVIDERS.gemini;
    const modelList = h('datalist', { id: 'models' });
    const model = h('input', { type: 'text', value: ai.models[ai.provider] || '', placeholder: info.defaultModel || 'Model adı', list: 'models', maxLength: 120, onChange: (e) => { ai.models[ai.provider] = e.target.value.trim(); persist(); } });
    model.setAttribute('list', 'models');

    let custom = null;
    if (ai.provider === 'custom') {
      const url = h('input', { type: 'url', value: ai.customUrl, placeholder: 'http://127.0.0.1:11434/v1', maxLength: 500 });
      const key = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Sunucu anahtarı (gerekiyorsa)', maxLength: 500 });
      custom = [
        field('Sunucu adresi (OpenAI uyumlu)', url, 'Ollama: http://127.0.0.1:11434/v1 · Free Claude Code: http://127.0.0.1:8082/v1'),
        field('Anahtar', key),
        h('button', { type: 'button', onClick: () => run(async () => {
          const address = url.value.trim();
          const { approved } = await call('net.approve', { url: address });
          if (!approved) return;
          ai.customUrl = address;
          await persist();
          if (key.value.trim()) {
            await call('secret.set', { name: 'custom', value: key.value.trim(), url: address });
            key.value = '';
          }
          toast('Sunucu kaydedildi.');
          paintSecurity();
        }) }, 'Sunucuyu onayla ve kaydet'),
      ];
    }

    fill(aiBox, 
      h('h2', {}, 'Senaryoyu yazan yapay zekâ'),
      field('Sağlayıcı', select(Object.entries(PROVIDERS).map(([k, p]) => [k, p.label]), ai.provider, async (x) => { ai.provider = x; await persist(); paintAi(); })),
      custom || '',
      ai.provider === 'offline' ? h('p', { class: 'hint' }, 'Yapay zekâ olmadan otomatik üretim çalışmaz; Stüdyo boş taslak açar, sen doldurursun.') : [
        field('Model', model, 'Boş bırakırsan varsayılan kullanılır.'),
        modelList,
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', onClick: () => run(async () => {
            const models = await listModels(ai);
            clear(modelList).append(...models.map((m) => h('option', { value: m })));
            toast(`${models.length} model bulundu. Model kutusuna tıklayıp seçebilirsin.`);
          }) }, 'Modelleri getir'),
          h('button', { type: 'button', onClick: () => run(async () => {
            const text = await generate({ ai, system: 'Reply in Turkish.', prompt: 'Tek kelimeyle "hazır" yaz.', json: false, maxTokens: 2000 });
            toast(`Bağlantı çalışıyor (${modelFor(ai)}): ${text.slice(0, 60)}`);
          }) }, 'Bağlantıyı dene')),
      ]);
  }

  function paintFeeds() {
    const url = h('input', { type: 'url', placeholder: 'https://ornek.com/rss', maxLength: 500 });
    const name = h('input', { type: 'text', placeholder: 'Görünen ad', maxLength: 60 });
    fill(feedsBox, 
      h('h2', {}, 'Kaynaklar'),
      h('div', { class: 'row wrap' }, SOURCES.filter(([k]) => k !== 'rss').map(([k, label]) => toggle(label, s().sources[k], (x) => { s().sources[k] = x; persist(); }))),
      field('Ülke', select(Object.entries(COUNTRIES).map(([k, c]) => [k, c.name]), s().country, (x) => { s().country = x; persist(); })),
      h('h3', {}, 'Kendi haber ve forum akışların (RSS/Atom)'),
      s().customFeeds.map((f, i) => h('div', { class: 'row' },
        h('div', { class: 'row-main' }, h('b', {}, f.name || f.url), h('span', { class: 'meta' }, f.url)),
        h('button', { type: 'button', class: 'ghost small', onClick: () => { s().customFeeds.splice(i, 1); persist(); paintFeeds(); } }, 'Kaldır'))),
      h('form', { class: 'searchbar', onSubmit: (e) => {
        e.preventDefault();
        run(async () => {
          const address = url.value.trim();
          if (!address) return;
          if (s().customFeeds.length >= 20) throw new Error('En fazla 20 akış eklenebilir.');
          const { approved } = await call('net.approve', { url: address });
          if (!approved) return;
          s().customFeeds.push({ url: address, name: name.value.trim() });
          await persist();
          paintFeeds();
          paintSecurity();
        });
      } }, url, name, h('button', { type: 'submit' }, 'Akış ekle')));
  }

  const brand = h('section', { class: 'panel' },
    h('h2', {}, 'Marka'),
    h('div', { class: 'form-grid' },
      field('Kanal / marka adı', h('input', { type: 'text', value: s().brand.name, maxLength: 40, onChange: (e) => { s().brand.name = e.target.value.trim(); persist(); } })),
      group('Marka rengi', colorPicker(s().brand.color, (x) => { s().brand.color = x; persist(); }))),
    toggle('Marka adını videonun köşesine yaz', s().brand.watermark, (x) => { s().brand.watermark = x; persist(); }),
    h('p', { class: 'hint' }, 'Logo (filigran) yüklemek ve yerini ayarlamak için: Stüdyo → Görünüm ve ses → Filigran.'));

  async function paintSecurity() {
    const { hosts } = await call('net.approved');
    const oldPw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Mevcut parola', maxLength: 200 });
    const newPw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Yeni parola (en az 8)', maxLength: 200 });
    fill(securityBox, 
      h('h2', {}, 'Güvenlik'),
      field('Kullanılmayınca kilitle', select([['5', '5 dakika'], ['10', '10 dakika'], ['30', '30 dakika'], ['0', 'Kapalı']], String(s().security.autoLockMin), (x) => { s().security.autoLockMin = Number(x); persist(); }), 'Video üretilirken veya otomatik mod açıkken kilitlenmez.'),
      toggle(app.info.platform === 'android' ? 'Ekran görüntüsü alınmasını engelle' : 'Ekran görüntüsü ve ekran paylaşımından gizle', s().security.secureScreen, (x) => {
        s().security.secureScreen = x;
        persist();
        run(() => call('ui.secureScreen', { on: x }));
      }),
      h('form', { class: 'searchbar', onSubmit: (e) => {
        e.preventDefault();
        run(async () => {
          await call('vault.changePassword', { oldPassword: oldPw.value, newPassword: newPw.value });
          oldPw.value = '';
          newPw.value = '';
          toast('Parola değiştirildi.');
        });
      } }, oldPw, newPw, h('button', { type: 'submit' }, 'Parolayı değiştir')),
      h('h3', {}, 'İzin verdiğin ek adresler'),
      hosts.length ? hosts.map((origin) => h('div', { class: 'row' },
        h('div', { class: 'row-main' }, origin),
        h('button', { type: 'button', class: 'ghost small', onClick: () => run(async () => {
          await call('net.forget', { origin });
          await paintSecurity();
          await paintKeys();
        }) }, 'İzni kaldır'))) : h('p', { class: 'hint' }, 'Yok. Program yalnızca bilinen kaynak adreslerine bağlanır.'),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', onClick: () => app.lock() }, 'Şimdi kilitle'),
        h('button', { type: 'button', class: 'danger', onClick: () => run(async () => {
          const status = await call('vault.reset');
          if (!status.exists) app.lock();
        }) }, 'Tüm verileri sil')));
  }

  paintKeys().catch((e) => toast(e.message, 'error'));
  paintAi();
  paintFeeds();
  paintSecurity().catch((e) => toast(e.message, 'error'));

  return h('div', { class: 'view' },
    h('header', { class: 'view-head' }, h('h1', {}, 'Ayarlar')),
    keysBox, aiBox, feedsBox, brand, securityBox,
    h('p', { class: 'hint' }, `Trend Avcı ${app.info.version} · Videolar: ${app.info.outputDir}`),
    h('button', { type: 'button', class: 'ghost', onClick: () => run(() => call('file.reveal', { path: app.info.outputDir })) }, app.info.platform === 'android' ? 'Klasör bilgisi' : 'Video klasörünü aç'));
}
