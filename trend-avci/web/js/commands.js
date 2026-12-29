// Komut paneli: hazır komutlar ve (ayarlıysa) yapay zekâ yardımcısı.
// Yapay zekâ kod çalıştıramaz; yalnızca aşağıdaki listeden eylem ÖNEREBİLİR ve kullanıcı onaylar.
import { state } from './store.js';
import { generate } from './ai/providers.js';

export const HELP = [
  'ara <konu> — tüm kaynaklarda arama',
  'trendler — bugünün trendleri',
  'video <konu> — stüdyoda video hazırla',
  'otomatik başlat / otomatik durdur',
  'konu ekle <konu> — otomatik moda konu ekler',
  'not <istek> — geliştirme listesine yazar',
  'notları dışa aktar — listeyi dosyaya kaydeder',
  'müzik — sıfırdan müzik üretme ekranı',
  'ayarlar — ayarlar ekranı',
];

const RULES = [
  [/^(yardım|help|\?)$/, 'help'],
  [/^ara[:\s]+(.+)$/, 'search'],
  [/^trend(ler)?( getir| göster)?$/, 'trends'],
  [/^video( yap| üret| hazırla)?[:\s]+(.+)$/, 'video', 2],
  [/^otomatik (mod(u)? )?(başlat|aç)$/, 'auto_start'],
  [/^otomatik (mod(u)? )?(durdur|kapat)$/, 'auto_stop'],
  [/^konu ekle[:\s]+(.+)$/, 'add_topic'],
  [/^not[:\s]+(.+)$/, 'note'],
  [/^notları (dışa aktar|kaydet)$/, 'export_notes'],
  [/^ayarlar$/, 'open', 0, 'settings'],
  [/^atölye$/, 'open', 0, 'workshop'],
  [/^müzik( yap| üret)?$/, 'open', 0, 'music'],
];

export function parseCommand(text) {
  const raw = String(text).trim();
  const low = raw.toLocaleLowerCase('tr');
  for (const [re, type, group = 1, fixed] of RULES) {
    const m = re.exec(low);
    if (!m) continue;
    const takesValue = ['search', 'video', 'add_topic', 'note'].includes(type);
    // Değeri kullanıcının yazdığı büyük/küçük harflerle al.
    const value = fixed || (takesValue ? raw.slice(low.length - m[group].length).trim() : '');
    return { type, value };
  }
  return null;
}

export const ACTIONS = new Set(['search', 'video', 'trends', 'auto_start', 'auto_stop', 'add_topic', 'note', 'open']);
const VIEWS = new Set(['discover', 'library', 'studio', 'workshop', 'music', 'auto', 'settings']);

export function cleanActions(list) {
  return (Array.isArray(list) ? list : [])
    .filter((a) => a && ACTIONS.has(a.type))
    .map((a) => ({ type: a.type, value: String(a.value ?? '').slice(0, 200), label: String(a.label ?? a.type).slice(0, 60) }))
    .filter((a) => a.type !== 'open' || VIEWS.has(a.value))
    .slice(0, 4);
}

export async function askAssistant(history) {
  const s = state.settings;
  const system = `Sen "Trend Avcı" adlı uygulamanın içindeki Türkçe yardımcısın. Uygulama: YouTube, Google Trendler, Google Haberler, Vikipedi ve RSS'te arama; kaydetme; yapay zekâyla özgün senaryo ve sesli, altyazılı video üretimi; ayrı Müzik ekranında sıfırdan enstrümantal müzik ve sözlü şarkı; otomatik mod; ayarlarda API anahtarları.
Yalnızca şu JSON'u döndür: {"reply":"kısa Türkçe yanıt","actions":[{"type":"","value":"","label":""}]}
İzinli eylem türleri: search, video (value=konu), trends, auto_start, auto_stop, add_topic (value=konu), open (value: discover|library|studio|music|auto|settings), note (value=geliştirme isteği).
Kullanıcı uygulamada olmayan bir özellik veya hata düzeltme isterse bunu yapamayacağını söyle ve "note" eylemi öner; bu liste daha sonra geliştiriciye verilir. Uydurma özellik söyleme. Gerekmiyorsa actions boş olsun.`;
  const prompt = history.slice(-10).map((m) => `${m.role === 'user' ? 'Kullanıcı' : 'Yardımcı'}: ${m.text}`).join('\n');
  const text = await generate({ ai: s.ai, system, prompt, maxTokens: 2000 });
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  try {
    const obj = JSON.parse(text.slice(start, end + 1));
    return { reply: String(obj.reply || '').slice(0, 4000), actions: cleanActions(obj.actions) };
  } catch {
    return { reply: text.slice(0, 4000), actions: [] };
  }
}

export function notesText(notes, version) {
  return [
    `Trend Avcı ${version} — geliştirme istekleri`,
    '',
    ...notes.map((n, i) => `${i + 1}. ${n.text}  (${new Date(n.at).toLocaleDateString('tr-TR')})`),
    '',
    'Nasıl kullanılır: Claude ile bir sohbet aç, bu dosyayı ve kaynak kod zip dosyasını ekle,',
    '"Bu istekleri projeye ekle, test et ve yeni EXE ile APK üret" yaz.',
  ].join('\r\n');
}
