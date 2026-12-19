interface RateLimitEntry {
  count: number;
  resetsAt: number;
}

export class GuestRateLimiter {
  private readonly entries = new Map<string, RateLimitEntry>();

  consume(key: string, limit: number, windowMs: number, now: number): number | null {
    const retryAfter = this.retryAfter(key, limit, now);
    if (retryAfter !== null) {
      return retryAfter;
    }

    let entry = this.entries.get(key);
    if (!entry && this.entries.size >= 10_000) {
      for (const [storedKey, value] of this.entries) {
        if (value.resetsAt <= now) {
          this.entries.delete(storedKey);
        }
      }
      if (this.entries.size >= 10_000) {
        return Math.ceil(windowMs / 1000);
      }
    }
    if (!entry || entry.resetsAt <= now) {
      entry = { count: 0, resetsAt: now + windowMs };
      this.entries.set(key, entry);
    }
    entry.count += 1;
    return null;
  }

  retryAfter(key: string, limit: number, now: number): number | null {
    const entry = this.entries.get(key);
    if (!entry || entry.resetsAt <= now || entry.count < limit) {
      return null;
    }
    return Math.max(1, Math.ceil((entry.resetsAt - now) / 1000));
  }
}
