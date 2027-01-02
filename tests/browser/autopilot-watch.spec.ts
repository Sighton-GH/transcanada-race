import {test,expect,type Page} from '@playwright/test';
import {ready,attachStartupOnFailure} from './drive-fixture';
import {DEFAULT_BINDINGS} from '../../src/app/settings';

// G08 Controls: watch mode. The autopilot drives the production build with no driving key held,
// and the viewer orbits, pans and resets the follow camera with the real mouse and keys.
test.afterEach(async({page},info)=>{await attachStartupOnFailure(page,info);});
const telemetry=(page:Page)=>page.evaluate(()=>window.__tcr.driveTelemetry());
/**
 * A slow headless renderer can miss a frame by more than 250 ms, and the game then pauses with "The
 * game froze" (the stall guard, covered by game.spec.ts). This test is about watch
 * mode, so it presses Continue driving as a player would and counts it; any other pause fails.
 */
async function keepDriving(page:Page,resumes:{count:number}){
 // The pause reason paragraph, not the copy of the same words in the stop details' <pre>: both match the text, and a
 // locator that matches twice throws in strict mode (the details block is src/ui/interface.ts stopDetails).
 const state=await telemetry(page);if(!state.paused||!await page.locator('p.pause-reason').filter({hasText:'The game froze for'}).isVisible())return state;
 await page.getByRole('button',{name:/Continue driving/}).click();resumes.count++;
 await expect.poll(async()=>(await telemetry(page)).paused).toBe(false);
 return telemetry(page);
}
test('autopilot watch mode drives the car by itself while the viewer orbits the camera',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const resumes={count:0};
 await ready(page,'Minimum');
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('#start-mode').selectOption('free-drive');await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.diagnostics().mode)).not.toBe('menu');
 await expect.poll(async()=>{const state=await keepDriving(page,resumes);return state.mode==='driving'&&!state.paused;}).toBe(true);
 const before=await keepDriving(page,resumes);
 expect(before).toMatchObject({autopilot:false,cameraMode:'chase',watchView:null});
 await expect(page.locator('#watch-banner')).toBeHidden();

 await expect.poll(async()=>{if(!(await keepDriving(page,resumes)).autopilot)await page.keyboard.press(DEFAULT_BINDINGS.autopilot);return (await telemetry(page)).autopilot;}).toBe(true);
 expect((await telemetry(page)).cameraMode).toBe('watch');
 await expect(page.locator('#watch-banner')).toBeVisible();
 await expect(page.locator('#autopilot-button')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#autopilot-text')).toHaveText('Take control');
 // No key is held: only the autopilot's inputs move the car.
 await expect.poll(async()=>(await keepDriving(page,resumes)).speedMps,{timeout:45_000}).toBeGreaterThan(8);
 // Watch mode survives a pause and resume.
 expect(await telemetry(page)).toMatchObject({autopilot:true,cameraMode:'watch'});
 await page.screenshot({path:info.outputPath('01-watch-default.jpg'),type:'jpeg',quality:85});

 const box=(await page.locator('#world').boundingBox())!,cx=box.x+box.width/2,cy=box.y+box.height*.45;
 const drag=async(button:'left'|'right',dx:number,dy:number)=>{await keepDriving(page,resumes);await page.mouse.move(cx,cy);await page.mouse.down({button});await page.mouse.move(cx+dx,cy+dy,{steps:15});await page.mouse.up({button});};
 await expect.poll(async()=>{await drag('left',300,40);return Math.abs((await telemetry(page)).watchView?.relativeAlpha??0);}).toBeGreaterThan(.2);
 await expect.poll(async()=>{await drag('right',-220,120);const pan=(await telemetry(page)).watchView?.pan;return pan?Math.hypot(pan.right,pan.forward,pan.up):0;}).toBeGreaterThan(.3);
 await page.mouse.move(cx,cy);await page.mouse.wheel(0,600);
 // Let the orbit camera's inertia settle after the drags.
 await page.waitForTimeout(1500);
 const turned=await keepDriving(page,resumes);
 await page.screenshot({path:info.outputPath('02-watch-orbited-panned.jpg'),type:'jpeg',quality:85});
 // The angle and pan stay relative to the car while it keeps driving.
 await page.waitForTimeout(1500);
 const later=await keepDriving(page,resumes);
 expect(later.progressM).toBeGreaterThan(turned.progressM);
 expect(Math.abs(later.watchView!.relativeAlpha-turned.watchView!.relativeAlpha)).toBeLessThan(.05);

 // The camera key moves into the driver's seat, and pressed again back outside, behind the car; the autopilot keeps driving.
 await keepDriving(page,resumes);await page.keyboard.press(DEFAULT_BINDINGS.camera);
 await expect.poll(async()=>(await telemetry(page)).cameraMode).toBe('cockpit');
 expect(await telemetry(page)).toMatchObject({autopilot:true,watchView:null});
 // The drive stands still while the seat view is prepared, and the camera key does nothing until it goes on.
 await expect.poll(async()=>(await keepDriving(page,resumes)).paused).toBe(false);
 await page.keyboard.press(DEFAULT_BINDINGS.camera);
 await expect.poll(async()=>Math.abs((await telemetry(page)).watchView?.relativeAlpha??1)).toBeLessThan(.01);
 expect((await telemetry(page)).watchView!.pan).toEqual({right:0,forward:0,up:0});
 expect((await telemetry(page)).cameraMode).toBe('watch');
 await info.attach('watch-mode-telemetry',{body:JSON.stringify({resumedAfterStallGuard:resumes.count,before,turned,later,after:await telemetry(page)},null,2),contentType:'application/json'});

 // The HUD button takes back control, with the chase camera and the limiter as they were.
 await keepDriving(page,resumes);await page.locator('#autopilot-button').click();
 await expect.poll(async()=>(await telemetry(page)).autopilot).toBe(false);
 expect(await telemetry(page)).toMatchObject({cameraMode:'chase',watchView:null,limiterEnabled:before.limiterEnabled});
 await expect(page.locator('#watch-banner')).toBeHidden();
 await expect(page.locator('#autopilot-button')).toHaveAttribute('aria-pressed','false');
 expect((await telemetry(page)).progressM).toBeGreaterThan(before.progressM+20);
 expect(errors).toEqual([]);
});

