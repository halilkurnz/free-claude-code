// Video dosyalarından kare okuma (cihazın kendi çözücüsüyle). Kullanıcının videoları ve stok klipler için.
import { Input, BlobSource, ALL_FORMATS, CanvasSink } from '../../vendor/mediabunny.min.mjs';

async function openTrack(blob) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('Dosyada görüntü yok.');
  if (!(await track.canDecode())) throw new Error('Bu video biçimi bu cihazda açılamıyor. MP4 (H.264) ya da WebM dene.');
  return { input, track };
}

export async function probeVideo(blob) {
  const { input, track } = await openTrack(blob);
  const first = await track.getFirstTimestamp();
  const duration = (await input.computeDuration()) - first;
  if (!(duration > 0.2)) throw new Error('Video çok kısa.');
  return { duration, first, width: track.displayWidth, height: track.displayHeight };
}

// Bir klibin [start, start+length] aralığını sırayla okur; aralıktan uzun sahnede başa döner.
export class ClipReader {
  constructor(blob, { start = 0, length = 0 } = {}) {
    this.blob = blob;
    this.start = start;
    this.length = length;
    this.current = null;
    this.next = null;
    this.iterator = null;
  }

  async open() {
    const { input, track } = await openTrack(this.blob);
    const first = await track.getFirstTimestamp();
    const total = (await input.computeDuration()) - first;
    this.from = first + Math.min(Math.max(0, this.start), Math.max(0, total - 0.2));
    this.span = Math.max(0.2, Math.min(this.length || total, first + total - this.from));
    this.sink = new CanvasSink(track, { poolSize: 4 });
  }

  async seek(time) {
    await this.iterator?.return();
    this.iterator = this.sink.canvases(time, this.from + this.span);
    this.current = (await this.iterator.next()).value || this.current;
    this.next = (await this.iterator.next()).value || null;
  }

  // Sahnenin başından geçen süreye karşılık gelen kare.
  async frameAt(elapsed) {
    if (!this.sink) await this.open();
    const time = this.from + (Math.max(0, elapsed) % this.span);
    if (!this.current || time < this.current.timestamp - 0.001 || time > this.current.timestamp + 2) await this.seek(time);
    while (this.next && this.next.timestamp <= time) {
      this.current = this.next;
      this.next = (await this.iterator.next()).value || null;
    }
    if (!this.current) throw new Error('Video karesi okunamadı.');
    return this.current.canvas;
  }

  async close() {
    await this.iterator?.return().catch(() => {});
    this.iterator = null;
    this.current = null;
    this.next = null;
  }
}

// Kullanıcının videosundan tek kare (resim olarak kullanmak için).
export async function stillFrame(blob, at) {
  const reader = new ClipReader(blob, { start: at, length: 0.5 });
  const canvas = await reader.frameAt(0);
  const bitmap = await createImageBitmap(canvas);
  await reader.close();
  return bitmap;
}
