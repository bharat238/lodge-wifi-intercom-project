let ringInterval: number | null = null;
let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => undefined);
  }
  return sharedCtx;
}

function playTwoToneChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const tones = [
      { freq: 659.25, start: now, duration: 0.18 },
      { freq: 523.25, start: now + 0.22, duration: 0.28 },
    ];
    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, t.start);
      gain.gain.setValueAtTime(0.001, t.start);
      gain.gain.exponentialRampToValueAtTime(0.12, t.start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t.start + t.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t.start);
      osc.stop(t.start + t.duration + 0.02);
    }
  } catch {
    // Audio playback may be blocked until first user gesture
  }
}

export function startDeskRingtone(): void {
  stopDeskRingtone();
  playTwoToneChime();
  ringInterval = window.setInterval(() => {
    playTwoToneChime();
  }, 2400);
}

export function stopDeskRingtone(): void {
  if (ringInterval !== null) {
    window.clearInterval(ringInterval);
    ringInterval = null;
  }
}

export async function checkMicPermission(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  if (typeof navigator === 'undefined') return 'unknown';
  try {
    if (navigator.permissions?.query) {
      const result = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      if (result.state === 'granted' || result.state === 'denied' || result.state === 'prompt') {
        return result.state;
      }
    }
  } catch {
    // Permissions API not supported for microphone on some browsers
  }
  return 'prompt';
}

export async function requestMicAccess(): Promise<MediaStream | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return null;
  }
  return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
}
