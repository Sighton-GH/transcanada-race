import {importMap} from "./import-cli.ts"
import {readMap} from './read-map.ts'
import {checkMap} from './check-map.ts'
export async function main(args:string[]){
 const flag=(name:string)=>args.includes('--'+name)?args[args.indexOf('--'+name)+1]:undefined
 if(args[0]?.startsWith("import-"))return importMap(args[0],flag)
 const m=readMap(flag('map')??'.'),result=checkMap(m)
 if(args.includes('--json'))console.log(JSON.stringify(result))
 else {for(const n of result.notes)console.log(n.level.toUpperCase(),n.where,n.what,n.why);console.table(result.counts)}
 if(result.counts.stop)process.exitCode=1
}
