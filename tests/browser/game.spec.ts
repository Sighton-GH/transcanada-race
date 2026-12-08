import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {WorldRoute,type WorldManifest,type RoutePackage} from '../../src/world/route';
import {getVehicleDefinition} from '../../src/vehicles/definitions';
import {DEFAULT_BINDINGS} from '../../src/app/settings';
import {decodeReplayFile} from '../../src/race/replay-file';
import type {GameSnapshot} from '../../src/storage';
import type {VehicleState} from '../../src/vehicles';
import type {RenderingProfile} from '../../src/render/profile-rendering';
declare global {interface Window {__tcr:{snapshot:()=>GameSnapshot<VehicleState>;diagnostics:()=>{mode:string;canProfileRendering:boolean;render:{api:string;trees:number;particles:number};clockSteps:number};profileRendering:()=>Promise<RenderingProfile>}}}
async function ready(page:Page,quality='Low'){
 await page.addInitScript(preset=>localStorage.setItem('transcanada-race:settings:v1',JSON.stringify({version:1,quality:preset,api:'webgl2',targetFps:30,reducedMotion:true})),quality);
 await page.goto('/?diagnostics');await expect(page.getByRole('button',{name:/Start driving/})).toBeEnabled();
 await expect.poll(()=>page.evaluate(()=>typeof window.__tcr==='object')).toBe(true);
}
/** Read-only production geometry guides real keyboard input. Use the actual
 * speed-limiter controls for a40km/h departure, then brake to a stable stop.
 * The previous100km/h departure exceeded the initial bend's safe entry speed.
 * Original movement, clock, safe-save and restore assertions remain intact.
 */
