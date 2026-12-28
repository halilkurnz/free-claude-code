// Parola oluşturma ve kilit açma ekranı.
import { h, clear } from '../dom.js';
import { call } from '../native.js';

export function lockView(status, onUnlocked) {
  const first = !status.exists;
  const message = h('div', { class: 'notice error', role: 'alert', hidden: true });
  const pw = h('input', { type: 'password', autocomplete: first ? 'new-password' : 'current-password', placeholder: first ? 'Yeni parola (en az 8 karakter)' : 'Parola', maxLength: 200, 'aria-label': 'Parola' });
  const again = first ? h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Parolayı tekrar yaz', maxLength: 200, 'aria-label': 'Parola tekrar' }) : null;
  const button = h('button', { class: 'primary large', type: 'submit' }, first ? 'Parolayı belirle' : 'Kilidi aç');

  const fail = (text) => {
    message.hidden = false;
    message.textContent = text;
  };

  async function submit(e) {
    e.preventDefault();
    message.hidden = true;
    if (first && pw.value.length < 8) return fail('Parola en az 8 karakter olmalı.');
    if (first && pw.value !== again.value) return fail('İki parola aynı değil.');
    button.disabled = true;
    button.textContent = 'Kontrol ediliyor…';
    try {
      await call(first ? 'vault.create' : 'vault.unlock', { password: pw.value });
      pw.value = '';
      if (again) again.value = '';
      await onUnlocked();
    } catch (err) {
      fail(err.message);
      button.disabled = false;
      button.textContent = first ? 'Parolayı belirle' : 'Kilidi aç';
      pw.select();
    }
    return undefined;
  }

  const reset = first ? null : h('button', {
    type: 'button', class: 'link',
    onClick: async () => {
      const next = await call('vault.reset').catch((err) => fail(err.message));
      if (next && !next.exists) {
        const root = view.parentElement;
        clear(root).append(lockView(next, onUnlocked));
      }
    },
  }, 'Parolamı unuttum (tüm veriler silinir)');

  const view = h('div', { class: 'lock' },
    h('form', { class: 'lock-card', onSubmit: submit },
      h('img', { src: 'icons/icon.png', alt: '', class: 'logo' }),
      h('h1', {}, 'Trend Avcı'),
      h('p', {}, first
        ? 'Programı yalnızca senin açabilmen için bir parola belirle. Ayarların ve API anahtarların bu parolayla şifrelenir.'
        : 'Devam etmek için parolanı gir.'),
      pw, again, message, button,
      first ? h('p', { class: 'hint' }, 'Parola hiçbir yere gönderilmez ve kurtarılamaz; unutursan veriler silinip baştan başlanır.') : null,
      reset));
  queueMicrotask(() => pw.focus());
  return view;
}
