# TransCanada Race

TransCanada Race is a 1:1-scale racing game for desktop browsers. This development build contains 7.914 km of drivable road from Horseshoe Bay. The first public release targets a continuous Highway 1 drive to Hope, British Columbia. The Calgary route and fictional flight are later milestones. [Current coverage and verification](docs/STATUS.md).

Start with [AGENTS.md](AGENTS.md), [the master prompt](docs/prompt-pack/00-MASTER-PROMPT.md), [the index](docs/prompt-pack/README.md), [owner decisions](docs/prompt-pack/18-DECISIONS.md), and [final owner-approved experience](docs/prompt-pack/24-OWNER-FINAL-DECISIONS.md). Read every numbered document before implementation. All 44 owner decisions and 32 hard release gates require evidence. Use the public repository `Sighton-GH/transcanada-race` and preserve existing work. Strictly Cloudflare Free; no unauthorized spending or deployment.

The documents are not proof of a completed game. The implementing session must build, test, audit, repair and verify the game itself.

## Try the longer Hope development preview

With Node 24 and dependencies installed (`npm ci`), run `npm run preview:hope`
and open [the local preview](http://127.0.0.1:4178/?stream-pilot). Choose
Free Drive to explore the 15.403 km opening from Horseshoe Bay. Use W to
accelerate, A and D to steer, S to brake and Esc to pause. The drive stops
automatically before the unfinished road. Use Ctrl+C to stop the server.

This preview uses a separate local save store. It includes test geometry,
estimated bridge approaches and unfinished scenery. The default game still
opens 7.914 km. The complete alignment to Hope is available for offline
checks while work on the remaining collision surfaces continues.
