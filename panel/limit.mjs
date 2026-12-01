// Fixed-window limiter for a single-process panel. Enough to slow down login brute force and form spam;
// a multi-instance deployment should move this to a shared store.
const hits = new Map();

export function allow(key, max, windowMs) {
  const now = Date.now();
  const slot = now - (now % windowMs);
  const bucket = `${key}:${slot}`;
  const count = (hits.get(bucket) ?? 0) + 1;
  hits.set(bucket, count);
  if (hits.size > 5000) {
    for (const k of hits.keys()) {
      if (!k.endsWith(`:${slot}`)) hits.delete(k);
    }
  }
  return count <= max;
}
