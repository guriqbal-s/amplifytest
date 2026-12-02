/**
 * Tiny in-process TTL cache with in-flight de-duplication.
 * Works per server instance; pair it with CDN Cache-Control headers
 * (set on each API route) for cross-instance caching.
 */
interface Entry<T> {
  value: T;
  expires: number;
}

export class TTLCache<T> {
  private store = new Map<string, Entry<T>>();
  private inflight = new Map<string, Promise<T>>();

  constructor(private maxEntries = 500) {}

  get(key: string): T | undefined {
    const e = this.store.get(key);
    if (!e) return undefined;
    if (e.expires < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return e.value;
  }

  set(key: string, value: T, ttlMs: number) {
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expires: Date.now() + ttlMs });
  }

  async wrap(key: string, ttlMs: number, fn: () => Promise<T>): Promise<{ value: T; hit: boolean }> {
    const hit = this.get(key);
    if (hit !== undefined) return { value: hit, hit: true };
    let p = this.inflight.get(key);
    if (!p) {
      p = fn()
        .then((v) => {
          this.set(key, v, ttlMs);
          return v;
        })
        .finally(() => this.inflight.delete(key));
      this.inflight.set(key, p);
    }
    return { value: await p, hit: false };
  }
}
