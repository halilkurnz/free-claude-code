// Mikrofondan kısa kayıt. Uygulama yalnızca ses iznine izin verir.
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const media = new MediaRecorder(stream);
  const chunks = [];
  media.addEventListener('dataavailable', (e) => chunks.push(e.data));
  const done = new Promise((resolve) => {
    media.addEventListener('stop', () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(new Blob(chunks, { type: media.mimeType }));
    });
  });
  media.start();
  return {
    stop() {
      if (media.state !== 'inactive') media.stop();
      return done;
    },
  };
}

// Tek düğmelik kayıt: bas, konuş, tekrar bas.
export function recordButton({ label, again = 'Yeniden kaydet', onRecorded, onError, maxSeconds = 60, className = 'small' }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  let active = null;
  let timer = null;
  const finish = async () => {
    const current = active;
    if (!current) return;
    active = null;
    clearTimeout(timer);
    button.disabled = true;
    try {
      await onRecorded(await current.stop());
      button.textContent = again;
    } catch (err) {
      onError(err);
      button.textContent = label;
    } finally {
      button.disabled = false;
      button.classList.remove('recording');
    }
  };
  button.addEventListener('click', async () => {
    if (active) return finish();
    try {
      active = await startRecording();
      button.textContent = '■ Kaydı bitir';
      button.classList.add('recording');
      timer = setTimeout(finish, maxSeconds * 1000);
    } catch {
      onError(new Error('Mikrofona erişilemedi. Cihaz ayarlarından izin ver.'));
    }
    return undefined;
  });
  return button;
}
