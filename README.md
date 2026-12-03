# Call & Rebound: AI-built mock

**This is a practice mock written entirely by AI (Claude), including its sounds and art, which are made in code. It is not a Harvest entry and must not be submitted.** Harvest's rules ban AI-generated art and audio and allow at most one third of a project to be written with AI. If you ever enter a version of this game, rebuild it yourself from the starter and design plan in the main Call & Rebound repo.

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

## Tested (Dec 3 2026, built-in browser, scripted player)

Level 1 cleared 20/20 PERFECT with 3 stars and the results screen. Level 2's off-beat notes were judged correctly. Level 3's backwards answers were judged correctly, and the gold comeback phrase refilled the meter. Level 4 judged each ball on its own key, and the wrong key showed "wrong ball!". Level 5's song layers grew to 4 and the finale played. Endless with no presses emptied the meter and showed the fail screen. Calibration measured taps aimed 30 ms late as +35 ms and saved it. R restarts, Esc goes to the menu, and losing focus pauses and freezes the clock. There were no console errors.

Dec 3 scoring pass (checked against research/jam_winning_patterns.md). First-time players go from one click straight into Level 1. Level 1's first two phrases are penalty-free practice. Hit sounds vary in pitch, and menu moves make a sound. The balls have eyes that watch each other. Controls are shown on the title. A Google font (Patrick Hand) covers Chromebooks. All of this was re-tested, with no console errors.

Not tested: Safari and Firefox, and a person playing by ear with real headphones. The scripted player only checks timing logic, not how it feels.
