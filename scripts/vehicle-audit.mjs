/* global window */
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

/** Render the actual vehicle builders without world occlusion or menu motion. */
export async function inspectVehicle(out,id,width,height,level,views,model=0,compare=false){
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
 const visible=rig.meshes.map(m=>m.isVisible);
 window.shot=(view)=>{
 const portrait=['helmet','profile','front','suit','hands','neck','seated','pedals'].includes(view);
 rig.meshes.forEach((m,i)=>m.isVisible=visible[i]&&(!portrait||(['seated','hands','pedals'].includes(view)&&(m.parent?.name==='steering-wheel-input'||m.name==='pedal'))||/^(helmet|visor|suit|piping)(-|$)/.test(m.material.name)));
 const a=Number(view)*Math.PI/6,r=def.lengthM*1.32;
 let target=new Vector3(0,.65,0),pos=new Vector3(-r*Math.cos(a),1.18,r*Math.sin(a));
 if(view==='driver'){target=new Vector3(-.34,1,-.08);pos=new Vector3(-1.85,1.12,.35);}
 if(portrait){
  const neck=rig.root.getChildTransformNodes().find(n=>n.name==='head-restraint');
  target=neck.getAbsolutePosition().add(new Vector3(0,.125,0));
  if(view==='neck')target.y-=.112;
  if(view==='seated')target.y-=.206;
  if(view==='pedals')target.addInPlace(new Vector3(0,-.61,.36));
  if(view==='suit'||view==='hands')target.addInPlace(new Vector3(0,-.36,.18));
  const offsets={neck:[-.83,.026,.30],seated:[-1.32,.21,.91],pedals:[-1.92,.18,.85],helmet:[-.49,.09,.48],front:[0,.035,.7],profile:[-.72,.01,0],suit:[-1.3,.2,1.51],hands:[-.8,.24,.42]};
  pos=target.add(new Vector3(...offsets[view]));
 }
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
   const file=id+'-'+model+'-'+view+'.png';
   writeFileSync(join(out,file),Buffer.from(png.split(',')[1],'base64'));
   if(compare){
    const reference='data:image/png;base64,'+readFileSync(join('tests/vehicle-views',file)).toString('base64');
    const fraction=await page.evaluate(async urls=>{
     const pixels=await Promise.all(urls.map(async url=>{
      const img=new window.Image();img.src=url;await img.decode();
      const canvas=window.document.createElement('canvas');
      canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      return ctx.getImageData(0,0,img.width,img.height);
     }));
     const [a,b]=pixels;
     if(a.width!==b.width||a.height!==b.height)throw new Error('Reference dimensions differ');
     let changed=0;
     for(let i=0;i<a.data.length;i+=4){
      for(let j=i;j<i+3;j++)if(Math.abs(a.data[j]-b.data[j])>16){changed++;break;}
     }
     return changed/(a.width*a.height);
    },[reference,png]);
    if(fraction>.002)throw new Error(file+' changed '+(fraction*100).toFixed(3)+'% of pixels');
    console.log(file,'changed fraction',fraction);
   }
  }
 }finally{await browser.close();}
}
