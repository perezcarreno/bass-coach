import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import { frequency, renderTones } from './tones';

const note = (t: number, d: number, pitch: number): Note => ({ t, d, pitch, name: '', string: 0, fret: 0, legato: false });
const loudest = (samples: Float32Array, from: number, to: number) =>
  samples.slice(from, to).reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);

describe('frequency', () => {
  it('gives concert pitch for A4 and the low E of a bass', () => {
    expect(frequency(69)).toBeCloseTo(440);
    expect(frequency(28)).toBeCloseTo(41.2, 1);
  });
});

describe('renderTones', () => {
  const rate = 1000;

  it('sounds only while a note is held', () => {
    const samples = renderTones([note(1, 0.5, 45)], 3, 1, rate);
    expect(loudest(samples, 0, 1000)).toBe(0);
    expect(loudest(samples, 1000, 1500)).toBeGreaterThan(0.05);
    expect(loudest(samples, 1500, 3000)).toBe(0);
  });

  it('stretches note times when the song is slowed', () => {
    const samples = renderTones([note(1, 0.5, 45)], 3, 0.5, rate);
    expect(samples.length).toBe(6001);
    expect(loudest(samples, 0, 2000)).toBe(0);
    expect(loudest(samples, 2000, 3000)).toBeGreaterThan(0.05);
    expect(loudest(samples, 3000, 6000)).toBe(0);
  });

  it('starts and ends each note without a click', () => {
    const samples = renderTones([note(1, 0.5, 45)], 3, 1, rate);
    expect(Math.abs(samples[1000])).toBeLessThan(0.01);
    expect(Math.abs(samples[1499])).toBeLessThan(0.01);
  });
});
