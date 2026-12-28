// now preserves the original simulation for unmarked sessions and old recordings.
// Each list describes a, b, c ... in order. Select once with ?try=contact:b,damage:a
export const options = {
 contact:['angle-sensitive friction','rounded hulls','damped crush skin'],
 damage:['normal energy','material impulse'], shape:['corner zones','contact grid'],
 props:['dynamic debris','supported tipping','hinged posts'],
 walls:['dented patch','open panel'],
 handling:['tuned values','load sensitivity','both'],
 cinema:['skip slow motion'],
 cabin:['trim by model'], people:['articulated walkers']
} as const;
/** What the game uses unless the page address says otherwise. */
export const defaults:Record<keyof typeof options,string>={contact:'b',damage:'a',shape:'b',props:'c',walls:'b',handling:'c',cinema:'now',cabin:'a',people:'a'};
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
