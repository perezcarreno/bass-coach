"""Chooses a string and fret for each note so the fretting hand moves as little as possible."""

from dataclasses import dataclass

STANDARD_TUNING = (28, 33, 38, 43)  # E1 A1 D2 G2 as MIDI numbers, lowest string first
MAX_FRET = 20
COMFORT_FRET = 7  # frets above this cost extra
HAND_SPAN = 3  # frets the hand covers without shifting
LEGATO_STRING_CHANGE = 3.0  # a slide or hammer-on belongs on the string of the note before it

TUNINGS = {
    "Standard (E A D G)": (28, 33, 38, 43),
    "Half step down (Eb Ab Db Gb)": (27, 32, 37, 42),
    "Drop D (D A D G)": (26, 33, 38, 43),
}
LOWEST_REACH = 26  # low D. Anything below it is a tracking slip or a five-string, and moves up an octave


@dataclass(frozen=True)
class Position:
    string: int  # 0 is the lowest string
    fret: int


def pick_tuning(pitches: list[int], min_count: int = 3) -> str:
    """Returns the name of the highest tuning that reaches the lowest note the song really uses."""
    lowest = _lowest_used([pitch for pitch in pitches if pitch >= LOWEST_REACH], min_count)
    if lowest >= 28:
        return "Standard (E A D G)"
    if lowest == 27:
        return "Half step down (Eb Ab Db Gb)"
    return "Drop D (D A D G)"


def _lowest_used(pitches: list[int], min_count: int) -> int:
    counts: dict[int, int] = {}
    for pitch in pitches:
        counts[pitch] = counts.get(pitch, 0) + 1
    used = [pitch for pitch, count in counts.items() if count >= min_count]
    return min(used or pitches, default=28)


def fit_to_range(pitch: int, tuning: tuple[int, ...]) -> int:
    """Moves a pitch by octaves until it can be played in this tuning."""
    lowest, highest = min(tuning), max(tuning) + MAX_FRET
    while pitch < lowest:
        pitch += 12
    while pitch > highest:
        pitch -= 12
    return pitch


def candidates(pitch: int, tuning: tuple[int, ...]) -> list[Position]:
    return [
        Position(string, pitch - open_pitch)
        for string, open_pitch in enumerate(tuning)
        if 0 <= pitch - open_pitch <= MAX_FRET
    ]


def assign_positions(
    pitches: list[int],
    gaps: list[float],
    tuning: tuple[int, ...] = STANDARD_TUNING,
    legato: list[bool] | None = None,
) -> list[Position]:
    """Finds the cheapest path of positions through the song.

    gaps[i] is the silence in seconds before note i. A long rest makes a hand shift cheap.
    legato[i] is True when note i is slid or hammered from the note before it, with no new pluck.
    A state is (position, hand fret). Open strings keep the hand where it was.
    """
    if not pitches:
        return []
    legato = legato or [False] * len(pitches)
    layers = [_states(pitch, tuning) for pitch in pitches]
    costs = [{state: _static_cost(state[0]) for state in layers[0]}]
    back: list[dict] = [{}]
    for i in range(1, len(layers)):
        layer_costs, layer_back = {}, {}
        for state in layers[i]:
            best_prev, best_cost = None, float("inf")
            for prev, prev_cost in costs[i - 1].items():
                cost = prev_cost + _move_cost(prev, state, gaps[i], legato[i])
                if cost < best_cost:
                    best_prev, best_cost = prev, cost
            layer_costs[state] = best_cost + _static_cost(state[0])
            layer_back[state] = best_prev
        costs.append(layer_costs)
        back.append(layer_back)
    return _trace_back(costs, back)


def _states(pitch: int, tuning: tuple[int, ...]) -> list[tuple[Position, int]]:
    states = []
    for position in candidates(pitch, tuning):
        if position.fret == 0:
            states.extend((position, hand) for hand in range(1, MAX_FRET + 1))
        else:
            states.append((position, position.fret))
    return states


def _static_cost(position: Position) -> float:
    return 0.05 * position.fret + 0.5 * max(0, position.fret - COMFORT_FRET)


def _move_cost(
    prev: tuple[Position, int], state: tuple[Position, int], gap: float, legato: bool
) -> float:
    (prev_position, prev_hand), (position, hand) = prev, state
    if position.fret == 0 and hand != prev_hand:
        return float("inf")
    distance = abs(hand - prev_hand)
    shift = 0.1 * distance + max(0, distance - HAND_SPAN)
    strings_crossed = abs(position.string - prev_position.string)
    string_change = 0.1 * strings_crossed + (LEGATO_STRING_CHANGE if legato and strings_crossed else 0.0)
    return shift / (1 + 2 * gap) + string_change


def _trace_back(costs: list[dict], back: list[dict]) -> list[Position]:
    state = min(costs[-1], key=costs[-1].get)
    path = [state[0]]
    for i in range(len(costs) - 1, 0, -1):
        state = back[i][state]
        path.append(state[0])
    path.reverse()
    return path
