/** Low-cost, real Chromium layout audit of the production HUD without starting the 3D drive.
 * npm run audit:hud-layout -- [output-directory]
 * TCR_CHROMIUM_PATH optionally selects an existing executable. This does not certify gameplay or GPU speed.
 */
/* global window,document,requestAnimationFrame,getComputedStyle,innerWidth,innerHeight */
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=resolve(process.argv[2]??'test-results/hud-layout-static');mkdirSync(out,{recursive:true});
const bundled=await build({stdin:{contents:`import {GameUI} from './src/ui/interface';import {TouchControls} from './src/app/touch-controls';import {defaultSettings} from './src/app/settings';window.setupHud=(touch)=>{const ui=new GameUI(()=>{});ui.setMode('driving');document.querySelector('#loading').hidden=true;new TouchControls(document.querySelector('#hud'),{command(){},settings:defaultSettings},touch);};`,resolveDir:root,loader:'ts'},bundle:true,write:false,platform:'browser',format:'iife',define:{'import.meta.env.DEV':'false','import.meta.env.PROD':'true','import.meta.env.MODE':'"production"'}});
const css=['tokens.css','style.css','touch.css'].map(n=>readFileSync(root+'/src/ui/'+n,'utf8')).join('\n').replace("@import url('./tokens.css');",'').replace(/url\("\/art\/fonts\/([^"]+)"\)/g,(_,n)=>'url("data:font/woff2;base64,'+readFileSync(root+'/public/art/fonts/'+n).toString('base64')+'")');
const browser=await chromium.launch({...(process.env.TCR_CHROMIUM_PATH?{executablePath:process.env.TCR_CHROMIUM_PATH}:{}),headless:true,args:['--disable-gpu','--disable-dev-shm-usage']});
const panels=['.place-card','.race-position','#pursuit-status','#heat-status','#slow-status','#hold-status','#service-status','#toast','#sound-caption','#story','.map-card','.telemetry','.hud-help','.touch-steer','.touch-pedals','.touch-top'];
const rows=[];
try{
 for(const longGauge of [false,true])for(const touch of [true,false]){
  const page=await browser.newPage({viewport:{width:360,height:780},hasTouch:touch,isMobile:touch});await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body><div id="app"></div></body></html>');
  await page.addScriptTag({content:bundled.outputFiles[0].text});await page.evaluate(touch=>window.setupHud(touch),touch);await page.evaluate(()=>document.fonts.ready);
  const sizes=touch?[[320,700,1.3],[320,700,1.4],[360,640,1.3],[360,780,1.4],[390,700,1.4],[568,320,1.3],[640,360,1.4],[844,390,1],[844,390,1.3]]:[[320,700,1.3],[360,780,1.3],[568,320,1.3],[844,390,1.3],[500,900,1.4],[1440,900,1]];
  for(const [width,height,scale] of sizes){
   await page.setViewportSize({width,height});
   const result=await page.evaluate(async ({panels,scale,longGauge})=>{
    document.documentElement.style.setProperty('--text-scale',String(scale));
    const show=(sel,text)=>{const el=document.querySelector(sel);el.hidden=false;if(text!==undefined)el.textContent=text;return el;};
    show('#story');show('#story-speaker','NICOLE');show('#story-text','The Trans-Canada Highway winds through the mountains. Watch for the next junction and keep an eye on the weather.');
    show('#sound-caption');show('#sound-caption-text','Siren to the left');
    show('#pursuit-status','WANTED ★★★ · 3 UNITS');show('#heat-status','ENGINE HOT · 128°C');show('#slow-status','SLOWED BY FLAT TYRES AND DAMAGE · FREE REPAIR AT A FUEL STOP');show('#hold-status','CORNER ASSIST · SLOWING FOR THE BEND');
    show('#toast','Refuelling truck called. Hold a steady speed: it pulls up beside you.');
    show('.place-card h2','Mount Revelstoke National Park');show('#hud-clock','23:59');show('#hud-weather','HEAVY RAIN');show('#objective-copy','Continue toward the next checkpoint');show('#hud-speed','328');show('#hud-car','ATLAS V16');show('#energy-label',longGauge?'CHARGE':'FUEL');show('#nitro-label',longGauge?'BOOST · GRIP LIMIT':'NITRO');show('#wear-label',longGauge?'SPRINGS':'PARTS');show('#wear-value',longGauge?'82%':'100%');document.querySelector('#nitro-gauge').classList.toggle('nitro-grip',longGauge);
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const stacks=[...document.querySelectorAll('.hud-top,.hud-left,.hud-right')].filter(el=>['auto','scroll'].includes(getComputedStyle(el).overflowY)),overflow=Math.max(0,...stacks.map(el=>el.scrollHeight-el.clientHeight)),problems=[],checks=[],shown=new Set();
    for(const scroll of [0,overflow*.5,overflow]){
     for(const stack of stacks)stack.scrollTop=overflow?scroll/overflow*(stack.scrollHeight-stack.clientHeight):0;
     const rects=panels.flatMap(selector=>{const el=document.querySelector(selector);if(!el?.checkVisibility())return[];const r=el.getBoundingClientRect();let l=r.left,t=r.top,b=r.bottom,right=r.right;
      for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){const style=getComputedStyle(p),q=p.getBoundingClientRect();if(['auto','scroll','hidden','clip'].includes(style.overflowX)){l=Math.max(l,q.left+p.clientLeft);right=Math.min(right,q.left+p.clientLeft+p.clientWidth);}if(['auto','scroll','hidden','clip'].includes(style.overflowY)){t=Math.max(t,q.top+p.clientTop);b=Math.min(b,q.top+p.clientTop+p.clientHeight);}}
      if(right-l>1&&b-t>1){shown.add(selector);return[{selector,l,t,r:right,b}];}return[];
     });
     for(const [i,a] of rects.entries()){if(a.l<-1||a.t<-1||a.r>innerWidth+1||a.b>innerHeight+1)problems.push(a.selector+' outside');for(const b of rects.slice(i+1))if(Math.min(a.r,b.r)-Math.max(a.l,b.l)>1&&Math.min(a.b,b.b)-Math.max(a.t,b.t)>1)problems.push(a.selector+' overlaps '+b.selector);}
     checks.push({scroll,rects});
    }
    for(const stack of stacks)stack.scrollTop=stack.scrollHeight-stack.clientHeight;
    const bottom=Math.max(0,...stacks.map(el=>el.scrollTop));for(const stack of stacks)stack.scrollTop=0;
    const textRect=el=>{const range=document.createRange();range.selectNodeContents(el);return range.getBoundingClientRect();};
    const gaugeIssues=[];
    for(const label of document.querySelectorAll('.resources label')){
     if(!label.checkVisibility())continue;const name=label.querySelector(':scope > span'),value=label.querySelector(':scope > b');if(!name||!value)continue;
     const a=textRect(name),b=value.checkVisibility()?textRect(value):null,p=label.getBoundingClientRect();
     if(b&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>0.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0.5)gaugeIssues.push(label.id+' text collision');
     if(a.right>p.right+.5||a.left<p.left-.5||(b&&(b.right>p.right+.5||b.left<p.left-.5)))gaugeIssues.push(label.id+' text beyond cell');
    }
    return {viewport:[innerWidth,innerHeight],checks,problems:[...new Set(problems)],shown:[...shown],overflow,bottom,gaugeIssues};
   },{panels,scale,longGauge});const label=`${touch?'touch':'keyboard'}-${width}x${height}-${scale}-${longGauge?'long':'normal'}`;
   const required=['.place-card','.race-position','#slow-status','#heat-status','#toast','#sound-caption','#story','.map-card','.telemetry'];
   const missing=required.filter(p=>!result.shown.includes(p));rows.push({label,...result,missing});
   if(result.problems.length||result.gaugeIssues.length||missing.length||result.overflow>0)await page.screenshot({path:out+'/'+label+'.png'});console.log(label,JSON.stringify(result.problems),JSON.stringify(result.gaugeIssues),JSON.stringify(missing));
  }
  await page.close();
 }
}finally{await browser.close();writeFileSync(out+'/receipt.json',JSON.stringify(rows,null,2));}

if(rows.some(r=>r.problems.length||r.gaugeIssues.length||r.missing.length||(r.overflow>1&&r.bottom<r.overflow-1))){console.error('HUD overlap, clipped text, or unreachable panel. See receipt and screenshots.');process.exitCode=1;}else console.log('Passed '+rows.length+' actual browser layouts.');
