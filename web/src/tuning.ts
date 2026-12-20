import { noteName } from './theme';

const STANDARD = [28, 33, 38, 43]; // E A D G

/** What to do to a bass in standard tuning to match this one, one line per string that changes. */
export function retuneSteps(strings: number[]): string[] {
  const steps: string[] = [];
  strings.forEach((pitch, string) => {
    const change = pitch - STANDARD[string];
    if (change === 0) return;
    const distance = Math.abs(change) === 1 ? 'a half step' : Math.abs(change) === 2 ? 'a whole step' : `${Math.abs(change)} half steps`;
    steps.push(`${noteName(STANDARD[string])} string ${change < 0 ? 'down' : 'up'} ${distance} to ${noteName(pitch)}`);
  });
  return steps;
}
