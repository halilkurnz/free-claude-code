// Hızlı üretim: stüdyoya girmeden, geçerli ayarlarla bir ya da birçok konudan sırayla video üretir.
import { state, save } from './store.js';
import { jobs } from './jobs.js';
import { deps, recordProduced } from './auto/engine.js';
import { toast } from './dom.js';

export async function quickProduce(items) {
  if (state.settings.ai.provider === 'offline') {
    toast('Hızlı üretim için Ayarlar → Servisler bölümünden senaryoyu yazacak bir yapay zekâ seç.', 'error', 8000);
    return 0;
  }
  toast(items.length > 1 ? `${items.length} video sıraya alındı. İlerlemeyi altta görebilirsin.` : 'Video sıraya alındı. İlerlemeyi altta görebilirsin.');
  let made = 0;
  let stop = false;
  await Promise.all(items.map(async (item) => {
    try {
      const { script, result } = await jobs.run(item.title, (ctx) => {
        if (stop) throw new DOMException('İptal edildi', 'AbortError');
        return deps.produceItem(item, ctx, 'quick');
      });
      made += 1;
      recordProduced({ title: script.title, result, sourceUrl: item.url, script, from: 'quick' });
      if (state.auto) state.auto.processed[item.id] = Date.now();
      await save('library');
      await save('auto');
      toast(`Video hazır: ${script.title}`);
    } catch (err) {
      if (err.name === 'AbortError') return;
      // Hak bittiyse kalanları denemek boşunadır.
      if (['RATE', 'QUOTA', 'NO_KEY'].includes(err.code)) stop = true;
      toast(`${item.title}: ${err.message}`, 'error', 12000);
    }
  }));
  return made;
}
