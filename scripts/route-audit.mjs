/* global window,document */
import {writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';

const stops=[.12,2.45,8,14.3,18.65,20.5,23,45.2,58.5,90,92.4,108.42,115.1,134.2,169.5,171.27,172.1,194.6,195.84,196,200,206.2,214,218.1,223.1,235.37,245.2,278.7,314.91,363.59,364.13,389.31,399.6,402,443.48,445.33,448.38,473.65,501.37,521.27,556.35,583.8,641.22,655.08,655.6,656.57,657.66,701.82,702.7,703.4,723.67,730.19,777.6,804.56,805.14,806.29,812.95,858.54,873.83,884.26,909.74,933.8,943.3];
export async function auditRoute(page,out){
 const scenes=await page.evaluate(()=>{
  const {g,r,t,player,campaign,field,ground}=window.drive;
  field.clear();ground.clear();campaign.rivals=[];g.campaign=campaign;g.vehicle=player;
  campaign.roadScenes=t.newScenePlan(campaign.seed);g.syncRoadScenes();
  r.setPhysicalStates(field);r.setWorldActors({ground,helicopter:null});
  const plan=t.roadScenes(g.route,campaign.roadScenes);
  return ['construction','accident'].map(kind=>{
   const scene=plan.find(s=>s.kind===kind);
   return {kind,km:(scene.closedFromM-12)/1000};
  });
 });
 console.log(scenes);
 const places=process.env.KM?process.env.KM.split(',').map(Number):[...scenes.map(s=>s.km),...stops];
 for(const km of places){
  const file=join(out,km.toFixed(3)+'.png');if(existsSync(file))continue;
  console.log('km',km);
  const png=await page.evaluate(async km=>{
   const {g,r,player,campaign,place}=window.drive;
   const at=km*1000;
   campaign.progressM=at;place(player,at,1.8,0);
   await g.layHandoffRoad(at);
   const sheet=document.createElement('canvas'),ctx=sheet.getContext('2d');
   const w=r.canvas.width,h=r.canvas.height;sheet.width=w*3;sheet.height=h*5;
   let n=0;
   function frame(view,speed=0,i=0){
    const s=at+speed/3.6*i/30;
    campaign.progressM=s;campaign.elapsedS+=1/30;
    r.setVertical(place(player,s,1.8,speed/3.6).rotation);
    const mode=view==='seat'?'cockpit':'chase';
    if(r.cameraMode!==mode)r.setCamera(mode);
    if(i===0){r.chase.reset();r.camera.position.y+=200;}
    r.update(player,campaign,1/30);r.applyVisualUpdates();
    const a=player.heading,p=r.player.root.position;
    const offset=(x,y,z)=>p.clone().addInPlaceFromFloats(x*Math.cos(a)+z*Math.sin(a),y,z*Math.cos(a)-x*Math.sin(a));
    const special={low:[4.8,-.1,-4],top:[.2,15,-1],back:[0,1.8,7],below:[-4,-7,-2]}[view];
    if(special){r.camera.position.copyFrom(offset(...special));r.camera.setTarget(p);}
    r.drawFrame();
    ctx.drawImage(r.canvas,n%3*w,Math.floor(n/3)*h);n++;
   }
   frame('chase');await r.scene.whenReadyAsync();n=0;
   for(const v of ['chase','seat','low','top','back','below'])frame(v);
   for(const speed of [100,250,400])for(let i=0;i<3;i++)frame('chase',speed,i);
   return sheet.toDataURL();
  },km);
  writeFileSync(file,Buffer.from(png.split(',')[1],'base64'));
 }
}
