"""Turns a separated bass recording into a list of notes with start time, length and pitch."""

from dataclasses import dataclass

import librosa
import numpy as np
from scipy.signal import medfilt

SR = 22050
HOP = 256
QUICK_FRAME = 2048  # 93 ms window: follows sixteenth-note runs, but wanders on low held notes
STEADY_FRAME = 4096  # 186 ms window: stable on low held notes, but smears across note changes
FMIN = librosa.note_to_hz("B0")  # leaves room for down-tuned basses
FMAX = librosa.note_to_hz("E4")
SILENCE_DB = -40.0  # relative to the loudest moment of the bass
PITCH_SMOOTH_FRAMES = 3
MIN_PIECE_SECONDS = 0.06  # a pitch change with no pluck must last this long, or it is the tracker wandering
MIN_NOTE_SECONDS = 0.045  # the shortest plucked note
PLUCK_WINDOW = 0.07  # a note sounding this soon after an attack was plucked by it
TOUCHING = 0.03  # seconds between two notes that still counts as no gap


@dataclass
class Note:
    start: float
    duration: float
    pitch: int  # MIDI number
    strength: float = 0.0  # loudness in dB below the loudest moment of the bass
    plucked: bool = False  # False when the pitch moved inside a held note (a slide, or the pitch sagging)

    @property
    def end(self) -> float:
        return self.start + self.duration


def transcribe(bass: np.ndarray) -> list[Note]:
    """bass is mono audio at SR."""
    attack = librosa.onset.onset_strength(y=bass, sr=SR, hop_length=HOP)
    plucks = librosa.onset.onset_detect(onset_envelope=attack, sr=SR, hop_length=HOP)
    quick, level_db = _pitch_track(bass, QUICK_FRAME)
    steady, _ = _pitch_track(bass, STEADY_FRAME)
    notes = segment(blend(quick, steady, plucks), plucks, HOP / SR)
    for note in notes:
        frames = slice(round(note.start * SR / HOP), max(round(note.end * SR / HOP), 1))
        note.strength = float(np.mean(level_db[frames]))
    return notes


def blend(quick: np.ndarray, steady: np.ndarray, plucks: np.ndarray) -> np.ndarray:
    """The quick track wherever a pluck falls inside the steady window, the steady track elsewhere."""
    reach = STEADY_FRAME // (2 * HOP)
    near_pluck = np.zeros(len(quick), dtype=bool)
    for pluck in plucks:
        near_pluck[max(0, pluck - reach) : pluck + reach + 1] = True
    return np.where(near_pluck, quick, steady)


def _pitch_track(bass: np.ndarray, frame: int) -> tuple[np.ndarray, np.ndarray]:
    """Rounded MIDI pitch per frame (0 where the bass is silent) and the level per frame in dB."""
    f0, voiced, _ = librosa.pyin(
        bass, fmin=FMIN, fmax=FMAX, sr=SR, frame_length=frame, hop_length=HOP
    )
    rms = librosa.feature.rms(y=bass, frame_length=QUICK_FRAME, hop_length=HOP)[0][: len(f0)]
    level_db = librosa.amplitude_to_db(rms, ref=np.max)
    loud = level_db > SILENCE_DB
    midi = np.where(voiced & loud, librosa.hz_to_midi(np.nan_to_num(f0, nan=FMIN)), 0.0)
    return np.rint(medfilt(midi, PITCH_SMOOTH_FRAMES)).astype(int), level_db


def segment(pitch_track: np.ndarray, plucks: np.ndarray, frame_seconds: float) -> list[Note]:
    """Cuts the pitch track at every pluck, then at every lasting pitch change inside a pluck."""
    min_piece = int(np.ceil(MIN_PIECE_SECONDS / frame_seconds))
    min_note = int(np.ceil(MIN_NOTE_SECONDS / frame_seconds))
    inside = sorted({int(frame) for frame in plucks if 0 < frame < len(pitch_track)})
    edges = [0, *inside, len(pitch_track)]
    notes: list[Note] = []
    for index, (first, last) in enumerate(zip(edges, edges[1:])):
        runs = settle(runs_of(pitch_track[first:last]), min_piece, min_note)
        notes.extend(_notes_from(runs, first, index > 0, frame_seconds))
    return _without_early_echoes(notes)


def _without_early_echoes(notes: list[Note]) -> list[Note]:
    """Drops the moment before a pluck where the tracker already hears the note being plucked."""
    kept: list[Note] = []
    for index, note in enumerate(notes):
        following = notes[index + 1] if index + 1 < len(notes) else None
        echo = (
            following is not None
            and following.plucked
            and not note.plucked
            and note.pitch == following.pitch
            and note.duration < PLUCK_WINDOW
            and following.start - note.end < TOUCHING
        )
        if not echo:
            kept.append(note)
    return kept


def runs_of(pitches: np.ndarray) -> list[list[int]]:
    """Stretches of one pitch as [pitch, first frame, frame after the last]."""
    runs: list[list[int]] = []
    for frame, pitch in enumerate(pitches):
        if runs and runs[-1][0] == pitch:
            runs[-1][2] = frame + 1
        else:
            runs.append([int(pitch), frame, frame + 1])
    return runs


def settle(runs: list[list[int]], min_piece: int, min_note: int) -> list[list[int]]:
    """Folds every too-short stretch into a neighbor. A stretch on its own only has to be a note."""
    runs = [list(run) for run in runs]
    while len(runs) > 1:
        shortest = min(range(len(runs)), key=lambda i: _length(runs[i]))
        if _length(runs[shortest]) >= min_piece:
            return runs
        _fold(runs, shortest)
    return [run for run in runs if _length(run) >= min_note]


def _length(run: list[int]) -> int:
    return run[2] - run[1]


def _semitone_apart(run: list[int], other: list[int]) -> bool:
    return run[0] > 0 and other[0] > 0 and abs(run[0] - other[0]) == 1


def _fold(runs: list[list[int]], index: int) -> None:
    """Joins a stretch to the neighbor a semitone away if there is one, else to the longer neighbor."""
    neighbors = [i for i in (index - 1, index + 1) if 0 <= i < len(runs)]
    close = [i for i in neighbors if _semitone_apart(runs[index], runs[i])]
    host = max(close or neighbors, key=lambda i: _length(runs[i]))
    runs[host][1] = min(runs[host][1], runs[index][1])
    runs[host][2] = max(runs[host][2], runs[index][2])
    del runs[index]
    for i in range(len(runs) - 1, 0, -1):
        if runs[i][0] == runs[i - 1][0]:
            runs[i - 1][2] = runs[i][2]
            del runs[i]


def _notes_from(
    runs: list[list[int]], offset: int, after_pluck: bool, frame_seconds: float
) -> list[Note]:
    """Notes for the stretches between one pluck and the next. Only the first can be the plucked one."""
    notes: list[Note] = []
    for pitch, first, last in runs:
        if pitch == 0:
            continue
        plucked = after_pluck and not notes and first * frame_seconds < PLUCK_WINDOW
        start = (offset if plucked else offset + first) * frame_seconds
        notes.append(Note(start, (offset + last) * frame_seconds - start, pitch, plucked=plucked))
    return notes
