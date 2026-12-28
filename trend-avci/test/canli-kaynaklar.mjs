// Gerçek siteleri tek tek dener: npm run kaynak-dene   (YouTube için anahtar gerektiğinden atlanır)
import https from 'node:https';
import { AgKapisi, httpsTasima } from '../src/main/ag-kapisi.js';
import { IZINLI_HOSTLAR, KAYNAKLAR, topluAra } from '../src/main/kaynaklar.js';

const agent = process.env.HTTPS_PROXY ? new https.Agent({ proxyEnv: process.env }) : undefined;
const kapi = new AgKapisi({ izinli: IZINLI_HOSTLAR, tasima: (u, b) => httpsTasima(u, b, { agent }) });
for (const k of KAYNAKLAR.filter((x) => !x.anahtar)) {
  for (const sorgu of k.yalnizArama ? ['istanbul'] : ['', 'istanbul']) {
    const y = await topluAra(kapi, { sorgu, ulke: 'TR', dil: 'tr', gun: 0, sure: '', sirala: 'karisik' }, { secili: [k.kimlik] });
    const sonuc = y.hatalar[0]?.mesaj ?? `${y.ogeler.length} sonuç${y.ogeler[0] ? `; ilk: ${y.ogeler[0].baslik.slice(0, 60)} [${y.ogeler[0].sayi ?? '-'}]` : ''}`;
    console.log(`${y.hatalar.length ? 'HATA ' : 'tamam'} ${k.ad} (${sorgu ? 'arama' : 'trend'}): ${sonuc}`);
  }
}
