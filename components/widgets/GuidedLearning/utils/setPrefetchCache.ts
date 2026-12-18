interface CacheEntry<T> {
  version?: number;
  promise: Promise<T>;
}

export class SetPrefetchCache<T> {
  private cache = new Map<string, CacheEntry<T>>();

  async fetch(
    setId: string,
    fetcher: () => Promise<T>,
    version?: number
  ): Promise<T> {
    const entry = this.cache.get(setId);
    if (entry && (version === undefined || entry.version === version)) {
      try {
        return await entry.promise;
      } catch {
        const current = this.cache.get(setId);
        if (current === entry) this.cache.delete(setId);
        else if (current) return this.fetch(setId, fetcher, version);
      }
    }
    const next: CacheEntry<T> = { version, promise: fetcher() };
    this.cache.set(setId, next);
    try {
      return await next.promise;
    } catch (err) {
      if (this.cache.get(setId) === next) this.cache.delete(setId);
      throw err;
    }
  }

  invalidate(setId: string): void {
    this.cache.delete(setId);
  }

  has(setId: string): boolean {
    return this.cache.has(setId);
  }
}
