# Plan: checks that are still missing

1. **The whole route, end to end, by itself.** The long drives exist but are off by default. A weekly run on GitHub would catch a place where a drive can't go on.
2. **Medium and above in a real browser.** GitHub's browser tests drive at Minimum and Low only, drawn in software. Shaders of the higher levels are compiled in tests, not in a browser with a graphics card.
3. **Firefox and Safari** are set up in `playwright.config.ts` and never run.
4. **The live site serves what main holds.** Nothing compares them. `build-manifest.json` on the site names the commit.
5. **GitHub's check is long:** 30 to 42 minutes, with a limit of 80. Splitting `npm run verify` and the browser tests into two jobs would halve the wait.
6. **By hand, before a big update:** two minutes of a race with camera changes, a tunnel and a bridge at night in rain, a wreck and the return, the fuel truck, closing the tab and Continue journey, a phone, and a minute with headphones.
