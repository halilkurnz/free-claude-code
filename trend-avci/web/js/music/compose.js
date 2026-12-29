// Programın bestecisi: tarz, tempo ve tona göre sıfırdan nota yazar. Hazır kayıt ya da internet kullanmaz.
// Saf işlevlerdir (tarayıcı nesnesi yok); aynı tarif ve aynı tohum her zaman aynı besteyi verir.

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  hicaz: [0, 1, 4, 5, 7, 8, 10],
};
export const KEYS = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const KEYS_EN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// Davul kalıpları: 16 adım. x güçlü, o hafif, . boş.
// chords/arp/lead/bass: synth.js içindeki çalgı adları. verse/chorus: gamın kaçıncı derecesinde akor kurulacağı.
export const STYLES = {
  lofi: { name: 'Lo-fi', en: 'lo-fi hip hop, warm electric piano, dusty drums, mellow bass', scale: 'dorian', bpm: 78, swing: 0.16, seventh: true, verse: [0, 3, 6, 2], chorus: [5, 6, 0, 0], chords: 'epiano', lead: 'epiano', bass: 'round', arp: '', drums: { kick: 'x.....o.x.......', snare: '....x.......x..o', hat: 'x.o.x.o.x.o.x.o.' } },
  piano: { name: 'Duygusal piyano', en: 'emotional solo piano with soft strings', scale: 'minor', bpm: 72, verse: [0, 5, 2, 6], chorus: [5, 6, 0, 2], chords: 'strings', lead: 'piano', bass: 'piano', arp: 'piano', drums: null },
  ambient: { name: 'Sakin, dinlendirici', en: 'calm ambient, soft pads, gentle bells', scale: 'major', bpm: 64, verse: [0, 3, 5, 3], chorus: [3, 4, 0, 5], chords: 'pad', lead: 'bell', bass: 'round', arp: '', sparse: true, drums: null },
  cinematic: { name: 'Sinematik', en: 'epic cinematic orchestral, strings, brass, big drums', scale: 'minor', bpm: 92, verse: [0, 5, 2, 6], chorus: [0, 2, 5, 6], chords: 'strings', lead: 'brass', bass: 'strings', arp: 'staccato', drums: { kick: 'x.....x.x.......', tom: '......o...o.x.xx', snare: '............x...' } },
  pop: { name: 'Neşeli pop', en: 'happy upbeat pop, bright synths, punchy drums', scale: 'major', bpm: 116, verse: [0, 4, 5, 3], chorus: [3, 4, 0, 5], chords: 'pluck', lead: 'square', bass: 'synth', arp: 'bell', drums: { kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.' } },
  house: { name: 'Elektronik, dans', en: 'energetic house, four on the floor, sidechained synths', scale: 'minor', bpm: 124, verse: [0, 5, 2, 6], chorus: [5, 6, 0, 2], chords: 'stab', lead: 'saw', bass: 'offbeat', arp: 'pluck', drums: { kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', shaker: 'o.o.o.o.o.o.o.o.' } },
  hiphop: { name: 'Hip hop, trap', en: 'dark trap beat, deep 808 bass, fast hi-hats', scale: 'minor', bpm: 74, verse: [0, 0, 5, 4], chorus: [0, 5, 3, 4], chords: 'pad', lead: 'bell', bass: 'sub', arp: '', drums: { kick: 'x......x..x.....', clap: '....x.......x...', hat: 'xoxoxoxoxoxxxoxo' } },
  rock: { name: 'Rock', en: 'driving rock, distorted electric guitars, live drums', scale: 'minor', bpm: 128, verse: [0, 6, 5, 6], chorus: [5, 6, 0, 2], power: true, chords: 'guitar', lead: 'saw', bass: 'pick', arp: '', drums: { kick: 'x.....x.x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' } },
  acoustic: { name: 'Akustik gitar', en: 'warm acoustic guitar, folk, light percussion', scale: 'major', bpm: 96, verse: [0, 4, 5, 3], chorus: [3, 0, 4, 5], chords: 'strum', lead: 'string', bass: 'round', arp: 'string', drums: { kick: 'x.......x.......', shaker: 'x.o.x.o.x.o.x.o.' } },
  anadolu: { name: 'Anadolu esintisi', en: 'Turkish Anatolian folk mood, saz-like plucked strings, darbuka, Hijaz mode', scale: 'hicaz', bpm: 98, verse: [0, 0, 1, 0], chorus: [3, 1, 6, 0], chords: 'pad', lead: 'saz', bass: 'round', arp: '', busy: true, drums: { dum: 'x.......x.......', tek: '..x...x...x.x...', shaker: 'o.o.o.o.o.o.o.o.' } },
  suspense: { name: 'Gerilim', en: 'dark suspense, low drones, ticking pulse', scale: 'minor', bpm: 84, verse: [0, 0, 5, 4], chorus: [0, 1, 0, 4], chords: 'drone', lead: 'bell', bass: 'sub', arp: 'staccato', sparse: true, drums: { kick: 'x.......x.......', hat: 'o...o...o...o...' } },
  game: { name: 'Oyun, 8 bit', en: '8-bit chiptune video game music', scale: 'major', bpm: 138, verse: [0, 3, 4, 0], chorus: [5, 3, 0, 4], chords: 'chip', lead: 'square', bass: 'chip', arp: 'chip', busy: true, drums: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' } },
};

export const PARTS = [['melody', 'Ezgi'], ['chords', 'Akorlar'], ['bass', 'Bas'], ['drums', 'Davul ve vurmalılar'], ['arp', 'Süsleme notaları']];
export const LIMITS = { min: 15, max: 600 };

export const newSeed = () => Math.floor(Math.random() * 1e9);

// Küçük, tekrarlanabilir rastgele sayı üreteci (mulberry32).
export function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function normalize(recipe) {
  const style = STYLES[recipe.style] ? recipe.style : 'lofi';
  const seed = Number.isFinite(recipe.seed) ? recipe.seed >>> 0 : 1;
  const rnd = randomFrom(seed ^ 0x51ed);
  const key = Number(recipe.key);
  return {
    style, seed,
    bpm: Number(recipe.bpm) > 0 ? clamp(Math.round(recipe.bpm), 50, 180) : Math.round(STYLES[style].bpm * (0.95 + rnd() * 0.1)),
    key: Number.isInteger(key) && key >= 0 && key < 12 ? key : Math.floor(rnd() * 12),
    scale: SCALES[recipe.scale] ? recipe.scale : STYLES[style].scale,
    seconds: clamp(Math.round(Number(recipe.seconds) || 60), LIMITS.min, LIMITS.max),
    energy: clamp(Number.isFinite(Number(recipe.energy)) ? Number(recipe.energy) : 60, 0, 100),
    parts: Object.fromEntries(PARTS.map(([id]) => [id, recipe.parts?.[id] !== false])),
  };
}

const SCALE_NAMES = { major: 'majör', minor: 'minör', dorian: 'dorya', hicaz: 'hicaz' };
export const keyName = (key, scale) => `${KEYS[key]} ${SCALE_NAMES[scale]}`;
export const keyNameEn = (key, scale) => `${KEYS_EN[key]} ${scale === 'major' ? 'major' : 'minor'}`;

// Bölümler: giriş, bölüm, nakarat, köprü, bitiş.
export function layout(bars) {
  if (bars < 8) return [{ kind: 'chorus', from: 0, bars }];
  const edge = bars >= 24 ? 4 : 2;
  const size = bars >= 32 ? 8 : 4;
  const out = [{ kind: 'intro', from: 0, bars: edge }];
  const cycle = ['verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus'];
  let at = edge;
  for (let i = 0; at < bars - edge; i += 1) {
    const n = Math.min(size, bars - edge - at);
    // Kalan çok kısaysa yeni bölüm açmak yerine öncekini uzat.
    if (n < 3 && out.length > 1) out[out.length - 1].bars += n;
    else out.push({ kind: cycle[i % cycle.length], from: at, bars: n });
    at += n;
  }
  return [...out, { kind: 'outro', from: at, bars: bars - at }];
}

const RHYTHMS = [
  [0, 4, 6, 8, 12], [0, 3, 6, 8, 11, 14], [0, 2, 4, 8, 10, 12], [0, 6, 8, 14], [2, 4, 6, 8, 12, 14], [0, 4, 7, 10, 12],
];
const BUSY = [[0, 2, 3, 4, 6, 8, 10, 11, 12, 14], [0, 2, 4, 6, 7, 8, 10, 12, 14], [0, 1, 2, 4, 6, 8, 9, 10, 12]];
const SPARSE = [[0, 8], [0, 6], [4, 12], [0, 10]];
const pickOf = (rnd, list) => list[Math.floor(rnd() * list.length)];

export function compose(input) {
  const recipe = normalize(input);
  const style = STYLES[recipe.style];
  const scale = SCALES[recipe.scale];
  const rnd = randomFrom(recipe.seed);
  const tail = Math.min(3, recipe.seconds * 0.08);
  // Süre tutsun diye ölçü sayısı yuvarlanır, tempo en çok %5 oynatılır.
  const wanted = (60 / recipe.bpm) * 4;
  const bars = Math.max(4, Math.round((recipe.seconds - tail) / wanted));
  const bar = clamp((recipe.seconds - tail) / bars, wanted * 0.95, wanted * 1.05);
  const step = bar / 16;
  const energy = recipe.energy / 100;
  const sections = layout(bars);
  const notes = [];
  const hits = [];

  // Gam basamağını notaya çevirir (basamak 7 ve üstü bir üst oktavdır).
  const tonic = recipe.key > 6 ? recipe.key - 12 : recipe.key; // tizleşmesin diye kalın taraftan yakın olan
  const pitch = (degree, octave) => {
    const o = Math.floor(degree / 7);
    return 12 * (octave + o) + tonic + scale[degree - o * 7];
  };
  const when = (b, s) => b * bar + s * step + (s % 4 === 2 ? (style.swing || 0) * step * 2 : 0);
  const add = (part, voice, b, s, length, midi, velocity, pan = 0) => {
    notes.push({ part, voice, t: when(b, s), d: Math.min(length * step, bar * 1.02), m: midi, v: clamp(velocity * (0.92 + rnd() * 0.16), 0.02, 1), pan });
  };

  const progressions = { verse: style.verse, chorus: style.chorus };
  progressions.intro = progressions.verse;
  progressions.outro = progressions.verse;
  progressions.bridge = [...style.chorus].reverse();

  // Her bölüm türünün bir ezgi cümlesi vardır; aynı bölüm yeniden gelince aynı cümle duyulur.
  const phrases = {};
  const makePhrase = () => {
    const pool = style.sparse ? SPARSE : style.busy ? BUSY : energy > 0.75 ? [...RHYTHMS, ...BUSY] : RHYTHMS;
    const cell = () => pickOf(rnd, pool).map((s) => ({ s, move: pickOf(rnd, [-2, -1, -1, 0, 1, 1, 2]) }));
    const a = cell();
    const b = cell();
    return [a, b, a, [{ s: 0, move: 0 }, { s: 4, move: rnd() < 0.5 ? -1 : 1 }, { s: 8, move: 0, hold: true }]];
  };
  for (const kind of ['verse', 'chorus', 'bridge']) phrases[kind] = makePhrase();

  let current = 7; // ezginin o anki basamağı
  for (const section of sections) {
    const loud = { intro: 0.62, verse: 0.8, chorus: 1, bridge: 0.72, outro: 0.6 }[section.kind];
    const full = section.kind === 'chorus' || (section.kind === 'verse' && energy > 0.35);
    for (let i = 0; i < section.bars; i += 1) {
      const b = section.from + i;
      const degree = progressions[section.kind][i % 4];
      const last = b === bars - 1;
      const root = last ? 0 : degree;
      const chord = style.power ? [root, root + 4, root + 7] : style.seventh ? [root, root + 2, root + 4, root + 6] : [root, root + 2, root + 4];

      if (recipe.parts.chords) {
        // Akor sesleri orta bölgeye toplanır; geçişler yumuşak olur.
        const base = style.power ? 3 : 4;
        const place = (d) => { let m = pitch(d, base + 1); while (m > 72 && !style.power) m -= 12; return m; };
        const rhythm = { stab: [2, 6, 10, 14], pluck: [0, 6, 12], strum: [0, 6, 8, 14], guitar: energy > 0.5 ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 8], chip: [0, 4, 8, 12] }[style.chords] || (style.seventh ? [0, 10] : [0]);
        const starts = last ? [0] : rhythm;
        starts.forEach((s, k) => {
          const length = last ? 16 : (starts[k + 1] ?? 16) - s;
          chord.forEach((d, n) => add('chords', style.chords, b, s + (style.chords === 'strum' ? n * 0.12 : 0), length, place(d), 0.5 * loud, (n - 1) * 0.25));
        });
      }
      if (recipe.parts.bass && (section.kind !== 'intro' || i >= section.bars / 2)) {
        const low = pitch(root, 3);
        const rhythm = last ? [0] : { offbeat: [2, 6, 10, 14], synth: [0, 3, 6, 8, 11, 14], pick: [0, 2, 4, 6, 8, 10, 12, 14], chip: [0, 4, 8, 12], round: full ? [0, 6, 10] : [0, 8], piano: [0], strings: [0, 8], sub: [0, 10] }[style.bass];
        rhythm.forEach((s, k) => add('bass', style.bass, b, s, last ? 16 : (rhythm[k + 1] ?? 16) - s, low - (low > 48 ? 12 : 0) + (style.bass === 'chip' && k % 2 ? 12 : 0), 0.75 * loud));
      }
      if (recipe.parts.arp && style.arp && section.kind !== 'intro' && !last && (full || section.kind === 'bridge')) {
        const every = energy > 0.55 && !style.sparse ? 2 : 4;
        const order = [0, 1, 2, 1];
        for (let s = 0, k = 0; s < 16; s += every, k += 1) add('arp', style.arp, b, s, every, pitch(chord[order[k % 4]] + (k % 8 > 3 ? 7 : 0), style.arp === 'piano' ? 4 : 5), 0.34 * loud, k % 2 ? 0.45 : -0.45);
      }
      if (recipe.parts.melody && section.kind !== 'intro') {
        const phrase = phrases[section.kind] || phrases.verse;
        const cell = last ? [{ s: 0, move: 0, hold: true }] : phrase[i % 4];
        cell.forEach((n, k) => {
          let next = clamp(current + n.move, 3, 12);
          if (n.s % 8 === 0) {
            // Güçlü vuruşta akorun en yakın sesine otur.
            const options = chord.slice(0, 3).flatMap((d) => [d, d + 7, d + 14]).filter((d) => d >= 3 && d <= 12);
            next = options.reduce((best, d) => (Math.abs(d - next) < Math.abs(best - next) ? d : best), options[0]);
          }
          current = next;
          const until = n.hold ? 16 : cell[k + 1]?.s ?? 16;
          add('melody', style.lead, b, n.s, Math.max(1, until - n.s), pitch(next, style.lead === 'brass' || style.lead === 'saz' ? 4 : 5) - (style.lead === 'saw' ? 12 : 0), 0.62 * loud * (n.s % 8 === 0 ? 1 : 0.82), 0.08);
        });
      }
      if (recipe.parts.drums && style.drums && section.kind !== 'intro' && !(section.kind === 'outro' && i >= section.bars / 2)) {
        const end = i === section.bars - 1;
        for (const [kind, pattern] of Object.entries(style.drums)) {
          if (section.kind === 'bridge' && ['kick', 'snare', 'clap'].includes(kind) && energy < 0.8) continue;
          for (let s = 0; s < 16; s += 1) {
            if (pattern[s] === '.' || (end && s >= 12 && kind === 'kick')) continue;
            const v = (pattern[s] === 'x' ? 0.9 : 0.45) * loud * (0.7 + energy * 0.3);
            hits.push({ kind, t: when(b, s), v: clamp(v * (0.9 + rnd() * 0.2), 0.02, 1) });
          }
        }
        // Bölüm geçişinde kısa davul atağı.
        if (end && !style.sparse && energy > 0.3) for (const s of [12, 13, 14, 15]) hits.push({ kind: style.drums.tek ? 'tek' : style.drums.snare ? 'snare' : 'clap', t: when(b, s), v: 0.28 + (s - 12) * 0.13 });
        if (i === 0 && section.kind === 'chorus' && !style.drums.dum) hits.push({ kind: 'crash', t: when(b, 0), v: 0.5 });
      }
    }
  }
  const order = (a, b) => a.t - b.t;
  return { recipe: { ...recipe, bpm: Math.round(240 / bar) }, notes: notes.sort(order), hits: hits.sort(order), sections: sections.map((s) => ({ kind: s.kind, start: s.from * bar, end: (s.from + s.bars) * bar })), bar, duration: bars * bar + tail };
}

export const SECTION_NAMES = { intro: 'Giriş', verse: 'Bölüm', chorus: 'Nakarat', bridge: 'Köprü', outro: 'Bitiş' };
