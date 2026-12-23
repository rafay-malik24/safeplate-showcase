/**
 * In-isolate TTL cache for public, data-wide answers (snapshots, the search catalog, lookups). Concurrent misses
 * share one query; failures aren't cached. Nothing user- or location-specific goes in here. Each isolate has
 * its own copy, which is fine: the data only changes on a data load (and the admin demo clears this isolate's).
 */
export class TtlCache {
  private readonly entries = new Map<string, { expires: number; value: Promise<unknown> }>();

  constructor(private readonly ttlMs = 10 * 60 * 1000) {}

  get<T>(key: string, load: () => Promise<T>, ttlMs = this.ttlMs): Promise<T> {
    const now = Date.now();
    const hit = this.entries.get(key);
    if (hit && hit.expires > now) return hit.value as Promise<T>;
    const value = load();
    this.entries.set(key, { expires: now + ttlMs, value });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    return value;
  }

  clear(prefix?: string) {
    if (prefix === undefined) return this.entries.clear();
    for (const k of this.entries.keys()) if (k.startsWith(prefix)) this.entries.delete(k);
  }
}

export const cache = new TtlCache();
