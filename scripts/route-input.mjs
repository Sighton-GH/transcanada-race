import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,basename} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
export const json=path=>JSON.parse(readFileSync(resolve(root,path),'utf8'));
const source=json(process.env.TCR_ROUTE??'tools/legs/highway-1.json');
export const config=source.legs?{...json('tools/legs/highway-1.json'),...source.generator,legsFile:process.env.TCR_ROUTE}:source;
export const legsFile=config.legsFile;
export const routeSpec=json(legsFile);
export const legName=basename(legsFile,'.json');
export const sections=routeSpec.legs.map(({id,world})=>({id,world,folder:world.split('/').at(-2)}));
export function offsets(){
  const file=readFileSync(resolve(root,'src/race/generated',legName+'.ts'),'utf8');
  const data=JSON.parse(file.slice(file.indexOf('= {')+2,file.lastIndexOf(';')));
  return Object.fromEntries(data.legs.map(l=>[l.id,l.joinOffsetM]));
}
