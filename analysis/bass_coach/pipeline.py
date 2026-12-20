"""Analyzes one song: separates the stems, transcribes the bass and writes everything the app needs.

Usage: uv run python -m bass_coach.pipeline "../songs/My Song.mp3"
"""

import json
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

from bass_coach.cleanup import Grid, build_grid, clean, touches
from bass_coach.fingering import TUNINGS, assign_positions, fit_to_range, pick_tuning
from bass_coach.structure import find_sections
from bass_coach.transcribe import SR, Note, transcribe

ROOT = Path(__file__).resolve().parents[2]
LIBRARY = ROOT / "library"
MODEL = "htdemucs_ft"
DEVICES = ("mps", "cpu")
STEMS = ("bass", "drums", "other", "vocals")
KEPT = ("bass.wav", "drums.wav", "stems.flac")  # enough to transcribe again without separating again
NOTE_NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")

Report = Callable[[str], None]


def analyze(song: Path, title: str | None = None, report: Report = print) -> Path:
    folder = LIBRARY / slugify(song.stem)
    folder.mkdir(parents=True, exist_ok=True)
    separate(song, folder, report)
    report("Finding the notes")
    bass, _ = librosa.load(folder / "bass.wav", sr=SR, mono=True)
    raw = transcribe(bass)
    duration = len(bass) / SR
    grid = build_grid(find_beats(folder / "drums.wav"), duration, [note.start for note in raw])
    chart = build_chart(title or song.stem, raw, clean(raw, grid), grid, duration)
    report("Mapping the sections")
    chart["sections"] = find_sections(folder / "stems.flac", chart["beats"], duration)
    (folder / "song.json").write_text(json.dumps(chart, indent=1))
    return folder


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "song"


def separate(song: Path, folder: Path, report: Report = print) -> None:
    if all((folder / name).exists() for name in KEPT):
        return
    report("Reading the audio")
    with tempfile.TemporaryDirectory() as work:
        source = Path(work) / "source.wav"
        decode(song, source)
        report("Separating the bass")
        run_demucs(source, work)
        stems = Path(work) / MODEL / source.stem
        write_mix(stems, folder / "stems.flac")
        for name in ("bass.wav", "drums.wav"):
            shutil.move(stems / name, folder / name)


def decode(song: Path, source: Path) -> None:
    """Decodes the song to WAV once, so the stems and anything played later share one timeline."""
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(song), "-ar", "44100", "-ac", "2", str(source)],
        check=True,
    )


def run_demucs(source: Path, out: str) -> None:
    """Separates on the Apple GPU, or on the CPU when the GPU run fails."""
    for device in DEVICES:
        command = [sys.executable, "-m", "demucs", "-n", MODEL, "-d", device, "-o", out, str(source)]
        if subprocess.run(command, capture_output=True).returncode == 0:
            return
    raise RuntimeError(f"Stem separation failed for {source}")


def write_mix(stems: Path, target: Path) -> None:
    """One four-channel file the player mixes live: the band without bass (left, right), then the bass."""
    audio = {stem: sf.read(stems / f"{stem}.wav", always_2d=True)[0] for stem in STEMS}
    rate = sf.info(stems / "bass.wav").samplerate
    backing = audio["drums"] + audio["other"] + audio["vocals"]
    sf.write(target, np.hstack([backing, audio["bass"]]), rate)


def find_beats(drums: Path) -> list[float]:
    audio, _ = librosa.load(drums, sr=SR, mono=True)
    _, frames = librosa.beat.beat_track(y=audio, sr=SR)
    return [float(t) for t in librosa.frames_to_time(frames, sr=SR)]


def build_chart(title: str, raw: list[Note], notes: list[Note], grid: Grid, duration: float) -> dict:
    """notes is what the player shows. raw is the transcription before cleanup, kept for comparison."""
    tuning_name = pick_tuning([note.pitch for note in notes])
    tuning = TUNINGS[tuning_name]
    beats = [round(float(t), 3) for t in grid.beats if 0 <= t <= duration]
    return {
        "title": title,
        "duration": round(duration, 3),
        "tempo": round(60 / (grid.step * grid.division), 1),
        "beats": beats,
        "division": grid.division,
        "tuning": {"name": tuning_name, "strings": list(tuning)},
        "notes": place(notes, tuning),
        "raw_notes": place(raw, tuning),
    }


def place(notes: list[Note], tuning: tuple[int, ...]) -> list[dict]:
    pitches = [fit_to_range(note.pitch, tuning) for note in notes]
    legato = slurs(notes)
    positions = assign_positions(pitches, rests_before(notes), tuning, legato)
    return [
        {
            "t": round(note.start, 3),
            "d": round(note.duration, 3),
            "pitch": pitch,
            "name": NOTE_NAMES[pitch % 12],
            "string": position.string,
            "fret": position.fret,
            "legato": slurred,
        }
        for note, pitch, position, slurred in zip(notes, pitches, positions, legato)
    ]


def slurs(notes: list[Note]) -> list[bool]:
    """True for notes reached by a slide or hammer-on: no pluck, and no gap after the note before."""
    flags = [False]
    for previous, note in zip(notes, notes[1:]):
        flags.append(not note.plucked and touches(previous, note))
    return flags


def rests_before(notes: list[Note]) -> list[float]:
    rests = [0.0]
    for previous, note in zip(notes, notes[1:]):
        rests.append(max(0.0, note.start - previous.end))
    return rests


if __name__ == "__main__":
    print(analyze(Path(sys.argv[1])))
