# TransCanada Race

TransCanada Race is a free 3D racing game that runs in the browser. It follows the Trans-Canada Highway (Highway 1) at 1:1 scale: one drive of 943.7 km from Horseshoe Bay, British Columbia, to Banff, Alberta, against 15 rivals or on your own.

**Play it here: [transcanadarace.sighton.ca](https://transcanadarace.sighton.ca/)**

**This is a pre-release build.** It is tested by automated checks, not yet on a range of real computers, phones, graphics cards or controllers. Some grades, bridges, tunnels and scenery are estimates. [Status](docs/STATUS.md) says what was built and measured, and [known issues](docs/KNOWN-ISSUES.md) says what is open.

## What is in it

- **The road:** seven joined stretches through Hope, the Fraser Canyon, Cache Creek, Kamloops, Salmon Arm, Revelstoke, Rogers Pass, Golden and Lake Louise. The route comes from Canada's National Road Network and the hills from public elevation data. There is a checkpoint every 10 km and at the named places, and the drive is saved in the browser. ([Race route](docs/RACE-ROUTE.md))
- **The race:** 16 cars on the grid, highway traffic, fuel and charging stops you pay for, damage, wear and repairs, seasons and weather, a Christmas scenery choice with snow and lights along the whole route, and a fictional police response with three difficulty levels.
- **Ten original cars**, combustion, hybrid and electric, with paint and tuning in the garage.
- **Freeplay autopilot** that drives flat out, or at the speed you set, while you watch from outside or from the driver's seat, plus photo mode and replays.

The road beyond Banff and the ending planned for the full Trans-Canada are not built.

## Choose a drive

| | Race | Freeplay |
|---|---|---|
| Rivals | 15 | None by default, or 15 |
| Fictional police | Relaxed, Balanced or Relentless | Off by default, or any of those three. Change it in Pause too. |
| Who drives | You | You or the autopilot |
| Highway map jumps | Unavailable | Available from Pause |
| Story voices, rank and finish time | Yes | No, even with rivals |

In **Freeplay**, pause and choose **Go to a place on the map**. Tap the highway, choose a town or move the slider. Check the pin and kilometre, then choose **Drive from here**. The new spot becomes your saved checkpoint and starts a fresh replay. With rivals, everyone lines up for a new countdown.

In either mode, use **Pause → Season** to change the scenery and how precipitation looks. Grip, weather and the clock stay the same. Christmas scenery locks the row to Winter until you switch back.

## Run it

You need Node.js 24 or later.

```sh
npm ci
npm run build
npm run preview
```

Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/) in a browser with WebGL 2 or WebGPU. Press Ctrl+C to stop.

| Command | What it does |
| --- | --- |
| `npm run build` | Checks types and builds the whole race into `dist/` (about 220 MB) |
| `npm run dev` | Source server with live reload, on the short 7.9 km Horseshoe Bay road only |
| `npm run build:horseshoe` | Builds that short road instead of the race |
| `npm run preview:hope` | Builds the race in a separate folder and serves it on port 4179 |

## Controls

Every key can be changed under **Controls**. The arrow keys always drive too.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| W / S | Accelerate / brake, hold to reverse | O | Autopilot in Freeplay |
| A / D | Steer | V | Camera |
| Shift | Nitro | F | Call the support truck |
| Space | Handbrake | G | Start or stop a repair |
| B | Brake without reversing | T | Performance mode |
| R | Back on the road | C | Cruise control |
| E / Q | Gear up / down | L | Speed limiter |
| M | Map zoom | + / − | Raise / lower the target speed |
| P | Photo mode | Esc | Pause |

- **Mouse:** hold the left button and drag to look around, from outside or from the driver's seat. The view swings back to the road 1.5 seconds after you let go, once the car is moving.
- **Zoom while driving:** scroll to bring the camera nearer or farther, or to narrow the view from the driver's seat. Each view keeps its zoom, and stops at the normal one on the way.
- **Zoom:** scroll or pinch in autopilot, photo mode and replays. The farthest view is 5% of the current render distance, from 75 m on Minimum to 500 m on Extreme. A manual render distance takes precedence.
- **If the drive stops by itself:** the pause menu says why, as far as it is known. Copy details gives the facts to send on.
- **Controller:** left stick steers, right trigger accelerates, left trigger brakes, A is nitro and B is the handbrake. In menus, the D-pad or left stick moves, A selects, B goes back, and Start pauses and resumes. On the Freeplay map the shoulder buttons and triggers zoom.
- **Phone or tablet:** steering, pedals and buttons appear on the screen. Settings has a steering pad or left and right buttons.

If the game runs slowly, choose a lower graphics quality in **Settings**.

## Work on it

Read [AGENTS.md](AGENTS.md) first. It says which decisions win, what the owner has locked, and what to check before a change goes in. A push to `main` also rebuilds the live site, so nothing goes there without the owner's approval.

```sh
npm run verify                              # types, lint, unit tests, build and audits
npx playwright install --with-deps chromium # once
npx playwright test --project=chromium      # browser tests on the build in dist/
```

GitHub runs both on every pull request and on every push to `main`. Its browser draws in software, so it says nothing about frame rate on a real graphics card.

| Folder | Holds |
| --- | --- |
| `src/world` | Route, terrain, bridges, tunnels, buildings and road loading |
| `src/vehicles` | The cars and how they drive |
| `src/ai`, `src/race` | Rivals, traffic, police, autopilot and race progress |
| `src/app` | The game loop, physics world, input and settings |
| `src/render`, `src/ui`, `src/audio` | Picture, menus and driving display, sound |
| `src/storage` | Saves and replays |
| `tests`, `tests/browser` | Unit tests and browser tests |
| `scripts`, `tools` | Builds the road, map and scenery data |
| `assets/geodata` | The packaged road, ground and roadside data |

More: [development notes](docs/DEVELOPMENT.md) (parts are older than the race to Banff), [road loading](docs/NATIONAL-STREAMING.md), [performance](docs/PERFORMANCE.md), [deployment](docs/DEPLOYMENT.md), [owner decisions](docs/DECISIONS.md) and the [specification](docs/prompt-pack/README.md).

## Sources and fiction

[Data sources](docs/DATA-PROVENANCE.md) and [asset licences](docs/ASSET-LICENSES.md) list where the map data and materials come from. The game also shows them under **Credits**. Cars, characters, police and events are fictional, and the game is not affiliated with any government, road authority or car maker.
