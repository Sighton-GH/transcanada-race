import {audit} from './audit.ts'
import {warm} from './warm.ts'
import {signPlan} from './signs.ts'
import {horizon} from './horizon.ts'
import {towns} from './towns/index.ts'
import {active} from './styles.ts'
import {junctions} from './cross/index.ts'
import {inventory} from './design/support.ts'
import {mkdirSync,writeFileSync,existsSync,symlinkSync,readFileSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import type {Atlas} from './types.ts'
import {checkMap} from './check-map.ts'
import {ground} from './ground/index.ts'
import {design} from './design/now.ts'
import {legs} from './write-leg.ts'
import {writePackage,sha,bytes} from './write-package.ts'
import {writeLand} from './write-land.ts'
export function build(m:Atlas,pick:Record<string,string>,args:string[]){
 const git=(...a:string[])=>execFileSync('git',a,{encoding:'utf8'}).trim()
 const rev=git('rev-parse','HEAD')
 const key=sha(bytes([rev,m.meta,m.features,pick,m.styles,m.grids.map(g=>sha(bytes(g.values))),m.cover.map(g=>sha(bytes(g.values)))])).slice(0,20)
 const root='node_modules/.cache/map-maker/'+key
 const work=resolve('..','roads-'+key)
 if(!existsSync(work))git('worktree','add','--detach',work,rev)
 if(git('-C',work,'rev-parse','HEAD')!==rev||!readFileSync(join(work,'.git'),'utf8').startsWith('gitdir:'))throw Error('Unexpected build directory')
 if(!existsSync(join(work,'node_modules')))symlinkSync(resolve('node_modules'),join(work,'node_modules'),'dir')
 const save=(path:string,data:Buffer)=>{if(!path.startsWith(root+'/')||data.length>24*1024**2&&path.includes('/world/'))throw Error('Invalid package file '+path)
 mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data)}
 const check=checkMap(m)
 const g=ground(m,pick.ground),d=design(m,g,pick),plan=legs(m,d,root)
 writeFileSync(join(work,'src/world/styles/active.ts'),active(m,d,plan))
 const mapped=towns(junctions(m,d,g,pick.cross),g,d,pick.town)
 horizon(mapped,d,g,plan,(name,data)=>{const path=join(work,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data)})
 if(m.styles.length)save(root+'/models.json',bytes(warm(m)))
 const checks=audit(m,mapped,d,g)
 const report={checks,sources:m.meta.licences,choices:{menu:false,traffic:null,lanes:'map',signs:'neutral',sunLatitude:m.meta.frame.sunLatitude??15,storage:'cache',...m.meta.choices},pick,crossings:d.crossings,structures:d.structures,counts:check.counts,moved:d.moved,notes:[...checks.faults,...check.notes,...d.notes]}
 save(root+'/report.json',bytes(report))
 save(root+'/report.md',Buffer.from('# Road report\n\n'+JSON.stringify({...report,notes:undefined})+'\n\n'+report.notes.map(n=>'- '+[n.level,n.where,n.what,n.why].join(' ')).join('\n')))
 console.log(resolve(root),work)
 save(plan.spec.generator.inventory,bytes({...inventory(d,plan),...signPlan(mapped,d,plan)}))
 writePackage(plan,g,save)
 writeLand(mapped,g,d,plan,save)
 const route=root+'/map.json'
 save(route,bytes(plan.spec))
 execFileSync('npm',['run','make:leg','--','--route',route,...args.filter(v=>['--restart','--no-audit'].includes(v))],{cwd:work,stdio:'inherit'})
 if(checks.faults.length)throw Error("Road checks failed. Read "+root+"/report.md")
 return root
}
