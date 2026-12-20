import { describe, expect, it } from 'vitest';
import { History, likelyFret, noteAt, refretted, replaced, resized, restrung, shifted } from './edits';

const TUNING = [28, 33, 38, 43]; // E A D G
const a = noteAt(1, 0.5, 0, 5, TUNING); // A on the E string

describe('notes', () => {
  it('takes its pitch and name from the string and fret', () => {
    expect(a).toMatchObject({ pitch: 33, name: 'A', string: 0, fret: 5 });
  });

  it('moves along the same string by frets', () => {
    expect(refretted(a, 2, TUNING)).toMatchObject({ fret: 7, pitch: 35, name: 'B' });
    expect(refretted(a, -6, TUNING)).toBeNull();
  });

  it('keeps its pitch when moved to another string', () => {
    expect(restrung(a, 1, TUNING)).toMatchObject({ string: 1, fret: 0, pitch: 33 });
  });

  it('cannot move to a string that does not reach the pitch', () => {
    expect(restrung(a, 2, TUNING)).toBeNull();
    expect(restrung(a, 9, TUNING)).toBeNull();
  });

  it('stays inside the song when shifted in time', () => {
    expect(shifted(a, 0.25, 10).t).toBe(1.25);
    expect(shifted(a, -5, 10).t).toBe(0);
    expect(shifted(a, 50, 10).t).toBe(9.5);
  });

  it('cannot be resized to nothing', () => {
    expect(resized(a, 0.8).d).toBe(0.8);
    expect(resized(a, -1).d).toBe(0.04);
  });
});

describe('note lists', () => {
  const b = noteAt(3, 0.5, 1, 2, TUNING);

  it('swaps one note and keeps time order', () => {
    const moved = shifted(a, 4, 10);
    expect(replaced([a, b], a, moved)).toEqual([b, moved]);
  });

  it('removes a note', () => {
    expect(replaced([a, b], a, null)).toEqual([b]);
  });

  it('guesses the fret for a new note from the nearest note on that string', () => {
    const far = noteAt(9, 0.5, 0, 12, TUNING);
    expect(likelyFret([a, b, far], 0, 2)).toBe(5);
    expect(likelyFret([a, b, far], 0, 8)).toBe(12);
    expect(likelyFret([a, b, far], 3, 2)).toBe(0);
  });
});

describe('History', () => {
  it('steps back and forward through versions', () => {
    const history = new History('one');
    history.push('two');
    history.push('three');
    expect(history.undo()).toBe(true);
    expect(history.current).toBe('two');
    expect(history.redo()).toBe(true);
    expect(history.current).toBe('three');
  });

  it('has nothing to undo at the start and nothing to redo after a new change', () => {
    const history = new History('one');
    expect(history.undo()).toBe(false);
    history.push('two');
    history.undo();
    history.push('other');
    expect(history.redo()).toBe(false);
    expect(history.current).toBe('other');
  });
});
