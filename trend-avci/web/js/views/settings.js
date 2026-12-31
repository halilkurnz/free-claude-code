// Ayarlar: anahtarlar (yalnızca yazılır, geri okunmaz), sağlayıcı, kaynaklar, marka, güvenlik.
import { h, clear, field, select, toggle, toast, fill, colorPicker, group } from '../dom.js';
import { call, ANDROID } from '../native.js';
import { state, save } from '../store.js';
import { PROVIDERS, listModels, generate, modelFor } from '../ai/providers.js';
import { SOURCES, COUNTRIES } from '../sources/index.js';
import { forgetVoices } from '../media/cloud-voice.js';
import { VISUAL_SOURCES } from '../media/visuals.js';
import { AGENT_PRESETS, TASKS, agentId, secretName, agentsFor, agentText, agentVoice, agentImage } from '../ai/agents.js';
import { openLink } from './common.js';

let tab = 'general';
let openGroup = 'Senaryo yazma';

// Göreve göre: [başlık, anahtarsız çalışanlar, [[ad, etiket, adres, açıklama, ücretsiz mi]]]
const GROUPS = [
  ['Senaryo yazma', '', [
    ['gemini', 'Google Gemini', PROVIDERS.gemini.keyUrl, 'Buradan başla: tek anahtar senaryo, yapay zekâ sesi ve kendi sesinin kopyası için yeter.', 'Ücretsiz hak'],
    ['groq', 'Groq', PROVIDERS.groq.keyUrl, 'Hızlı senaryo ve sözcük sözcük altyazı zamanlaması.', 'Ücretsiz hak'],
    ['openrouter', 'OpenRouter', PROVIDERS.openrouter.keyUrl, 'Birçok ücretsiz model.', 'Ücretsiz hak'],
    ['anthropic', 'Anthropic (Claude)', PROVIDERS.anthropic.keyUrl, 'Claude aboneliğinden ayrıdır.', 'Ücretli'],
    ['openai', 'OpenAI', PROVIDERS.openai.keyUrl, 'Yalnız senaryo için.', 'Ücretli'],
  ]],
  ['Seslendirme', ANDROID ? 'Telefonun kendi sesleri' : 'Windows’un kendi sesleri', [
    ['elevenlabs', 'ElevenLabs', 'https://elevenlabs.io/app/developers/api-keys', 'Ayda 10.000 kredi; ücretsiz plan ticari kullanıma izin vermez.', 'Ücretsiz hak'],
    ['googletts', 'Google Cloud Text-to-Speech', 'https://console.cloud.google.com/apis/library/texttospeech.googleapis.com', 'Aylık hakkı geniştir; faturalandırmanın açık olmasını ister.', 'Ücretsiz hak'],
    ['azure', 'Microsoft Azure Speech', 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices', 'Ücretsiz planı ayda 500.000 karakter. Bölgeyi Stüdyo → Ses’te seç.', 'Ücretsiz hak'],
    ['cartesia', 'Cartesia', 'https://play.cartesia.ai/keys', 'Ayda 20.000 karakter; ticari kullanım ücretli plan ister.', 'Ücretsiz hak'],
  ]],
  ['Görsel ve video', VISUAL_SOURCES.filter((x) => !x[2]).map((x) => x[1]).join(', '), [
    ['pexels', 'Pexels', 'https://www.pexels.com/api/', 'Kaliteli fotoğraf ve video klip. Çok önerilir.', 'Ücretsiz'],
    ['pixabay', 'Pixabay', 'https://pixabay.com/api/docs/', 'Fotoğraf, çizim ve video klip.', 'Ücretsiz'],
    ['pollinations', 'Pollinations', 'https://enter.pollinations.ai/', 'Yapay zekâ resmi. Üyelik ücretsiz; kullanım küçük bir hakla sınırlı.', 'Ücretsiz hak'],
  ]],
  ['Müzik', 'Programın kendi müzikleri, Openverse ve Wikimedia Commons arşivi', []],
  ['Altyazı', 'Duraklamalara göre zamanlama. Groq anahtarı varsa sözcük sözcük zamanlama', []],
  ['Arama', 'Google Haberler, Google Trends, Vikipedi ve diğer açık kaynaklar', [
    ['youtube', 'YouTube Data API', 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube’da arama ve gündem için gerekli.', 'Ücretsiz'],
    ['speech', 'Google mikrofonu (Speech-to-Text)', 'https://console.cloud.google.com/apis/library/speech.googleapis.com', 'İsteğe bağlı. Ayda 60 dakikası ücretsiz; faturalandırma ister.', 'Ücretsiz hak'],
  ]],
];

export function settingsView(app) {
  const keysBox = h('section', { class: 'panel' });
  const aiBox = h('section', { class: 'panel' });
  const feedsBox = h('section', { class: 'panel' });
  const securityBox = h('section', { class: 'panel' });
  const folderBox = h('section', { class: 'panel' });
  const agentsBox = h('div', { class: 'stack' });
  const s = () => state.settings;
  const persist = () => save('settings');
  const run = (task) => Promise.resolve().then(task).catch((e) => toast(e.message, 'error', 9000));

  async function paintKeys() {
    const saved = await call('secret.list');
    const row = ([name, label, url, hint, price]) => {
      const input = h('input', { type: 'password', autocomplete: 'off', placeholder: saved[name] ? 'Kayıtlı (değiştirmek için yenisini yapıştır)' : 'Anahtarı yapıştır', maxLength: 500, 'aria-label': label });
      return h('div', { class: 'key-row' },
        h('div', { class: 'key-label' }, h('b', {}, label), h('span', { class: `tag ${price === 'Ücretli' ? 'paid' : ''}` }, price), saved[name] ? h('span', { class: 'ok' }, 'Kayıtlı ✓') : null, h('span', { class: 'hint' }, hint)),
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
      h('h2', {}, 'Servisler ve anahtarlar'),
      h('p', { class: 'hint' }, 'Program anahtarsız da çalışır; anahtar ekledikçe seçenekler artar. Anahtarlar bu cihazda şifreli tutulur, ekranda bir daha gösterilmez ve yalnız kendi şirketinin adresine gönderilir.'),
      GROUPS.map(([title, free, keys]) => h('details', { class: 'service', name: 'service', open: title === openGroup, onToggle: (e) => { if (e.target.open) openGroup = title; } },
        h('summary', {}, title, h('span', { class: 'meta' }, keys.length ? ` · ${keys.filter(([k]) => saved[k]).length}/${keys.length} anahtar kayıtlı` : ' · anahtar gerekmez')),
        free ? h('p', { class: 'free-line' }, h('span', { class: 'tag good' }, 'Anahtarsız, hazır'), ` ${free}`) : null,
        keys.map(row))));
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
      field('Sağlayıcı', select([...Object.entries(PROVIDERS).map(([k, p]) => [k, p.label]), ...agentsFor('text').map((x) => [`agent:${x.id}`, `Ajan: ${x.name}`])], ai.provider, async (x) => { ai.provider = x; await persist(); paintAi(); })),
      custom || '',
      ai.provider.startsWith('agent:') ? h('p', { class: 'hint' }, 'Bu ajanı Ajanlar sekmesinden düzenleyebilir ve deneyebilirsin.') : ai.provider === 'offline' ? h('p', { class: 'hint' }, 'Yapay zekâ olmadan otomatik üretim çalışmaz; Stüdyo boş taslak açar, sen doldurursun.') : [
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
    const oldPw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Mevcut parola', maxLength: 200, 'aria-label': 'Mevcut parola' });
    const newPw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Yeni parola (en az 8)', maxLength: 200, 'aria-label': 'Yeni parola' });
    const status = await call('vault.status');
    const changed = async (message) => { toast(message); app.passwordless = Boolean((await call('vault.status')).passwordless); app.refreshShell(); };
    fill(securityBox,
      h('h2', {}, 'Güvenlik'),
      status.passwordless ? [
        h('p', { class: 'hint' }, ANDROID ? 'Açılışta parola sorulmuyor. Verilerin yine şifreli; yalnız bu telefonda açılır. Telefonunu başkası da kullanıyorsa parola belirle.' : 'Açılışta parola sorulmuyor. Verilerin yine şifreli; yalnız bu Windows hesabında açılır. Bilgisayarı başkası da aynı hesapla kullanıyorsa parola belirle.'),
        h('details', {}, h('summary', {}, 'Açılışa parola koy'), h('form', { class: 'searchbar', onSubmit: (e) => {
          e.preventDefault();
          run(async () => { await call('vault.setPassword', { password: newPw.value }); await changed('Parola belirlendi. Program artık açılışta sorar.'); });
        } }, newPw, h('button', { type: 'submit' }, 'Parolayı belirle'))),
      ] : [
        field('Kullanılmayınca kilitle', select([['5', '5 dakika'], ['10', '10 dakika'], ['30', '30 dakika'], ['0', 'Kapalı']], String(s().security.autoLockMin), (x) => { s().security.autoLockMin = Number(x); persist(); }), 'Video üretilirken veya otomatik mod açıkken kilitlenmez.'),
        h('form', { class: 'searchbar', onSubmit: (e) => {
          e.preventDefault();
          run(async () => {
            await call('vault.changePassword', { oldPassword: oldPw.value, newPassword: newPw.value });
            oldPw.value = '';
            newPw.value = '';
            toast('Parola değiştirildi.');
          });
        } }, oldPw, newPw, h('button', { type: 'submit' }, 'Parolayı değiştir')),
        status.canSkipPassword ? h('button', { type: 'button', onClick: () => run(async () => {
          if (!oldPw.value) return void oldPw.focus();
          await call('vault.removePassword', { password: oldPw.value });
          await changed('Açılışta artık parola sorulmayacak.');
        }) }, 'Açılışta parola sorma (mevcut parolanı yazıp bas)') : null,
      ],
      toggle(app.info.platform === 'android' ? 'Ekran görüntüsü alınmasını engelle' : 'Ekran görüntüsü ve ekran paylaşımından gizle', s().security.secureScreen, (x) => {
        s().security.secureScreen = x;
        persist();
        run(() => call('ui.secureScreen', { on: x }));
      }),
      h('h3', {}, 'İzin verdiğin ek adresler'),
      hosts.length ? hosts.map((origin) => h('div', { class: 'row' },
        h('div', { class: 'row-main' }, origin),
        h('button', { type: 'button', class: 'ghost small', onClick: () => run(async () => {
          await call('net.forget', { origin });
          await paintSecurity();
          await paintKeys();
        }) }, 'İzni kaldır'))) : h('p', { class: 'hint' }, 'Yok. Program yalnızca bilinen kaynak adreslerine bağlanır.'),
      h('div', { class: 'row wrap' },
        status.passwordless ? null : h('button', { type: 'button', onClick: () => app.lock() }, 'Şimdi kilitle'),
        h('button', { type: 'button', class: 'danger', onClick: () => run(async () => {
          const next = await call('vault.reset');
          if (!next.exists) app.lock();
        }) }, 'Tüm verileri sil')));
  }

  async function paintFolder() {
    const android = app.info.platform === 'android';
    const now = android ? { dir: app.info.outputDir, isDefault: true } : await call('output.get');
    app.info.outputDir = now.dir;
    const change = (name) => () => run(async () => { await call(name); await paintFolder(); });
    fill(folderBox, h('h2', {}, 'Kayıt klasörü'),
      h('p', { class: 'path' }, now.dir),
      h('p', { class: 'hint' }, `Her video burada kendi klasörüyle oluşur: video, altyazılar ve paylaşım metni bir arada.${ANDROID ? ' Telefonun “Dosyalar” uygulamasından da görebilirsin.' : ' Klasörü değiştirince eski videoların yerinde kalır.'}`),
      h('div', { class: 'row wrap' },
        android ? null : h('button', { type: 'button', class: 'primary', onClick: change('output.choose') }, 'Başka klasör seç'),
        h('button', { type: 'button', onClick: () => run(() => call('file.reveal', { path: now.dir })) }, 'Klasörü aç'),
        now.isDefault ? null : h('button', { type: 'button', class: 'ghost', onClick: change('output.reset') }, 'Varsayılana dön')));
  }

  // --- Ajanlar: dışarıdan eklenen yapay zekâ servisleri ve bilgisayardaki programlar ---
  function paintAgents(edit = null) {
    const list = s().agents;
    const taskName = (t) => TASKS.find(([k]) => k === t)?.[1] || t;
    const editor = h('section', { class: 'panel' });
    const inUse = (a) => [s().ai.provider, s().video.voiceEngine, s().video.visuals].map(agentId).includes(a.id);

    const test = (a) => run(async () => {
      toast(`${a.name} deneniyor…`);
      const choice = `agent:${a.id}`;
      if (a.task === 'text') toast(`Çalışıyor: ${(await agentText(undefined, choice, { system: 'Reply in Turkish.', prompt: 'Tek kelimeyle "hazır" yaz.', maxTokens: 200 })).slice(0, 80)}`);
      else if (a.task === 'voice') toast(`Çalışıyor: ${Math.round((await agentVoice(undefined, choice, 'Merhaba, bu bir deneme.')).length / 1024)} KB ses geldi.`);
      else toast(`Çalışıyor: ${Math.round((await agentImage(undefined, choice, 'a blue sky with clouds', [512, 512])).size / 1024)} KB resim geldi.`);
    });
    const use = (a) => run(async () => {
      if (a.task === 'text') s().ai.provider = `agent:${a.id}`;
      else if (a.task === 'voice') s().video.voiceEngine = `agent:${a.id}`;
      else s().video.visuals = `agent:${a.id}`;
      await persist();
      paintAi();
      paintAgents();
      toast(`${a.name} artık kullanılıyor.`);
    });
    const removeAgent = (a) => run(async () => {
      if (!(await call('ui.confirm', { message: `${a.name} silinsin mi?` })).ok) return;
      await call('secret.delete', { name: secretName(a.id) }).catch(() => {});
      s().agents = list.filter((x) => x.id !== a.id);
      const me = `agent:${a.id}`;
      if (s().ai.provider === me) s().ai.provider = 'offline';
      if (s().video.voiceEngine === me) s().video.voiceEngine = 'native';
      if (s().video.visuals === me) s().video.visuals = 'auto';
      await persist();
      paintAi();
      paintAgents();
    });

    function openEditor(a) {
      const name = h('input', { type: 'text', value: a.name || '', maxLength: 40 });
      let { task } = a;
      const url = h('input', { type: 'url', value: a.url || '', maxLength: 300, placeholder: 'https://…/v1' });
      const model = h('input', { type: 'text', value: a.model || '', maxLength: 120 });
      const voice = h('input', { type: 'text', value: a.voice || '', maxLength: 80, placeholder: 'alloy' });
      const key = h('input', { type: 'password', autocomplete: 'off', maxLength: 500, placeholder: a.id ? 'Değişmeyecekse boş bırak' : 'Gerekmiyorsa boş bırak' });
      const voiceField = h('div', { hidden: task !== 'voice' }, field('Ses adı', voice));
      fill(editor, h('h2', {}, a.id ? `${a.name}: düzenle` : 'Yeni ajan'), a.help ? h('p', { class: 'hint' }, a.help) : null,
        h('form', { class: 'stack', onSubmit: (e) => {
          e.preventDefault();
          run(async () => {
            const address = url.value.trim().replace(/\/+$/, '');
            if (!name.value.trim()) throw new Error('Ajana bir ad ver.');
            if (task !== 'image' && !model.value.trim()) throw new Error('Model adını yaz.');
            if (!a.id && list.length >= 20) throw new Error('En fazla 20 ajan eklenebilir.');
            const { approved } = await call('net.approve', { url: address });
            if (!approved) return;
            const id = a.id || Math.random().toString(36).slice(2, 10).padEnd(8, '0');
            // Adres değiştiyse eski anahtar yeni adrese gönderilmez.
            if (a.id && new URL(a.url).origin !== new URL(address).origin) await call('secret.delete', { name: secretName(id) }).catch(() => {});
            if (key.value.trim()) await call('secret.set', { name: secretName(id), value: key.value.trim(), url: address });
            const next = { id, name: name.value.trim(), task, url: address, model: model.value.trim(), voice: voice.value.trim() };
            s().agents = a.id ? list.map((x) => (x.id === id ? next : x)) : [...list, next];
            await persist();
            toast('Ajan kaydedildi. “Dene” ile çalıştığını görebilirsin.');
            paintAgents();
            await paintSecurity();
          });
        } },
        h('div', { class: 'form-grid' }, field('Ad', name),
          field('Görevi', select(TASKS, task, (x) => { task = x; voiceField.hidden = x !== 'voice'; })),
          field('Adres', url, 'OpenAI uyumlu adres; genellikle /v1 ile biter.'), field('Model', model), voiceField, field('Anahtar', key)),
        h('div', { class: 'row wrap' }, h('button', { type: 'submit', class: 'primary' }, 'Adresi onayla ve kaydet'), h('button', { type: 'button', class: 'ghost', onClick: () => paintAgents() }, 'Vazgeç'))));
    }

    fill(agentsBox,
      h('section', { class: 'panel' }, h('h2', {}, 'Kendiliğinden açık olanlar'),
        h('p', { class: 'hint' }, 'Bunlar ücretsiz ve anahtarsızdır; bir şey yapmana gerek yok.'),
        h('div', { class: 'choices small' }, [[ANDROID ? 'Telefonun sesleri' : 'Windows sesleri', 'Seslendirir'], ['Openverse', 'Görsel ve müzik bulur'], ['Wikimedia Commons', 'Görsel, video ve müzik bulur'], ['NASA', 'Uzay görseli ve videosu bulur'], ['Art Institute of Chicago', 'Sanat eseri bulur'], ['Trend Avcı müzik', 'Fon müziği çalar']]
          .map(([n, t]) => h('div', { class: 'choice' }, h('b', {}, n), h('span', {}, t))))),
      h('section', { class: 'panel' }, h('h2', {}, 'Eklediğin ajanlar'),
        list.length ? list.map((a) => h('div', { class: 'item-row rows' },
          h('div', { class: 'row-main' }, h('b', {}, a.name), h('span', { class: 'meta' }, `${taskName(a.task)} · ${a.model || 'varsayılan model'} · ${a.url}`)),
          h('div', { class: 'actions' },
            inUse(a) ? h('span', { class: 'ok' }, 'Kullanılıyor ✓') : h('button', { type: 'button', class: 'primary small', onClick: () => use(a) }, 'Kullan'),
            h('button', { type: 'button', class: 'small', onClick: () => test(a) }, 'Dene'),
            h('button', { type: 'button', class: 'ghost small', onClick: () => paintAgents(a) }, 'Düzenle'),
            h('button', { type: 'button', class: 'ghost small danger', onClick: () => removeAgent(a) }, 'Sil')))) : h('p', { class: 'hint' }, 'Henüz ajan eklemedin. Aşağıdan birini seç.'),
        h('h3', {}, 'Ajan ekle'),
        h('div', { class: 'choices' }, AGENT_PRESETS.map((p) => h('button', { type: 'button', class: 'choice', onClick: () => paintAgents(p) }, h('b', {}, p.name), h('span', {}, p.help))))),
      edit ? editor : null);
    if (edit) { openEditor(edit); editor.scrollIntoView({ block: 'nearest' }); }
  }

  paintKeys().catch((e) => toast(e.message, 'error'));
  paintAi();
  paintFeeds();
  paintAgents();
  paintFolder().catch((e) => toast(e.message, 'error'));
  paintSecurity().catch((e) => toast(e.message, 'error'));

  const pages = {
    general: ['Genel', [folderBox, securityBox]], services: ['Servisler', [aiBox, keysBox]], agents: ['Ajanlar', [agentsBox]], sources: ['Kaynaklar', [feedsBox]], brand: ['Marka', [brand]],
  };
  const body = h('div', { class: 'stack' });
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, Object.entries(pages).map(([key, [label]]) => h('button', { type: 'button', role: 'tab', dataset: { tab: key }, onClick: () => show(key) }, label)));
  function show(key) {
    tab = key;
    for (const b of tabs.children) { b.classList.toggle('on', b.dataset.tab === key); b.setAttribute('aria-selected', String(b.dataset.tab === key)); }
    fill(body, pages[key][1]);
  }
  show(tab);
  return h('div', { class: 'view' }, h('header', { class: 'view-head' }, h('h1', {}, 'Ayarlar'), h('span', { class: 'meta' }, `Trend Avcı ${app.info.version}`)), tabs, body);
}
