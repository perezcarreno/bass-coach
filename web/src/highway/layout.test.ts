import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import { HOME, firstAtOrAfter, fretCenter, fretsNeeded, glided, openColumn, steadyWindow, stringRow } from './layout';

const note = (t: number, fret: number, d = 0.5): Note => ({ t, d, fret, pitch: 28 + fret, name: '', string: 0, legato: false });
describe('fretsNeeded', () => {
  it('covers the frets of the notes coming up', () => {
    expect(fretsNeeded([note(1, 3), note(2, 9)], 0, 4)).toEqual({ lo: 2, hi: 9 });
  });

  it('ignores open strings and notes outside the time span', () => {
    expect(fretsNeeded([note(1, 0), note(2, 12), note(9, 20)], 0, 4)).toEqual({ lo: 11, hi: 12 });
  });

  it('includes a note still ringing from before', () => {
    expect(fretsNeeded([note(0, 3, 2), note(3, 5)], 1, 4)).toEqual({ lo: 2, hi: 5 });
  });

  it('needs nothing when only open strings are coming', () => {
    expect(fretsNeeded([note(1, 0)], 0, 4)).toBeNull();
  });
});

describe('steadyWindow', () => {
  it('stays put while the notes fit', () => {
    expect(steadyWindow(HOME, { lo: 1, hi: 7 })).toEqual(HOME);
    expect(steadyWindow({ lo: 3, hi: 11 }, { lo: 4, hi: 9 })).toEqual({ lo: 3, hi: 11 });
  });

  it('moves only as far as a note outside the view needs', () => {
    expect(steadyWindow(HOME, { lo: 8, hi: 10 })).toEqual({ lo: 2, hi: 10 });
    expect(steadyWindow({ lo: 6, hi: 14 }, { lo: 2, hi: 4 })).toEqual({ lo: 2, hi: 10 });
  });

  it('grows wider only when the notes are spread further than the usual span', () => {
    expect(steadyWindow(HOME, { lo: 0, hi: 11 })).toEqual({ lo: 0, hi: 11 });
  });

  it('returns to the usual span once the spread notes have passed', () => {
    expect(steadyWindow({ lo: 0, hi: 11 }, { lo: 1, hi: 5 })).toEqual(HOME);
    expect(steadyWindow({ lo: 0, hi: 11 }, null)).toEqual(HOME);
  });

  it('stays on the neck at the top', () => {
    expect(steadyWindow(HOME, { lo: 23, hi: 24 })).toEqual({ lo: 16, hi: 24 });
  });

  it('keeps the view when nothing fretted is coming', () => {
    expect(steadyWindow({ lo: 6, hi: 14 }, null)).toEqual({ lo: 6, hi: 14 });
  });
});

describe('positions', () => {
  it('puts a note in the middle of its fret', () => {
    expect(fretCenter(1)).toBe(0.5);
    expect(fretCenter(5)).toBe(4.5);
  });

  it('draws the low string at the bottom unless flipped', () => {
    expect(stringRow(0, 4, false)).toBe(0);
    expect(stringRow(0, 4, true)).toBe(3);
  });

  it('finds the first note at or after a moment', () => {
    const notes = [note(1, 1), note(2, 1), note(2, 3), note(5, 1)];
    expect(firstAtOrAfter(notes, 0)).toBe(0);
    expect(firstAtOrAfter(notes, 2)).toBe(1);
    expect(firstAtOrAfter(notes, 2.5)).toBe(3);
    expect(firstAtOrAfter(notes, 9)).toBe(4);
  });

  it('puts open strings one column left of the view', () => {
    expect(openColumn(0)).toBe(-0.5);
    expect(openColumn(2)).toBe(1.5);
  });
});

describe('glided', () => {
  const run = (seconds: number, perSecond = 60) => {
    let state = { value: 0, speed: 0 };
    const seen = [state.value];
    for (let frame = 0; frame < seconds * perSecond; frame++) seen.push((state = glided(state, 10, 1.6, 1 / perSecond)).value);
    return seen;
  };

  it('starts slowly, with no jump on the first frame', () => {
    expect(run(0.05)[1]).toBeLessThan(0.01);
  });

  it('arrives without going past the target', () => {
    const seen = run(8);
    expect(Math.max(...seen)).toBeLessThanOrEqual(10);
    expect(seen[seen.length - 1]).toBeCloseTo(10, 2);
  });

  it('takes a few seconds, so the view never darts', () => {
    expect(run(1).pop()).toBeLessThan(5);
  });

  it('gives the same motion at any frame rate', () => {
    expect(run(2, 30).pop()).toBeCloseTo(run(2, 120).pop()!, 6);
  });
});
