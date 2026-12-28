// YouTube ücretsiz kotası (Aralık 2026): günde 100 arama isteği + diğer istekler için 10.000 birim.
// Google kotaları Pasifik saatiyle gece yarısı yenilenir.
export const LIMITS = { search: 100, units: 10000 };

const PT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });

export const ptDay = (ts = Date.now()) => PT.format(ts);

export function nextPtMidnight(ts = Date.now()) {
  const day = ptDay(ts);
  let lo = ts;
  let hi = ts + 27 * 3600e3;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (ptDay(mid) === day) lo = mid;
    else hi = mid;
  }
  return hi;
}

export function roll(usage, ts = Date.now()) {
  const day = ptDay(ts);
  if (usage.day !== day) {
    usage.day = day;
    usage.search = 0;
    usage.units = 0;
  }
  return usage;
}

export class QuotaError extends Error {
  constructor(message, retryAt) {
    super(message);
    this.code = 'QUOTA';
    this.retryAt = retryAt;
  }
}

export function spend(usage, kind, amount = 1) {
  roll(usage);
  if (usage[kind] + amount > LIMITS[kind]) {
    throw new QuotaError('YouTube günlük ücretsiz kotası doldu. Gece yarısı (Pasifik saati) yenilenecek.', nextPtMidnight());
  }
  usage[kind] += amount;
}

export function exhaust(usage, kind) {
  roll(usage);
  usage[kind] = LIMITS[kind];
}
