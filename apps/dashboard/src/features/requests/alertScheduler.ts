export interface AlertItem {
  id: string;
  phrase: string;
}

export interface AlertAnnouncementEvent {
  id: string;
  phrase: string;
  isFirst: boolean;
}

export interface RequestAlertSchedulerOptions {
  intervalMs?: number;
  onAnnounce: (event: AlertAnnouncementEvent, done: () => void) => void;
}

interface TrackedAlert {
  id: string;
  phrase: string;
  timerId: ReturnType<typeof setTimeout> | null;
  announcedOnce: boolean;
}

export class RequestAlertScheduler {
  private readonly intervalMs: number;
  private readonly onAnnounce: (event: AlertAnnouncementEvent, done: () => void) => void;
  private readonly tracked = new Map<string, TrackedAlert>();
  private queue: Array<{ id: string; phrase: string; isFirst: boolean }> = [];
  private isSpeaking = false;
  private soundEnabled = false;
  private disposed = false;

  constructor(options: RequestAlertSchedulerOptions) {
    this.intervalMs = options.intervalMs ?? 60_000;
    this.onAnnounce = options.onAnnounce;
  }

  public setSoundEnabled(enabled: boolean): void {
    if (this.disposed || this.soundEnabled === enabled) {
      return;
    }
    this.soundEnabled = enabled;

    if (!enabled) {
      this.queue = [];
      this.isSpeaking = false;
      for (const entry of this.tracked.values()) {
        this.clearTimer(entry);
      }
      return;
    }

    // Sound was just enabled: announce all currently open requests sequentially.
    for (const entry of this.tracked.values()) {
      this.enqueue(entry, !entry.announcedOnce);
      this.scheduleNext(entry);
    }
    this.drainQueue();
  }

  public syncOpenRequests(items: AlertItem[]): void {
    if (this.disposed) {
      return;
    }

    const nextIds = new Set(items.map((item) => item.id));

    // Remove closed / done requests
    for (const [id, entry] of this.tracked.entries()) {
      if (!nextIds.has(id)) {
        this.clearTimer(entry);
        this.tracked.delete(id);
        this.queue = this.queue.filter((q) => q.id !== id);
      }
    }

    // Add newly opened requests or update phrases
    for (const item of items) {
      const existing = this.tracked.get(item.id);
      if (existing) {
        existing.phrase = item.phrase;
        continue;
      }

      const entry: TrackedAlert = {
        id: item.id,
        phrase: item.phrase,
        timerId: null,
        announcedOnce: false,
      };
      this.tracked.set(item.id, entry);

      if (this.soundEnabled) {
        this.enqueue(entry, true);
        this.scheduleNext(entry);
      }
    }

    if (this.soundEnabled) {
      this.drainQueue();
    }
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public getTrackedCount(): number {
    return this.tracked.size;
  }

  public dispose(): void {
    this.disposed = true;
    for (const entry of this.tracked.values()) {
      this.clearTimer(entry);
    }
    this.tracked.clear();
    this.queue = [];
    this.isSpeaking = false;
  }

  private enqueue(entry: TrackedAlert, isFirst: boolean): void {
    if (this.queue.some((q) => q.id === entry.id)) {
      return;
    }
    this.queue.push({ id: entry.id, phrase: entry.phrase, isFirst });
  }

  private scheduleNext(entry: TrackedAlert): void {
    this.clearTimer(entry);
    if (!this.soundEnabled || this.disposed) {
      return;
    }
    entry.timerId = globalThis.setTimeout(() => {
      entry.timerId = null;
      const current = this.tracked.get(entry.id);
      if (!current || !this.soundEnabled || this.disposed) {
        return;
      }
      this.enqueue(current, false);
      this.scheduleNext(current);
      this.drainQueue();
    }, this.intervalMs);
  }

  private clearTimer(entry: TrackedAlert): void {
    if (entry.timerId !== null) {
      globalThis.clearTimeout(entry.timerId);
      entry.timerId = null;
    }
  }

  private drainQueue(): void {
    if (this.isSpeaking || !this.soundEnabled || this.disposed) {
      return;
    }

    const next = this.queue.shift();
    if (!next) {
      return;
    }

    const entry = this.tracked.get(next.id);
    if (!entry) {
      this.drainQueue();
      return;
    }

    this.isSpeaking = true;
    entry.announcedOnce = true;

    let finished = false;
    const done = (): void => {
      if (finished) {
        return;
      }
      finished = true;
      this.isSpeaking = false;
      if (!this.disposed && this.soundEnabled) {
        this.drainQueue();
      }
    };

    this.onAnnounce(
      {
        id: next.id,
        phrase: entry.phrase,
        isFirst: next.isFirst,
      },
      done,
    );
  }
}
