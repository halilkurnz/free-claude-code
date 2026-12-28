// Ses örneği düğmesi: ilk basışta çalar, ikinci basışta durur. Ses bir kez çalar, tekrarlamaz.
import { h, toast } from '../dom.js';
import { playParts, stopPlayback } from '../media/play.js';
import { VOICE_RATE } from '../media/voice.js';

// load(): Float32Array döndürür; null dönerse hiçbir şey çalınmaz.
export function playButton({ label, load, className = 'small' }) {
  let state = 'idle'; // idle | loading | playing
  let turn = 0;
  const button = h('button', { type: 'button', class: className }, `▶ ${label}`);
  const show = (next) => {
    state = next;
    button.textContent = next === 'playing' ? '■ Durdur' : next === 'loading' ? '■ Hazırlanıyor… (vazgeç)' : `▶ ${label}`;
  };
  button.addEventListener('click', async () => {
    turn += 1;
    if (state === 'playing') return stopPlayback();
    if (state === 'loading') return show('idle');
    const mine = turn;
    stopPlayback();
    show('loading');
    try {
      const samples = await load();
      if (mine !== turn) return undefined;
      if (!samples || !button.isConnected) return show('idle');
      playParts([{ samples, rate: VOICE_RATE, at: 0 }], { onEnd: () => show('idle') });
      show('playing');
    } catch (err) {
      show('idle');
      toast(err.message, 'error', 10000);
    }
    return undefined;
  });
  return button;
}
