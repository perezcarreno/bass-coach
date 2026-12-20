import numpy as np
import pytest

from bass_coach.cleanup import Grid, build_grid, clean, steady_beats
from bass_coach.transcribe import Note

STEP = 0.15
GRID = Grid(np.arange(0, 20, STEP), division=4)


def summary(notes):
    return [(round(n.start, 3), round(n.duration, 3), n.pitch) for n in notes]


def pluck(start, duration, pitch, strength=-10.0):
    return Note(start, duration, pitch, strength, plucked=True)


def moved(start, duration, pitch, strength=-10.0):
    """A piece with no pluck of its own: the pitch moved while the string was ringing."""
    return Note(start, duration, pitch, strength, plucked=False)


def test_timing_is_left_as_played():
    notes = [pluck(0.63, 0.20, 33), pluck(1.275, 0.20, 40)]
    assert [n.start for n in clean(notes, GRID)] == [0.63, 1.275]


def test_slide_into_a_note_keeps_both_notes():
    notes = [pluck(0.60, 0.10, 37), moved(0.70, 0.40, 38)]
    assert summary(clean(notes, GRID)) == [(0.60, 0.10, 37), (0.70, 0.40, 38)]


def test_hammer_on_keeps_both_notes():
    notes = [pluck(0.60, 0.15, 40), moved(0.75, 0.30, 42)]
    assert [n.pitch for n in clean(notes, GRID)] == [40, 42]


def test_fret_in_the_middle_of_a_two_fret_slide_is_dropped():
    notes = [pluck(0.60, 0.10, 43), moved(0.70, 0.08, 44), moved(0.78, 0.42, 45)]
    assert summary(clean(notes, GRID)) == [(0.60, 0.10, 43), (0.70, 0.50, 45)]


def test_plucked_chromatic_run_keeps_every_note():
    notes = [pluck(0.60, 0.10, 43), pluck(0.70, 0.08, 44), pluck(0.78, 0.42, 45)]
    assert len(clean(notes, GRID)) == 3


def test_held_note_reported_twice_is_one_note():
    notes = [pluck(0.60, 0.22, 33), moved(0.82, 0.23, 33)]
    assert summary(clean(notes, GRID)) == [(0.60, 0.45, 33)]


def test_two_starts_too_close_to_be_two_plucks_are_one_note():
    notes = [pluck(0.60, 0.07, 33), pluck(0.67, 0.38, 33)]
    assert summary(clean(notes, GRID)) == [(0.60, 0.45, 33)]


def test_repeated_note_plucked_again_stays_separate():
    notes = [pluck(0.60, 0.12, 33), pluck(0.72, 0.30, 33)]
    assert len(clean(notes, GRID)) == 2


def test_faint_tail_after_a_note_is_absorbed():
    notes = [pluck(0.60, 0.37, 39, -8.0), moved(0.97, 0.08, 38, -21.0)]
    assert summary(clean(notes, GRID)) == [(0.60, 0.45, 39)]


def test_faint_blip_on_its_own_is_removed():
    notes = [pluck(0.60, 0.30, 39, -8.0), moved(1.20, 0.10, 33, -30.0), pluck(1.50, 0.30, 40, -8.0)]
    assert [n.pitch for n in clean(notes, GRID)] == [39, 40]


def test_quiet_plucked_note_is_kept():
    notes = [pluck(0.60, 0.30, 39, -8.0), pluck(1.20, 0.10, 33, -30.0)]
    assert len(clean(notes, GRID)) == 2


def test_steady_song_gets_an_even_beat_covering_the_whole_song():
    jittery = 2.0 + 0.6 * np.arange(50) + np.tile([0.02, -0.02], 25)
    beats = steady_beats(jittery, duration=40.0)
    assert np.allclose(np.diff(beats), 0.6, atol=1e-3)
    assert beats[0] <= 0.6 and beats[-1] >= 40.0


def test_drifting_song_keeps_its_tracked_beats():
    drifting = np.cumsum(np.linspace(0.5, 0.7, 60))
    beats = steady_beats(drifting, duration=float(drifting[-1]))
    assert set(np.round(drifting, 6)) <= set(np.round(beats, 6))


@pytest.mark.parametrize("per_beat, expected", [(4, 4), (2, 4), (3, 3)])
def test_grid_follows_the_rhythm_the_notes_use(per_beat, expected):
    beats = list(1.0 + 0.6 * np.arange(60))
    onsets = list(1.0 + (0.6 / per_beat) * np.arange(60 * per_beat - 1) + 0.02)
    grid = build_grid(beats, 40.0, onsets)
    assert grid.division == expected
    assert abs(grid.nearest(onsets[10])[1]) < 0.005


def test_even_pulse_survives_tracker_slips_at_the_start_and_end():
    beats = 2.0 + 0.6 * np.arange(100)
    beats[:8] -= 0.25
    beats[-6:] += 0.3
    steady = steady_beats(beats, duration=65.0)
    assert np.allclose(np.diff(steady), 0.6, atol=1e-3)
    assert np.min(np.abs(steady - beats[50])) < 0.005


def test_even_pulse_survives_a_skipped_beat():
    beats = np.delete(2.0 + 0.6 * np.arange(100), 40)
    steady = steady_beats(beats, duration=65.0)
    assert np.allclose(np.diff(steady), 0.6, atol=1e-3)