async function driveAlongProductionRoad(page:Page){
 const manifest=JSON.parse(readFileSync('dist/world/route-manifest.json','utf8')) as WorldManifest;
 const route=new WorldRoute(JSON.parse(readFileSync('dist'+manifest.route.url,'utf8')) as RoutePackage);
 const held=new Set<string>(),trace:{timeMs:number;chainageM:number;distanceFromCentreM:number;headingErrorRad:number;speedMps:number;lateralSpeedMps:number;steer:string|null}[]=[];
 const setKey=async(key:string,down:boolean)=>{if(down===held.has(key))return;if(down){held.add(key);await page.keyboard.down(key);}else{held.delete(key);await page.keyboard.up(key);}};
 const initial=await page.evaluate(()=>window.__tcr.snapshot().vehicle);
 for(let target=initial.limiterTargetMps;target>40/3.6+.001;target-=10/3.6)await page.keyboard.press(DEFAULT_BINDINGS.targetDown);
 if(!initial.limiterEnabled)await page.keyboard.press(DEFAULT_BINDINGS.limiter);
 expect((await page.evaluate(()=>window.__tcr.snapshot().vehicle)).limiterEnabled).toBe(true);
 const start=performance.now();
 try{while(performance.now()-start<8500){
  const elapsed=performance.now()-start,state=await page.evaluate(()=>window.__tcr.snapshot());
  const v=state.vehicle,p=route.project(v.position.x,v.position.z,state.campaign.progressM,150),lookahead=Math.max(8,Math.abs(v.speedMps)*.9),target=route.sample(Math.min(route.length,p.chainage+lookahead));
  const laneOffset=Math.min(2.2,target.width*.23),x=target.x+Math.cos(target.heading)*laneOffset,z=target.z-Math.sin(target.heading)*laneOffset;
  const error=Math.atan2(Math.sin(Math.atan2(x-v.position.x,z-v.position.z)-v.heading),Math.cos(Math.atan2(x-v.position.x,z-v.position.z)-v.heading));
  const desired=Math.atan2(2*getVehicleDefinition(v.definitionId).wheelbaseM*Math.sin(error),lookahead),correction=desired-v.steeringAngleRad;
  const steer=correction>.025?'KeyD':correction<-.025?'KeyA':null;
  await setKey('KeyA',steer==='KeyA');await setKey('KeyD',steer==='KeyD');await setKey('KeyW',elapsed<2200);await setKey('KeyS',elapsed>=2200);
  trace.push({timeMs:elapsed,chainageM:p.chainage,distanceFromCentreM:p.distance,headingErrorRad:error,speedMps:v.speedMps,lateralSpeedMps:v.lateralSpeedMps,steer});
  if(elapsed>=3800&&Math.abs(v.speedMps)<.25&&Math.abs(v.lateralSpeedMps)<.25&&Object.values(v.wheels).filter(wheel=>wheel.grounded).length>=3)break;
  await page.waitForTimeout(70);
 }}finally{for(const key of [...held])await setKey(key,false);}
 return trace;
}
test.afterEach(async({page},info)=>{
 const result=await page.evaluate(()=>window.__tcr?{diagnostics:window.__tcr.diagnostics(),snapshot:window.__tcr.snapshot()}:null);
 if(result)await info.attach('final-observed-state',{body:JSON.stringify(result,null,2),contentType:'application/json'});
 if(info.status!==info.expectedStatus&&result?.diagnostics.canProfileRendering){
  const before=result.snapshot;
  const profile=await page.evaluate(()=>window.__tcr.profileRendering());
  await info.attach('paused-render-completion-profile',{body:JSON.stringify(profile,null,2),contentType:'application/json'});
  expect(await page.evaluate(()=>window.__tcr.snapshot())).toEqual(before);
 }
});
test('paused rendering completion diagnostic restores the actual scene and authoritative state',async({page},info)=>{
 await ready(page,'Minimum');const before=await page.evaluate(()=>window.__tcr.snapshot());
 const profile=await page.evaluate(()=>window.__tcr.profileRendering());
 await info.attach('render-completion-profile',{body:JSON.stringify(profile,null,2),contentType:'application/json'});
 expect(profile.restored).toBe(true);expect(profile.variants).toHaveLength(7);
 expect(profile.schemaVersion).toBe(2);expect(profile.variants.every(v=>v.frames.length===3&&v.frames.every(f=>Number.isFinite(f.completedMs)&&f.completedMs>=f.submitMs+f.finishCallMs&&f.fencePolls>=1&&['already-signaled','condition-satisfied'].includes(f.fenceSignal)))).toBe(true);
 expect(await page.evaluate(()=>window.__tcr.snapshot())).toEqual(before);
 await page.screenshot({path:info.outputPath('06-restored-render.jpg'),type:'jpeg',quality:85});
});
test('production bootstrap, ten cars, quality controls and source attribution',async({page,baseURL},info)=>{
 const errors:string[]=[],external:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const url=r.url();if((url.startsWith('blob:')||url.startsWith('data:'))===false&&new URL(url).origin!==new URL(baseURL!).origin)external.push(url);});
 await ready(page);await page.screenshot({path:info.outputPath('01-menu.jpg'),type:'jpeg',quality:85});
 if(process.env.TCR_CHROMIUM_GPU==='1'){
  const gpuEvidence=await page.evaluate(()=>{
   const canvas=document.querySelector('canvas');
   if(!canvas)return {error:'no-game-canvas-found'} as const;
   const gl=(canvas.getContext('webgl2')??canvas.getContext('webgl')) as WebGL2RenderingContext|WebGLRenderingContext|null;
   if(!gl)return {error:'game-canvas-has-no-webgl-context'} as const;
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   if(!ext)return {error:'missing-WEBGL_debug_renderer_info'} as const;
   return {renderer:gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string,vendor:gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) as string,version:gl.getParameter(gl.VERSION) as string};
  });
  const browserVersion=page.context().browser()?.browserType().name()==='chromium'?page.context().browser()!.version():'unknown';
  await info.attach('gpu-renderer-evidence',{body:JSON.stringify({...gpuEvidence,browserVersion,viewport:page.viewportSize(),sandboxNote:'chromiumSandbox enabled; headed run via TCR_CHROMIUM_GPU=1'},null,2),contentType:'application/json'});
  expect(gpuEvidence).not.toHaveProperty('error');
  expect((gpuEvidence as {renderer:string}).renderer).not.toMatch(/swiftshader|llvmpipe|softpipe|software/i);
 }
 await page.getByRole('button',{name:/Garage/}).click();await expect(page.locator('.car-card')).toHaveCount(10);
 await page.locator('.car-card').last().click();await expect(page.locator('.car-card[aria-pressed="true"]')).toHaveCount(1);
 await page.screenshot({path:info.outputPath('02-garage.jpg'),type:'jpeg',quality:85});await page.getByRole('button',{name:/Use this car/}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.locator('[data-setting="quality"]').selectOption('Minimum');
 const minimum=await page.evaluate(()=>window.__tcr.diagnostics().render.trees);
 await page.locator('[data-setting="quality"]').selectOption('High');
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().render.trees)).toBeGreaterThan(minimum);
 await page.locator('[data-setting="quality"]').selectOption('Low');await page.getByRole('button',{name:/Done/}).click();
 await page.getByRole('button',{name:/Credits/}).click();await expect(page.getByRole('dialog')).toContainText('National Road Network');
 expect(errors).toEqual([]);expect(external).toEqual([]);
 await info.attach('runtime-diagnostics',{body:JSON.stringify(await page.evaluate(()=>window.__tcr.diagnostics()),null,2),contentType:'application/json'});
});
test('drive, pause, recorded replay, photo and browser reload preserve authoritative state',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await ready(page,'Minimum');
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('#start-mode').selectOption('free-drive');await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).toBe('driving');
 await expect(page.getByRole('dialog')).toBeHidden();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.snapshot().campaign.paused)).toBe(false);
 const initial=await page.evaluate(()=>window.__tcr.snapshot());
 const keyboardTrace=await driveAlongProductionRoad(page);await info.attach('actual-keyboard-driving-trace',{body:JSON.stringify(keyboardTrace,null,2),contentType:'application/json'});
 const driven=await page.evaluate(()=>window.__tcr.snapshot());await page.screenshot({path:info.outputPath('03-driving.jpg'),type:'jpeg',quality:85});expect(driven.vehicle.distanceM).toBeGreaterThan(initial.vehicle.distanceM+1);expect(driven.campaign.elapsedS).toBeGreaterThan(initial.campaign.elapsedS+1);expect(Math.abs(driven.vehicle.speedMps)).toBeLessThan(.5);expect(Math.abs(driven.vehicle.lateralSpeedMps)).toBeLessThan(.5);
 await page.getByRole('button',{name:/Pause/}).click();const paused=await page.evaluate(()=>window.__tcr.snapshot());
 await page.waitForTimeout(500);expect((await page.evaluate(()=>window.__tcr.snapshot())).campaign.elapsedS).toBe(paused.campaign.elapsedS);
 await page.getByRole('button',{name:'Photo mode',exact:true}).click();await page.screenshot({path:info.outputPath('04-photo.jpg'),type:'jpeg',quality:85});
 const exported=page.waitForEvent('download');await page.getByRole('button',{name:'Save photo',exact:true}).click();const photo=await exported;
 await photo.saveAs(info.outputPath('07-photo-export.png'));const bytes=readFileSync(info.outputPath('07-photo-export.png'));
 expect([...bytes.subarray(0,8)]).toEqual([137,80,78,71,13,10,26,10]);
 const capture=await page.evaluate(async base64=>{
  const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'}));
  const width=bitmap.width,height=bitmap.height,canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const context=canvas.getContext('2d')!;context.drawImage(bitmap,0,0,64,64);bitmap.close();
  const pixels=context.getImageData(0,0,64,64).data;let min=255,max=0;const colours=new Set<number>();for(let i=0;i<pixels.length;i+=4){const luminance=(pixels[i]!+pixels[i+1]!+pixels[i+2]!)/3;min=Math.min(min,luminance);max=Math.max(max,luminance);colours.add((pixels[i]!<<16)|(pixels[i+1]!<<8)|pixels[i+2]!);}
  return {width,height,min,max,colours:colours.size};
 },bytes.toString('base64'));
 expect(capture.width).toBeGreaterThanOrEqual(320);expect(capture.height).toBeGreaterThanOrEqual(180);expect(capture.max-capture.min).toBeGreaterThan(20);expect(capture.colours).toBeGreaterThan(32);
 await info.attach('actual-photo-export-pixels',{body:JSON.stringify(capture,null,2),contentType:'application/json'});expect(await page.evaluate(()=>window.__tcr.snapshot())).toEqual(paused);
 await page.getByRole('button',{name:'Return to drive',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await page.getByRole('button',{name:'Replay your drive',exact:true}).click();const beforeReplay=await page.evaluate(()=>window.__tcr.snapshot());
 for(const name of ['Play / pause','Export replay','Save frame','Return to paused drive'])await expect(page.getByRole('button',{name,exact:true})).toBeInViewport();
 await page.locator('#replay-cursor').press('Home');await page.locator('#replay-cursor').press('ArrowRight');
 await page.screenshot({path:info.outputPath('05-replay.jpg'),type:'jpeg',quality:85});
 const afterReplay=await page.evaluate(()=>window.__tcr.snapshot());expect(afterReplay).toEqual(beforeReplay);
 const replayDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Export replay',exact:true}).click();const replayFile=await replayDownload;
 expect(replayFile.suggestedFilename()).toBe('transcanada-race-replay.tcrreplay');await replayFile.saveAs(info.outputPath('08-exported-replay.tcrreplay'));
 const replayBytes=readFileSync(info.outputPath('08-exported-replay.tcrreplay')),decoded=await decodeReplayFile(replayBytes,beforeReplay.datasetId,beforeReplay.routeHash);
 expect(decoded.frames.length).toBeGreaterThan(2);expect(replayBytes.byteLength).toBeLessThan(Buffer.byteLength(JSON.stringify(decoded)));
 await page.locator('#import-replay').setInputFiles(info.outputPath('08-exported-replay.tcrreplay'));await expect(page.locator('#toast')).toContainText('Replay imported');
 expect(await page.evaluate(()=>window.__tcr.snapshot())).toEqual(beforeReplay);
 await info.attach('actual-replay-transfer',{body:JSON.stringify({frames:decoded.frames.length,compressedBytes:replayBytes.byteLength,expandedBytes:Buffer.byteLength(JSON.stringify(decoded)),datasetId:decoded.datasetId,routeHash:decoded.routeHash},null,2),contentType:'application/json'});
 await page.getByRole('button',{name:/Return to paused drive/}).click();
 const save=page.getByRole('button',{name:'Save drive',exact:true});await expect(save).toBeEnabled();await save.click();
 await expect(page.getByRole('status')).toContainText(/saved/i);
 const saved=await page.evaluate(()=>window.__tcr.snapshot());await page.reload();await expect.poll(()=>page.evaluate(()=>typeof window.__tcr==='object')).toBe(true);
 await page.getByRole('button',{name:/Continue journey/}).click();await page.getByRole('button',{name:/Pause/}).click();
 const loaded=await page.evaluate(()=>window.__tcr.snapshot());expect(loaded.campaign.runId).toBe(saved.campaign.runId);expect(loaded.vehicle.distanceM).toBeGreaterThanOrEqual(saved.vehicle.distanceM);expect(loaded.vehicle.distanceM-saved.vehicle.distanceM).toBeLessThan(2);
 expect(errors).toEqual([]);
});
