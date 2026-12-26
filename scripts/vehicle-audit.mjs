/* global window */
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

/** Render the actual vehicle builders without world occlusion or menu motion. */
export async function inspectVehicle(out,id,width,height,level,views,model=0){
 mkdirSync(out,{recursive:true});
 const bundle=await build({bundle:true,write:false,stdin:{resolveDir:process.cwd(),contents:`
 import {Engine,Scene,FreeCamera,Vector3,HemisphericLight,DirectionalLight,Color3,Color4} from '@babylonjs/core';
 import {getVehicleDefinition,VEHICLES} from './src/vehicles';
 import {createCarVisual} from './src/render/car';
 import {createRoadVehicleVisual} from './src/render/road-vehicles';
 const canvas=document.querySelector('canvas'),engine=new Engine(canvas,true,{preserveDrawingBuffer:true});
 const scene=new Scene(engine),cam=new FreeCamera('audit',Vector3.Zero(),scene);
 cam.minZ=.015;cam.fov=.52;scene.clearColor=new Color4(.64,.75,.86,1);
 const sky=new HemisphericLight('sky',Vector3.Up(),scene);sky.intensity=1.5;sky.groundColor=new Color3(.42,.44,.46);
 new DirectionalLight('key',new Vector3(.4,-1,-.6),scene).intensity=2;
 window.prepare=async (id,level,model)=>{
 const def=getVehicleDefinition(id),rig=VEHICLES.some(v=>v.id===id)?createCarVisual(scene,def,true,level):createRoadVehicleVisual(scene,def,model,level);
 rig.root.position.y=def.cogHeightM;
 if(id==='atlas-v16')rig.paint.albedoColor=Color3.FromHexString('#1266da');
 window.shot=(view)=>{
 const a=Number(view)*Math.PI/6,r=def.lengthM*1.32;
 let target=new Vector3(0,.65,0),pos=new Vector3(-r*Math.cos(a),1.18,r*Math.sin(a));
 if(view==='driver'){target=new Vector3(-.34,1,-.08);pos=new Vector3(-1.85,1.12,.35);}
 if(view==='wheel'){target=new Vector3(-def.widthM*.45,def.wheelRadiusM,def.wheelbaseM*(1-def.frontWeightFraction));pos=target.add(new Vector3(-2.1,0,.28));}
 if(view==='door'){target=new Vector3(-.75,.63,-.35);pos=target.add(new Vector3(-3,.15,0));}
 if(view==='low')pos=new Vector3(-r,.22,-1);
 if(view==='top')pos=new Vector3(-.25,r,0);
 if(view==='under')pos=new Vector3(-.25,-r,0);
 cam.position.copyFrom(pos);cam.setTarget(target);scene.render();return canvas.toDataURL();
 };
 window.shot('0');await scene.whenReadyAsync(true);return rig.meshes.reduce((n,m)=>n+m.getTotalIndices()/3,0);
 };`},minify:true});
 const browser=await chromium.launch({executablePath:process.env.TCR_CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width,height}});
  page.on('pageerror',e=>console.error(e.message));
  await page.setContent('<body style="margin:0"><canvas style="width:100vw;height:100vh"></canvas></body>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  console.log(id,await page.evaluate(args=>window.prepare(...args),[id,level,model]),'triangles');
  for(const view of views){
   const png=await page.evaluate(v=>window.shot(v),view);
   writeFileSync(join(out,id+'-'+model+'-'+view+'.png'),Buffer.from(png.split(',')[1],'base64'));
  }
 }finally{await browser.close();}
}
