# Plan: the driver's seat as fast as the outside view

**State:** live since acff39f, and about 30% dearer again since trees, water and light were joined (`144-fps.md` has the figures). The seat still costs more than the outside view.

- In view mirrors take turns, one a frame. A picture is reused for one frame at most, and never after a camera switch, a turn of the head, a resize or a frame over 100 ms (`REUSE_UNDER_MS` in `src/render/cockpit-mirrors.ts`).
- With the mirrors off the seat costs about as much as the outside view, so what is left is mirrors.

**Measuring trap:** on a slow machine frames pass 100 ms, and then every mirror is drawn every frame, so a version that is slightly slower looks much slower. Set `REUSE_UNDER_MS` to 5000 in both versions while measuring, and never commit that.

## Next steps

1. On a real computer: watch the mirrors at 400 km/h, day and night, with cars and police behind, on WebGPU and WebGL 2. If they lag, raise the rate before anything else.
2. Give each mirror a shorter list: only what lies behind the car, with the light version of trees and ground.
3. Draw the side mirrors at a lower rate than the middle one when they cover few pixels.
4. Keep `tests/cockpit-mirrors.test.ts` counting passes, so the cost can't grow back.
