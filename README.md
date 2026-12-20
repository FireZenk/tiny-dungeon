# tiny-dungeon

> A tiny roguelike in your browser — procedural dungeons, fog of war and crunchy pixel art.

A turn-based dungeon crawler written from scratch in TypeScript on a plain `<canvas>`: no game engine, no framework,
just a fixed-timestep loop, a pixel-perfect 320×180 backbuffer and a hand-drawn 3×5 bitmap font.

**Play it → [firezenk.github.io/tiny-dungeon](https://firezenk.github.io/tiny-dungeon/)**

![tiny-dungeon demo: the title card, then a hero exploring the first floor, fighting rats and slimes and picking up gold and potions](docs/demo.gif)

## Features

- [x] Vite + TypeScript scaffold with a fixed-timestep game loop — 60 updates/s with render interpolation, integer-scaled pixel-perfect canvas, keyboard input, bitmap font, F3 debug overlay and auto-pause on blur
- [x] Tile renderer and pixel-art tileset — 33 tiles painted in code into one atlas (flagstone floors, brick walls with 3/4 autotiling, doors, stairs, animated torches, bones), viewport culling, smooth follow camera and a light-mask pass with flickering torchlight
- [x] BSP dungeon generation — seeded binary space partitioning into leaves, one room per leaf, nearest-pair L-corridors up the tree plus a few loops, auto walls, doors on chokepoints and stairs in the farthest room; shareable seeds in the URL hash (`#1A2B3C4D`) and a minimap that can show the BSP partition (M, then V)
- [x] Player movement, collision and turn system — grid-based steps with eased tweens, hold-to-walk and buffered taps, free wall bumps with a lunge animation, and an energy-based turn scheduler (speed-driven, ready for monsters) with a turn counter and "your move" cursor
- [x] Shadowcasting FOV and fog of war — symmetric shadowcasting (if you see it, it sees you) with doors that block sight until you stand in them, soft fog that remembers explored rooms in cold blue, torches that only glow while in view, and a minimap that fills in as you explore
- [x] Enemies with chase AI — slimes, rat packs, erratic bats and stubborn skeletons, each with its own speed and senses; they sleep or patrol until they notice you, flood-fill their way to you (fanning out around each other to surround), and hunt where they *last saw* you, so slipping through a door can shake them off
- [x] Combat, HP and floating damage numbers — walk into a monster to hit it, with misses, double-damage crits and guaranteed-crit sneak attacks on anything asleep; blows play out in order with numbers popping as they land, health bars that trail what you just lost, slow regeneration and permadeath
- [x] Juice — screen shake, hit flash, particles — trauma-based camera shake (squared, smooth-noise, world only so the HUD stays still, off under `prefers-reduced-motion`), sprites that flash white the instant a blow lands, and pixel particles timed to each impact: goo, blood and bone chips sprayed along the blow, glowing sparks on crits, dust on misses and wall bumps, and a full burst when anything dies
- [x] Items, potions and inventory — loot scattered through the rooms and dropped by slain monsters, picked up by walking over it: gold and whetstones (+1 damage) count at once, while healing potions, swiftness potions (double speed for 20 moves) and rare elixirs of vigor (+4 max HP and a full heal) go into a six-slot pack of stacks; drinking costs a turn, potions glow faintly in the dark, loot glints on the floor and the minimap, and every pickup and sip gets sparkles, numbers and a one-line message
- [x] Stairs, multiple floors, difficulty scaling — step onto the stairs to fade into the next floor (title card with its number and name), keeping HP, pack and gold; every floor is derived from the run's seed so one shared link replays the whole descent, and each one down is bigger and meaner: tougher, harder-hitting monsters in fuller, more wakeful rooms, skeletons and bats crowding out the slimes, and fatter gold piles. The stairs smoulder in the dark and get called out the first time you see them
- [x] HUD, title / game-over screens and SFX — a title card over the first floor drifting by in torchlight (with your best run and the seed), status plates with pixel icons for health, gold, blade damage, swiftness, floor, turns and kills, edges that bleed red when you're nearly dead, and a game-over screen that names your killer and tallies the run into a score kept as your best in `localStorage`; every step, swing, crit, kill, pickup, sip and flight of stairs has its own chiptune blip, synthesized live with Web Audio (no sound files) and timed to land with the blow
- [x] Live demo on GitHub Pages — linted, built and deployed by GitHub Actions on every push to `main`, with an Open Graph card for link previews

## Controls

| Key | Action |
|---|---|
| Arrows / WASD / Numpad | Step one tile (hold to keep walking); walk into a monster to attack it |
| Space / . / Numpad 5 | Wait a turn |
| Walk over loot | Pick it up |
| Walk onto the stairs | Descend to the next floor |
| 1–6 | Use the item in that pack slot |
| M | Toggle floor minimap |
| V | Toggle fog of war (reveals the whole floor) |
| Enter | Start the run (title) / new dungeon (game over) |
| R | Retry the same seed (game over) |
| N | Start a new run (new seed, floor 1) |
| X | Toggle sound (remembered) |
| T | Toggle tileset viewer |
| F3 or `` ` `` | Toggle debug overlay (FPS, UPS, position, turn, energy, kills, gold, damage, speed, items, seed, explored %, foes, floor and floor seed, scale) |
| P / Esc | Pause |

## Stack

- [Vite](https://vite.dev) + TypeScript
- Canvas 2D — no engine, no runtime dependencies
- Web Audio API — every sound effect synthesized in code
- [oxlint](https://oxc.rs) for linting

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:5173.

## Deploy

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) lints, builds and publishes `dist/` to GitHub Pages.
Production builds use the `/tiny-dungeon/` base path; `npm run build && npm run preview` serves the same thing locally.

## License

[MIT](LICENSE) © Jorge Garrido
