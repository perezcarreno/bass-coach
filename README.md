# Bass Coach

Learn bass lines by playing along to songs you already know. Add an audio file and Bass Coach
separates the bass from the mix, works out every note with a string and fret, and shows the notes
coming toward you on a 3D note highway. Each string glows when it's time to play it.

![The note highway, with notes arriving at the fretboard](docs/highway.jpg)

Bass Coach runs on your own computer. Your songs stay there and nothing is uploaded.

## What you get

- **Automatic transcription.** Any song you have as an audio file works. You don't need tabs or
  sheet music.
- **A string and fret for every note.** The fingering favors the least hand movement and the low
  frets. When a song goes below low E, the app tells you to retune.
- **Practice tools.** Slow the song down to as little as 50%, loop a section or any range you drag,
  and set the volume of the band, the bass and the note tones on their own sliders.
- **A section map.** The song is split into parts (A, B, C) so you can jump around and loop one.
- **A fix editor.** When the transcription gets a note wrong, you can move it, resize it, delete it
  or add a new one. Your fixes are saved apart from the automatic notes, so you can always go back.

![The fix editor, with one lane per string](docs/fix-notes.jpg)

## What you need

- **A Mac with Apple Silicon** is what this was built and tested on. Stem separation runs on the
  Apple GPU and falls back to the CPU elsewhere, so Linux and Windows may work but are untested
  and will be slower.
- **[uv](https://docs.astral.sh/uv/)**, which installs Python 3.11 and the Python packages for you.
- **Node.js** 20.19 or newer (22.12 or newer on the 22 line).
- **ffmpeg** with the rubberband filter. The Homebrew build has it: `brew install ffmpeg`.

## Set it up

```bash
git clone https://github.com/perezcarreno/bass-coach.git
cd bass-coach/web
npm install
npm run build
cd ../analysis
uv run bass-coach
```

Then open http://127.0.0.1:8770.

The first start is slow: uv installs PyTorch and the other packages, and the page can take a
couple of minutes to answer. Later starts take a few seconds. The first song you add also
downloads the stem separation model, which is about 340 MB. After that, a song takes about a
minute to analyze on an M1 Max.

## Use it

1. Click **Add songs**, or drop audio files anywhere on the page. MP3, FLAC, WAV, M4A, AAC, OGG,
   Opus, AIFF and WMA files work.
2. When the analysis finishes, click **Play** on the song.
3. Check the tuning shown at the top right. Its menu plays each open string so you can tune by ear,
   and lets you put the low string on the top or the bottom of the highway.
4. Press **Play** and follow the notes. Each one shows its fret number and note name, and its
   length shows how long to hold it.

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| ← → | Jump back or ahead 5 seconds |
| Home | Go to the start |
| L | Loop the section you're in |
| Esc | Stop the loop |

To loop part of a song, click **Loop section** for the part that's playing, or click
**Loop a range** and drag across the section strip. A plain click on the strip only moves the
position.

To correct the notes, switch to **Fix notes**. The keys for the editor are listed on that screen.

## Good to know

- It's made for a 4-string bass in standard tuning, a half step down, or drop D.
- The transcription is good and it's still a guess. Fast runs, ghost notes and busy mixes are
  where it slips most often, which is what the fix editor is for.
- It's a play-along tool. It doesn't listen to your playing or keep score.
- The server only answers on your own computer (127.0.0.1) and has no login.
- The repo ships no music. Add only audio you have the right to use.

## How it works

1. ffmpeg decodes the song, and [Demucs](https://github.com/adefossez/demucs) (`htdemucs_ft`)
   splits it into bass, drums, vocals and everything else.
2. [librosa](https://librosa.org) tracks the pitch of the bass stem with pYIN, and note onsets cut
   it into separate notes.
3. A light cleanup pass removes noise and keeps the natural timing, including the small pickup and
   walk-up notes. Nothing is snapped hard to a grid.
4. A search over every playable position picks the string and fret for each note, and the tuning
   that fits the song's lowest notes.
5. Beats come from the drum stem and the sections from the full mix.
6. The browser mixes the stems live with WebAudio, and [Three.js](https://threejs.org) draws the
   highway. Slowed-down versions are made by ffmpeg the first time you ask for a speed.

## Work on it

The server serves the built app from `web/dist`. After editing anything in `web/src`:

```bash
cd web && npm run build
```

For live reload, keep the server running and start `npm run dev` in `web/`.

Run the tests with:

```bash
cd analysis && uv run pytest
```

```bash
cd web && npm test
```

Where things live:

- `analysis/bass_coach/` is the Python side: stem separation, note detection, cleanup, fingering,
  section detection and the local server.
- `web/src/` is the app: the library, the highway, the fix editor and the audio engine.
- `songs/` holds the files you add. `library/` holds one folder per analyzed song, including your
  corrections (`edits.json`). Both are ignored by git.

## Make it your own

Fork it and change whatever you like. A 5-string mode, more tunings, a different look for the
highway, scoring from a microphone and other instruments are all open ground. The colors live in
`web/src/theme.ts` and at the top of `web/src/styles.css`, which makes a new look a quick first
change.

If you build something, open an issue or a pull request and share it. Bug reports are welcome
too, and a short description of the song part that went wrong helps a lot.

## Credits

Bass Coach stands on [Demucs](https://github.com/adefossez/demucs), [librosa](https://librosa.org),
[PyTorch](https://pytorch.org), [FastAPI](https://fastapi.tiangolo.com),
[Three.js](https://threejs.org) and [Vite](https://vite.dev). The typefaces are Instrument Sans and
DM Mono.

## License

[MIT](LICENSE)