test('the mouse looks around while the player drives, and turns the view in photo mode and replay',async({page})=>{
 test.setTimeout(240_000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const resumes={count:0};
 await ready(page,'Minimum');
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('#start-mode').selectOption('free-drive');await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(async()=>{const state=await keepDriving(page,resumes);return state.mode==='driving'&&!state.paused;}).toBe(true);
 const box=(await page.locator('#world').boundingBox())!,cx=box.x+box.width/2,cy=box.y+box.height*.3;
 const press=async()=>{await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+200,cy+30,{steps:8});};
 const yaw=async()=>Math.abs((await telemetry(page)).mouseLook.yaw);
 // At a standstill the view stays where the mouse left it; from outside and from the driver's seat.
 for(const view of ['chase','cockpit'] as const){
  if(view==='cockpit'){
   await keepDriving(page,resumes);await page.keyboard.press(DEFAULT_BINDINGS.camera);
   await expect.poll(async()=>{const state=await keepDriving(page,resumes);return !state.paused&&state.cameraMode;}).toBe('cockpit');
  }
  expect(await yaw()).toBe(0);const ahead=(await telemetry(page)).viewHeading;
  await expect.poll(async()=>{await keepDriving(page,resumes);await press();await page.mouse.up();return yaw();}).toBeGreaterThan(.5);
  await expect.poll(async()=>Math.abs(Math.sin((await telemetry(page)).viewHeading-ahead))).toBeGreaterThan(.3);
  // Driving on brings the road back.
  await expect.poll(async()=>{await keepDriving(page,resumes);await page.keyboard.down(DEFAULT_BINDINGS.throttle);return yaw();},{timeout:45_000}).toBe(0);
  await page.keyboard.up(DEFAULT_BINDINGS.throttle);
  await expect.poll(async()=>{await keepDriving(page,resumes);await page.keyboard.down(DEFAULT_BINDINGS.brakeOnly);return Math.abs((await telemetry(page)).speedMps);},{timeout:45_000}).toBeLessThan(.5);
  await page.keyboard.up(DEFAULT_BINDINGS.brakeOnly);
 }
 // A pause in the middle of a drag lets go of the mouse.
 await keepDriving(page,resumes);await press();
 await expect.poll(async()=>{if(!(await telemetry(page)).paused)await page.keyboard.press(DEFAULT_BINDINGS.pause);return (await telemetry(page)).paused;}).toBe(true);expect(await yaw()).toBe(0);await page.mouse.up();
 const turns=async()=>{const before=(await telemetry(page)).viewHeading;await expect.poll(async()=>{await press();await page.mouse.up();return Math.abs(Math.sin((await telemetry(page)).viewHeading-before));}).toBeGreaterThan(.2);};
 await page.getByRole('button',{name:'Photo mode',exact:true}).click();await expect.poll(async()=>(await telemetry(page)).cameraMode).toBe('photo');await turns();
 await page.getByRole('button',{name:'Return to drive',exact:true}).click();await page.getByRole('button',{name:'Replay your drive',exact:true}).click();await expect.poll(async()=>(await telemetry(page)).cameraMode).toBe('replay');await turns();
 expect(errors).toEqual([]);
});

