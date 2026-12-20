import { describe, expect, it } from 'vitest';
import { retuneSteps } from './tuning';

describe('retuneSteps', () => {
  it('asks for nothing in standard tuning', () => {
    expect(retuneSteps([28, 33, 38, 43])).toEqual([]);
  });

  it('names the one string to lower for drop D', () => {
    expect(retuneSteps([26, 33, 38, 43])).toEqual(['E string down a whole step to D']);
  });

  it('lists every string when the whole bass is tuned down', () => {
    expect(retuneSteps([27, 32, 37, 42])).toEqual([
      'E string down a half step to D#',
      'A string down a half step to G#',
      'D string down a half step to C#',
      'G string down a half step to F#',
    ]);
  });
});
