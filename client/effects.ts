// Feedback effects: vibration, optional sounds (off by default), winner confetti.
import { prefs, savePrefs } from './storage.ts';

export function vibrate(pattern: number | number[]): void {
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

// ---- sounds: tiny synthesized beeps, no audio files ---------------------------------------

let audio: AudioContext | null = null;
export const soundOn = (): boolean => !!prefs().sound;

export function toggleSound(): boolean {
  savePrefs({ sound: !soundOn() });
  if (soundOn()) play('ok'); // also unlocks audio on iOS (needs a user gesture)
  return soundOn();
}

type Tone = [frequency: number, start: number, duration: number];
const TONES: Record<string, Tone[]> = {
  ok: [[660, 0, 0.09], [990, 0.09, 0.14]],
  ko: [[220, 0, 0.18], [180, 0.12, 0.22]],
  tick: [[880, 0, 0.05]],
  win: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.25]],
};

export function play(name: keyof typeof TONES): void {
  const tones = TONES[name];
  if (!soundOn() || !tones) return;
  try {
    audio ??= new AudioContext();
    const now = audio.currentTime;
    for (const [freq, start, dur] of tones) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.18, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain).connect(audio.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    }
  } catch { /* audio not available */ }
}

// ---- confetti (skipped when the player prefers less motion) ---------------------------------

const CONFETTI = ['#d1495b', '#edae49', '#00798c', '#30638e', '#003d5b', '#66a182'];

export function celebrate(): void {
  play('win');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 70; i++) {
    const bit = document.createElement('i');
    bit.style.left = `${Math.random() * 100}%`;
    bit.style.background = CONFETTI[i % CONFETTI.length] ?? '#d1495b';
    bit.style.animationDelay = `${Math.random() * 0.6}s`;
    bit.style.animationDuration = `${2 + Math.random() * 1.5}s`;
    bit.style.transform = `rotate(${Math.random() * 360}deg)`;
    layer.append(bit);
  }
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 4000);
}
