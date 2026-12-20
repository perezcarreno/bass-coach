# Bass Coach

Play along to your own songs on bass. Add an audio file and the app separates the bass, works out
the notes with a string and fret for each, and shows them on a 3D note highway.

## Run it

```bash
cd analysis && uv run bass-coach
```

Then open http://127.0.0.1:8770.

## Change the web app

The server serves the built app from `web/dist`. After editing anything in `web/src`:

```bash
cd web && npm run build
```

For live reload while working on the web app, keep the server running and start `npm run dev` in `web/`.

## Tests

```bash
cd analysis && uv run pytest
```

```bash
cd web && npm test
```

## Where things live

- `analysis/bass_coach/` is the Python side: stem separation, note detection, cleanup, fingering,
  section detection and the local server.
- `web/src/` is the app: the library, the highway, the fix editor and the audio engine.
- `songs/` holds the files you add. `library/` holds one folder per analyzed song, including
  your corrections (`edits.json`), which are kept apart from the automatic notes.
