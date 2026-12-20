"""Light cleanup of the raw transcription: fits a beat grid and removes only what is clearly noise.

Timing is left as played. Slides and hammer-ons stay as notes (the player marks them as not
plucked). What goes: one held note reported twice, the pitch passing through a fret in the middle
of a slide, and faint blips with no pluck of their own.
"""

from dataclasses import dataclass, replace

import numpy as np

from bass_coach.transcribe import TOUCHING, Note

ON_GRID = 0.3  # how far, in grid steps, a start may sit from a slot and still count as on it
SAME_PLUCK = 0.6  # two starts of one pitch closer than this share of a step are one pluck
PASSING_SECONDS = 0.12  # a slide passes through a fret faster than this
FAINT_SECONDS = 0.15  # a faint blip is shorter than this
FAINT_DB = 10.0  # and at least this much quieter than the note before it
DIVISIONS = (4, 3)  # sixteenth notes, or triplets for shuffle feels
TRIPLET_ADVANTAGE = 0.85
STEADY_SHARE = 0.75  # share of tracked beats that must follow one even pulse to use it for the whole song
PULSE_SPAN = 16  # beats apart used for the first tempo estimate
PULSE_ROUNDS = 4


@dataclass
class Grid:
    times: np.ndarray
    division: int  # slots per beat

    @property
    def step(self) -> float:
        return float(np.median(np.diff(self.times)))

    @property
    def beats(self) -> np.ndarray:
        return self.times[:: self.division]

    def nearest(self, seconds: float) -> tuple[int, float]:
        """Slot index and how many seconds after the slot this moment is (negative if before)."""
        slot = int(np.argmin(np.abs(self.times - seconds)))
        return slot, seconds - float(self.times[slot])

    def misfit(self, onsets: list[float]) -> float:
        """Average distance of the onsets from their slots, in steps. Random onsets score 0.25."""
        return float(np.mean([abs(self.nearest(t)[1]) for t in onsets])) / self.step


def build_grid(beats: list[float], duration: float, onsets: list[float]) -> Grid:
    """Fits a grid to the tracked beats and picks sixteenths or triplets, whichever the notes follow."""
    steady = steady_beats(np.asarray(beats), duration)
    grids = [align(Grid(subdivide(steady, division), division), onsets) for division in DIVISIONS]
    straight, triplet = grids
    if triplet.misfit(onsets) < TRIPLET_ADVANTAGE * straight.misfit(onsets):
        return triplet
    return straight


def steady_beats(beats: np.ndarray, duration: float) -> np.ndarray:
    """Evens out the tracked beats and extends them to cover the whole song.

    A song recorded to a click fits a straight line, which removes the tracker's jitter.
    A song whose tempo drifts keeps its tracked beats.
    """
    interval, first, steady_share = fit_pulse(beats)
    if steady_share >= STEADY_SHARE:
        return first + interval * np.arange(np.floor(-first / interval), (duration - first) / interval + 1)
    before = np.arange(beats[0] - interval, -interval, -interval)[::-1]
    after = np.arange(beats[-1] + interval, duration + interval, interval)
    return np.concatenate([before, beats, after])


def fit_pulse(beats: np.ndarray) -> tuple[float, float, float]:
    """Beat length, time of a beat, and the share of tracked beats that follow that even pulse.

    The tracker slips where the drums drop out, so the fit only trusts beats that agree with it.
    """
    span = min(PULSE_SPAN, len(beats) - 1)
    interval = float(np.median((beats[span:] - beats[:-span]) / span))
    first = float(beats[len(beats) // 2])
    for _ in range(PULSE_ROUNDS):
        number = np.rint((beats - first) / interval)
        agrees = np.abs(beats - (first + interval * number)) < interval / 8
        if agrees.sum() < 2:
            return interval, first, 0.0
        interval, first = (float(value) for value in np.polyfit(number[agrees], beats[agrees], 1))
    return interval, first, float(agrees.mean())


def subdivide(beats: np.ndarray, division: int) -> np.ndarray:
    parts = [start + (end - start) * np.arange(division) / division for start, end in zip(beats, beats[1:])]
    return np.concatenate(parts + [beats[-1:]])


def align(grid: Grid, onsets: list[float]) -> Grid:
    """Shifts the grid so the notes that are near a slot sit on it on average."""
    offsets = np.array([grid.nearest(t)[1] for t in onsets])
    near = offsets[np.abs(offsets) <= ON_GRID * grid.step]
    shift = float(np.median(near)) if len(near) else 0.0
    return Grid(grid.times + shift, grid.division)


def clean(notes: list[Note], grid: Grid) -> list[Note]:
    return join_slide_steps(join_repeats(drop_faint(notes), grid))


def touches(previous: Note, note: Note) -> bool:
    return note.start - previous.end < TOUCHING


def drop_faint(notes: list[Note]) -> list[Note]:
    """Removes short blips with no pluck that are much quieter than the note before them."""
    kept: list[Note] = []
    for note in notes:
        previous = kept[-1] if kept else None
        faint = (
            previous is not None
            and not note.plucked
            and note.duration < FAINT_SECONDS
            and note.strength <= previous.strength - FAINT_DB
        )
        if not faint:
            kept.append(note)
        elif touches(previous, note) and abs(note.pitch - previous.pitch) <= 1:
            kept[-1] = replace(previous, duration=note.end - previous.start)
    return kept


def join_repeats(notes: list[Note], grid: Grid) -> list[Note]:
    """Joins one held note that was reported as two pieces of the same pitch."""
    kept: list[Note] = []
    for note in notes:
        previous = kept[-1] if kept else None
        one_pluck = (
            previous is not None
            and previous.pitch == note.pitch
            and touches(previous, note)
            and (not note.plucked or note.start - previous.start < SAME_PLUCK * grid.step)
        )
        if one_pluck:
            kept[-1] = replace(previous, duration=note.end - previous.start)
        else:
            kept.append(note)
    return kept


def join_slide_steps(notes: list[Note]) -> list[Note]:
    """In a slide across two frets, drops the fret in the middle and keeps the start and the target."""
    kept: list[Note] = []
    for index, note in enumerate(notes):
        previous = kept[-1] if kept else None
        following = notes[index + 1] if index + 1 < len(notes) else None
        if previous and following and is_slide_step(previous, note, following):
            notes[index + 1] = replace(following, start=note.start, duration=following.end - note.start)
        else:
            kept.append(note)
    return kept


def is_slide_step(previous: Note, note: Note, following: Note) -> bool:
    step = note.pitch - previous.pitch
    return (
        abs(step) == 1
        and following.pitch - note.pitch == step
        and not note.plucked
        and not following.plucked
        and note.duration < PASSING_SECONDS
        and touches(previous, note)
        and touches(note, following)
    )
