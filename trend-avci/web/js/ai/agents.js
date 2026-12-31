// Kullanıcının dışarıdan eklediği ajanlar. "OpenAI uyumlu" arayüz konuşan her servis veya
// bilgisayardaki program eklenebilir: senaryo, seslendirme ya da resim üretimi.
// Adres, kullanıcı onaylamadan kullanılamaz; anahtar yalnızca o adrese gönderilir (native katman ekler).
import { ANDROID } from '../native.js';
import { postJson, request, getBytes, base64ToBytes } from '../net.js';
import { state } from '../store.js';

export const TASKS = [['text', 'Senaryo yazar'], ['voice', 'Seslendirir'], ['image', 'Resim çizer']];
const PATHS = { text: 'chat/completions', voice: 'audio/speech', image: 'images/generations' };

// Tek dokunuşla doldurulan örnekler. key: kasadaki hazır anahtar adı varsa.
export const AGENT_PRESETS = [
  { name: 'Ollama (bilgisayarımda)', task: 'text', url: 'http://127.0.0.1:11434/v1', model: 'llama3.2', voice: '', help: 'Ollama programı bilgisayarında kurulu ve açık olmalı. Ücretsiz, anahtarsız.' },
  { name: 'Kendi ses sunucum', task: 'voice', url: 'http://127.0.0.1:8880/v1', model: 'tts-1', voice: 'alloy', help: 'Bilgisayarında çalışan, OpenAI uyumlu bir seslendirme programı için.' },
  { name: 'Kendi resim sunucum', task: 'image', url: 'http://127.0.0.1:8080/v1', model: '', voice: '', help: 'Bilgisayarında çalışan, OpenAI uyumlu bir resim programı için.' },
  { name: 'Başka bir servis', task: 'text', url: 'https://', model: '', voice: '', help: 'Servisin “OpenAI uyumlu” adresini, model adını ve anahtarını yaz.' },
].filter((p) => !ANDROID || !p.url.startsWith('http:')); // telefonun içinde böyle bir program çalışmaz

export const agentId = (choice) => String(choice || '').replace(/^agent:/, '');
export const secretName = (id) => `agent-${id}`;
export const agentsFor = (task, list = state.settings?.agents || []) => list.filter((a) => a.task === task);
export function findAgent(choice, task, list = state.settings?.agents) {
  const agent = (list || []).find((a) => a.id === agentId(choice) && a.task === task);
  if (!agent) throw new Error('Seçtiğin ajan artık kayıtlı değil. Ayarlar → Ajanlar bölümünden kontrol et.');
  return agent;
}

const address = (agent) => `${agent.url.replace(/\/+$/, '')}/${PATHS[agent.task]}`;
const options = (agent) => ({ auth: secretName(agent.id), timeoutMs: 180000 });

export async function agentText(agents, choice, { system, prompt, maxTokens }) {
  const agent = findAgent(choice, 'text', agents);
  const res = await postJson(address(agent), {
    model: agent.model, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
  }, options(agent));
  const text = res.choices?.[0]?.message?.content || '';
  if (!text) throw new Error(`${agent.name} boş yanıt verdi.`);
  return text;
}

export async function agentVoice(agents, choice, text, speed = 1) {
  const agent = findAgent(choice, 'voice', agents);
  const res = await request(address(agent), {
    ...options(agent), method: 'POST', as: 'base64', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: agent.model, input: text, voice: agent.voice || 'alloy', response_format: 'wav', speed }),
  });
  return base64ToBytes(res.body);
}

export async function agentImage(agents, choice, prompt, [width, height]) {
  const agent = findAgent(choice, 'image', agents);
  const res = await postJson(address(agent), {
    ...(agent.model ? { model: agent.model } : {}), prompt, n: 1, size: `${width}x${height}`, response_format: 'b64_json',
  }, options(agent));
  const first = res.data?.[0] || {};
  if (first.b64_json) return new Blob([base64ToBytes(first.b64_json)], { type: 'image/png' });
  if (first.url) {
    const { bytes, type } = await getBytes(first.url, { timeoutMs: 60000 });
    return new Blob([bytes], { type: type || 'image/png' });
  }
  throw new Error(`${agent.name} resim döndürmedi.`);
}
