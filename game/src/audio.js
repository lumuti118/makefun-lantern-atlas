// audio.js — tiny WebAudio synth: footsteps, pickups, doors, warden stings
// and a soft lantern crackle. No audio files, everything is oscillators
// and filtered noise. M toggles mute; the context starts on first input.

let ctx = null;
let muted = false;
let master = null;

export function audioInit() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    startCrackle();
  } catch (e) { ctx = null; }
}

export function audioToggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export function audioMuted() { return muted; }

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain); gain.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, vol, filterFreq) {
  if (!ctx || muted) return;
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = filterFreq;
  const gain = ctx.createGain(); gain.gain.value = vol;
  src.connect(filter); filter.connect(gain); gain.connect(master);
  src.start();
}

function startCrackle() {
  // A faint, irregular lantern crackle under everything.
  const tick = () => {
    if (!ctx) return;
    if (!muted && Math.random() < 0.7) noiseBurst(0.03, 0.012, 2600);
    setTimeout(tick, 140 + Math.random() * 420);
  };
  tick();
}

export const sfx = {
  step() { noiseBurst(0.05, 0.05, 700); },
  splash() { noiseBurst(0.16, 0.12, 1200); },
  coin(combo = 0) { tone(880 + combo * 60, 0.12, 'triangle', 0.16, 1320 + combo * 60); },
  relic() { tone(660, 0.18, 'triangle', 0.2); tone(990, 0.24, 'triangle', 0.2, null, 0.09); tone(1320, 0.3, 'sine', 0.16, null, 0.18); },
  key() { tone(523, 0.14, 'square', 0.08); tone(784, 0.2, 'square', 0.08, null, 0.1); },
  door() { noiseBurst(0.3, 0.16, 400); tone(140, 0.35, 'sawtooth', 0.06, 90); },
  oil() { tone(440, 0.16, 'sine', 0.16, 660); },
  hurt() { tone(220, 0.28, 'sawtooth', 0.2, 110); noiseBurst(0.2, 0.14, 900); },
  spike() { tone(1200, 0.1, 'square', 0.1, 500); },
  wardenSpot() { tone(98, 0.5, 'sawtooth', 0.14, 147); tone(104, 0.5, 'sawtooth', 0.1, 156, 0.05); },
  unlock() { tone(392, 0.16, 'triangle', 0.18); tone(587, 0.16, 'triangle', 0.18, null, 0.12); tone(784, 0.34, 'triangle', 0.2, null, 0.24); },
  clear() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.32, 'triangle', 0.18, null, i * 0.13)); },
  gameOver() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.42, 'triangle', 0.18, null, i * 0.2)); },
  upgrade() { tone(587, 0.2, 'triangle', 0.18); tone(880, 0.34, 'triangle', 0.18, null, 0.12); },
  click() { tone(700, 0.06, 'triangle', 0.1); },
  denied() { tone(180, 0.16, 'square', 0.09, 140); },
};
