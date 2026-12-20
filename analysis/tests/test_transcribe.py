import numpy as np

from bass_coach.transcribe import blend, segment, settle

FRAME = 0.01


def summary(notes):
    return [(round(n.start, 2), round(n.duration, 2), n.pitch, n.plucked) for n in notes]


def test_each_pluck_starts_a_note_at_the_pluck():
    track = np.array([0] * 10 + [40] * 30 + [43] * 30)
    notes = segment(track, plucks=np.array([10, 40]), frame_seconds=FRAME)
    assert summary(notes) == [(0.10, 0.30, 40, True), (0.40, 0.30, 43, True)]


def test_repeated_pitch_plucked_again_is_two_notes():
    track = np.array([40] * 60)
    notes = segment(track, plucks=np.array([30]), frame_seconds=FRAME)
    assert summary(notes) == [(0.00, 0.30, 40, False), (0.30, 0.30, 40, True)]


def test_lasting_pitch_change_without_a_pluck_is_an_unplucked_note():
    track = np.array([0] * 10 + [40] * 20 + [42] * 20)
    notes = segment(track, plucks=np.array([10]), frame_seconds=FRAME)
    assert summary(notes) == [(0.10, 0.20, 40, True), (0.30, 0.20, 42, False)]


def test_fast_run_keeps_every_note():
    # four notes of 14 frames each, with the tracker crossing through a wrong pitch between them
    track = np.concatenate([[45] * 12, [46] * 2, [47] * 12, [48] * 2, [49] * 12, [0] * 2, [38] * 14])
    notes = segment(track, plucks=np.array([14, 28, 42]), frame_seconds=FRAME)
    assert [n.pitch for n in notes] == [45, 47, 49, 38]


def test_tracker_hearing_the_next_note_early_does_not_make_a_note():
    track = np.array([40] * 27 + [43] * 33)
    notes = segment(track, plucks=np.array([30]), frame_seconds=FRAME)
    assert summary(notes) == [(0.00, 0.30, 40, False), (0.30, 0.30, 43, True)]


def test_voiceless_attack_still_starts_the_note_at_the_pluck():
    track = np.array([0] * 10 + [0] * 4 + [40] * 26)
    notes = segment(track, plucks=np.array([10]), frame_seconds=FRAME)
    assert summary(notes) == [(0.10, 0.30, 40, True)]


def test_note_fading_in_long_after_a_pluck_is_not_the_plucked_one():
    track = np.array([0] * 10 + [0] * 12 + [40] * 20)
    notes = segment(track, plucks=np.array([10]), frame_seconds=FRAME)
    assert summary(notes) == [(0.22, 0.20, 40, False)]


def test_pluck_with_no_pitch_makes_no_note():
    track = np.array([40] * 30 + [0] * 30)
    notes = segment(track, plucks=np.array([30]), frame_seconds=FRAME)
    assert [n.pitch for n in notes] == [40]


def test_short_stretch_joins_its_longer_neighbor():
    runs = [[40, 0, 20], [43, 20, 22], [45, 22, 30]]
    assert settle(runs, min_piece=6, min_note=4) == [[40, 0, 22], [45, 22, 30]]


def test_short_stretch_joins_the_neighbor_one_fret_away_even_if_it_is_shorter():
    runs = [[0, 0, 20], [29, 20, 25], [28, 25, 40]]
    assert settle(runs, min_piece=6, min_note=4) == [[0, 0, 20], [28, 20, 40]]


def test_pitch_change_that_lasts_is_kept():
    runs = [[37, 0, 9], [38, 9, 40]]
    assert settle(runs, min_piece=6, min_note=4) == runs


def test_short_note_on_its_own_is_kept_and_a_blip_is_dropped():
    assert settle([[40, 0, 4]], min_piece=6, min_note=4) == [[40, 0, 4]]
    assert settle([[40, 0, 3]], min_piece=6, min_note=4) == []


def test_tracker_hearing_a_plucked_note_early_is_dropped():
    # the same pitch shows up 6 frames before its pluck, after a different note
    track = np.array([40] * 24 + [43] * 6 + [43] * 30)
    notes = segment(track, plucks=np.array([30]), frame_seconds=FRAME)
    assert summary(notes) == [(0.00, 0.24, 40, False), (0.30, 0.30, 43, True)]


def test_quick_track_is_used_around_plucks_and_steady_track_elsewhere():
    quick, steady = np.full(100, 1), np.full(100, 2)
    mixed = blend(quick, steady, plucks=np.array([50]))
    assert mixed[50] == 1 and mixed[42] == 1 and mixed[58] == 1
    assert mixed[41] == 2 and mixed[59] == 2 and mixed[0] == 2
