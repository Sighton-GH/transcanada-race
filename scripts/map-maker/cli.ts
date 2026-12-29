import {build} from "./build.ts"
import {choices} from "./trials.ts"
import {madeUp} from "./made-up.ts"
import {importMap} from "./import-cli.ts"
import {readMap} from './read-map.ts'
import {checkMap} from './check-map.ts'
export async function main(args:string[]){
 const flag=(name:string)=>args.includes('--'+name)?args[args.indexOf('--'+name)+1]:undefined
 if(args[0]?.startsWith("import-"))return importMap(args[0],flag)
 const m=flag('fixture')?madeUp(flag('fixture')):readMap(flag('map')??'.'),result=checkMap(m)
 if(args.includes('--json'))console.log(JSON.stringify(result))
 else {for(const n of result.notes)console.log(n.level.toUpperCase(),n.where,n.what,n.why);console.table(result.counts)}
 if(result.counts.stop)process.exitCode=1
 else if(args[0]==='build')build(m,choices(flag('try')),args)
}
