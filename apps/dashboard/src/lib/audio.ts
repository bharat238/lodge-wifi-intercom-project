function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export function playDingSound(): Promise<void> {
  return new Promise((resolve) => {
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) {
      resolve();
      return;
    }

    try {
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(880, now);
      gain1.gain.setValueAtTime(0.001, now);
      gain1.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.48);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(1174.66, now + 0.14);
      gain2.gain.setValueAtTime(0.001, now + 0.14);
      gain2.gain.exponentialRampToValueAtTime(0.14, now + 0.16);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.14);
      osc2.stop(now + 0.68);

      globalThis.setTimeout(() => {
        void ctx.close().catch(() => undefined);
        resolve();
      }, 720);
    } catch {
      resolve();
    }
  });
}

export function speakAnnouncement(text: string, onDone: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    const timer = globalThis.setTimeout(onDone, 500);
    return () => globalThis.clearTimeout(timer);
  }

  let finished = false;
  const finish = (): void => {
    if (finished) {
      return;
    }
    finished = true;
    globalThis.clearTimeout(safetyTimer);
    onDone();
  };

  // Fallback timeout in case browser speech engine does not fire onend
  const safetyTimer = globalThis.setTimeout(finish, 8_000);

  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    utterance.pitch = 1.0;
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
  } catch {
    finish();
  }

  return () => {
    globalThis.clearTimeout(safetyTimer);
    finished = true;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  };
}

export interface RingtoneController {
  start: () => void;
  stop: () => void;
}

export function createRingtoneController(): RingtoneController {
  let ctx: AudioContext | null = null;
  let intervalId: ReturnType<typeof globalThis.setInterval> | null = null;
  let active = false;

  const playBurst = (): void => {
    if (!ctx || !active) {
      return;
    }
    try {
      const now = ctx.currentTime;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const gain = ctx.createGain();

      oscA.type = 'sine';
      oscB.type = 'sine';
      oscA.frequency.setValueAtTime(440, now);
      oscB.frequency.setValueAtTime(480, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.04);
      gain.gain.setValueAtTime(0.09, now + 0.75);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);

      oscA.connect(gain);
      oscB.connect(gain);
      gain.connect(ctx.destination);

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + 0.9);
      oscB.stop(now + 0.9);
    } catch {
      // ignore blocked audio
    }
  };

  return {
    start(): void {
      if (active) {
        return;
      }
      const AudioCtx = getAudioContextCtor();
      if (!AudioCtx) {
        return;
      }
      try {
        ctx = new AudioCtx();
        active = true;
        playBurst();
        intervalId = globalThis.setInterval(playBurst, 2200);
      } catch {
        active = false;
        ctx = null;
      }
    },
    stop(): void {
      active = false;
      if (intervalId !== null) {
        globalThis.clearInterval(intervalId);
        intervalId = null;
      }
      if (ctx) {
        const toClose = ctx;
        ctx = null;
        void toClose.close().catch(() => undefined);
      }
    },
  };
}

/**
 * Plays a single soft, low-volume beep for call waiting so it does not interrupt an active call.
 */
export function playSoftBeep(): void {
  const AudioCtx = getAudioContextCtor();
  if (!AudioCtx) {
    return;
  }

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.05, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.24);

    globalThis.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 300);
  } catch {
    // ignore blocked audio
  }
}
