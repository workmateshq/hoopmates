/**
 * Sound effects. Most are synthesised with WebAudio; the swish and the buzzer
 * are recordings (src/sfx), with the synth versions as a fallback until they
 * have loaded. The context starts on the first tap or key, which is when
 * browsers allow sound.
 */
import swishUrl from '../sfx/swish.mp3';
import buzzerUrl from '../sfx/buzzer.mp3';
let ac: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
const SFX_GAIN = 0.8;
let sfxOn = true;
/** the sound-effects toggle: every effect goes through `master` */
export function setSfxOn(on: boolean) {
  sfxOn = on;
  if (master) master.gain.value = on ? SFX_GAIN : 0;
}

function ctx(): AudioContext | null {
  if (!ac) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = sfxOn ? SFX_GAIN : 0;
    const comp = ac.createDynamicsCompressor();
    master.connect(comp).connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') void ac.resume();
  return ac;
}

/** recorded samples, decoded once the context exists */
const samples: Record<'swish' | 'buzzer', AudioBuffer | null> = { swish: null, buzzer: null };
let samplesLoading = false;
function loadSamples(a: AudioContext) {
  if (samplesLoading) return;
  samplesLoading = true;
  for (const [k, url] of [['swish', swishUrl], ['buzzer', buzzerUrl]] as const) {
    fetch(url).then((r) => r.arrayBuffer()).then((b) => a.decodeAudioData(b))
      .then((buf) => { samples[k] = buf; })
      .catch(() => { /* keep the synth version */ });
  }
}

/** play a recorded sample; false if it isn't ready (so the caller can synth one) */
function sample(k: keyof typeof samples, vol: number, rate = 1): boolean {
  const a = ctx(), buf = samples[k];
  if (!a || !master || !buf) return false;
  const src = a.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = a.createGain();
  g.gain.value = vol;
  src.connect(g).connect(master);
  src.start();
  return true;
}

export function unlockAudio() {
  const kick = () => { const a = ctx(); if (a) loadSamples(a); };
  addEventListener('pointerdown', kick, { capture: true });
  addEventListener('keydown', kick, { capture: true });
}

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function noise(t: number, dur: number, type: BiquadFilterType, freq: number, q: number, peak: number, attack = 0.005) {
  const a = ctx(); if (!a || !master || !noiseBuf) return;
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = a.createGain();
  env(g, t, peak, attack, dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, attack + dur + 0.05);
}

function tone(t: number, freq: number, dur: number, type: OscillatorType, peak: number, attack = 0.004, glideTo = 0) {
  const a = ctx(); if (!a || !master) return;
  const o = a.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  const g = a.createGain();
  env(g, t, peak, attack, dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + attack + dur + 0.05);
}

const now = () => (ctx()?.currentTime ?? 0);

/** volume for a sound in someone else's cage */
let far = 1;
export function setFar(v: number) { far = v; }

export const Sfx = {
  /** the net: a soft airy whoosh */
  swish(clean: boolean) {
    // a hair of pitch variation so a run of baskets doesn't sound looped
    if (sample('swish', (clean ? 1 : 0.75) * far, 0.96 + Math.random() * 0.08)) return;
    const t = now();
    noise(t, clean ? 0.32 : 0.24, 'bandpass', 3800, 0.9, (clean ? 0.5 : 0.32) * far, 0.02);
    noise(t + 0.03, 0.2, 'highpass', 6500, 0.7, 0.18 * far, 0.02);
  },
  /** ball on the rim: a metallic clank, louder the harder it hits */
  rim(speed: number) {
    const t = now(), v = Math.min(1, speed / 5) * far;
    for (const [f, a] of [[930, 0.32], [1530, 0.22], [2410, 0.14], [3270, 0.08]] as const) tone(t, f * (0.98 + Math.random() * 0.04), 0.42, 'sine', a * v, 0.002);
    noise(t, 0.05, 'highpass', 3000, 0.7, 0.25 * v);
  },
  /** ball on the backboard: a hollow thud */
  board(speed: number) {
    const t = now(), v = Math.min(1, speed / 6) * far;
    tone(t, 190, 0.16, 'sine', 0.55 * v, 0.002, 120);
    noise(t, 0.08, 'lowpass', 1400, 0.8, 0.35 * v);
  },
  /** ball on the ramp */
  bounce(speed: number) {
    const t = now(), v = Math.min(1, speed / 5) * far;
    tone(t, 120, 0.12, 'sine', 0.5 * v, 0.002, 70);
    noise(t, 0.04, 'lowpass', 800, 0.7, 0.25 * v);
  },
  /** ball dropping into the trough */
  roll() {
    const t = now();
    noise(t, 0.25, 'lowpass', 500, 0.6, 0.12 * far, 0.04);
  },
  score(points: number) {
    const t = now();
    tone(t, 880, 0.12, 'triangle', 0.2);
    tone(t + 0.08, points >= 3 ? 1480 : 1320, 0.18, 'triangle', 0.2);
  },
  fire() {
    const t = now();
    for (let i = 0; i < 4; i++) tone(t + i * 0.06, 660 * Math.pow(1.26, i), 0.14, 'square', 0.08);
  },
  beep(go = false) {
    const t = now();
    tone(t, go ? 1320 : 880, go ? 0.4 : 0.16, 'square', 0.16);
  },
  buzzer() {
    if (sample('buzzer', 0.9)) return;
    const t = now();
    tone(t, 155, 1.1, 'sawtooth', 0.32, 0.01);
    tone(t, 158, 1.1, 'square', 0.16, 0.01);
  },
  ui() {
    tone(now(), 1100, 0.05, 'triangle', 0.12);
  },
};