test('D03/G08 autopilot switched on during a Freeplay countdown with rivals waits on its grid slot for GO, then drives',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const resumes={count:0};
 await ready(page,'Minimum');
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('#start-mode').selectOption('free-drive');await page.locator('#start-rivals').selectOption('on');await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(async()=>{const state=await keepDriving(page,resumes);return state.mode==='driving'&&!state.paused;}).toBe(true);
 const slot=await telemetry(page);
 expect(await page.evaluate(()=>window.__tcr.snapshot().campaign.rivals.length)).toBe(15);
 await expect(page.locator('#hud-place')).toBeHidden();
 expect(slot.raceStart.started).toBe(false);
 await expect.poll(async()=>{if(!(await keepDriving(page,resumes)).autopilot)await page.keyboard.press(DEFAULT_BINDINGS.autopilot);return (await telemetry(page)).autopilot;}).toBe(true);
 // Until GO the autopilot's pedals are held like the player's: the car stays on its slot.
 let held=0;const deadline=Date.now()+30_000;
 for(;;){
  const state=await keepDriving(page,resumes);
  if(state.raceStart.started)break;
  expect(Date.now()).toBeLessThan(deadline);
  expect(state.autopilot).toBe(true);
  expect(Math.hypot(state.x-slot.x,state.z-slot.z)).toBeLessThan(.1);held++;
  await page.waitForTimeout(100);
 }
 expect(held).toBeGreaterThan(3);
 await expect.poll(async()=>(await keepDriving(page,resumes)).speedMps,{timeout:30_000}).toBeGreaterThan(5);
 expect(await telemetry(page)).toMatchObject({autopilot:true,cameraMode:'watch'});
 expect(errors).toEqual([]);
});

test('D03/G08 Race rejects autopilot during countdown and holds throttle until GO',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const resumes={count:0};
 await ready(page,'Minimum');
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('#start-mode').selectOption('campaign');await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(async()=>{const state=await keepDriving(page,resumes);return state.mode==='driving'&&!state.paused;}).toBe(true);
 const slot=await telemetry(page);
 expect(slot.raceStart.started).toBe(false);
 await page.keyboard.press(DEFAULT_BINDINGS.autopilot);
 await expect(page.getByText('The autopilot is for Freeplay. In a race you drive yourself.',{exact:true})).toBeVisible();
 await page.keyboard.down('ArrowUp');
 let held=0;const deadline=Date.now()+30_000;
 for(;;){
  const state=await keepDriving(page,resumes);
  if(state.raceStart.started)break;
  expect(Date.now()).toBeLessThan(deadline);
  expect(state.autopilot).toBe(false);
  expect(Math.hypot(state.x-slot.x,state.z-slot.z)).toBeLessThan(.1);held++;
  await page.waitForTimeout(100);
 }
 expect(held).toBeGreaterThan(3);
 await expect.poll(async()=>(await keepDriving(page,resumes)).speedMps,{timeout:30_000}).toBeGreaterThan(5);
 await page.keyboard.up('ArrowUp');
 expect(await telemetry(page)).toMatchObject({autopilot:false,cameraMode:'chase'});
 expect(errors).toEqual([]);
});
