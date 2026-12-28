# Running buddy

A free treadmill companion: search a place, pick a filmed run, and the video follows your speed while a coach talks about where you are.

Static page, no build step. `index.html`, `style.css`, `app.js`, and the starter list in `runs.js`.

- Videos play in YouTube's own embedded player. Nothing is downloaded.
- Searching any place needs a free YouTube Data API key, pasted in Settings and kept on the device. Never commit a key here.
- The coach reads from Wikipedia (CC BY-SA) using the device's voice.
- Run locally with `python3 -m http.server`; opening the file directly makes YouTube refuse to play (error 153).
