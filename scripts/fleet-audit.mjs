/* global window */
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export async function fleet(out,width,height,level,only){
 mkdirSync(out,{recursive:true});
 const bundle=await build({bundle:true,write:false,minify:true,entryPoints:['scripts/fleet-scene.ts']});
 const browser=await chromium.launch({executablePath:process.env.TCR_CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width,height}});
  await page.setContent('<body style="margin:0"><canvas style="width:100vw;height:100vh"></canvas></body>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  for(const id of await page.evaluate(()=>Object.keys(window.fleet))){
   if(only&&!only.split(',').includes(id))continue;
   console.log(id);
   const shots=await page.evaluate(([id,level])=>window.fleet[id](level),[id,level]);
   for(const [sheet,png] of Object.entries(shots))writeFileSync(join(out,id+'-'+sheet+'.png'),Buffer.from(png.split(',')[1],'base64'));
  }
 }finally{await browser.close();}
}
