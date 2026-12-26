// Drives the built game in a browser: node check.mjs <play|snow|diag> <port> <folder for pictures> [folder with old saves]. See run.sh.
/* eslint-disable no-undef */
import {mkdirSync} from 'node:fs';
import {chromium} from '@playwright/test';
const [,,mode,port,out,...rest]=process.argv;mkdirSync(out,{recursive:true});
const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx=await b.newContext({viewport:{width:1280,height:720},acceptDownloads:true,permissions:['clipboard-read','clipboard-write']});const page=await ctx.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push('console '+m.text().slice(0,200));});
const quality=process.env.Q??'Minimum';
await page.addInitScript(q=>{if(!localStorage.getItem('transcanada-race:settings:v1'))localStorage.setItem('transcanada-race:settings:v1',JSON.stringify({version:1,quality:q,api:'webgl2',muted:true}));},quality);
await page.goto(`http://127.0.0.1:${port}/?diagnostics`);
const t=()=>page.evaluate(()=>window.__tcr.driveTelemetry());const say=(...a)=>console.log(((performance.now())/1000).toFixed(0)+'s',...a);
const until=async(f,ms=120000)=>{const s=Date.now();for(;;){try{if(await f())return true;}catch{/* not ready yet */}if(Date.now()-s>ms)throw new Error('waited too long: '+f);await page.waitForTimeout(200);}};
const goOn=async()=>{const s=await t();if(s.mode==='paused'){const why=await page.locator('.pause-reason').textContent().catch(()=>'');say('paused:',why);await page.getByRole('button',{name:/Continue driving/}).click();}};
const driving=async()=>until(async()=>{const s=await t();return s.mode==='driving'&&!s.paused;});
const shot=async n=>{await page.screenshot({path:`${out}/${n}.png`});say('shot',n);};
await until(()=>page.evaluate(()=>!!window.__tcr&&window.__tcr.diagnostics().readyToDrive!==undefined&&!document.querySelector('#start-button').disabled));say('ready');
export {page,b,t,say,until,goOn,driving,shot,errors,out,rest,mode};
await (await import(`./${mode}.mjs`)).default({page,b,t,say,until,goOn,driving,shot,errors,out,rest});
say('errors',JSON.stringify(errors));await b.close();
