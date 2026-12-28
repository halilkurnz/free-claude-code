// Senaryo yazan yapay zekâ sağlayıcıları. Anahtarlar burada görünmez; native katman ekler.
import { postJson, getJson, HttpError } from '../net.js';
import { nextPtMidnight } from '../quota.js';
import { agentText, findAgent } from './agents.js';

export const PROVIDERS = {
  gemini: { label: 'Google Gemini (ücretsiz katman)', key: 'gemini', defaultModel: 'gemini-3.5-flash', keyUrl: 'https://aistudio.google.com/apikey' },
  groq: { label: 'Groq (ücretsiz katman)', key: 'groq', base: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile', keyUrl: 'https://console.groq.com/keys' },
  openrouter: { label: 'OpenRouter (ücretsiz modeller)', key: 'openrouter', base: 'https://openrouter.ai/api/v1', defaultModel: 'openrouter/free', keyUrl: 'https://openrouter.ai/keys' },
  anthropic: { label: 'Anthropic Claude (ücretli)', key: 'anthropic', defaultModel: 'claude-haiku-5-5', keyUrl: 'https://platform.claude.com/settings/keys' },
  openai: { label: 'OpenAI (ücretli)', key: 'openai', base: 'https://api.openai.com/v1', defaultModel: 'gpt-5.4-mini', keyUrl: 'https://platform.openai.com/api-keys' },
  custom: { label: 'Kendi sunucum (Ollama, Free Claude Code vb.)', key: 'custom', defaultModel: '' },
  offline: { label: 'Yapay zekâ yok (taslağı kendim doldururum)', defaultModel: '' },
};

const isAgent = (ai) => String(ai.provider).startsWith('agent:');
export function providerLabel(ai) {
  if (!isAgent(ai)) return PROVIDERS[ai.provider]?.label || 'seçilmedi';
  try {
    return findAgent(ai.provider, 'text').name;
  } catch {
    return 'kayıtlı olmayan ajan';
  }
}

export class RateLimit extends Error {
  constructor(message, retryAt) {
    super(message);
    this.code = 'RATE';
    this.retryAt = retryAt;
  }
}

export function rateLimitFrom(err, now = Date.now()) {
  if (!(err instanceof HttpError)) return null;
  if (err.status === 503 || err.status === 529) return new RateLimit('Yapay zekâ sunucusu şu an yoğun.', now + 120000);
  if (err.status !== 429) return null;
  if (/PerDay|per day|daily/i.test(err.body)) return new RateLimit('Günlük ücretsiz yapay zekâ hakkı doldu.', nextPtMidnight(now));
  const delay = /"retryDelay"\s*:\s*"(\d+)/.exec(err.body);
  const wait = err.retryAfterMs || (delay ? Number(delay[1]) * 1000 : 0) || 90000;
  return new RateLimit('Ücretsiz istek sınırına ulaşıldı.', now + wait);
}

export const modelFor = (ai) => (ai.models?.[ai.provider] || PROVIDERS[ai.provider]?.defaultModel || '').replace(/^models\//, '');

const baseFor = (ai) => (ai.provider === 'custom' ? String(ai.customUrl || '').replace(/\/+$/, '') : PROVIDERS[ai.provider].base);

async function gemini(model, { system, prompt, json, maxTokens }) {
  const res = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.9, maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
  }, { auth: 'gemini', timeoutMs: 170000 });
  const text = (res.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  if (!text) throw new Error(res.promptFeedback?.blockReason ? 'İstek sağlayıcının güvenlik filtresine takıldı.' : 'Yapay zekâ boş yanıt verdi.');
  return text;
}

async function openAiCompatible(ai, model, { system, prompt, json, maxTokens }) {
  const body = { model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] };
  if (ai.provider === 'openai') body.max_completion_tokens = maxTokens;
  else Object.assign(body, { max_tokens: maxTokens, temperature: 0.9 });
  if (json && (ai.provider === 'groq' || ai.provider === 'openai')) body.response_format = { type: 'json_object' };
  const res = await postJson(`${baseFor(ai)}/chat/completions`, body, { auth: PROVIDERS[ai.provider].key, timeoutMs: 180000 });
  const text = res.choices?.[0]?.message?.content || '';
  if (!text) throw new Error('Yapay zekâ boş yanıt verdi.');
  return text;
}

async function anthropic(model, { system, prompt, maxTokens }) {
  const res = await postJson('https://api.anthropic.com/v1/messages', {
    model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }],
  }, { auth: 'anthropic', timeoutMs: 180000 });
  const text = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!text) throw new Error('Yapay zekâ boş yanıt verdi.');
  return text;
}

export async function generate({ ai, system, prompt, json = true, maxTokens = 8192 }) {
  if (isAgent(ai)) {
    try {
      return await agentText(undefined, ai.provider, { system, prompt, maxTokens });
    } catch (err) {
      throw rateLimitFrom(err) || err;
    }
  }
  const model = modelFor(ai);
  if (ai.provider !== 'offline' && !model) throw new Error('Ayarlarda bir model adı seç.');
  const req = { system, prompt, json, maxTokens };
  try {
    if (ai.provider === 'gemini') return await gemini(model, req);
    if (ai.provider === 'anthropic') return await anthropic(model, req);
    if (ai.provider === 'offline') throw new Error('Yapay zekâ kapalı.');
    return await openAiCompatible(ai, model, req);
  } catch (err) {
    throw rateLimitFrom(err) || err;
  }
}

export async function listModels(ai) {
  if (ai.provider === 'gemini') {
    const res = await getJson('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { auth: 'gemini' });
    return (res.models || []).filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => String(m.name).replace('models/', ''));
  }
  if (ai.provider === 'anthropic') {
    const res = await getJson('https://api.anthropic.com/v1/models?limit=100', { auth: 'anthropic' });
    return (res.data || []).map((m) => String(m.id));
  }
  if (ai.provider === 'offline') return [];
  const res = await getJson(`${baseFor(ai)}/models`, { auth: PROVIDERS[ai.provider].key });
  return (res.data || []).map((m) => String(m.id)).sort();
}
