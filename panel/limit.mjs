// Fixed-window limiter for a single-process panel. Enough to slow down login brute force and form spam;
// a multi-instance deployment should move this to a shared store.
const hits = new Map();
const MAX_BUCKETS = 5000;

export function allow(key, max, windowMs) {
  const now = Date.now();
  const slot = now - (now % windowMs);
  const bucket = `${key}:${slot}`;
  const current = hits.get(bucket);
  const count = (current?.count ?? 0) + 1;
  hits.set(bucket, { count, expires: slot + windowMs });
  if (hits.size > MAX_BUCKETS) {
    for (const [k, v] of hits) {
      if (v.expires <= now) hits.delete(k);
    }
    while (hits.size > MAX_BUCKETS) {
      hits.delete(hits.keys().next().value);
    }
  }
  return count <= max;
}
