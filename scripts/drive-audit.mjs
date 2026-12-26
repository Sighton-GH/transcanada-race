/* global window,document,performance,localStorage */
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve,sep,extname} from 'node:path';

// Run against the compiled game from the local filesystem. The only hook is
// installed on the intercepted diagnostic page. Nothing is shipped to players.
const root=resolve(process.env.GAME_ROOT??'.'),dist=join(root,'dist');
const out=resolve(process.argv[2]??'test-results/drive-audit');
mkdirSync(out,{recursive:true});
const tools=await build({write:false,bundle:true,format:'iife',globalName:'auditTools',stdin:{
 resolveDir:root,contents:`
 export {createVehicleState,getVehicleDefinition,VEHICLES} from './src/vehicles';
 export {createCampaign} from './src/race/campaign';
 export {ROAD_SURFACE_RISE_M} from './src/world/road-surface';
 export {roadScenes,newScenePlan} from './src/world/road-scenes';
 export {localVerticalAt} from './src/world/race-vertical';`}});
const browser=await chromium.launch({executablePath:process.env.TCR_CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try{
 const page=await browser.newPage({viewport:{width:640,height:360},serviceWorkers:'block'});
 page.on('pageerror',e=>console.error(e.message.slice(0,300)));
 page.on('console',msg=>{if(msg.type()==='error'||msg.text().startsWith('audit:'))console.log(msg.text().slice(0,250));});
 const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2'};
 await page.route('**/*',async route=>{
  const uri=new URL(route.request().url());
  if(uri.hostname!=='localhost')return route.abort();
  const path=resolve(dist,'.'+(uri.pathname==='/'?'/index.html':decodeURIComponent(uri.pathname)));
  if(!path.startsWith(dist+sep))return route.abort();
  let body;
  try{body=readFileSync(path);}catch{return route.fulfill({status:404,body:''});}
  if(/index-.*\.js$/.test(path))body=body.toString().replace('Object.defineProperty(window,"__tcr"','Object.defineProperty((window.auditGame=this,window),"__tcr"');
  return route.fulfill({body,contentType:mime[extname(path)]??'application/octet-stream'});
 });
 await page.addInitScript(()=>localStorage.setItem('transcanada-race:settings:v1',JSON.stringify({version:1,quality:'Minimum',api:'webgl2',targetFps:30,reducedMotion:true,muted:true})));
 await page.goto('http://localhost/?diagnostics',{timeout:150000});
 await page.waitForFunction(()=>window.auditGame||document.querySelector('[role=alertdialog]')?.textContent,null,{timeout:180000});
 await page.addScriptTag({content:tools.outputFiles[0].text});
 await page.evaluate(()=>{
  const g=window.auditGame,r=g.renderer,t=window.auditTools;
  g.running=false;g.stopSimulation();r.presenter=null;
  const player=t.createVehicleState('atlas-v16');
  const campaign=t.createCampaign({carId:'atlas-v16',vehicleIds:t.VEHICLES.map(d=>d.id),mode:'campaign',seed:0xaca2026,season:'summer',startUtcMs:Date.UTC(2026,6,15,18),initialWeather:'clear'});
  const q=(a,b)=>({x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z});
  function place(v,at,lane,speed,reverse=false){
   const p=g.route.sample(at),a=p.heading,def=t.getVehicleDefinition(v.definitionId);
   v.position={x:p.x+Math.cos(a)*lane,y:p.y+t.ROAD_SURFACE_RISE_M+def.cogHeightM,z:p.z-Math.sin(a)*lane};
   const vertical=t.localVerticalAt(g.route.frame,v.position);
   v.heading=a+(reverse?Math.PI:0);v.speedMps=speed;
   const pitch=Math.atan(p.grade)*(reverse?-1:1);
   v.rotation=q(q(vertical.rotation,{x:0,y:Math.sin(v.heading/2),z:0,w:Math.cos(v.heading/2)}),{x:Math.sin(-pitch/2),y:0,z:0,w:Math.cos(pitch/2)});
   for(const w of Object.values(v.wheels))w.angleRad=at/def.wheelRadiusM;
   return vertical;
  }
  const field=new Map(campaign.rivals.map(a=>[a.id,a.vehicle])),ground=new Map();
  campaign.traffic.density=1;
  for(let i=0;i<campaign.traffic.maxAgents;i++){
   const id='traffic-'+i,kind=['sedan','estate','van','sedan','truck'][i%5];
   ground.set(id,{id,vehicle:t.createVehicleState('traffic-'+kind),lightPhaseS:0,emergencyLights:false});
  }
  r.setPhysicalStates(field);r.setWorldActors({ground,helicopter:null});
  r.setCamera('chase');r.setCar(t.getVehicleDefinition('atlas-v16'));
  window.drive={g,r,t,player,campaign,place,field,ground};
  console.log('audit: ready '+g.route.length+' '+campaign.rivals.length+' '+ground.size);
 });
 if(process.env.WORLD){const {auditRoute}=await import("./route-audit.mjs");await auditRoute(page,out);}else
 for(const preset of (process.env.PRESETS??'Minimum,Medium,Extreme').split(',')){
  const data=await page.evaluate(async quality=>{
   const {r,player,campaign,place,ground}=window.drive;
   if(r.settings.quality!==quality)r.setQuality({...r.settings,quality},false);
   const gl=r.canvas.getContext('webgl2'),pixel=new Uint8Array(4);
   function frame(i){
    const start=performance.now(),time=i/30,at=120+time*100/3.6;
    campaign.elapsedS=time;campaign.progressM=at;
    r.setVertical(place(player,at,1.8,100/3.6).rotation);
    campaign.rivals.forEach((a,k)=>{a.progressM=at+9*(1+Math.floor(k/2));place(a.vehicle,a.progressM,k%2?1.8:5.4,100/3.6);});
    let k=0;
    for(const actor of ground.values()){
     const reverse=k%4<2,distance=(reverse?28:104)+19*Math.floor(k/4);
     place(actor.vehicle,120+distance+(reverse?-1:1)*time*23,(reverse?-1:1)*(1.8+3.6*(k%2)),23,reverse);k++;
    }
    r.update(player,campaign,1/30);r.applyVisualUpdates();r.drawFrame();
    const submitted=performance.now();
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    const finished=performance.now(),d=r.diagnostics();
    return {ms:finished-start,submitMs:submitted-start,calls:d.drawCalls,triangles:d.activeIndices/3,actors:d.npcs,width:d.width,height:d.height};
   }
   frame(0);await r.scene.whenReadyAsync(true);
   for(let i=0;i<4;i++)frame(i);
   const samples=[];
   for(let i=4;i<16;i++)samples.push(frame(i));
   if(samples.some(f=>f.actors!==79||!f.calls||!f.triangles))throw new Error(JSON.stringify(samples[0]));
   return {quality,samples,image:r.canvas.toDataURL()};
  },preset);
  writeFileSync(join(out,preset+'.png'),Buffer.from(data.image.split(',')[1],'base64'));delete data.image;
  writeFileSync(join(out,preset+'.json'),JSON.stringify(data,null,2));console.log(preset,data.samples[0]);
 }
}finally{await browser.close();}
