import assert from 'node:assert/strict';
import test from 'node:test';
import {missingGrass} from './check.mjs';

const layout={VERGE_COLUMNS:10,VERGE_STRIPS:3,BLADE_ROWS:2};
const rows=6,at={x:0,z:20};
const fixture=()=>({rows,points:new Float32Array(rows*30*3).fill(NaN),blades:new Map()});

test('a gap in the usual sample does not hide a missing shoulder or the short final median stretch',()=>{
 const tile=fixture(),check=()=>missingGrass(tile,at,layout);
 assert.equal(check(),-1);
 tile.points.set([8,0,18],((rows+3)*10+1)*3);
 tile.points.set([-12,0,25],tile.points.length-3);
 assert.equal(check(),4);
 tile.blades.set(4,null);
 assert.equal(check(),8);
 tile.blades.set(8,{});
 assert.equal(check(),-1);
});

test('a row shared between two stretches requires both, without wrapping into another strip',()=>{
 const tile=fixture(),check=()=>missingGrass(tile,at,layout);
 tile.points.set([0,0,20],2*10*3);
 tile.points.set([-15,0,20],rows*10*3);
 assert.equal(check(),0);
 tile.blades.set(0,{});
 assert.equal(check(),1);
 tile.blades.set(1,{});
 assert.equal(check(),-1);
});
