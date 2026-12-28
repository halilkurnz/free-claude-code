// Stüdyo → Müzik: programın çaldığı tarzlar, telifsiz müzik arama, sık kullanılanlar ve kendi dosyan.
import { h, fill, field, select, toast, clock } from '../dom.js';
import { state, save } from '../store.js';
import { bytesToBase64, base64ToBytes } from '../net.js';
import { MUSIC_STYLES, previewMusic, trackRender, RATE } from '../media/audio.js';
import { MOODS, searchMusic, trackBytes, isFavorite } from '../media/music.js';
import { resample } from '../media/pcm.js';
import { VOICE_RATE } from '../media/voice.js';
import { playButton } from './play-button.js';
import { openLink } from './common.js';

const MAX_OWN = 5 * 1024 * 1024;
const memory = { q: '', list: null, page: 1, busy: false };

const listenTo = (make) => async () => resample(await make(), RATE, VOICE_RATE);

export function musicTab({ range, onChange }) {
  const v = () => state.settings.video;
  const root = h('div', { class: 'stack' });
  const results = h('div', { class: 'item-list' });
  const favorites = () => state.settings.musicFavorites;
  const use = async (changes) => { Object.assign(v(), changes); await save('settings'); onChange(); paint(); };

  const source = () => (['track', 'favorites'].includes(v().music) ? 'library' : v().music === 'own' ? 'own' : v().music === 'none' ? 'none' : 'style');
  let open = source();

  const trackRow = (t) => {
    const chosen = v().music === 'track' && v().musicTrack?.id === t.id;
    return h('div', { class: `item-row rows ${chosen ? 'chosen' : ''}` },
      playButton({ label: 'Dinle', load: listenTo(async () => previewMusic('track', await trackRender(await trackBytes(t)), 25)) }),
      h('div', { class: 'row-main' }, h('b', {}, t.title), h('span', { class: 'meta' }, [t.creator, t.seconds ? clock(t.seconds) : '', t.license, t.provider].filter(Boolean).join(' · '))),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: chosen ? 'small' : 'primary small', disabled: chosen, onClick: () => use({ music: 'track', musicTrack: t }) }, chosen ? 'Seçili ✓' : 'Kullan'),
        h('button', { type: 'button', class: 'small ghost', 'aria-label': isFavorite(t) ? 'Sık kullanılandan çıkar' : 'Sık kullanılanlara ekle', onClick: async () => {
          state.settings.musicFavorites = isFavorite(t) ? favorites().filter((x) => x.id !== t.id) : [t, ...favorites()].slice(0, 50);
          await save('settings');
          paint();
        } }, isFavorite(t) ? '★' : '☆'),
        t.page ? h('button', { type: 'button', class: 'small ghost', onClick: () => openLink(t.page) }, 'Kaynağı') : null));
  };

  async function search(q, page = 1) {
    if (!q.trim() || memory.busy) return;
    Object.assign(memory, { q, page, busy: true });
    if (page === 1) memory.list = null;
    paintResults();
    try {
      const found = await searchMusic(q.trim(), page);
      const seen = new Set((memory.list || []).map((t) => t.id));
      memory.list = [...(memory.list || []), ...found.filter((t) => !seen.has(t.id))];
    } catch (err) {
      memory.list ||= [];
      toast(err.message, 'error', 9000);
    } finally {
      memory.busy = false;
      paintResults();
    }
  }

  function paintResults() {
    fill(results,
      memory.list?.map(trackRow),
      memory.busy ? h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Müzik aranıyor…') : null,
      !memory.busy && memory.list && !memory.list.length ? h('p', { class: 'hint' }, 'Bu aramada uygun lisanslı müzik bulunamadı. İngilizce bir sözcük dene.') : null,
      !memory.busy && memory.list?.length ? h('button', { type: 'button', class: 'more', onClick: () => search(memory.q, memory.page + 1) }, 'Daha fazla müzik') : null);
  }

  const pages = {
    none: () => h('p', { class: 'hint' }, 'Videoda yalnız konuşma duyulur.'),
    style: () => h('div', { class: 'choices small' }, MUSIC_STYLES.map(([id, name]) => h('div', { class: `choice ${v().music === id ? 'on' : ''}` }, h('b', {}, name),
      h('div', { class: 'row' }, playButton({ label: 'Dinle', load: listenTo(() => previewMusic(id)) }),
        h('button', { type: 'button', class: 'small', disabled: v().music === id, onClick: () => use({ music: id }) }, v().music === id ? 'Seçili ✓' : 'Kullan'))))),
    library: () => {
      const input = h('input', { type: 'search', value: memory.q, maxLength: 100, placeholder: 'Müzik ara (İngilizce daha çok sonuç verir)', 'aria-label': 'Müzik ara' });
      paintResults();
      return [
        h('form', { class: 'searchbar', onSubmit: (e) => { e.preventDefault(); search(input.value); } }, input, h('button', { type: 'submit', class: 'primary' }, 'Ara')),
        h('div', { class: 'chips' }, MOODS.map(([q, name]) => h('button', { type: 'button', class: 'chip', onClick: () => { input.value = q; search(q); } }, name))),
        v().music === 'track' && v().musicTrack ? [h('h3', {}, 'Seçili müzik'), trackRow(v().musicTrack)] : null,
        favorites().length ? h('details', { open: !memory.list }, h('summary', {}, `Sık kullandıklarım (${favorites().length})`),
          h('button', { type: 'button', class: 'small', disabled: v().music === 'favorites', onClick: () => use({ music: 'favorites' }) }, v().music === 'favorites' ? 'Her videoda bunlardan biri çalınıyor ✓' : 'Her videoda bunlardan rastgele birini kullan'),
          h('div', { class: 'item-list' }, favorites().map(trackRow))) : null,
        results,
        h('p', { class: 'hint' }, 'Yalnız CC0, kamu malı ve CC BY lisanslı müzikler gelir; ticari videoda da kullanılabilir. CC BY olanda sanatçının adını açıklamaya yazman gerekir: hazır satır, videonun yanındaki metin dosyasında olur. Yine de paylaşmadan önce “Kaynağı” düğmesinden lisansa bak.'),
      ];
    },
    own: () => [
      field('Müzik dosyası seç', h('input', { type: 'file', accept: 'audio/*', onChange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          if (file.size > MAX_OWN) throw new Error('Dosya 5 MB’tan küçük olmalı.');
          const bytes = new Uint8Array(await file.arrayBuffer());
          await trackRender(bytes);
          state.music = { name: file.name.slice(0, 100), data: bytesToBase64(bytes) };
          await save('music');
          await use({ music: 'own' });
        } catch (err) {
          toast(err.message, 'error');
        }
      } }), 'Yalnız kullanma hakkın olan müziği ekle. En çok 5 MB.'),
      state.music?.data ? h('div', { class: 'item-row rows chosen' },
        playButton({ label: 'Dinle', load: listenTo(async () => previewMusic('own', await trackRender(base64ToBytes(state.music.data)), 25)) }),
        h('div', { class: 'row-main' }, h('b', {}, state.music.name)),
        v().music === 'own' ? h('span', { class: 'ok' }, 'Seçili ✓') : h('button', { type: 'button', class: 'primary small', onClick: () => use({ music: 'own' }) }, 'Kullan'),
        h('button', { type: 'button', class: 'ghost small', onClick: async () => { state.music = { name: '', data: '' }; await save('music'); await use({ music: 'calm' }); } }, 'Sil')) : null,
    ],
  };

  function paint() {
    fill(root,
      h('div', { class: 'form-grid' },
        field('Müzik nereden gelsin?', select([['style', 'Programın çaldığı müzik'], ['library', 'Telifsiz müzik arşivi'], ['own', 'Kendi dosyam'], ['none', 'Müzik yok']], open, (x) => {
          open = x;
          if (x === 'none') return use({ music: 'none' });
          if (x === 'style' && source() !== 'style') return use({ music: 'calm' });
          return paint();
        })),
        v().music === 'none' ? null : field('Müzik düzeyi', range(v, 'musicVolume', 0, 60, 5, (x) => `%${x}`), 'Konuşma sırasında kendiliğinden kısılır.')),
      pages[open]());
  }
  paint();
  return root;
}
