// Testler için sahte internet: gerçek sitelere benzeyen küçük yanıtlar. Kurulum dosyasına girmez.
const simdi = new Date().toISOString();
const rss = (ogeler) => `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Örnek akış</title>${ogeler}</channel></rss>`;
const haber = (ad, host, n = 3) => rss(Array.from({ length: n }, (_, i) =>
  `<item><title><![CDATA[${ad} örnek haberi ${i + 1}: İstanbul'da yağış & fırtına]]></title><link>https://${host}/haber/${i}</link><pubDate>${new Date().toUTCString()}</pubDate><description>&lt;p&gt;Kısa &lt;b&gt;özet&lt;/b&gt; metni.&lt;/p&gt;</description></item>`).join(''));

export const YANIT = {
  'trends.google.com': () => rss(`<item><title>derbi saat kaçta</title><ht:approx_traffic>20.000+</ht:approx_traffic><link>https://trends.google.com/trending/rss?geo=TR</link><pubDate>${new Date().toUTCString()}</pubDate><ht:news_item><ht:news_item_title>Derbi bu akşam</ht:news_item_title><ht:news_item_url>https://ornek.com.tr/derbi</ht:news_item_url></ht:news_item></item>`),
  'api.dailymotion.com': () => ({ list: [{ id: 'x1', title: 'İstanbul gezisi <img src=x onerror=alert(1)>', url: 'https://www.dailymotion.com/video/x1', views_total: 152300, duration: 754, created_time: Math.floor(Date.now() / 1000), 'owner.screenname': 'Gezgin' }] }),
  'rss.marketingtools.apple.com': () => ({ feed: { results: [{ name: 'Tarih Sohbetleri', artistName: 'Örnek Yayın', url: 'https://podcasts.apple.com/tr/podcast/1' }] } }),
  'wikimedia.org': () => ({ items: [{ articles: [{ article: 'Ana_Sayfa', views: 9e6 }, { article: 'Özel:Ara', views: 8e5 }, { article: 'Avatar:_Ateş_ve_Kül', views: 41250 }] }] }),
  'tr.wikipedia.org': () => ({ query: { search: [{ title: 'İstanbul', snippet: '<span class="searchmatch">İstanbul</span> bir şehirdir', timestamp: simdi }] } }),
  'archive.org': () => ({ response: { docs: [{ identifier: 'eski-istanbul', title: 'Eski İstanbul filmi', downloads: 5120, publicdate: '2019-01-01T00:00:00Z' }] } }),
};

/** Kısa bir "bip" sesi (24 kHz, 16 bit). */
const bip = (sn = 0.5) => {
  const b = Buffer.alloc(24000 * sn * 2);
  for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(8000 * Math.sin((i * 2 * Math.PI * 440) / 24000)), i * 2);
  return b;
};
Object.assign(YANIT, {
  'generativelanguage.googleapis.com': () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: bip().toString('base64') } }] } }] }),
  'texttospeech.googleapis.com': () => ({ voices: [{ name: 'tr-TR-Chirp3-HD-Kore', ssmlGender: 'FEMALE' }, { name: 'tr-TR-Wavenet-B', ssmlGender: 'MALE' }] }),
  'api.elevenlabs.io': (u) => (u.pathname === '/v2/voices' ? { voices: [{ voice_id: 'abc123', name: 'Deneme' }] } : bip()),
});

export async function ornekTasima(u) {
  if (u.hostname === 'www.webtekno.com') return { durum: 503, basliklar: {}, govde: Buffer.from('') };
  const y = YANIT[u.hostname]?.(u) ?? haber(u.hostname, u.hostname);
  if (Buffer.isBuffer(y)) return { durum: 200, basliklar: { 'content-type': 'audio/pcm' }, govde: y };
  const json = typeof y !== 'string';
  return { durum: 200, basliklar: { 'content-type': json ? 'application/json' : 'text/xml; charset=utf-8' }, govde: Buffer.from(json ? JSON.stringify(y) : y) };
}
