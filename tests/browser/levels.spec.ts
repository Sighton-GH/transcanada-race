import {expect,test} from '@playwright/test';
import {ready} from './drive-fixture';
// G21/G31: the higher graphics levels start and draw in a real browser. Opt-in (TCR_LEVELS=Medium,High,...): drawn by the processor each
// takes minutes, so .github/workflows/weekly.yml runs them, not every push. It proves that their shaders compile and that a drive
// goes on; it says nothing about how fast a graphics card draws them.
const levels=(process.env.TCR_LEVELS??'').split(',').filter(Boolean);
test.use({viewport:{width:640,height:360}});
for(const level of levels)test(`${level} starts, draws and drives without an error`,async({page},info)=>{
 test.setTimeout(1_500_000);
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'||/shader|GL_INVALID|context lost/i.test(m.text())&&m.type()==='warning')errors.push(m.text().slice(0,400));});
 await ready(page,level);
 await page.getByRole('button',{name:/Start driving/}).click();await page.locator('#start-mode').selectOption('free-drive');await page.getByRole('button',{name:/Begin the drive/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__tcr.driveTelemetry().mode),{timeout:300_000}).toBe('driving');
 const from=await page.evaluate(()=>window.__tcr.driveTelemetry());await page.keyboard.down('KeyW');
 // A frame here can take seconds, and after two the game pauses by itself: it is told to go on.
 await expect.poll(async()=>{const now=await page.evaluate(()=>window.__tcr.driveTelemetry());if(now.mode==='paused')await page.getByRole('button',{name:/Continue driving/}).click();return now.progressM-from.progressM;},{timeout:900_000,intervals:[1000]}).toBeGreaterThan(12);
 await page.keyboard.up('KeyW');const picture=await page.screenshot({path:info.outputPath(`level-${level}.jpg`),type:'jpeg',quality:80});
 // Not one flat colour: such a picture packs to next to nothing.
 expect(picture.byteLength).toBeGreaterThan(12_000);expect(errors).toEqual([]);
});
