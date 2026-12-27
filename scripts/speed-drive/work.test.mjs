import assert from 'node:assert/strict';
import test from 'node:test';
import {countFrames,triangleCount} from './work.mjs';

test('counts triangle lists, strips, fans and instances, including a zero used for a non-instanced draw',()=>{
 assert.equal(triangleCount(0,6,0),2);
 assert.equal(triangleCount(0,6,800),1600);
 assert.equal(triangleCount(7,10,3),24);
 assert.equal(triangleCount(8,5,2),6);
 assert.equal(triangleCount(4,60,2),0); // Line list
});

test('counts each pass and its actual culled list, then restores the engine hooks',async()=>{
 const list=Array(8),objects={renderList:list,_prepareRenderingManager:()=>list.slice(0,3)};
 const scene={getActiveMeshCandidates:()=>({length:12}),getActiveMeshes:()=>({length:9}),textures:[{_objectRenderer:objects}],customRenderTargets:[],meshes:Array(23)};
 const engine={currentRenderPassId:0,getCurrentRenderPassName:()=>engine.currentRenderPassId===1?'eye':'mirror',
  _drawCalls:{current:0},drawElementsType(){this._drawCalls.current++;},drawArraysType(){this._drawCalls.current++;}};
 const renderer={scene,engine,cameraMode:'cockpit',drawFrame(){
  engine._drawCalls.current=0;
  engine.currentRenderPassId=1;scene.getActiveMeshCandidates();engine.drawElementsType(0,12,72);
  engine.currentRenderPassId=2;objects._prepareRenderingManager();engine.drawArraysType(0,0,6,15);
 }};
 const frame=renderer.drawFrame,draw=engine.drawElementsType,prepare=objects._prepareRenderingManager;
 const pending=countFrames({renderer,campaign:{progressM:60000}},2);
 renderer.drawFrame();renderer.drawFrame();
 const {perPass,totals}=await pending;
 assert.deepEqual(perPass['1 eye'],{draws:1,tris:24,checked:12,offered:23,visits:1});
 assert.deepEqual(perPass['2 mirror'],{draws:1,tris:30,checked:3,offered:8,visits:1});
 assert.deepEqual(totals,{draws:2,tris:54,checked:15,offered:31,engine:2,active:9,scene:23});
 assert.equal(renderer.drawFrame,frame);assert.equal(engine.drawElementsType,draw);assert.equal(objects._prepareRenderingManager,prepare);
});
