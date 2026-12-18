# Minesweeper

An offline Minesweeper web app for phone and desktop. No build step, no dependencies: plain HTML, CSS and JavaScript.

## Features

- **Standard mode**: mines are placed at random, so you may have to guess, and even the first click can hit a mine.
- **No guess mode**: you get a marked starting cell (green ✕), and every board can be finished with logic alone.
  - Easy needs only single-number logic.
  - Medium needs at least two pattern deductions (1-1, 1-2 and similar).
  - Hard needs advanced deductions that combine several numbers.
  - Evil always contains at least one expert situation (a whole-region or mine-count deduction), on a 30×20 board with 130 mines.
- **Difficulties**: Easy 9×9/10, Medium 16×16/40, Hard 30×16/99, Evil 30×20/130, and Custom.
- **Hints** (bottom right): only highlights, no text. Numbers that explain the move turn blue, safe cells turn green, and proven mines are flagged for you (shown in red in no-flag mode). A wrong flag is shown in red first. Games where you use a hint are marked *assisted* and don't count toward best times.
- **No-flag mode** (Settings): flags can't be placed, so you clear the board by opening cells only. Games played this way are tagged NF.
- **Game stats** after every win or loss: time, 3BV (solved/total), 3BV/s, efficiency, clicks (open/flag/chord), and RQP or estimated time. The profile keeps best 3BV/s and best efficiency per difficulty.
- **Chording**: tap (or click) a number whose mines are all flagged to open its other neighbours.
- **Controls**: long press to flag by default; switch to tap-to-flag or an on-screen toggle in Settings. The long-press duration is adjustable (default 250 ms). Drag to move around boards bigger than the screen. On a computer, right click flags.
- **Big board**: the cells fill the screen between a slim counter bar and a bottom toolbar; mode and difficulty live in the toolbar's game menu. Red arrows at the edges show more board off screen. A small ring pops out when you place a flag.
- **Looks**: light or dark theme, classic or modern style.
- **Profile**: games played, wins, win rate, best time and streaks for each mode and difficulty, plus recent games.
- **Offline**: a service worker caches the app. On iPhone, open it in Safari, tap Share, then *Add to Home Screen*.

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Hosting

`.github/workflows/pages.yml` publishes the site to GitHub Pages on every push to `main`. Enable it once under **Settings → Pages → Source: GitHub Actions**. (GitHub Pages needs a public repository, or a paid plan for a private one.)

## Code

- `js/solver.js`: the logic solver, graded in four levels (basic, pattern, advanced, expert). Used by hints and by the generator.
- `js/generator.js`: random boards and no-guess boards. No-guess boards are reshaped until the solver can finish them at the required level.
- `js/worker.js`: builds no-guess boards in the background. One board per setting is kept ready so the next game starts instantly.
- `js/app.js`: game, input, themes, settings, stats.
- `sw.js`, `manifest.webmanifest`, `icons/`: offline app support.
