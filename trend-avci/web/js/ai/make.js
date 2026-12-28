// Bir konudan veya bulunan içerikten senaryo üretir.
import { state } from '../store.js';
import { generate } from './providers.js';
import { buildRequest, parseScript, draft, languageInfo } from './script.js';
import { writeLong } from './long.js';
import * as wiki from '../sources/wiki.js';

async function background(item, topic, language) {
  const facts = [];
  if (item) {
    if (item.title) facts.push(`Reference title: ${item.title}`);
    if (item.snippet) facts.push(item.snippet);
    if (item.analysis) facts.push(`Notes about the reference video (use the ideas and facts, never copy wording): ${item.analysis}`);
    for (const r of item.related || []) facts.push(`News headline (${r.source}): ${r.title}`);
    if (item.tags?.length) facts.push(`Keywords: ${item.tags.join(', ')}`);
  }
  const lang = language.slice(0, 2);
  try {
    let title = item?.source === 'wikipedia' ? item.title : '';
    if (!title) title = (await wiki.search({ q: topic, lang: languageInfo(language) ? lang : 'tr' }))[0]?.title || '';
    if (title) {
      const extract = await wiki.summary({ title, lang });
      if (extract) facts.push(`Encyclopedia summary of "${title}": ${extract}`);
    }
  } catch {
    // Arka plan bilgisi alınamazsa senaryo yine yazılır.
  }
  return facts;
}

export async function makeScript({ item = null, topic = '', mode = 'original', settings = state.settings, signal, onProgress = () => {}, onWait }) {
  const subject = (topic || item?.title || '').trim();
  if (!subject) throw new Error('Önce bir konu yaz.');
  const v = settings.video;
  if (settings.ai.provider === 'offline') return draft(subject);
  const facts = await background(item, subject, v.language);
  if (v.longMinutes > 0) {
    return writeLong({ topic: subject, mode, language: v.language, dialect: v.dialect, minutes: v.longMinutes, background: facts, ai: settings.ai, signal, onProgress, onWait });
  }
  const { system, prompt } = buildRequest({ topic: subject, mode, language: v.language, dialect: v.dialect, seconds: v.seconds, background: facts });
  const text = await generate({ ai: settings.ai, system, prompt });
  return parseScript(text, subject);
}
