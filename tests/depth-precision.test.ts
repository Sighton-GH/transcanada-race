// Surfaces close together must keep their order in the depth buffer (KNOWN-ISSUES: flicker all along the road).
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {Matrix} from '@babylonjs/core/Maths/math.vector';
import {DEPTH_OPTIONS,NEAR_M} from '../src/render/depth';
import {QUALITY} from '../src/render/quality';

const farM=QUALITY.Extreme.viewDistance*1.25;
/** Depth the graphics card stores for a point z metres ahead, in floating point, far = 0 and near = 1. */
function stored(z:number,nearM:number):number{
 const m=Matrix.Zero();Matrix.PerspectiveFovLHToRef(1.1,1.78,farM,nearM,m,true,true,0,true);const v=m.m;
 return Math.fround(Math.fround(v[10]!*z+v[14]!)/Math.fround(z));
}
it('tells the paint from the pavement, a sign from its back and a wall from its foundation at any distance they can be seen',()=>{
 for(const near of Object.values(NEAR_M))for(const [z,gap] of [[50,.002],[300,.004],[1000,.015],[3000,.06]] as const)
  for(let i=0;i<200;i++){const at=z*(1+i*.0013);expect(stored(at,near),`${at} m, near ${near}`).toBeGreaterThan(stored(at+gap,near));}
});
it('asks both graphics interfaces for it, and reverses depth in WebGL only where it runs from 0 to 1',()=>{
 expect(DEPTH_OPTIONS).toEqual({stencil:false,useReverseDepthBuffer:true});
 const source=readFileSync('src/render/renderer.ts','utf8');
 expect(source).toMatch(/new WebGPUEngine\(canvas,\{[^}]*\.\.\.DEPTH_OPTIONS/);expect(source).toMatch(/new Engine\(canvas,antialias,\{[^}]*\.\.\.DEPTH_OPTIONS,useNDCHalfZRange:true/);
 expect(source).toContain('if(!gl.isNDCHalfZRange)gl.useReverseDepthBuffer=false');
});
