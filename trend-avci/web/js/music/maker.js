// Müzik üretimi video sırasından bağımsız yürür: kendi ilerlemesi ve kendi iptali vardır.
import { call } from '../native.js';
import { state, save } from '../store.js';
import { wavStereo } from '../media/pcm.js';
import { saveBlob, saveText, baseName } from '../media/produce.js';
import { compose, keyName, STYLES, SECTION_NAMES } from './compose.js';
import { renderScore } from './synth.js';
import { aceGenerate, lyriaGenerate, toPcm } from './engines.js';
import { clock } from '../dom.js';

export const ENGINE_NAMES = { local: 'Programın bestecisi', ace: 'ACE-Step 1.5', lyria: 'Google Lyria 3.5' };
const listeners = new Set();
let controller = null;

export const maker = {
  busy: false,
  paid: false, // ücretli istek başladıysa iptal edilemez
  step: '',
  progress: 0, // null: süresi bilinmiyor
  result: null, // { title, engine, blob, url, seconds, ... , saved }

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  notify() {
    for (const fn of listeners) fn();
  },
  cancel() {
    controller?.abort(new DOMException('İptal edildi', 'AbortError'));
  },
  clear() {
    if (maker.result) URL.revokeObjectURL(maker.result.url);
    maker.result = null;
  },
  halt() {
    maker.cancel();
    maker.clear();
  },

  async make(order) {
    if (maker.busy) throw new Error('Şu anda bir müzik üretiliyor. Bitmesini bekle ya da iptal et.');
    const mine = new AbortController();
    controller = mine;
    Object.assign(maker, { busy: true, step: 'Hazırlanıyor', progress: 0, paid: order.engine === 'lyria' });
    maker.notify();
    const onProgress = (step, progress) => { Object.assign(maker, { step, progress }); maker.notify(); };
    const { signal } = mine;
    try {
      let sound;
      let extra;
      if (order.engine === 'local') {
        const score = compose(order);
        const { recipe } = score;
        sound = await renderScore(score, { signal, onProgress: (p) => onProgress('Çalgılar çalınıyor', p) });
        extra = { bpm: recipe.bpm, key: recipe.key, scale: recipe.scale, seed: recipe.seed, sections: score.sections, lyrics: '' };
      } else {
        onProgress('Yapay zekâ besteliyor', null);
        const work = order.engine === 'ace' ? aceGenerate(order, { signal, onProgress }) : lyriaGenerate(order);
        const answer = await work;
        // Ücretli istek geri alınamaz: iptal edilse bile gelen şarkı atılmaz.
        if (order.engine === 'ace') signal.throwIfAborted();
        sound = await toPcm(answer.bytes);
        extra = { bpm: order.bpm || 0, key: order.key, scale: order.scale, lyrics: answer.lyrics };
      }
      if (!state.songs) throw signal.reason || new DOMException('Kilitlendi', 'AbortError');
      maker.clear();
      const blob = new Blob(wavStereo(sound.pcm, sound.rate), { type: 'audio/wav' });
      maker.result = {
        title: order.title || `${STYLES[order.style].name} ${order.vocal ? 'şarkı' : 'müzik'}`, engine: order.engine, style: order.style, vocal: order.vocal, description: order.description || '',
        order: { ...order, reference: undefined }, blob, url: URL.createObjectURL(blob), seconds: sound.seconds, saved: null, ...extra,
      };
      // Yapay zekânın ürettiği tekrar üretilemez, bu yüzden hemen kaydedilir.
      if (order.engine !== 'local') {
        onProgress('Kaydediliyor', null);
        await maker.save();
      }
      return maker.result;
    } finally {
      Object.assign(maker, { busy: false, step: '', progress: 0 });
      if (controller === mine) controller = null;
      maker.notify();
    }
  },

  async save() {
    const r = maker.result;
    if (!r || r.saved || r.saving) return r?.saved;
    r.saving = true;
    let folder = null;
    try {
      const name = baseName(r.title);
      folder = await call('file.folder', { name: `${name} (müzik)` });
      const audio = await saveBlob(`${name}.wav`, r.blob, folder.id);
      await saveText(`${name}.txt`, infoText(r), folder.id);
      r.saved = {
        id: crypto.randomUUID(), at: Date.now(), title: r.title, engine: r.engine, style: r.style, vocal: Boolean(r.vocal), bpm: r.bpm, key: r.key ?? null, scale: r.scale || '',
        seed: r.seed ?? null, seconds: r.seconds, size: r.blob.size, path: audio.path, folder: folder.path, lyrics: r.lyrics || '', order: r.order,
      };
      state.songs.list.unshift(r.saved);
      state.songs.list.length = Math.min(state.songs.list.length, 500);
      await save('songs');
      return r.saved;
    } catch (err) {
      if (folder && !r.saved) await call('file.dropFolder', { id: folder.id }).catch(() => {});
      throw err;
    } finally {
      r.saving = false;
      maker.notify();
    }
  },
};

export function infoText(r) {
  const rights = {
    local: 'Bu müzik Trend Avcı tarafından sıfırdan bestelendi; hazır kayıt ya da başkasının ezgisi kullanılmadı.',
    ace: 'Bu müzik açık kaynaklı ACE-Step 1.5 (MIT lisansı) yapay zekâsıyla üretildi. Paylaşırken yapay zekâ kullanıldığını belirtmen önerilir.',
    lyria: 'Bu müzik Google Lyria 3.5 yapay zekâsıyla üretildi ve duyulmayan SynthID işareti taşır. Google’ın kullanım koşulları geçerlidir.',
  };
  return [
    r.title, '',
    `Tür: ${r.vocal ? 'Sözlü şarkı' : 'Enstrümantal'} · ${STYLES[r.style].name}`, `Süre: ${clock(r.seconds)}`,
    r.bpm ? `Tempo: ${r.bpm} vuruş/dakika` : '', Number.isInteger(r.key) ? `Ton: ${keyName(r.key, r.scale || 'minor')}` : '',
    `Besteleyen: ${ENGINE_NAMES[r.engine]}`, r.seed !== undefined ? `Beste numarası: ${r.seed}` : '', r.description ? `Tarif: ${r.description}` : '',
    ...(r.sections?.length ? ['', 'Bölümler:', ...r.sections.map((s) => `${clock(s.start)} ${SECTION_NAMES[s.kind]}`)] : []),
    ...(r.lyrics ? ['', 'Sözler:', r.lyrics] : []), '', rights[r.engine],
  ].filter((x, i, all) => x !== '' || all[i - 1] !== '').join('\r\n');
}
