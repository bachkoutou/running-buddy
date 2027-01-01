# Running buddy

A free treadmill companion: search a place, pick a filmed run, and the video follows your speed.

Static page, no build step. `index.html`, `style.css`, `app.js`, and the starter list in `runs.js`.

- Videos play in YouTube's own embedded player. Nothing is downloaded.
- Searching any place needs a free YouTube Data API key, pasted in Settings and kept on the device. Never commit a key here.
- Run locally with `python3 -m http.server`; opening the file directly makes YouTube refuse to play (error 153).
- Raise the `?v=` number in `index.html` when a script or stylesheet changes, so phones load the new one.
- Music plays in its own YouTube player, so it stays at normal speed. The app comes with no music of its own.
- It can be added to a phone's Home Screen (`manifest.webmanifest`, `icons/`). Opened from there, it checks for a new `?v=` and reloads itself when no run is going.
- Podcasts (`podcasts.js`): suggested episodes, plus Apple's keyless podcast search. Sound streams from each podcast's own server, in the page's own audio player. The place in each episode, added podcasts, and the list of runs are kept in the browser's local storage.
- Settings has Export and Import: one JSON file with runs, podcasts and settings, never the search key. Import merges.
- End asks Finish later or Done. A run to finish later is `paused` in the saved list, shows at the top of the first screen, and resumes at the same place in the video.
- A pasted YouTube playlist is read through YouTube's own player (`getPlaylist`, up to 200 videos, no key) and played video by video, so it goes on from run to run.
- Programs: lists of running videos, from a YouTube playlist or picked one by one. They play one after another in the same run, and each keeps what is done and what is next (`programs` in local storage).
- YouTube does not let a page choose the quality. The run player is kept small so YouTube sends a smaller picture; the real quality is shown when YouTube reports it.
- The menu at the bottom opens Home, Programs, Listen and My runs. Listen and My runs are `dialog`s shown full screen from the menu; during a run, Listen opens as a sheet.
- Quality ranges: YouTube tells HD from the rest. Below HD, a video without a 640x480 cover is taken as 360p or less, which is an estimate.
