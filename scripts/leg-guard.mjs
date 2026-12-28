import {cpSync,mkdtempSync,readdirSync,mkdirSync,symlinkSync,rmSync,existsSync} from 'node:fs';
import {join,relative,resolve,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {inventory,differences} from './route-parity.mjs';

export function repairHeights(points){
 let previous=-1,count=0;
 const distances=[0];
 for(let i=1;i<points.length;i++){
   const [lat,lon]=points[i],p=points[i-1];
   distances.push(distances[i-1]+Math.hypot((lat-p[0])*111200,(lon-p[1])*111320*Math.cos(lat*Math.PI/180)));
 }
 for(let i=0;i<points.length;i++){
   if(!Number.isFinite(points[i][2]))continue;
   const a=Math.max(previous,0),span=distances[i]-distances[a];
   if(i>previous+1&&span>250)throw Error('Height gap exceeds 250 m at point '+i);
   for(let k=previous+1;k<i;k++){
     const h=previous<0?points[i][2]:points[a][2]+(points[i][2]-points[a][2])*(distances[k]-distances[a])/(span||1);
     points[k][2]=Math.round(h*10)/10;count++;
   }
   previous=i;
 }
 if(previous<0||distances.at(-1)-distances[previous]>250)throw Error('Missing local height datum');
 for(let k=previous+1;k<points.length;k++){points[k][2]=points[previous][2];count++;}
 return count;
}
export function checkLegs(legs,route){
 const root=process.cwd(),dir=mkdtempSync(join(root,'..','leg-check-'));
 try{
   const paths=[...new Set([...legs.map(l=>l.world),'src/world/generated','src/race/generated','scripts/road-links'])];
   for(const path of [route,...paths]){
     if(relative(root,resolve(path)).split(sep)[0]==='..'||resolve(path)===root)throw Error('Expected project-relative path '+path);
   }
   const snapshot=base=>inventory(base,paths.filter(p=>existsSync(join(base,p))));
   const before=snapshot(root);
   for(const name of readdirSync(root))if(!['.git','node_modules','dist','coverage'].includes(name))
     cpSync(join(root,name),join(dir,name),{recursive:true});
   mkdirSync(join(dir,'node_modules'));
   for(const name of readdirSync('node_modules'))if(name!=='.cache')
     symlinkSync(resolve('node_modules',name),join(dir,'node_modules',name),'junction');
   execFileSync(process.execPath,['scripts/make-leg.mjs','--route',relative(root,resolve(route)),'--restart','--no-audit'],{cwd:dir,stdio:'inherit'});
   const changed=differences(before,snapshot(dir));
   if(changed.length)throw Error('Generated files differ: '+changed.join(', '));
 }finally{rmSync(dir,{recursive:true,force:true});}
}
