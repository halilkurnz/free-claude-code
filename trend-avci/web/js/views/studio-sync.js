// Stüdyo 4. adım: videoyu üretmeden önce ses ile altyazıyı dinleyerek eşleme.
import { h, fill, toast, field, clock } from '../dom.js';
import { state, save } from '../store.js';
import { jobs } from '../jobs.js';
import { languageInfo } from '../ai/script.js';
import { prepareNarration, translateNarration, isFresh, reshape, buildLines, lineText, subLanguages } from '../media/produce.js';
import { alignWords, tokenize } from '../media/align.js';
import { playParts, stopPlayback } from '../media/play.js';

const MIN_LINE = 0.1;
const SCENES_PER_PAGE = 8;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// Satırı yeni başlangıç ve bitişe taşır; içindeki sözcükler aynı oranda yayılır.
export function fitLine(line, start, end) {
  const oldStart = line.words[0].start;
  const span = Math.max(0.01, line.words[line.words.length - 1].end - oldStart);
  const scale = (end - start) / span;
  line.words = line.words.map((w) => ({ text: w.text, start: start + (w.start - oldStart) * scale, end: start + (w.end - oldStart) * scale }));
  line.start = start;
  line.end = end;
  return line;
}

// Bir sahnedeki satır sınırını değiştirir; komşu satırlar üst üste binmez.
export function setEdge(lines, k, edge, value, seconds) {
  const line = lines[k];
  if (!Number.isFinite(value)) return line;
  if (edge === 'start') {
    const prev = lines[k - 1];
    const next = lines[k + 1];
    const min = prev ? prev.start + MIN_LINE : 0;
    const max = next ? next.start - MIN_LINE : seconds - MIN_LINE;
    const start = clamp(value, min, Math.max(min, max));
    if (prev && prev.end > start) fitLine(prev, prev.start, start);
    const end = Math.max(line.end, start + MIN_LINE);
    return fitLine(line, start, next ? Math.min(end, next.start) : end);
  }
  const next = lines[k + 1];
  const max = next ? next.end - MIN_LINE : seconds + 0.5;
  const end = clamp(value, line.start + MIN_LINE, Math.max(line.start + MIN_LINE, max));
  if (next && next.start < end) fitLine(next, end, next.end);
  return fitLine(line, line.start, end);
}

export function setText(line, text, locale) {
  const tokens = tokenize(text, locale);
  if (!tokens.length) return line;
  if (tokens.length === line.words.length) line.words = line.words.map((w, i) => ({ ...w, text: tokens[i] }));
  else line.words = alignWords(text, [{ start: line.start, end: line.end }], line.end, locale);
  return line;
}

export function shiftScene(lines, delta, seconds) {
  const first = lines[0]?.start ?? 0;
  const last = lines[lines.length - 1]?.start ?? 0;
  const d = clamp(delta, -first, Math.max(0, seconds - MIN_LINE - last));
  for (const line of lines) fitLine(line, line.start + d, line.end + d);
  return lines;
}

