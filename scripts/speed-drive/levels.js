/* global r, log */
// js=scripts/speed-drive/levels.js quality=Auto: takes Auto down to its lightest step and back in the middle of the drive.
// With shaders=1 the drive fails if any step builds a shader or a pipeline.
const plan=[1,2,3,4,5,6,5,4,3,2,1],wait=ms=>new Promise(done=>setTimeout(done,ms));
r.adaptive.sample=()=>1;r.adaptive.relieve=()=>false;r.adaptive.needsWhole=()=>false;r.adaptive.scale=1;
for(const tier of plan){r.adaptive.tier=tier;await wait(2000);}
log('levels',plan.join(' '),'shown now',r.adaptive.tier);
