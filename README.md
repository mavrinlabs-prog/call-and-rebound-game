# Call & Rebound

A call-and-response rhythm game: the caller bounces a short rhythm and you bounce it back on the same beats. Built with Claude (AI), including its sounds and art, which are made in code.

## Play it

Open `index.html` through any local web server, for example `python3 -m http.server` run in this folder and then http://localhost:8000. Opening the file straight from Finder may block the script in some browsers.

## Controls

- **Space** (or F / J / arrow keys): bounce it back. In *Two Balls*, F = basketball (low thump) and J = ping-pong ball (high click).
- **R**: restart the level instantly. **Esc**: menu. **M**: mute. **C** in the menu: timing check.
- Click or tap works too; in *Two Balls*, tap the left or right half.

## What's in it

- Five levels: Ping-Pong (straight echo), Basketball (off-beats), Superball (answer backwards), Two Balls (two keys), Lights Out (by ear only; every clean answer brings back a layer of the song).
- Endless mode, with random calls that speed up every 4 phrases (best score is saved).
- The bounce-back meter: misses drain it and the colour; after a mistake, the next phrase turns gold, and answering it cleanly refills the meter.
- Timing calibration (tap along to 12 clicks), plus pause when the window loses focus.
