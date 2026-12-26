// Linux test on an otherwise empty Chromium instance. Use a local production preview.
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';

const quality=process.argv[2]??'Extreme';
const seconds=Number(process.argv[3]??3600);
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
try{
  const session=await browser.newBrowserCDPSession();
  const page=await browser.newPage({viewport:{width:2560,height:1440}});
  await page.addInitScript(quality=>globalThis.localStorage.setItem('transcanada-race:settings:v1',JSON.stringify({version:1,quality,targetFps:144})),quality);
  await page.goto('http://127.0.0.1:4173/?diagnostics');
  await page.waitForFunction(()=>globalThis.__tcr,undefined,{timeout:180000});
  await page.getByRole('button',{name:/Start driving/}).click();
  await page.locator('#start-mode').selectOption('free-drive');
  await page.getByRole('button',{name:/Begin the drive/}).click();
  await page.waitForFunction(()=>globalThis.__tcr.diagnostics().readyToDrive,undefined,{timeout:180000});
  await page.keyboard.press('o');
  await page.waitForFunction(()=>globalThis.__tcr.driveTelemetry().autopilot);
  const started=performance.now(),samples=[];
  for(let i=0;i<=seconds;i+=60){
    await wait(Math.max(0,started+i*1000-performance.now()));
    const car=await page.evaluate(()=>globalThis.__tcr.driveTelemetry());
    if(car.paused||!car.autopilot)throw Error('Drive stopped before the soak finished');
    const {processInfo}=await session.send('SystemInfo.getProcessInfo');
    const byType={};
    for(const {type,id} of processInfo){
      const data=await readFile('/proc/'+id+'/smaps_rollup','utf8');
      const kb=Number(data.match(/^Pss:\s+(\d+)/m)?.[1]);
      if(!Number.isFinite(kb))throw Error('No proportional memory data');
      byType[type]=(byType[type]??0)+kb*1024;
    }
    const bytes=Object.entries(byType).reduce((n,[type,b])=>n+(/gpu/i.test(type)?0:b),0);
    samples.push(bytes);
    console.log(JSON.stringify({quality,seconds:(performance.now()-started)/1000,metres:car.progressM,bytes,byType}));
    // Compare consecutive five-minute lows after ten minutes of warmup.
    if(samples.length>=25){
      const lows=[-15,-10,-5].map(k=>Math.min(...samples.slice(k,k+5||undefined)));
      if(lows[1]>lows[0]&&lows[2]>lows[1]&&lows[2]-lows[0]>32e6)throw Error('Sustained process memory growth over 32 MB');
    }
  }
  if(seconds>=3600&&samples.at(-1)>samples[10]+32e6)throw Error('Hour-end footprint grew by over 32 MB since minute ten');
}finally{await browser.close();}
