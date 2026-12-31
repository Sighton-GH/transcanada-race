# Test drive for frame times, without a browser

Runs the real game in real time in Node: its own frame loop, physics, road tiles and both workers. The graphics card is a stand-in that checks and records every WebGPU call but draws nothing, so what is measured is the page's own work on the main thread. It can't tell how long a real card draws, or how long a real browser builds a shader.

```bash
npm ci
npm install --no-save webgpu@0.6.2
bash scripts/speed-drive/build.sh /tmp/drive
node scripts/speed-drive/drive.mjs /tmp/drive km=60 s=30
```

About 20 s to start, then `warm` seconds that don't count, then `s` seconds that do. Run one at a time: two at once slow each other down. Compare before with after on the same machine; the times of two machines differ.

| Option | Meaning |
|---|---|
| `km=300` | where to start; autopilot drives from there, flat out |
| `s=30 warm=6` | seconds measured, and seconds before that |
| `quality=Extreme` | graphics level |
| `api=webgpu` or `webgl2` | WebGL 2 is a simpler stand-in, always 1920 x 1080 |
| `view=watch`, `cockpit`, or `chase auto=1` | `view=chase` alone stands still: nobody drives |
| `cam=6` | press the camera key every 6 seconds and say how long it took |
| `season= hour= weather= traffic=0 car=` | the drive |
| `list='camera\|pipeline\|gc4'` | print these events with their time |
| `prof=/tmp/a.cpuprofile out=/tmp/a.json` | for the three tools below; the profile also opens in Chrome's DevTools |
| `js=scripts/speed-drive/draws.js` | before measuring, count the drawing calls of a frame by mesh |

`SIZE=2560x1440` in the environment is the screen. Extreme draws 1.25 times as many pixels each way.

What it prints: `script` is the time inside one frame callback, `gap` the time from one frame to the next, `step` one 120 Hz physics step, `update` and `draw` the two halves of a picture. "All at 75 Hz" is what one frame would cost at 75 frames a second. `ahead` is how many metres of road are loaded in front of the car. `events` counts shaders and pipelines made mid-drive, textures, and memory clean-ups (`gc4` is a full one).

```bash
node scripts/speed-drive/top.mjs /tmp/a.cpuprofile 40 drawFrame      # where the time goes, alone and with callees
node scripts/speed-drive/who.mjs /tmp/a.cpuprofile someFunction 5    # who calls it
node scripts/speed-drive/spikes.mjs /tmp/a.cpuprofile /tmp/a.json 10 # what the longest gaps were made of
```

## Drive regression check (G08, G16)

Rebuild the tool with the game before running either command.

```sh
node scripts/speed-drive/drive.mjs /tmp/drive km=60 s=30 cam=5 check=1 list='camera|pipeline'
node scripts/speed-drive/drive.mjs /tmp/drive km=60 s=30 js=scripts/speed-drive/scenery.js
```

```sh
SIZE=2560x1440 node scripts/speed-drive/drive.mjs /tmp/drive km=9 quality=Auto view=chase auto=1 s=10 shaders=1 js=scripts/speed-drive/levels.js
SIZE=2560x1440 node scripts/speed-drive/drive.mjs /tmp/drive km=9.3 quality=High view=chase auto=1 s=5 js=scripts/speed-drive/crashes.js
```

The first of these takes Auto through all its steps mid-drive and fails if one builds a shader or a pipeline. The second prints the longest step and picture after each blow. With `check=1` a WebGPU drive also fails when more than 12 draws a picture are recorded anew.

The first command of this section checks the measured interval after the usual six seconds of settling. It fails on new shader modules or pipelines, including those on a switch. It checks per-frame limits on staged tile IDs, forest batches, grass stretches, sign page uploads and reflection slices. The car must reach 360 km/h. From that speed on, every drawn frame must have collision installed through 500 m, a resolved fine land square 250 m ahead, finished forest batches for trees near that point and the eligible blade strips around 20 m ahead. Bare ground needs no blades. This checks installed work. It cannot establish what the GPU displayed. Run on the stated route and profile, since other areas may have different materials.

The second command samples forward projections of the furthest enabled tree, grass and building batch centres in metres, unfinished forest tiles, painted squares and cumulative instances visited by bounds refreshes. A furthest centre does not establish continuous coverage. Both probes add CPU work, so omit them when comparing frame times.

## Submitted work after timing (G15, G16)

```sh
node --test scripts/speed-drive/work.test.mjs
SIZE=2560x1440 node scripts/speed-drive/drive.mjs /tmp/drive quality=Extreme km=60 s=15 view=cockpit work=20
```

The optional `work=20` waits until the recorded timing interval ends, installs counting hooks and follows 20 more drawn frames. The `WORK` JSON includes positions in metres, individual frames and per-pass means per presented frame. Passes that did not run contribute zero. `offered` counts the scene or explicit target list before filtering and `checked` counts the candidates handed to Babylon after filtering. A procedural shore list starts empty. Triangle counts include instances, both colour and depth, before raster clipping. The engine draw counter must agree on every frame. These counts describe submissions, without claiming GPU times or visible pixel counts.

## Shader checks from resume (G15, G16)

Use `shaders=1` with WebGPU to include the initial camera change, untimed settling and any counted frames in the shader check. It fails on shader modules, synchronous or asynchronous render pipelines and interrupted measurements. It works separately from `check=1`, which also tests streaming at high speed.

```sh
SIZE=2560x1440 node scripts/speed-drive/drive.mjs /tmp/drive km=60 quality=High season=winter weather=snow hour=1 view=cockpit cam=5 s=15 shaders=1
```

Repeat for Minimum, Low, Medium, High, Ultra, Extreme and Auto, with clear, rain, fog and snow, spring, summer, autumn, winter and Christmas, during day, twilight and night. The game may convert rain to snow. The null adapter cannot check browser driver compilation.
