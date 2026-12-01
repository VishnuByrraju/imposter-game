let ctx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

function beep(freq: number, durationMs: number, gain = 0.02): void {
  const context = getCtx();
  const oscillator = context.createOscillator();
  const g = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = freq;
  g.gain.value = gain;
  oscillator.connect(g);
  g.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + durationMs / 1000);
}

export function playPhaseChime(): void {
  beep(560, 90);
  setTimeout(() => beep(780, 110), 120);
}

export function playWarningTick(): void {
  beep(300, 70, 0.03);
}

export function playVictoryChime(): void {
  beep(520, 80);
  setTimeout(() => beep(660, 80), 100);
  setTimeout(() => beep(820, 150), 210);
}