export function syncPanel({ studio }) {
  const panel = h('section', { class: 'panel' });
  const body = h('div', { class: 'stack' });
  const stale = h('div', { class: 'notice warn', hidden: true }, 'Metin veya ses ayarı değişti. “Sesi yeniden hazırla” düğmesine bas; yoksa video üretilirken otomatik hazırlanır ve elle yaptığın düzeltmeler kaybolur.');
  const live = h('div', { class: 'live-caption', 'aria-live': 'off' });
  const settings = () => state.settings;
  const v = () => settings().video;
  let page = 0;
  let raf = 0;
  let busy = false;

  const fresh = () => studio.prepared && studio.script && isFresh(studio.prepared, studio.script, settings(), studio.recordings);

  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    stopPlayback();
    fill(live);
  };

  async function prepare() {
    if (!studio.script) return toast('Önce senaryo yaz veya boş taslak aç.', 'error');
    if (studio.script.scenes.some((s) => !s.narration.trim())) return toast('Boş sahne var: metin yaz veya sahneyi sil.', 'error');
    if (busy) return undefined;
    busy = true;
    stop();
    const current = studio;
    const script = structuredClone(studio.script);
    const snapshot = structuredClone(state.settings);
    try {
      current.prepared = await jobs.run('Ses hazırlanıyor', (ctx) => prepareNarration({ script, settings: snapshot, recordings: current.recordings, ...ctx }));
      page = 0;
      toast('Ses hazır. Dinleyip satırları kontrol edebilirsin.');
    } catch (err) {
      toast(err.name === 'AbortError' ? 'İptal edildi.' : err.message, err.name === 'AbortError' ? 'info' : 'error', 12000);
    } finally {
      busy = false;
      paint();
    }
    return undefined;
  }

  // Sahnelerin dinlemedeki başlangıçları (videoda aralara kısa boşluk eklenir).
  const starts = () => {
    let t = 0;
    return studio.prepared.voice.map((part) => {
      const at = t;
      t += part.seconds + 0.3;
      return at;
    });
  };

  function play(fromScene, toScene, fromTime = 0, toTime = Infinity) {
    stop();
    const { voice, lines } = studio.prepared;
    const at = starts();
    const parts = voice.slice(fromScene, toScene + 1).map((part, k) => ({ samples: part.samples, rate: part.rate, at: at[fromScene + k] }));
    if (!parts.some((p) => p.samples)) return toast('Sessiz seçenekte dinlenecek ses yok; satır sürelerini yine de değiştirebilirsin.');
    const handle = playParts(parts, {
      from: at[fromScene] + fromTime,
      to: Number.isFinite(toTime) ? at[fromScene] + toTime : Infinity,
      onEnd: () => { cancelAnimationFrame(raf); fill(live); },
    });
    let shown = null;
    const tick = () => {
      if (!live.isConnected) return stop();
      const t = handle.time() - (Number(v().captionOffset) || 0);
      let i = at.length - 1;
      while (i > 0 && at[i] > t) i -= 1;
      const local = t - at[i];
      const line = [...lines[i]].reverse().find((l) => local >= l.start - 0.05) || null;
      if (line !== shown) {
        shown = line;
        fill(live, line ? line.words.map((w) => h('span', {}, `${w.text} `)) : null);
      }
      line?.words.forEach((w, k) => live.children[k]?.classList.toggle('on', local >= w.start && local < w.end));
      raf = requestAnimationFrame(tick);
      return undefined;
    };
    raf = requestAnimationFrame(tick);
    return undefined;
  }

  const changed = (i) => {
    studio.prepared.edited = true;
    if (i !== undefined) for (const list of Object.values(studio.prepared.subs)) list[i] = null;
  };

  function sceneRows(i) {
    const { prepared } = studio;
    const lines = prepared.lines[i];
    const { seconds } = prepared.voice[i];
    const box = h('div', { class: 'scene' });
    const second = v().subLanguage && v().subMode !== 'main' ? v().subLanguage : subLanguages(v())[0];

    const number = (value, label, apply) => h('input', {
      type: 'number', step: '0.05', min: '0', value: value.toFixed(2), class: 'time', 'aria-label': label,
      onChange: (e) => { apply(Number(e.target.value)); changed(); draw(); },
    });

    function draw() {
      const translated = second ? prepared.subs[second]?.[i] : null;
      fill(box,
        h('div', { class: 'scene-head' },
          h('b', {}, `Sahne ${i + 1} · ${seconds.toFixed(1)} sn`),
          h('div', { class: 'row wrap' },
            h('button', { type: 'button', class: 'small', onClick: () => play(i, i) }, '▶ Dinle'),
            h('button', { type: 'button', class: 'small', title: 'Bu sahnenin altyazısını 0,1 saniye erkene al', onClick: () => { shiftScene(lines, -0.1, seconds); changed(); draw(); } }, '◀ erken'),
            h('button', { type: 'button', class: 'small', title: 'Bu sahnenin altyazısını 0,1 saniye geciktir', onClick: () => { shiftScene(lines, 0.1, seconds); changed(); draw(); } }, 'geç ▶'),
            h('button', {
              type: 'button', class: 'ghost small',
              onClick: () => {
                lines.splice(0, lines.length, ...buildLines(studio.script, prepared.voice, v())[i]);
                changed(i);
                draw();
              },
            }, 'Otomatik hizala'))),
        lines.map((line, k) => h('div', { class: 'cue-row' },
          h('button', { type: 'button', class: 'icon', 'aria-label': `${k + 1}. satırı dinle`, onClick: () => play(i, i, line.start, line.end + 0.15) }, '▶'),
          number(line.start, `${k + 1}. satır başlangıcı (saniye)`, (x) => setEdge(lines, k, 'start', x, seconds)),
          number(line.end, `${k + 1}. satır bitişi (saniye)`, (x) => setEdge(lines, k, 'end', x, seconds)),
          h('input', {
            type: 'text', value: lineText(line), maxLength: 160, 'aria-label': `${k + 1}. altyazı satırı`,
            onChange: (e) => { setText(line, e.target.value, v().language); changed(i); draw(); },
          }),
          translated ? h('input', {
            type: 'text', class: 'translation', value: translated[k] || '', maxLength: 240, 'aria-label': `${k + 1}. satırın çevirisi`,
            onChange: (e) => { translated[k] = e.target.value; studio.prepared.edited = true; },
          }) : null)));
    }
    draw();
    return box;
  }

  async function translate() {
    const wanted = subLanguages(v());
    if (!wanted.length) return toast('Önce “Altyazı” sekmesinden ikinci bir dil seç.', 'error');
    const current = studio;
    try {
      await jobs.run('Altyazı çevriliyor', async (ctx) => {
        for (const language of wanted) {
          await translateNarration({ prepared: current.prepared, language, settings: structuredClone(state.settings), ...ctx });
        }
      });
      toast('Çeviriler hazır. Satırların altında düzeltebilirsin.');
    } catch (err) {
      toast(err.message, 'error', 12000);
    }
    paint();
    return undefined;
  }

  function paint() {
    stop();
    const prepared = studio.prepared;
    stale.hidden = !prepared || Boolean(fresh());
    const button = h('button', { type: 'button', class: prepared ? '' : 'primary', onClick: prepare }, prepared ? 'Sesi yeniden hazırla' : 'Sesi hazırla ve altyazıyı eşle');
    if (!prepared || !studio.script || prepared.lines.length !== studio.script.scenes.length) {
      fill(body, h('div', { class: 'row wrap' }, button));
      return;
    }
    if (fresh()) reshape(prepared, studio.script, v());
    const total = prepared.voice.reduce((s, x) => s + x.seconds + 0.3, 0);
    const pages = Math.ceil(prepared.lines.length / SCENES_PER_PAGE);
    page = clamp(page, 0, pages - 1);
    const offsetOut = h('output', {}, `${Number(v().captionOffset).toFixed(2)} sn`);
    const offset = h('div', { class: 'range' }, h('input', {
      type: 'range', min: -1.5, max: 1.5, step: 0.05, value: v().captionOffset,
      onInput: (e) => { v().captionOffset = Number(e.target.value); offsetOut.textContent = `${v().captionOffset.toFixed(2)} sn`; },
      onChange: () => save('settings'),
    }), offsetOut);
    const pager = pages > 1 ? h('div', { class: 'row wrap pager' },
      h('button', { type: 'button', class: 'small', disabled: page === 0, onClick: () => { page -= 1; paint(); } }, '‹ Önceki'),
      h('span', { class: 'meta' }, `Sahne ${page * SCENES_PER_PAGE + 1}–${Math.min(prepared.lines.length, (page + 1) * SCENES_PER_PAGE)} / ${prepared.lines.length}`),
      h('button', { type: 'button', class: 'small', disabled: page >= pages - 1, onClick: () => { page += 1; paint(); } }, 'Sonraki ›')) : null;
    const rows = [];
    for (let i = page * SCENES_PER_PAGE; i < Math.min(prepared.lines.length, (page + 1) * SCENES_PER_PAGE); i += 1) rows.push(sceneRows(i));
    const second = subLanguages(v());

    fill(body,
      h('div', { class: 'row wrap' },
        button,
        h('button', { type: 'button', onClick: () => play(0, prepared.voice.length - 1) }, '▶ Baştan dinle'),
        h('button', { type: 'button', onClick: stop }, '■ Durdur'),
        second.length ? h('button', { type: 'button', onClick: translate }, `Çevirileri hazırla (${second.map((l) => languageInfo(l)[1]).join(', ')})`) : null,
        h('span', { class: 'meta' }, `Toplam ses: ${clock(total)}`)),
      live,
      field('Tüm altyazıyı kaydır (− erken, + geç)', offset),
      h('p', { class: 'hint' }, 'Sayılar sahnenin başından itibaren saniyedir. Video biçimini (dikey/yatay) veya satırdaki sözcük sayısını değiştirirsen elle yaptığın düzeltmeler sıfırlanır.'),
      rows,
      pager);
  }

  panel.append(h('h2', {}, '4. Ses ve altyazı eşleme'),
    h('p', { class: 'hint' }, 'İsteğe bağlı: videoyu üretmeden önce sesi dinle, altyazının zamanını ve yazısını düzelt. Üretimde aynı ses kullanılır.'),
    stale, body);
  paint();

  return {
    element: panel,
    refresh: paint,
    check() { stale.hidden = !studio.prepared || Boolean(fresh()); },
    close: stop,
  };
}
