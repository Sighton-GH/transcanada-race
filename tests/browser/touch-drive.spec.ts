import {expect,test} from '@playwright/test';
import {attachStartupOnFailure,ready,waitForRaceStart} from './drive-fixture';
test.use({viewport:{width:667,height:375},hasTouch:true,isMobile:true});
test.afterEach(async({page},info)=>{await attachStartupOnFailure(page,info);});

test('G08 touch: two fingers drive and steer, then lift, pause and resume without a keyboard',async({page,browserName})=>{
 test.skip(browserName!=='chromium','Multi-touch is sent through the Chromium protocol.');
 test.setTimeout(170_000);
 await ready(page,'Minimum');
 await page.getByRole('button',{name:/Start driving/}).tap();
 await page.locator('#start-mode').selectOption('free-drive');
 await page.getByRole('button',{name:/Begin the drive/}).tap();
 await expect.poll(()=>page.evaluate(()=>{const t=window.__tcr.driveTelemetry();return t.mode==='driving'&&!t.paused;}),{timeout:60_000}).toBe(true);
 await waitForRaceStart(page);
 await expect(page.locator('.driving-shortcuts')).toBeHidden();
 for(const target of await page.locator('.touch-controls :is([data-hold],[data-touch]):visible').all()){
  const box=(await target.boundingBox())!;expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(667);expect(box.y+box.height).toBeLessThanOrEqual(375);
 }
 const cdp=await page.context().newCDPSession(page),centre=async(sel:string)=>{const b=(await page.locator(sel).boundingBox())!;return {x:b.x+b.width/2,y:b.y+b.height/2};};
 const touch=(type:'touchStart'|'touchMove'|'touchEnd',touchPoints:{x:number;y:number;id:number}[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
 const drive=()=>page.evaluate(()=>window.__tcr.driveTelemetry());
 const gas={...await centre('.touch-gas'),id:1},pad={...await centre('.touch-steer'),id:2};
 const before=await drive();
 await touch('touchStart',[gas]);await touch('touchStart',[gas,pad]);
 await expect.poll(async()=>(await drive()).speedMps).toBeGreaterThan(5);
 await touch('touchMove',[gas,{...pad,x:pad.x+45}]);
 await expect.poll(async()=>(await drive()).steeringAngleRad).toBeGreaterThan(.01);
 await expect.poll(async()=>(await drive()).heading-before.heading).toBeGreaterThan(.02);
 const turning=await drive();expect(turning.speedMps).toBeGreaterThan(5);
 await touch('touchMove',[gas,{...pad,x:pad.x-45}]);
 await expect.poll(async()=>(await drive()).steeringAngleRad).toBeLessThan(-.01);
 await touch('touchEnd',[]);
 await expect(page.locator('.touch-controls .held')).toHaveCount(0);
 await page.locator('[data-touch="pause"]').tap();
 await expect(page.getByRole('dialog')).toBeVisible();expect((await drive()).paused).toBe(true);
 await page.getByRole('button',{name:/Continue driving/}).tap();
 await expect.poll(async()=>{const s=await drive();return s.mode==='driving'&&!s.paused;}).toBe(true);
});
