let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

/** Call from a user gesture so browsers allow later background pings. */
export function unlockAudio() {
  const c = getCtx();
  if (c && c.state === 'suspended') void c.resume();
}

/** Subtle sonar ping: sine sweep 1400→900 Hz with exponential decay plus a faint echo. */
export function sonarPing(volume = 0.12) {
  const c = getCtx();
  if (!c || c.state !== 'running') return;
  const t0 = c.currentTime;
  const blip = (start: number, gainPeak: number) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1400, start);
    osc.frequency.exponentialRampToValueAtTime(900, start + 0.9);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.1);
    osc.connect(gain).connect(c.destination);
    osc.start(start);
    osc.stop(start + 1.15);
  };
  blip(t0, volume);
  blip(t0 + 0.32, volume * 0.3);
}
