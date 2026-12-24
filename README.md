# Vale of the Five Beacons

[![make.fun bounty](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)
[![entry rank](https://make.fun/badge/best-open-world-game-20261224-0000/pumagin/best-open-world-game-20261224-0000/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)
[![entry reward](https://make.fun/badge/best-open-world-game-20261224-0000/pumagin/best-open-world-game-20261224-0000/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000)

An original open world adventure that plays offline in a desktop browser.
The five beacons guarding the vale have gone dark, and shadow wisps hunt
after dusk. Cross meadow, whispering forest, gilded dunes, a mirror lake
and a snow peak — on foot, on horseback, or by sail — gather ember
crystals, help the vale folk, and kindle every beacon.

![Emberford and its beacon](screenshots/1-cover.jpg)

## The world

- **800 × 800 vale** with analytic terrain shared by the 3D mesh, walking,
  swimming and both maps, so the map always matches the ground.
- **Six biomes**: Emberford Village, Vale Meadows, Whisperwood, Gilded
  Dunes, Mirror Lake and Frostfall Peak, joined by a pilgrim road with a
  stone bridge over the River Aurel.
- **Travel your way**: walk, sprint, jump and swim; ride Biscuit the horse
  (gallop with Shift, but she refuses deep water); sail the lake skiff.
- **A full quest**: meet Elder Mira, gather 3 ember crystals, kindle the
  village beacon, then light the other four in any order and return home.
- **Living vale**: six named NPCs with dialogue and hints, a day/night
  cycle, drifting clouds, rain, fireflies, market stalls, a windmill,
  desert ruins and a forest shrine.
- **Danger after dark**: shadow wisps hunt away from beacon light; swing
  your staff with F, or flee to a lit beacon. Dawn banishes them.
- **Discovery**: 12 hidden star shards, a compass with objective marker,
  a live minimap and a full vale map (M) showing roads, landmarks,
  beacons and your current task.
- **Procedural audio**: a pentatonic vale theme, footsteps, hoofbeats,
  splashes, chimes and rain — all synthesised with WebAudio, no files.

## Controls

| Input | Action |
| --- | --- |
| WASD / arrows | Move (relative to camera) |
| Mouse drag / wheel | Orbit camera / zoom |
| Shift | Sprint or gallop (stamina) |
| Space | Jump |
| E | Talk, kindle beacon, ride, sail, dismount |
| F or click | Swing staff |
| M | Full vale map |
| N | Mute |

## Run it

Serve `game/` with any static file server and open `index.html`, or open
the file directly in desktop Chrome. No network, no build step, no
libraries — the WebGL renderer, terrain, maps and audio are hand-written.

## Hand-in

`main.ts` (Node 22) copies `game/` and `screenshots/` to
`MAKEFUN_OUTPUT_DIR` (or `/output`) and writes `dossier.json` with the
kit's `buildDossier` from `vendor/makefun-game.ts`.

## Source layout

- `game/src/world.js` — terrain height, biomes, roads, beacons, NPC data
- `game/src/geometry.js` — low-poly mesh builder (boxes, cones, crystals)
- `game/src/render.js` — WebGL renderer, scenery, characters, sky, weather
- `game/src/hud.js` — minimap, full map, compass, quest tracker, dialogue
- `game/src/audio.js` — procedural WebAudio music and effects
- `game/src/main.js` — game state, quest chain, mounts, wisps, day cycle
- `game/src/style.css` — parchment-and-ember HUD
- `game/index.html` — page shell, HUD panels, menu and victory screen

## License

MIT — see `LICENSE`.
