// Synthesized Web Audio API notification sounds (works offline, no external audio files)

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function bindAudioUnlock(): () => void {
  if (typeof window === 'undefined' || unlockBound) return () => {};
  unlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  return () => {
    unlockBound = false;
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  peakGain: number
) {
  const start = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

/**
 * Urgent double-bell chime for incoming Online Orders.
 */
export function playOnlineOrderSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const playSequence = () => {
    // High-pitched two-pulse kitchen/order bell (A5 -> E6, repeated)
    scheduleTone(ctx, 880, 0.0, 0.16, 'triangle', 0.28);
    scheduleTone(ctx, 1318.5, 0.13, 0.24, 'triangle', 0.3);
    scheduleTone(ctx, 880, 0.42, 0.16, 'triangle', 0.28);
    scheduleTone(ctx, 1318.5, 0.55, 0.32, 'triangle', 0.32);
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(playSequence).catch(() => {});
  } else {
    playSequence();
  }
}

/**
 * Warm ascending confirmation chime for Accepted / Approved Demands.
 */
export function playDemandAcceptedSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const playSequence = () => {
    // Soft major triad chime (C5 -> E5 -> G5)
    scheduleTone(ctx, 523.25, 0.0, 0.18, 'sine', 0.24);
    scheduleTone(ctx, 659.25, 0.14, 0.18, 'sine', 0.24);
    scheduleTone(ctx, 783.99, 0.28, 0.36, 'sine', 0.28);
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(playSequence).catch(() => {});
  } else {
    playSequence();
  }
}
