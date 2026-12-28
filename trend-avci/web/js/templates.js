// Şablonlar: görünüm, ses ve altyazı ayarlarının adlandırılmış kopyası. Tek seçimle uygulanır.
import { state, save } from './store.js';

const LIMIT = 20;

export async function saveTemplate(name) {
  const clean = String(name).trim().slice(0, 40);
  if (!clean) throw new Error('Şablona bir ad yaz.');
  const list = state.settings.templates;
  const old = list.find((t) => t.name === clean);
  const data = { name: clean, video: structuredClone(state.settings.video) };
  if (old) Object.assign(old, data);
  else {
    if (list.length >= LIMIT) throw new Error(`En fazla ${LIMIT} şablon saklanabilir.`);
    list.push({ id: `t${Date.now().toString(36)}`, ...data });
  }
  await save('settings');
}

export function withTemplate(settings, id) {
  const found = settings.templates?.find((t) => t.id === id);
  if (found) settings.video = { ...settings.video, ...structuredClone(found.video) };
  return settings;
}

export async function applyTemplate(id) {
  withTemplate(state.settings, id);
  await save('settings');
}

export async function removeTemplate(id) {
  state.settings.templates = state.settings.templates.filter((t) => t.id !== id);
  await save('settings');
}
