import type { Note } from '../types';

const HARMONICS = [1, 0.6, 0.45, 0.3, 0.2, 0.12]; // upper partials so low notes are audible on small speakers
const FADE_SECONDS = 0.008;
const DECAY_PER_SECOND = 1.2;
const LEVEL = 0.22;

export function frequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

/**
 * A plain tone for every note, as samples. `speed` is the share of full speed (0.7 for 70 percent):
 * note times stretch with it and pitches stay put, matching the slowed recording.
 */
export function renderTones(notes: Note[], duration: number, speed: number, rate: number): Float32Array {
  const samples = new Float32Array(Math.ceil((duration / speed) * rate) + 1);
  for (const note of notes) {
    addTone(samples, note.t / speed, note.d / speed, frequency(note.pitch), rate);
  }
  return samples;
}

function addTone(samples: Float32Array, start: number, length: number, hertz: number, rate: number): void {
  const first = Math.floor(start * rate);
  const count = Math.min(Math.floor(length * rate), samples.length - first);
  const fade = Math.max(1, Math.min(Math.floor(FADE_SECONDS * rate), count >> 1));
  for (let i = 0; i < count; i++) {
    const seconds = i / rate;
    let value = 0;
    for (let k = 0; k < HARMONICS.length; k++) {
      value += HARMONICS[k] * Math.sin(2 * Math.PI * hertz * (k + 1) * seconds);
    }
    const edge = Math.min(1, i / fade, (count - 1 - i) / fade);
    samples[first + i] += LEVEL * value * edge * Math.exp(-DECAY_PER_SECOND * seconds);
  }
}
