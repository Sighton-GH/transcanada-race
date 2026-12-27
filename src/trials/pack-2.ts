// now preserves the original simulation for unmarked sessions and old recordings.
// Each list describes a, b, c ... in order. Select once with ?try=traffic:b,damage:a
export const options = {
 traffic:['exact station memo','two metre road table','15 Hz distant guidance','10 Hz interpolated road plus shared station table','10 Hz glide with cached signed bends','10 Hz with cached signed bends and vertical curvature'],
 contact:['angle-sensitive friction','rounded hulls','damped crush skin'],
 damage:['normal energy','material impulse'], shape:['corner zones','contact grid'],
 props:['dynamic debris','supported tipping','hinged posts'],
 police:['assigned slots','local slots'], walls:['dented patch','open panel'],
 handling:['tuned values','load sensitivity','both'],
 cinema:['skip slow motion'], rescue:['scene response'], haul:['trailer recovery'],
 cabin:['trim by model'], people:['articulated walkers']
} as const;
/** What the game uses unless the page address says otherwise. */
export const defaults:Record<keyof typeof options,string>={traffic:'f',contact:'b',damage:'a',shape:'b',props:'c',rescue:'a',police:'a',walls:'b',haul:'a',handling:'c',cinema:'now',cabin:'a',people:'a'};
export function selectTrials(search:string,from:Record<keyof typeof options,string>=defaults){
 const result={} as Record<keyof typeof options,string>;
 for(const name of Object.keys(options) as (keyof typeof options)[]) result[name]=from[name];
 for(const entry of new URLSearchParams(search).get('try')?.split(',')??[]){
  const [id,value]=entry.split(':'), name=id as keyof typeof options;
  if(Object.hasOwn(options,name) && (value==='now'||'abcdef'.slice(0,options[name].length).split('').includes(value))) result[name]=value;
 }
 return result;
}
export const trials=selectTrials(typeof location==='undefined'?'':location.search);
