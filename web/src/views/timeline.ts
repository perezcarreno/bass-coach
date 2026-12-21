import { likelyFret, noteAt, refretted, replaced, resized, restrung, shifted } from '../chart/edits';
import { stringRow } from '../highway/layout';
import { INK, PAPER, STRING_COLORS, clock, noteName } from '../theme';
import type { Chart, Note } from '../types';
import { fitCanvas } from '../ui/dom';

const GUTTER = 52; // room for the string names
const RULER = 28; // the strip of time marks along the top
const PLAYHEAD = 0.3; // share of the width where the current moment sits
const EDGE = 9; // pixels at the right end of a note that resize it
const ZOOMS = [110, 190, 320, 520]; // pixels per second

export interface TimelineHost {
  notes(): Note[];
  change(notes: Note[], selected: Note | null): void;
  seek(seconds: number): void;
}

interface Drag {
  note: Note;
  x: number;
  resizing: boolean;
  moved: boolean;
}

/** The flat view of the song for fixing notes: click to select, drag to move, pull the end to resize. */
export class Timeline {
  selected: Note | null = null;
  flipped = false;

  private zoom = 1;
  private now = 0;
  private drag: Drag | null = null;
  private draft: Note[] | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly chart: Chart, private readonly host: TimelineHost) {
    canvas.addEventListener('pointerdown', (event) => this.press(event));
    canvas.addEventListener('pointermove', (event) => this.move(event));
    canvas.addEventListener('pointerup', () => this.release());
    canvas.addEventListener('dblclick', (event) => this.add(event));
    canvas.addEventListener('wheel', (event) => this.scroll(event), { passive: false });
  }

  zoomBy(steps: number): void {
    this.zoom = Math.max(0, Math.min(ZOOMS.length - 1, this.zoom + steps));
  }

  /** Runs an edit on the selected note. The edit returns the new note, or null to leave it alone. */
  edit(change: (note: Note) => Note | null): void {
    if (!this.selected) return;
    const next = change(this.selected);
    if (next) this.host.change(replaced(this.host.notes(), this.selected, next), next);
  }

  nudge(seconds: number): void {
    this.edit((note) => shifted(note, seconds, this.chart.duration));
  }

  refret(frets: number): void {
    this.edit((note) => refretted(note, frets, this.chart.tuning.strings));
  }

  restring(strings: number): void {
    this.edit((note) => restrung(note, note.string + strings, this.chart.tuning.strings));
  }

  toggleLegato(): void {
    this.edit((note) => ({ ...note, legato: !note.legato }));
  }

  remove(): void {
    if (this.selected) this.host.change(replaced(this.host.notes(), this.selected, null), null);
  }

  draw(time: number): void {
    this.now = time;
    const { width, height, pen } = fitCanvas(this.canvas);
    pen.clearRect(0, 0, width, height);
    this.drawGrid(pen, width, height);
    for (const note of this.draft ?? this.host.notes()) this.drawNote(pen, note, width);
    this.drawGutter(pen, height);
    const x = this.x(time);
    pen.fillStyle = PAPER;
    pen.fillRect(x - 1, 4, 2, height - 8);
  }

  private get scale(): number {
    return ZOOMS[this.zoom];
  }

  private x(seconds: number): number {
    return GUTTER + (this.canvas.clientWidth - GUTTER) * PLAYHEAD + (seconds - this.now) * this.scale;
  }

  private timeAt(x: number): number {
    return this.now + (x - GUTTER - (this.canvas.clientWidth - GUTTER) * PLAYHEAD) / this.scale;
  }

  private get laneHeight(): number {
    return (this.canvas.clientHeight - RULER - 10) / this.chart.tuning.strings.length;
  }

  /** Vertical middle of a string's lane. Rows count from the bottom, like the highway. */
  private y(string: number): number {
    const count = this.chart.tuning.strings.length;
    const fromTop = count - 1 - stringRow(string, count, this.flipped);
    return RULER + fromTop * this.laneHeight + this.laneHeight / 2;
  }

  private stringAt(y: number): number {
    const count = this.chart.tuning.strings.length;
    const fromTop = Math.max(0, Math.min(count - 1, Math.floor((y - RULER) / this.laneHeight)));
    const row = count - 1 - fromTop;
    return this.flipped ? count - 1 - row : row;
  }

  private box(note: Note): { left: number; right: number; top: number; bottom: number } {
    const left = this.x(note.t);
    const tall = Math.min(38, this.laneHeight - 12);
    return { left, right: Math.max(left + 16, this.x(note.t + note.d)), top: this.y(note.string) - tall / 2, bottom: this.y(note.string) + tall / 2 };
  }

  private noteUnder(x: number, y: number): Note | null {
    const notes = this.host.notes();
    for (let index = notes.length - 1; index >= 0; index--) {
      const box = this.box(notes[index]);
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return notes[index];
    }
    return null;
  }

  private drawGrid(pen: CanvasRenderingContext2D, width: number, height: number): void {
    pen.font = '500 12px "DM Mono", monospace';
    pen.textBaseline = 'middle';
    pen.textAlign = 'left';
    const first = Math.max(0, Math.floor(this.timeAt(GUTTER)));
    const labelEvery = this.scale >= 150 ? 1 : this.scale >= 80 ? 2 : 5;
    for (let second = first; this.x(second) < width && second <= this.chart.duration; second++) {
      const major = second % labelEvery === 0;
      pen.fillStyle = major ? 'rgba(233,236,255,0.55)' : 'rgba(233,236,255,0.2)';
      pen.fillRect(this.x(second), major ? 0 : RULER - 8, 1, major ? RULER : 8);
      if (major) pen.fillText(clock(second), this.x(second) + 5, RULER / 2);
    }
    this.chart.beats.forEach((beat, index) => {
      const x = this.x(beat);
      if (x < GUTTER || x > width) return;
      pen.fillStyle = index % 4 === 0 ? 'rgba(233,236,255,0.12)' : 'rgba(233,236,255,0.055)';
      pen.fillRect(x, RULER, 1, height - RULER);
    });
    this.chart.tuning.strings.forEach((_, string) => {
      pen.fillStyle = STRING_COLORS[string] + '55';
      pen.fillRect(GUTTER, this.y(string) - 0.5, width - GUTTER, 1 + (this.chart.tuning.strings.length - 1 - string) * 0.5);
    });
  }

  private drawNote(pen: CanvasRenderingContext2D, note: Note, width: number): void {
    const box = this.box(note);
    if (box.right < GUTTER || box.left > width) return;
    const color = STRING_COLORS[note.string];
    const sounding = this.now >= note.t && this.now < note.t + note.d;
    const chosen = note === this.selected;
    pen.beginPath();
    pen.roundRect(box.left, box.top, box.right - box.left - 2, box.bottom - box.top, 7);
    pen.fillStyle = sounding ? color : color + (note.legato ? '2e' : '66');
    pen.fill();
    pen.setLineDash(note.legato ? [5, 4] : []);
    pen.lineWidth = chosen ? 2.5 : 1.25;
    pen.strokeStyle = chosen ? PAPER : color;
    pen.stroke();
    pen.setLineDash([]);
    if (chosen) {
      pen.fillStyle = PAPER;
      pen.fillRect(box.right - 6, box.top + 6, 2, box.bottom - box.top - 12);
    }
    pen.fillStyle = sounding ? INK : PAPER;
    pen.textAlign = 'left';
    pen.font = '500 15px "DM Mono", monospace';
    pen.fillText(String(note.fret), box.left + 6, this.y(note.string) + 1);
    if (box.right - box.left > 44) {
      pen.font = '600 11px "Instrument Sans Variable", sans-serif';
      pen.fillText(note.name, box.left + 8 + String(note.fret).length * 9, this.y(note.string) + 2);
    }
  }

  private drawGutter(pen: CanvasRenderingContext2D, height: number): void {
    pen.fillStyle = INK;
    pen.fillRect(0, 0, GUTTER, height);
    pen.textAlign = 'center';
    pen.font = '600 14px "Instrument Sans Variable", sans-serif';
    this.chart.tuning.strings.forEach((pitch, string) => {
      pen.fillStyle = STRING_COLORS[string];
      pen.fillText(noteName(pitch), GUTTER / 2, this.y(string) + 1);
    });
  }

  private press(event: PointerEvent): void {
    const { offsetX: x, offsetY: y } = event;
    if (y < RULER) {
      this.host.seek(this.timeAt(x));
      return;
    }
    const note = this.noteUnder(x, y);
    this.selected = note;
    if (!note) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.drag = { note, x, resizing: x > this.box(note).right - EDGE, moved: false };
  }

  private move(event: PointerEvent): void {
    const { offsetX: x, offsetY: y } = event;
    if (!this.drag) {
      const note = y >= RULER ? this.noteUnder(x, y) : null;
      this.canvas.style.cursor = !note ? 'default' : x > this.box(note).right - EDGE ? 'ew-resize' : 'grab';
      return;
    }
    const seconds = (x - this.drag.x) / this.scale;
    if (!this.drag.moved && Math.abs(x - this.drag.x) < 3 && this.stringAt(y) === this.drag.note.string) return;
    this.drag.moved = true;
    const next = this.drag.resizing ? resized(this.drag.note, this.drag.note.d + seconds) : this.dragged(this.drag.note, seconds, y);
    this.draft = replaced(this.host.notes(), this.drag.note, next);
    this.selected = next;
  }

  private dragged(note: Note, seconds: number, y: number): Note {
    const moved = shifted(note, seconds, this.chart.duration);
    return restrung(moved, this.stringAt(y), this.chart.tuning.strings) ?? moved;
  }

  private release(): void {
    if (this.draft) this.host.change(this.draft, this.selected);
    this.drag = this.draft = null;
  }

  private add(event: MouseEvent): void {
    if (event.offsetY < RULER || this.noteUnder(event.offsetX, event.offsetY)) return;
    const string = this.stringAt(event.offsetY);
    const start = Math.max(0, this.timeAt(event.offsetX));
    const length = 60 / this.chart.tempo / 2; // an eighth note
    const fret = likelyFret(this.host.notes(), string, start);
    const note = noteAt(Math.round(start * 1000) / 1000, length, string, fret, this.chart.tuning.strings);
    this.host.change(replaced(this.host.notes(), note, note), note);
  }

  private scroll(event: WheelEvent): void {
    event.preventDefault();
    this.host.seek(this.now + (event.deltaX + event.deltaY) / this.scale);
  }
}
