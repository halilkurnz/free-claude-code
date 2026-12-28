// Video üretimi gibi uzun işler sırayla çalışır; ilerleme alt çubukta görünür.
const listeners = new Set();
let chain = Promise.resolve();

export const jobs = {
  current: null,
  waiting: 0,

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  notify() {
    for (const fn of listeners) fn(jobs.current);
  },

  get busy() {
    return jobs.current !== null || jobs.waiting > 0;
  },

  run(label, task) {
    jobs.waiting += 1;
    const next = chain.then(async () => {
      jobs.waiting -= 1;
      const controller = new AbortController();
      jobs.current = { label, step: label, progress: 0, cancel: () => controller.abort(new DOMException('İptal edildi', 'AbortError')) };
      jobs.notify();
      const onProgress = (step, progress) => {
        if (!jobs.current) return;
        jobs.current.step = step;
        jobs.current.progress = progress;
        jobs.notify();
      };
      try {
        return await task({ signal: controller.signal, onProgress });
      } finally {
        jobs.current = null;
        jobs.notify();
      }
    });
    chain = next.catch(() => {});
    return next;
  },
};
