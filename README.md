# TransCanada Race

TransCanada Race is a 1:1-scale racing game for desktop browsers. The normal build (`npm run build`) follows 171.275 km of the divided Highway 1 from Horseshoe Bay to Douglas Street in Hope, with 90 m of paved runout. `npm run build:horseshoe` builds the original 7.914 km drive. The first public release targets a continuous Highway 1 drive to Hope, British Columbia. The Calgary route and fictional flight are later milestones. [Current coverage and verification](docs/STATUS.md).

Start with [AGENTS.md](AGENTS.md), [the master prompt](docs/prompt-pack/00-MASTER-PROMPT.md), [the index](docs/prompt-pack/README.md), [owner decisions](docs/prompt-pack/18-DECISIONS.md), and [final owner-approved experience](docs/prompt-pack/24-OWNER-FINAL-DECISIONS.md). Read every numbered document before implementation. All 44 owner decisions and 32 hard release gates require evidence. Use the public repository `Sighton-GH/transcanada-race` and preserve existing work. Strictly Cloudflare Free; no unauthorized spending or deployment.

The documents are not proof of a completed game. The implementing session must build, test, audit, repair and verify the game itself.

## Drive to Hope

With Node 24 and dependencies installed (`npm ci`), run `npm run preview:hope`
and open [the local game](http://127.0.0.1:4179/). Select Free Drive
to explore or Race for the 16-car field. Use W to accelerate, A and D to
steer, S to brake, R to put the car back on the road and Esc to pause. Slow down before the sharp turns
near km 24.7. Checkpoints are 25 km apart through km 150.

Cross Douglas Street on Water Avenue with all four wheels on the road.
The preview brakes automatically after the line. Race mode records the
crossing time and shows the result after the car stops. Free Drive has no rank.

This development reconstruction uses estimated grades and bridge decks.
Tunnels appear as open cuts. Structural support, scenery and the full race
still need verification. This build uses its own local port and save store.
Use Ctrl+C to stop the server. The more detailed 15.403 km opening is
available with `npm run preview:hope -- --opening` on
[port 4178](http://127.0.0.1:4178/).
