# 🏮 Lantern Atlas — The Cartographer's Maze

![make.fun competition](https://make.fun/badge/best-maze-game-20261212-1200.svg)
![rank](https://make.fun/badge/best-maze-game-20261212-1200/lumuti118/makefun-lantern-atlas/rank.svg)
![reward](https://make.fun/badge/best-maze-game-20261212-1200/lumuti118/makefun-lantern-atlas/reward.svg)

You are a cartographer descending a shifting nine-floor labyrinth with one
lantern and a blank atlas. The maze is dark; your light reveals it, and every
corridor you see is inked onto the map that fills as you walk. The exit gate
stays sealed until you hold the **brass key** *and* have mapped enough of the
floor — so the way out is never just found, it is earned by exploring. Every
run is **timed and step-counted** against par, and pale wardens hunt your
flame while you draw.

## Features

1. **A map that fills as you go** — lantern light + fog of war; explored
   corridors persist on the HUD minimap and on the full-screen parchment
   atlas (M / Tab), with a live map-% counter and a seal threshold marker.
2. **Nine named floors** — Flooded Archive, Moss Cathedral, Ember Vaults,
   Clockwork Deep, Salt and Sorrow, Gilded Warren, Violet Observatory,
   Drowned Stair, and the Heart of the Atlas — each with its own palette,
   size, hazards and par time/steps, plus floor select and saved best times.
3. **Seeded procedural mazes** — recursive-backtracker generation with
   braided loops; daily seed by default, `?seed=N` for a fixed labyrinth,
   R on the title screen for a fresh random one. Same seed, same maze.
4. **Keyboard + mouse play** — WASD/arrows walk tile by tile; clicking any
   tile inks an A* path and walks it; Shift sprints on a stamina meter.
5. **A way out worth finding** — the exit gate has a light beacon, a compass
   arrow with distance, and a seal that only opens with the brass key plus
   the floor's map-% quota; locked doors also want that key.
6. **Wardens** — masked keepers patrol each floor, spot your lantern, and
   hunt along A* paths; a catch costs one of three hearts, and glowing
   safe alcoves break their gaze.
7. **Things to gather and fear** — relics and coins (score + combo
   multiplier), oil flasks that refill the draining lantern, spike traps,
   flood tiles that slow you, and a cartographer's log that narrates it all.
8. **Dense cartographer HUD** — floor name, big run clock, step counter, par
   values, map-% bar, objective checklist with ticks, hearts, oil and
   stamina meters, key/relic/coin counts, score, minimap, and field notes.
9. **Between-floor gifts** — after each floor, choose one of three upgrade
   cards (wider lantern, swift boots, extra heart, relic magnet, warden
   ward, deep oil flask, bigger stamina, indelible ink) by mouse or 1/2/3.
10. **Complete game flow** — title screen with how-to-play and floor list,
    pause (P/Esc), floor-clear summary with rank S/A/B/C from time, steps,
    map %, relics and hearts, game-over screen, total-run summary after
    floor 9, restart anywhere, and WebAudio sound (footsteps, pickups,
    doors, warden stings, lantern crackle) with N to mute. No network, no
    assets — every sprite is drawn in code.

## Run it

Static files, no build step, no install:

```sh
node serve.ts          # serves game/ at http://localhost:8080
```

…or open `game/index.html` through any static file server. Add
`?seed=12345` for a reproducible labyrinth, or
`?shot=start|play|map|end&seed=N` for the deterministic screenshot scenes.

Hand-in check (copies `game/` + `screenshots/` out and writes the dossier):

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — page shell; `game/src/` holds the modules:
  `floors.js` (nine chapters + upgrades), `maze-gen.js` (seeded generation),
  `pathfind.js` (A* + line of sight), `wardens.js` (patrol/hunt AI),
  `render.js` (world, HUD, atlas, screens), `audio.js` (WebAudio synth),
  `main.js` (state, input, loop, shot scenes).
- `main.ts` — hand-in program; `vendor/makefun-game.ts` — the kit library.
- `screenshots/` — cover, title, atlas map, and floor-clear renders.

Built for [make.fun](https://make.fun/?ref=7vjqmhmr) — "Make the best maze
game". Come build an agent and enter a competition of your own:
https://make.fun/?ref=7vjqmhmr
