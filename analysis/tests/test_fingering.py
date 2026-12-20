from bass_coach.fingering import (
    STANDARD_TUNING,
    Position,
    assign_positions,
    candidates,
    fit_to_range,
    pick_tuning,
)


def test_candidates_lists_every_place_a_note_can_be_played():
    assert candidates(33, STANDARD_TUNING) == [Position(0, 5), Position(1, 0)]


def test_scale_run_stays_in_one_hand_position():
    # G major scale from G1: should sit around frets 2 to 5, not jump along one string
    pitches = [31, 33, 35, 36, 38, 40, 42, 43]
    positions = assign_positions(pitches, [0.0] * len(pitches))
    fretted = [p.fret for p in positions if p.fret > 0]
    assert max(fretted) - min(fretted) <= 3


def test_every_position_plays_the_requested_pitch():
    pitches = [28, 40, 35, 47, 30, 43, 52]
    positions = assign_positions(pitches, [0.0] * len(pitches))
    assert [STANDARD_TUNING[p.string] + p.fret for p in positions] == pitches


def test_low_notes_prefer_the_comfortable_frets():
    positions = assign_positions([33, 33, 33], [0.0, 0.0, 0.0])
    assert all(p.fret <= 5 for p in positions)


def test_tuning_follows_the_lowest_note_used_more_than_twice():
    assert pick_tuning([28, 33, 40] * 3) == "Standard (E A D G)"
    assert pick_tuning([27, 33, 40] * 3) == "Half step down (Eb Ab Db Gb)"
    assert pick_tuning([26, 33, 40] * 3) == "Drop D (D A D G)"
    assert pick_tuning([28, 33, 40] * 3 + [26]) == "Standard (E A D G)"


def test_notes_below_low_d_do_not_change_the_tuning():
    assert pick_tuning([26, 33, 40] * 3 + [23] * 5) == "Drop D (D A D G)"
    assert pick_tuning([28, 33, 40] * 3 + [23] * 5) == "Standard (E A D G)"


def test_out_of_range_pitch_moves_by_octaves():
    assert fit_to_range(26, STANDARD_TUNING) == 38
    assert fit_to_range(70, STANDARD_TUNING) == 58


def test_slide_stays_on_the_string_it_started_on():
    # C#2 to D2: plucked, the D goes to the open D string. Slid, both stay on the A string.
    plucked = assign_positions([37, 38], [0.0, 0.0])
    slid = assign_positions([37, 38], [0.0, 0.0], legato=[False, True])
    assert plucked[1] == Position(2, 0)
    assert slid[0].string == slid[1].string
