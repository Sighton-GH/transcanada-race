/** How far off all of them are there, by level of detail, metres. The car's own surroundings are solid for 45 m (src/app/land-solids.ts), and the camera is up to ten metres behind it.
 * The stronger levels show them from so far that a tree which comes in is a few pixels high. */
export const CLOSE_TREES_M:readonly number[]=[58,64,95,150,210,270];
/** Over the last share of their reach they come in, one by one (forest-shaders.ts). */
export const CLOSE_WHOLE=.84;
